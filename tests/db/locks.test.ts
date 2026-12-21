import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, INSERT_SQL, OWNER, sampleRow, STRANGER } from "./harness";

type Pred = { id: string; created_at: string; status: string };

let db: PGlite;
let pred: Pred;

const insertAsServer = async (overrides = {}) =>
  (await as<Pred>(db, "service_role", INSERT_SQL, sampleRow(overrides))).rows[0];

/** A pre-launch call whose deadline is already past, so it can be scored in tests. */
const insertPastUnverified = async () =>
  (
    await as<Pred>(
      db,
      "service_role",
      `insert into public.predictions
        (ticker, exchange, price_at_call, benchmark, benchmark_price_at_call, prediction_type,
         direction, deadline, confidence_pct, thesis, kill_criteria, is_unverified, claimed_call_date)
       values ('RY','TSX',150,'XIC.TO',35,'direction','up','2025-06-30',65,'Rate cuts help.','Breaks 140.',true,'2025-01-15')
       returning *`,
    )
  ).rows[0];

const OUTCOME_SQL = `
  insert into public.outcomes
    (prediction_id, close_on_deadline, close_date, stock_return_pct, benchmark_return_pct, excess_return_pct, correct)
  values ($1, 160, '2025-06-30', 6.6667, 2.0, 4.6667, true) returning *`;

beforeAll(async () => {
  db = await freshDb();
  pred = await insertAsServer();
});

describe("insert rules", () => {
  it("server (service role) can insert, and status starts open", () => {
    expect(pred.id).toBeTruthy();
    expect(pred.status).toBe("open");
  });

  it("created_at comes from the database clock, not the client", async () => {
    const row = (
      await as<Pred>(
        db,
        "service_role",
        `insert into public.predictions
          (created_at, ticker, exchange, price_at_call, benchmark, benchmark_price_at_call, prediction_type,
           direction, deadline, confidence_pct, thesis, kill_criteria)
         values ('2001-01-01T00:00:00Z','AAPL','NASDAQ',190,'SPY',590,'direction','up','2099-01-01',60,'x','y')
         returning *`,
      )
    ).rows[0];
    expect(new Date(row.created_at).getFullYear()).toBeGreaterThan(2001);
    expect(Math.abs(Date.now() - new Date(row.created_at).getTime())).toBeLessThan(60_000);
  });

  it("anon cannot insert", async () => {
    await expect(as(db, "anon", INSERT_SQL, sampleRow())).rejects.toThrow(/permission denied/);
  });

  it("a signed-in stranger cannot insert", async () => {
    await expect(as(db, "authenticated", INSERT_SQL, sampleRow(), STRANGER)).rejects.toThrow(/permission denied/);
  });

  it("even the owner cannot insert straight through the API (price must come from the server)", async () => {
    await expect(as(db, "authenticated", INSERT_SQL, sampleRow(), OWNER)).rejects.toThrow(/permission denied/);
  });

  it("rejects bad calls", async () => {
    await expect(insertAsServer({ confidence_pct: 100 })).rejects.toThrow();
    await expect(insertAsServer({ confidence_pct: 49 })).rejects.toThrow();
    await expect(insertAsServer({ thesis: "x".repeat(281) })).rejects.toThrow();
    await expect(insertAsServer({ benchmark: "SPY" })).rejects.toThrow(/benchmark_matches_exchange/);
    await expect(insertAsServer({ deadline: "2020-01-01" })).rejects.toThrow(/Deadline must be after today/);
    await expect(insertAsServer({ prediction_type: "target_price" })).rejects.toThrow(/target_matches_type/);
    await expect(insertAsServer({ prediction_type: "target_price", target_price: 200 })).rejects.toThrow(
      /must be above the price at call/,
    );
  });
});

describe("lock trigger", () => {
  const lockedEdits: [string, string][] = [
    ["ticker", "'AAPL'"],
    ["exchange", "'NYSE'"],
    ["price_at_call", "1"],
    ["prediction_type", "'vs_benchmark'"],
    ["direction", "'down'"],
    ["target_price", "999"],
    ["deadline", "'2099-12-31'"],
    ["confidence_pct", "99"],
    ["thesis", "'rewritten'"],
    ["kill_criteria", "'rewritten'"],
    ["created_at", "now() - interval '1 year'"],
    ["is_unverified", "true"],
  ];

  for (const [col, val] of lockedEdits) {
    it(`blocks editing ${col}, even for the service role`, async () => {
      await expect(
        as(db, "service_role", `update public.predictions set ${col} = ${val} where id = $1`, [pred.id]),
      ).rejects.toThrow(/locked|permission denied/);
    });
  }

  it("blocks edits even from the database owner (superuser)", async () => {
    await expect(db.query(`update public.predictions set thesis = 'nope' where id = $1`, [pred.id])).rejects.toThrow(
      /locked/,
    );
  });

  it("blocks flipping status without an outcome", async () => {
    await expect(
      as(db, "service_role", `update public.predictions set status = 'resolved' where id = $1`, [pred.id]),
    ).rejects.toThrow(/resolved only by inserting its outcome/);
  });

  it("anon and signed-in users cannot update anything", async () => {
    const r1 = as(db, "anon", `update public.predictions set status = 'resolved' where id = $1`, [pred.id]);
    await expect(r1).rejects.toThrow(/permission denied/);
    const r2 = as(db, "authenticated", `update public.predictions set thesis = 'x' where id = $1`, [pred.id], OWNER);
    await expect(r2).rejects.toThrow(/permission denied/);
  });
});

