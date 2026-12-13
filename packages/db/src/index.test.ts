import { describe, expect, it } from "vitest";
import { createDb } from "./index.ts";

describe("createDb", () => {
  it("builds a client without opening a connection", async () => {
    const db = createDb("postgres://user:pass@127.0.0.1:1/none");
    expect(typeof db.selectFrom).toBe("function");
    await db.destroy();
  });
});
