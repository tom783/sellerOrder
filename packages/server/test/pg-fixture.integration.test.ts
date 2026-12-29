import { setImmediate as nextTurn } from "node:timers/promises";
import { sql } from "kysely";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { businessDay } from "./fixtures/business-day.ts";

describe("격리 DB 연결 종료", () => {
  for (const mode of ["idle", "removed", "direct", "external"] as const) {
    it(`${mode} 연결의 종료를 확인한 뒤 DB를 삭제한다`, async () => {
      const f = await fixture();
      if (mode !== "direct" && mode !== "external") await sql`SELECT 1`.execute(f.db);
      const testedPool = mode === "external" ? new pg.Pool({ connectionString: f.appUrl }) : f.pool;
      const client = await testedPool.connect();
      await client.query("SELECT 1");
      const name = new URL(f.adminUrl).pathname.slice(1);
      let ended = false, dropBeforeDisconnect: boolean | undefined;
      const clientEnded = new Promise<void>(resolve => client.once("end", () => {
        ended = true;
        resolve();
      }));
      // Observe forced termination in the old implementation without masking it.
      const errors: string[] = [];
      client.on("error", (error: Error & { code?: string }) => errors.push(error.code ?? error.message));
      testedPool.on("error", (error: Error & { code?: string }) => errors.push(error.code ?? error.message));
      const originalClientEnd = client.end.bind(client);
      const endAllowed = Promise.withResolvers<void>();
      const endRequested = Promise.withResolvers<void>();
      client.end = ((callback: () => void) => {
        void endAllowed.promise.then(() => { originalClientEnd(callback); });
        endRequested.resolve();
      }) as typeof client.end;
      const externalChecked = Promise.withResolvers<void>();
      const externalConnectionCounts: number[] = [];
      const originalQuery = pg.Client.prototype.query;
      pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
        const query = args[0];
        if (typeof query === "string" && query.startsWith("DROP DATABASE ") && query.includes(name)) {
          // PostgreSQL can remove an external session before Node emits end.
          dropBeforeDisconnect = mode === "external" ? externalConnectionCounts.at(-1) !== 0 : !ended;
        }
        if (mode === "external" && typeof query === "string" && query.includes("FROM pg_stat_activity WHERE datname=$1") && Array.isArray(args[1]) && args[1][0] === name) {
          const check = Reflect.apply(originalQuery, this, args) as Promise<pg.QueryResult<{ count: number }>>;
          return check.then(result => {
            externalConnectionCounts.push(result.rows[0]!.count);
            externalChecked.resolve();
            return result;
          });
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
        await endRequested.promise;
        if (mode === "external") {
          // Keep the session open through the first check. A premature DROP can
          // finish cleanup without a check and must still reach the assertions.
          await Promise.race([externalChecked.promise, closing]);
        } else {
          await poolEnded;
          await setupEnded;
          // Let the fixture continue after pool.end, while client.end stays gated.
          await nextTurn();
        }
        endAllowed.resolve();
        await Promise.all([externalClosing, closing, clientEnded]);
        expect(dropBeforeDisconnect).toBe(false);
        if (mode === "external") expect(externalConnectionCounts[0]).toBeGreaterThan(0);
        expect(errors).toEqual([]);
      } finally {
        endAllowed.resolve();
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
        const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await admin.connect();
        const name = new URL(f.adminUrl).pathname.slice(1);
        await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
        await admin.query(`DROP ROLE ${f.login}`);
        await admin.end();
      }
    }
  });

  it("생성과 연결 확인이 모두 실패하면 두 오류를 보존하고 관리 연결을 닫는다", async () => {
    const creationError = new Error("fixture 생성 시험 실패");
    const cleanupError = new Error("연결 확인 시험 실패");
    const originalQuery = pg.Client.prototype.query;
    const captured: { name?: string; ended?: boolean; admin?: pg.Client } = {};
    pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
      if (typeof args[0] === "string" && args[0].startsWith("CREATE DATABASE sellerorder_verify_fone_")) {
        captured.name = args[0].slice("CREATE DATABASE ".length);
        captured.admin = this;
        this.once("end", () => { captured.ended = true; });
      }
      if (typeof args[0] === "string" && args[0].startsWith("GRANT sellerorder_app, sellerorder_auth TO ")) return Promise.reject(creationError);
      if (typeof args[0] === "string" && args[0].includes("FROM pg_stat_activity WHERE datname=$1")) return Promise.reject(cleanupError);
      return Reflect.apply(originalQuery, this, args);
    } as typeof pg.Client.prototype.query;
    try {
      let caught: unknown;
      try { await fixture(); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(AggregateError);
      expect((caught as AggregateError).cause).toBe(creationError);
      expect((caught as AggregateError).errors).toContain(creationError);
      expect((caught as AggregateError).errors).toContain(cleanupError);
      await nextTurn();
      expect(captured.ended).toBe(true);
    } finally {
      pg.Client.prototype.query = originalQuery;
      if (captured.admin && !captured.ended) await captured.admin.end();
      if (captured.name) {
        const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${captured.name} WITH (FORCE)`);
        await admin.query(`DROP ROLE IF EXISTS ${captured.name.replace("sellerorder_verify_fone_", "fone_")}`);
        await admin.end();
      }
    }
  });

  it("정리와 관리 연결 종료가 모두 실패하면 최초 정리 오류를 보존한다", async () => {
    const f = await fixture();
    const originalQuery = pg.Client.prototype.query;
    const cleanupError = new Error("연결 확인 시험 실패"), endError = new Error("관리 연결 종료 시험 실패");
    pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
      if (typeof args[0] === "string" && args[0].includes("FROM pg_stat_activity WHERE datname=$1")) {
        const end = this.end.bind(this);
        this.end = (async () => { await end(); throw endError; }) as typeof this.end;
        return Promise.reject(cleanupError);
      }
      return Reflect.apply(originalQuery, this, args);
    } as typeof pg.Client.prototype.query;
    try {
      let caught: unknown;
      try { await f.close(); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(AggregateError);
      expect((caught as AggregateError).cause).toBe(cleanupError);
      expect((caught as AggregateError).errors).toEqual([cleanupError, endError]);
    } finally {
      pg.Client.prototype.query = originalQuery;
      const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await admin.connect();
      const name = new URL(f.adminUrl).pathname.slice(1);
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.query(`DROP ROLE IF EXISTS ${f.login}`);
      await admin.end();
    }
  });

  it("열린 외부 연결의 제한 시간이 지나면 DB를 보존하고 관리 연결을 닫는다", async () => {
    const f = await fixture();
    const external = new pg.Client({ connectionString: f.appUrl });
    await external.connect();
    const name = new URL(f.adminUrl).pathname.slice(1);
    const originalQuery = pg.Client.prototype.query;
    const captured: { ended?: boolean; admin?: pg.Client; count: number } = { count: 0 };
    pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
      if (typeof args[0] === "string" && args[0].includes("FROM pg_stat_activity WHERE datname=$1")) {
        if (captured.count++ === 0) {
          captured.admin = this;
          this.once("end", () => { captured.ended = true; });
        }
      }
      return Reflect.apply(originalQuery, this, args);
    } as typeof pg.Client.prototype.query;
    const started = Date.now();
    try {
      await expect(f.close()).rejects.toThrow(name);
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(4_900);
      expect(elapsed).toBeLessThan(8_000);
      expect(captured.count).toBeGreaterThan(1);
      expect(captured.count).toBeLessThan(400);
      await nextTurn();
      expect(captured.ended).toBe(true);
      const probe = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await probe.connect();
      try { expect((await probe.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])).rowCount).toBe(1); }
      finally { await probe.end(); }
    } finally {
      pg.Client.prototype.query = originalQuery;
      if (captured.admin && !captured.ended) await captured.admin.end();
      await external.end();
      const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await admin.connect();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.query(`DROP ROLE IF EXISTS ${f.login}`);
      await admin.end();
    }
  });
});

it("시험을 시작한 한국 날짜가 지나도 자료 준비와 서버의 시계는 그날 안에서 앞으로 간다", async () => {
  const f = await fixture();
  try {
    const startDay = await businessDay(f), clocks = "SELECT clock_timestamp()::text clock,transaction_timestamp()::text transaction,now()::text now";
    const read = async (client: pg.Client | pg.Pool) => Object.values((await client.query<Record<string, string>>(clocks)).rows[0]!);
    // 어제 시작한 시험은 시작한 뒤 자정을 넘긴 시험과 같다.
    const day = (await f.setup.query<{ at: Date; day: string }>("SELECT at,to_char(at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS day FROM (SELECT pg_catalog.clock_timestamp()-interval '1 day' AS at) x")).rows[0]!;
    await startDay(day.at);
    for (const client of [f.setup, f.pool]) for (const at of await read(client)) {
      expect((await f.setup.query<{ day: string }>("SELECT to_char($1::timestamptz AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS day", [at])).rows[0]!.day).toBe(day.day);
    }
    // 시계가 멈추면 "다시 열면 시각이 뒤로 간다"는 시험이 자정 뒤에만 실패한다. 자정 뒤 1분까지의 시각이 서로 다르고 늘어난다.
    const later = (await f.setup.query<{ at: string }>(`SELECT test_day.within(last_second+n*interval '1 second')::text AS at FROM test_day.day,generate_series(0,60) n ORDER BY n`)).rows.map(row => row.at);
    expect(new Set(later).size).toBe(61); expect(later).toEqual([...later].sort());
    await startDay();
    expect((await f.setup.query<{ same: boolean }>("SELECT now()=pg_catalog.now() OR now()>=(SELECT last_second FROM test_day.day) AS same")).rows[0]!.same).toBe(true);
  } finally { await f.close(); }
});
