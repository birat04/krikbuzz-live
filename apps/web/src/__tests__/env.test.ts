import { describe, expect, it } from "vitest";
import { clientEnv } from "../lib/env.js";

describe("@krikbuzz/web clientEnv", () => {
  it("provides default API and WS URLs", () => {
    expect(clientEnv.NEXT_PUBLIC_API_URL).toBe("http://localhost:4000");
    expect(clientEnv.NEXT_PUBLIC_WS_URL).toBe("ws://localhost:4000");
  });
});