describe("no deletes, ever", () => {
  it("blocks deleting a prediction, even as database owner", async () => {
    await expect(db.query(`delete from public.predictions where id = $1`, [pred.id])).rejects.toThrow(/not allowed/);
  });

  it("blocks truncate", async () => {
    await expect(db.exec(`truncate public.predictions cascade`)).rejects.toThrow(/not allowed/);
    await expect(db.exec(`truncate public.audit_log`)).rejects.toThrow(/not allowed/);
  });

  it("anon / service role have no delete privilege at all", async () => {
    await expect(as(db, "anon", `delete from public.predictions`)).rejects.toThrow(/permission denied/);
    await expect(as(db, "service_role", `delete from public.predictions`)).rejects.toThrow(/permission denied/);
  });
});

describe("outcomes", () => {
  it("cannot score before the deadline", async () => {
    await expect(
      as(
        db,
        "service_role",
        `insert into public.outcomes (prediction_id, close_on_deadline, close_date, stock_return_pct, benchmark_return_pct, excess_return_pct, correct)
         values ($1, 220, '2099-01-30', 1, 1, 0, true)`,
        [pred.id],
      ),
    ).rejects.toThrow(/before its deadline/);
  });

  it("only the server can write outcomes; writing one resolves the call; it is write-once", async () => {
    const p = await insertPastUnverified();
    await expect(as(db, "anon", OUTCOME_SQL, [p.id])).rejects.toThrow(/permission denied/);
    await expect(as(db, "authenticated", OUTCOME_SQL, [p.id], OWNER)).rejects.toThrow(/permission denied/);

    await as(db, "service_role", OUTCOME_SQL, [p.id]);
    const after = (await db.query<Pred>(`select status from public.predictions where id = $1`, [p.id])).rows[0];
    expect(after.status).toBe("resolved");

    await expect(as(db, "service_role", OUTCOME_SQL, [p.id])).rejects.toThrow();
    await expect(db.query(`update public.outcomes set correct = false where prediction_id = $1`, [p.id])).rejects.toThrow(
      /not allowed/,
    );
    await expect(db.query(`delete from public.outcomes where prediction_id = $1`, [p.id])).rejects.toThrow(
      /not allowed/,
    );
    await expect(
      db.query(`update public.predictions set status = 'open' where id = $1`, [p.id]),
    ).rejects.toThrow(/open to resolved/);
  });
});

describe("audit log", () => {
  it("records every insert and update with old and new values, publicly readable", async () => {
    const p = await insertPastUnverified();
    await as(db, "service_role", OUTCOME_SQL, [p.id]);

    const rows = (
      await as<{ table_name: string; operation: string; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> }>(
        db,
        "anon",
        `select table_name, operation, old_values, new_values from public.audit_log where row_id = $1 order by id`,
        [p.id],
      )
    ).rows;
    expect(rows.map((r) => `${r.table_name}:${r.operation}`)).toEqual([
      "predictions:INSERT",
      "outcomes:INSERT",
      "predictions:UPDATE",
    ]);
    expect(rows[2].old_values?.status).toBe("open");
    expect(rows[2].new_values.status).toBe("resolved");
  });

  it("is append-only and nobody can write to it directly", async () => {
    await expect(db.query(`update public.audit_log set operation = 'X'`)).rejects.toThrow(/not allowed/);
    await expect(db.query(`delete from public.audit_log`)).rejects.toThrow(/not allowed/);
    await expect(
      as(db, "service_role", `insert into public.audit_log (table_name, operation, row_id, new_values, db_role) values ('x','x',gen_random_uuid(),'{}','x')`),
    ).rejects.toThrow(/permission denied/);
  });

  it("anon can read all three tables", async () => {
    for (const t of ["predictions", "outcomes", "audit_log"]) {
      const r = await as<{ n: number }>(db, "anon", `select count(*)::int as n from public.${t}`);
      expect(r.rows[0].n).toBeGreaterThan(0);
    }
  });
});
