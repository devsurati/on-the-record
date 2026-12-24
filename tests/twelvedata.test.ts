import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dailyBars, instrumentFor, latestPrice } from "../src/lib/twelvedata";

beforeAll(() => vi.stubEnv("TWELVE_DATA_API_KEY", "test"));
afterAll(() => vi.unstubAllEnvs());

/** Records the query string sent to Twelve Data. */
function recorder(body: unknown) {
  const sent: URLSearchParams[] = [];
  const impl = (async (url: string) => {
    sent.push(new URL(url).searchParams);
    return Response.json(body);
  }) as unknown as typeof fetch;
  return { sent, impl };
}

describe("Twelve Data market selection", () => {
  it("asks for NASDAQ stocks by exchange name, never by the parent code XNAS", async () => {
    const p = recorder({ price: "250.5" });
    expect(await latestPrice(instrumentFor("AAPL", "NASDAQ"), p.impl)).toBe(250.5);
    const b = recorder({ values: [] });
    await dailyBars(instrumentFor("AAPL", "NASDAQ"), "2026-11-02", "2026-11-03", "none", b.impl);
    for (const q of [p.sent[0], b.sent[0]]) {
      expect(q.get("exchange")).toBe("NASDAQ");
      expect(q.has("mic_code")).toBe(false);
    }
  });

  it.each([["TSX", "XTSE"], ["TSXV", "XTSX"], ["NYSE", "XNYS"], ["NYSE American", "XASE"], ["NYSE Arca", "ARCX"]])(
    "asks for %s by its exact market code",
    async (exchange, mic) => {
      const p = recorder({ price: "10" });
      await latestPrice(instrumentFor("X", exchange), p.impl);
      expect(p.sent[0].get("mic_code")).toBe(mic);
      expect(p.sent[0].has("exchange")).toBe(false);
    },
  );
});
