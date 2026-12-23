import { setImmediate as nextTurn } from "node:timers/promises";
import { sql } from "kysely";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";

describe("격리 DB 연결 종료", () => {
  for (const mode of ["idle", "removed", "direct", "external"] as const) {
    it(`${mode} 연결의 종료를 확인한 뒤 DB를 삭제한다`, async () => {
      const f = await fixture();
      if (mode !== "direct" && mode !== "external") await sql`SELECT 1`.execute(f.db);
      const testedPool = mode === "external" ? new pg.Pool({ connectionString: f.appUrl }) : f.pool;
      const client = await testedPool.connect();
      await client.query("SELECT 1");
      let ended = false, dropBeforeEnd = false;
      client.once("end", () => { ended = true; });
      // Observe forced termination in the old implementation without masking it.
      const errors: string[] = [];
      client.on("error", (error: Error & { code?: string }) => errors.push(error.code ?? error.message));
      testedPool.on("error", (error: Error & { code?: string }) => errors.push(error.code ?? error.message));
      const originalClientEnd = client.end.bind(client);
      let resumeEnd!: () => void;
      let notifyEndRequested!: () => void;
      const endRequested = new Promise<void>(resolve => { notifyEndRequested = resolve; });
      client.end = ((callback: () => void) => {
        resumeEnd = () => { originalClientEnd(callback); };
        notifyEndRequested();
      }) as typeof client.end;
      const originalQuery = pg.Client.prototype.query;
      pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
        if (typeof args[0] === "string" && args[0].startsWith("DROP DATABASE ") && args[0].includes(new URL(f.adminUrl).pathname.slice(1))) {
          dropBeforeEnd = !ended;
        }
        return Reflect.apply(originalQuery, this, args);
      } as typeof pg.Client.prototype.query;
      let notifyPoolEnded!: () => void;
      const poolEnded = new Promise<void>(resolve => { notifyPoolEnded = resolve; });
      const setupEnded = new Promise<void>(resolve => { f.setup.once("end", resolve); });
      const originalPoolEnd = f.pool.end.bind(f.pool);
      f.pool.end = (() => {
        const result = originalPoolEnd();
        void result.then(notifyPoolEnded);
        return result;
      }) as typeof f.pool.end;
      try {
        client.release(mode === "removed" ? new Error("연결 제거 시험") : undefined);
        const externalClosing = mode === "external" ? testedPool.end() : undefined;
        const closing = f.close();
        await endRequested;
        await poolEnded;
        await setupEnded;
        // Let the fixture continue after pool.end, while client.end stays gated.
        await nextTurn();
        resumeEnd();
        await externalClosing;
        await closing;
        expect(dropBeforeEnd).toBe(false);
        expect(ended).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        pg.Client.prototype.query = originalQuery;
      }
    });
  }

  it("연결 종료 확인 실패를 정리 호출자에게 전파한다", async () => {
    const f = await fixture();
    const originalQuery = pg.Client.prototype.query;
    const captured: { admin?: pg.Client } = {};
    pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
      if (typeof args[0] === "string" && args[0].includes("FROM pg_stat_activity WHERE datname=$1")) {
        captured.admin = this;
        return Promise.reject(new Error("연결 확인 시험 실패"));
      }
      return Reflect.apply(originalQuery, this, args);
    } as typeof pg.Client.prototype.query;
    try {
      await expect(f.close()).rejects.toThrow("연결 확인 시험 실패");
    } finally {
      pg.Client.prototype.query = originalQuery;
      if (captured.admin) {
        const name = new URL(f.adminUrl).pathname.slice(1);
        await captured.admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
        await captured.admin.query(`DROP ROLE ${f.login}`);
        await captured.admin.end();
      }
    }
  });
});
