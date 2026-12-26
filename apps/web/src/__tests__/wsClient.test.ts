import { describe, expect, it } from "vitest";
import { computeBackoffMs } from "../lib/wsClient.js";

describe("@krikbuzz/web wsClient", () => {
  it("computes bounded exponential backoff with jitter", () => {
    expect(computeBackoffMs(0, 500, 15000, () => 0)).toBe(500);
    expect(computeBackoffMs(1, 500, 15000, () => 0)).toBe(1000);
    expect(computeBackoffMs(2, 500, 15000, () => 0)).toBe(2000);
    expect(computeBackoffMs(10, 500, 15000, () => 0.99)).toBe(15000);
  });
});
