import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Real Postgres (PGlite, WASM build of Postgres) with a minimal stand-in for what Supabase provides:
 * the anon / authenticated / service_role roles and auth.uid(). The repo's migrations then run
 * unchanged, in filename order, exactly as `supabase db push` would apply them.
 */
const SUPABASE_SHIM = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(
      coalesce(
        current_setting('request.jwt.claim.sub', true),
        (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
      ), ''
    )::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;

export const MIGRATIONS_DIR = join(__dirname, "..", "..", "supabase", "migrations");

export async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_SHIM);
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  }
  return db;
}

export type Role = "anon" | "authenticated" | "service_role";

/** Run SQL as a Supabase API role, the way PostgREST does (SET ROLE + JWT claims), in one transaction. */
export async function as<T = Record<string, unknown>>(
  db: PGlite,
  role: Role,
  sql: string,
  params: unknown[] = [],
  sub?: string,
) {
  return db.transaction(async (tx) => {
    const claims = JSON.stringify({ role, ...(sub ? { sub } : {}) });
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.exec(`set local role ${role}`);
    return tx.query<T>(sql, params);
  });
}

export const OWNER = "11111111-1111-4111-8111-111111111111";
export const STRANGER = "22222222-2222-4222-8222-222222222222";

export const INSERT_SQL = `
  insert into public.predictions
    (ticker, exchange, price_at_call, benchmark, benchmark_price_at_call, prediction_type,
     direction, target_price, deadline, confidence_pct, thesis, kill_criteria)
  values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
  returning *`;

export function sampleRow(overrides: Partial<Record<string, unknown>> = {}) {
  const r = {
    ticker: "SHOP",
    exchange: "TSX",
    price_at_call: 212.4,
    benchmark: "XIC.TO",
    benchmark_price_at_call: 38.2,
    prediction_type: "direction",
    direction: "up",
    target_price: null as number | null,
    deadline: "2099-01-31",
    confidence_pct: 70,
    thesis: "Holiday GMV beat plus margin expansion not yet priced in.",
    kill_criteria: "Closes below C$190 or guidance cut.",
    ...overrides,
  };
  return [
    r.ticker, r.exchange, r.price_at_call, r.benchmark, r.benchmark_price_at_call, r.prediction_type,
    r.direction, r.target_price, r.deadline, r.confidence_pct, r.thesis, r.kill_criteria,
  ];
}
