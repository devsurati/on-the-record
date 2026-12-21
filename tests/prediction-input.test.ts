import { describe, expect, it } from "vitest";
import { parsePredictionInput, targetError, type PredictionFields } from "../src/lib/prediction-input";

const TODAY = "2026-12-21";
const base: PredictionFields = {
  ticker: " shop ",
  exchange: "TSX",
  prediction_type: "direction",
  direction: "up",
  target_price: "",
  deadline: "2027-01-29",
  confidence_pct: "70",
  thesis: "Holiday GMV beat.",
  kill_criteria: "Closes below C$190.",
  is_unverified: false,
  claimed_call_date: "",
};
const parse = (o: Partial<PredictionFields> = {}) => parsePredictionInput({ ...base, ...o }, TODAY);

describe("parsePredictionInput", () => {
  it("accepts a good call, normalises the ticker and picks the benchmark", () => {
    const r = parse();
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.ticker).toBe("SHOP");
      expect(r.value.benchmark).toBe("XIC.TO");
      expect(r.value.target_price).toBeNull();
      expect(r.value.claimed_call_date).toBeNull();
    }
    const us = parse({ ticker: "brk.b", exchange: "NYSE" });
    expect(us.ok && us.value.benchmark).toBe("SPY");
  });

  it("has no price field at all: price can only come from the server", () => {
    expect(Object.keys(base)).not.toContain("price_at_call");
  });

  it.each([
    [{ ticker: "SHOP!" }, "ticker"],
    [{ exchange: "LSE" }, "exchange"],
    [{ prediction_type: "vibes" }, "prediction_type"],
    [{ direction: "sideways" }, "direction"],
    [{ confidence_pct: "49" }, "confidence_pct"],
    [{ confidence_pct: "100" }, "confidence_pct"],
    [{ confidence_pct: "70.5" }, "confidence_pct"],
    [{ thesis: "x".repeat(281) }, "thesis"],
    [{ thesis: "   " }, "thesis"],
    [{ kill_criteria: "" }, "kill_criteria"],
    [{ deadline: TODAY }, "deadline"],
    [{ deadline: "2027-02-30" }, "deadline"],
    [{ prediction_type: "target_price", target_price: "" }, "target_price"],
    [{ prediction_type: "target_price", target_price: "-3" }, "target_price"],
  ] as [Partial<PredictionFields>, keyof PredictionFields][])("rejects %o (%s)", (o, field) => {
    const r = parse(o);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[field]).toBeTruthy();
  });

  it("allows exactly 280 characters of thesis", () => {
    expect(parse({ thesis: "x".repeat(280) }).ok).toBe(true);
  });

  it("ignores a stray target on non-target calls", () => {
    const r = parse({ target_price: "999" });
    expect(r.ok && r.value.target_price).toBeNull();
  });

  it("pre-launch calls need a past claimed date and a deadline after it", () => {
    expect(parse({ is_unverified: true }).ok).toBe(false);
    expect(parse({ is_unverified: true, claimed_call_date: TODAY }).ok).toBe(false);
    const r = parse({ is_unverified: true, claimed_call_date: "2026-03-02", deadline: "2026-06-30" });
    expect(r.ok).toBe(true);
    expect(parse({ is_unverified: true, claimed_call_date: "2026-03-02", deadline: "2026-03-01" }).ok).toBe(false);
  });
});

describe("targetError", () => {
  const v = (dir: "up" | "down", target: number) => {
    const r = parse({ prediction_type: "target_price", direction: dir, target_price: String(target) });
    if (!r.ok) throw new Error("bad fixture");
    return r.value;
  };
  it("up target must be above the price, down target below", () => {
    expect(targetError(v("up", 220), 212.4)).toBeNull();
    expect(targetError(v("up", 200), 212.4)).toMatch(/above/);
    expect(targetError(v("down", 200), 212.4)).toBeNull();
    expect(targetError(v("down", 230), 212.4)).toMatch(/below/);
  });
});
