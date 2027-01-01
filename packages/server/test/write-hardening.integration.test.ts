import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { sql, Kysely, PostgresDialect, PostgresDriver, type Transaction } from "kysely";
import pg from "pg";
import { z } from "zod";
import { createDb, type Database } from "@sellerorder/db";
import { fixture } from "./pg-fixture.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { SellerAuthApi, routeSellerAuth } from "../src/seller-auth-api.ts";
import { OwnerSessions, tokenHash } from "../src/auth.ts";
import { localTestConsentManifest } from "../src/local-test-consents.ts";
import { routeWebApi } from "../src/routing.ts";
import { limitTransaction, TenantTransactions } from "../src/transaction.ts";
import { ApiError } from "../src/problem.ts";
import { StateChanges } from "../src/state-changes.ts";
import { closeAccount, type Context } from "../../db/scripts/g11-fixture.ts";

let test: Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let owner: Owner;
beforeAll(async () => { test = await fixture(); owner = await test.owner("경계 합성 판매자"); });
afterAll(async () => { await test?.close(); });
function request(who = owner) {
  return new Request("https://seller.invalid/v1/fixture", { method: "POST", headers: { cookie: `so_session=${who.token}`,
    origin: "https://seller.invalid", "x-csrf-token": who.csrf, "idempotency-key": randomUUID() }, body: "{}" });
}
const result = { httpStatus: 202 as const, state: "accepted" as const, resourceId: null, jobIds: [], errors: [] };
const operation = { operationId: "fixtureHardening", schema: z.strictObject({}), authorize: async () => {}, effect: async () => result };
const api = (digest = test.manifestDigest, db = test.db) => new OwnerApi(db, new OwnerSessions(digest, "https://seller.invalid"));
const gate = () => {
  let release!: () => void; let enter!: () => void;
  return { held: new Promise<void>(r => { release = r; }), entered: new Promise<void>(r => { enter = r; }), release: () => release(), enter: () => enter() };
};
async function waitForBlock(blocker: number, expectedQuery?: string) {
  for (let i = 0; i < 200; i++) {
    // The lock holder can be in a transaction, where pg_stat_activity keeps its first snapshot.
    await test.setup.query("SELECT pg_stat_clear_snapshot()");
    const { rows } = await test.setup.query<{ pid: number }>(`SELECT pid FROM pg_stat_activity
      WHERE usename=$1 AND $2=ANY(pg_blocking_pids(pid)) AND ($3::text IS NULL OR query=$3)`, [test.login, blocker, expectedQuery ?? null]);
    if (rows[0]) return rows[0].pid;
    await new Promise(r => setTimeout(r, 5));
  }
  throw new Error(`지정한 연결에 막힌 ${expectedQuery ?? "문장"}의 잠금 대기를 확인하지 못했습니다.`);
}

async function expectTimeoutLog(response: Response, log: MockInstance<typeof console.error>) {
  expect(response.status).toBe(503);
  const problem = await response.json();
  expect(problem).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
  expect(log).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ event: "request_failed", traceId: problem.traceId, category: "database_timeout" }));
  expect(response.headers.get("x-request-id")).toBe(problem.traceId);
}

describe("PG17 쓰기 경계·G11 실제 역할", () => {
  it.each(["읽기", "저장", "로그인 세션 확인"] as const)("%s에서 57014가 나면 다음 정상 요청은 새 연결에서 완료된다", async path => {
    const pool = new pg.Pool({ connectionString: test.appUrl, max: 1 });
    const db = createDb(pool);
    const sessions = new OwnerSessions(test.manifestDigest, "https://seller.invalid");
    const ownerApi = new OwnerApi(db, sessions);
    const authApi = new SellerAuthApi(db, localTestConsentManifest(), sessions);
    const home = () => new Request("https://seller.invalid/v1/home/summary", { headers: request().headers });
    const pid = async (connection: Kysely<Database>) =>
      (await sql<{ pid: number }>`select pg_backend_pid() pid`.execute(connection)).rows[0]!.pid;
    const expire = async (tx: Transaction<Database>): Promise<never> => {
      // Expire just this statement, well inside both request and transaction budgets.
      await sql`set local statement_timeout = '1ms'`.execute(tx);
      await sql`select pg_sleep(1)`.execute(tx);
      throw new Error("문장 한도가 작동하지 않았습니다.");
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const before = await pid(db);
      const read = () => ownerApi.read(home(), "getHomeSummary", ({ tx }) => expire(tx));
      const write = () => ownerApi.command(request(), { ...operation, effect: ({ tx }) => expire(tx) });
      const checkSession = async () => {
        const authenticate = vi.spyOn(sessions, "authenticate").mockImplementationOnce(tx => expire(tx));
        try {
          return await authApi.getSession(new Request("https://seller.invalid/v1/session", { headers: request().headers }));
        } finally { authenticate.mockRestore(); }
      };
      const run = { 읽기: read, 저장: write, "로그인 세션 확인": checkSession }[path];
      await expectTimeoutLog(await run(), log);

      const next = await ownerApi.read(home(), "getHomeSummary", async ({ tx }) => ({ pid: await pid(tx) }));
      expect(next.status).toBe(200);
      const nextPid = (await next.json()).pid;
      expect(nextPid).not.toBe(before);
      expect(await pid(db)).toBe(nextPid);
    } finally { log.mockRestore(); await db.destroy(); }
  });

  it("COMMIT의 지연 검사가 한도를 넘으면 효과·receipt가 함께 롤백되고 같은 키로 한 번만 저장된다", async () => {
    const who = await test.owner("COMMIT 기한 합성");
    const db = createDb(test.appUrl);
    const original = request(who), retry = original.clone(), replay = original.clone();
    const lastSuccess = new Date("2026-12-01T00:00:00Z");
    const effect = vi.fn(async (context: Parameters<StateChanges["transition"]>[0]) => {
      await context.tx.updateTable("channel_connections").set({ last_success_at: lastSuccess })
        .where("id", "=", who.channelId).executeTakeFirstOrThrow();
      return result;
    });
    const snapshot = async () => (await test.setup.query(`SELECT last_success_at,
      (SELECT count(*)::int FROM command_receipts WHERE seller_id=$2) AS receipts
      FROM channel_connections WHERE id=$1`, [who.channelId, who.sellerId])).rows[0];
    const deadlineApi = api(test.manifestDigest, db);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const before = await snapshot();
      const started = performance.now();
      const pending = deadlineApi.command(original, { ...operation, effect, project: async (_context, reference) => {
        // The existing channel_connections_relations check first reads sales_sources at COMMIT.
        await test.setup.query("BEGIN; LOCK TABLE sales_sources IN ACCESS EXCLUSIVE MODE NOWAIT");
        return reference;
      } });
      try {
        const blocker = (await test.setup.query("SELECT pg_backend_pid() pid")).rows[0].pid;
        const pid = await waitForBlock(blocker, "commit");
        const response = await Promise.race([pending, delay(11_000, undefined, { ref: false }).then(() => undefined)]);
        expect(response?.status, "잠금을 풀기 전에 COMMIT이 끊겨야 합니다.").toBe(503);
        expect(performance.now() - started).toBeLessThan(11_000);
        await expectTimeoutLog(response!, log);
        expect(await snapshot()).toEqual(before);
        expect((await sql<{ pid: number }>`select pg_backend_pid() pid`.execute(db)).rows[0]!.pid).not.toBe(pid);
      } finally {
        await test.setup.query("ROLLBACK");
        await pending;
      }
      const saved = await deadlineApi.command(retry, { ...operation, effect });
      expect(saved.status).toBe(202);
      expect(saved.headers.get("idempotency-replayed")).toBe("false");
      const repeated = await deadlineApi.command(replay, { ...operation, effect });
      expect(repeated.status).toBe(202);
      expect(repeated.headers.get("idempotency-replayed")).toBe("true");
      expect(await repeated.json()).toEqual(await saved.json());
      expect(await snapshot()).toEqual({ last_success_at: lastSuccess, receipts: 1 });
      expect(effect).toHaveBeenCalledTimes(2);
    } finally { log.mockRestore(); await db.destroy(); }
  }, 20_000);

  it("연결을 4초 기다린 뒤 COMMIT의 지연 검사 7초를 기다리면 503 뒤에도 저장되지 않는다", async () => {
    const who = await test.owner("연결과 COMMIT 합계 기한 합성");
    const pool = test.pool;
    const held = await Promise.all(Array.from({ length: pool.options.max! }, () => pool.connect()));
    const blocker = (await test.setup.query("SELECT pg_backend_pid() pid")).rows[0].pid;
    const pending = api().command(request(who), { ...operation,
      effect: async ({ tx }) => {
        await tx.updateTable("channel_connections").set({ last_success_at: new Date("2026-12-01T00:00:00Z") })
          .where("id", "=", who.channelId).executeTakeFirstOrThrow();
        return result;
      },
      project: async (_context, reference) => {
        await test.setup.query("BEGIN; LOCK TABLE sales_sources IN ACCESS EXCLUSIVE MODE NOWAIT");
        return reference;
      },
    });
    try {
      await expect.poll(() => pool.waitingCount).toBe(1);
      await delay(4000);
    } finally { for (const client of held) client.release(); }
    let response: Response;
    try {
      await waitForBlock(blocker, "commit");
      [response] = await Promise.all([pending, delay(7000)]);
    } finally {
      await test.setup.query("ROLLBACK");
      await pending;
      await expect.poll(() => pool.waitingCount + pool.totalCount - pool.idleCount).toBe(0);
    }
    expect(response.status).toBe(503);
    expect((await test.setup.query(`SELECT last_success_at,
      (SELECT count(*)::int FROM command_receipts WHERE seller_id=$2) AS receipts
      FROM channel_connections WHERE id=$1`, [who.channelId, who.sellerId])).rows[0])
      .toEqual({ last_success_at: null, receipts: 0 });
  }, 20_000);

  it("저장 진입점 다섯 곳은 연결 대기 중 503을 내고 늦게 받은 연결로 BEGIN하지 않는다", async () => {
    const base = "https://seller.invalid";
    const sessions = new OwnerSessions(test.manifestDigest, base);
    const ownerApi = new OwnerApi(test.db, sessions);
    const manifest = localTestConsentManifest();
    const authApi = new SellerAuthApi(test.db, manifest, sessions);
    const consent = { termsVersion: manifest.documents.terms.version, termsAccepted: true,
      privacyPolicyVersion: manifest.documents.privacyPolicy.version, privacyPolicyAccepted: true };
    const routes = [
      { path: "/v1/auth/signup/consents", body: { ...consent, productUpdatesNoticeVersion: manifest.documents.productUpdates.version } },
      { path: "/v1/auth/reconsents", body: consent },
      { path: "/v1/auth/logout" },
      { path: "/v1/home/open" },
      { path: "/v1/home/away-notice/confirm", body: { noticeDay: "2026-12-01" } },
    ];
    const pool = test.pool;
    const held = await Promise.all(Array.from({ length: pool.options.max! }, () => pool.connect()));
    const begin = vi.spyOn(PostgresDriver.prototype, "beginTransaction");
    const pending = routes.map(async ({ path, body }) => {
      const req = new Request(base + path, { method: "POST", headers: request().headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const response = (await routeSellerAuth(req, () => authApi)) ?? await routeWebApi(req, () => ownerApi);
      return { path, status: response.status, code: (await response.json()).code };
    });
    try {
      try {
        await expect.poll(() => pool.waitingCount).toBe(routes.length);
        const responses = await Promise.race([Promise.all(pending), delay(11_500, [], { ref: false })]);
        expect(responses).toEqual(routes.map(({ path }) => ({ path, status: 503, code: "TEMPORARILY_UNAVAILABLE" })));
      } finally {
        for (const client of held) client.release();
        await Promise.allSettled(pending);
        await expect.poll(() => pool.idleCount).toBe(held.length);
      }
      expect(begin.mock.calls.length).toBe(0);
    } finally { begin.mockRestore(); }
  }, 20_000);

  it.each(["인증", "질의"])("%s 중 PG17의 트랜잭션 만료는 database_timeout으로 기록한다", async stage => {
    if (stage === "인증") {
      await test.setup.query("BEGIN");
      await test.setup.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [owner.userId]);
    }
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await api().command(request(), { ...operation, effect: async ({ tx }) => {
        expect(stage).toBe("질의");
        await sql`select pg_sleep(12)`.execute(tx);
        return result;
      } });
      await expectTimeoutLog(response, log);
    } finally {
      log.mockRestore();
      if (stage === "인증") await test.setup.query("ROLLBACK");
    }
  });

  it("저장 중 애플리케이션 오류는 원문 없이 internal_failure로 기록한다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await api().command(request(), { ...operation, effect: async () => {
        throw new Error("합성 개인정보 010-1234-5678");
      } });
      expect(response.status).toBe(503);
      const problem = await response.json();
      expect(problem).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
      expect(log).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ event: "request_failed", traceId: problem.traceId, category: "internal_failure" }));
    } finally { log.mockRestore(); }
  });

  it("COMMIT은 성공했지만 호출자가 성공을 받지 못하면 같은 키로 결과를 재생한다", async () => {
    const who = await test.owner("COMMIT 응답 유실 합성");
    const original = request(who), retry = original.clone();
    const effect = vi.fn(async (context: Parameters<StateChanges["transition"]>[0]) => {
      await context.tx.insertInto("runner_devices").values({ seller_id: who.sellerId, public_key: randomUUID(), key_generation: "1",
        device_name: "COMMIT 응답 유실 합성", os: "mac", app_version: "1", min_version_seen: "1", state: "연결됨" }).execute();
      return result;
    });
    const commit = PostgresDriver.prototype.commitTransaction;
    const lostReply = vi.spyOn(PostgresDriver.prototype, "commitTransaction").mockImplementationOnce(async function (this: PostgresDriver, connection) {
      await commit.call(this, connection);
      throw new Error("COMMIT 성공 응답 전달 실패 합성");
    });
    try {
      const failed = await api().command(original, { ...operation, effect });
      expect(failed.status).toBe(503);
      expect(await failed.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
    } finally { lostReply.mockRestore(); }

    const saved = await api().command(retry, { ...operation, effect });
    expect(saved.status).toBe(202);
    expect(saved.headers.get("idempotency-replayed")).toBe("true");
    expect(effect).toHaveBeenCalledOnce();
    expect((await test.setup.query(`SELECT
      (SELECT count(*)::int FROM runner_devices WHERE seller_id=$1) AS devices,
      (SELECT count(*)::int FROM command_receipts WHERE seller_id=$1) AS receipts`, [who.sellerId])).rows[0])
      .toEqual({ devices: 1, receipts: 1 });
  });
  it("성공 뒤 합성 자원 권한을 회수하면 같은 키·입력의 결과를 재생하지 않고 쓰기를 늘리지 않는다", async () => {
    const who = await test.owner("자원 권한 회수 합성");
    // Feature authorization is supplied by the route contract; model only its revocable grant.
    const grants = new Set<string>([who.channelId]);
    const original = new Request(request(who), { body: JSON.stringify({ targetId: who.channelId }) });
    const retry = original.clone();
    const effect = vi.fn(async (context: Parameters<StateChanges["transition"]>[0], input: { targetId: string }, commandId: string) => {
      await new StateChanges().transition(context, { targetId: input.targetId, expectedRevision: "0", transitionId: "TRN-CON-01",
        policyRevision: "r7", correlationId: commandId, outbox: [{ topic: "fixture.changed", payloadVersion: "1", payload: {} }] });
      return { ...result, resourceId: input.targetId };
    });
    const protectedOperation = { ...operation, schema: z.strictObject({ targetId: z.uuid() }), effect,
      authorize: async (context: Parameters<StateChanges["transition"]>[0], input: { targetId: string }) => {
        expect(context.sellerId).toBe(who.sellerId); expect(context.actor).toEqual({ type: "owner", id: who.userId });
        if (!grants.has(input.targetId)) throw new ApiError("NOT_FOUND");
      } };
    const snapshot = async () => (await test.setup.query(`SELECT state,version,
      (SELECT count(*)::int FROM state_events WHERE connection_id=$1) events,
      (SELECT count(*)::int FROM outbox_events WHERE seller_id=$2) outbox,
      (SELECT count(*)::int FROM command_receipts WHERE seller_id=$2) receipts
      FROM channel_connections WHERE id=$1`, [who.channelId, who.sellerId])).rows[0];
    const first = await api().command(original, protectedOperation);
    expect(first.status).toBe(202); expect(first.headers.get("idempotency-replayed")).toBe("false");
    const before = await snapshot();
    expect(before).toEqual({ state: "확인중", version: "1", events: 1, outbox: 1, receipts: 1 });
    grants.delete(who.channelId);
    const response = await api().command(retry, protectedOperation);
    expect(response.status).toBe(404); expect(await response.json()).toMatchObject({ code: "NOT_FOUND" });
    expect(response.headers.get("idempotency-replayed")).not.toBe("true");
    expect(effect).toHaveBeenCalledOnce(); expect(await snapshot()).toEqual(before);
  });
  it.each(["", "not-a-sha256-digest"])("배포 digest %j는 503이며 인가·효과·receipt 쓰기가 없다", async digest => {
    const who = await test.owner(`배포 digest ${digest.length} 오류 합성`);
    const authorize = vi.fn(async () => {}), effect = vi.fn(async () => result);
    const response = await api(digest).command(request(who), { ...operation, authorize, effect });
    expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
    expect(authorize).not.toHaveBeenCalled(); expect(effect).not.toHaveBeenCalled();
    expect((await test.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1", [who.sellerId])).rows[0].n).toBe(0);
  });
  it.each(["statement", "idle"])("TenantTransactions의 %s timeout은 scheduler·worker 공통 경로에서 실제 취소·복구한다", async mode => {
    const who = await test.owner(`백그라운드 ${mode} 기한 합성`);
    const errors: string[] = [];
    const pool = new pg.Pool({ connectionString: test.appUrl, max: 1 });
    pool.on("connect", client => client.on("error", error => errors.push((error as { code?: string }).code ?? "closed")));
    const db = createDb(pool);
    const tenant = new TenantTransactions(db), identity = { sellerId: who.sellerId, actor: { type: "runner_device" as const, id: randomUUID() } };
    const probe = async () => (await sql<{ pid: number; role: string; seller: string | null; statement: string; idle: string }>`select pg_backend_pid() pid,current_user role,
      nullif(current_setting('app.seller_id',true),'') seller,current_setting('statement_timeout') statement,
      current_setting('idle_in_transaction_session_timeout') idle`.execute(db)).rows[0]!;
    try {
      const before = await probe();
      const pending = tenant.run(identity, async context => {
        expect((await sql`select current_setting('statement_timeout') statement,
          current_setting('idle_in_transaction_session_timeout') idle`.execute(context.tx)).rows[0]).toEqual({ statement: "10s", idle: "5s" });
        await context.tx.insertInto("runner_devices").values({ seller_id: who.sellerId, public_key: randomUUID(), key_generation: "1",
          device_name: "시간 초과로 롤백", os: "mac", app_version: "1", min_version_seen: "1", state: "연결됨" }).execute();
        if (mode === "statement") await sql`select pg_sleep(11)`.execute(context.tx);
        else { await new Promise(resolve => setTimeout(resolve, 5300)); await sql`select 1`.execute(context.tx); }
      });
      if (mode === "statement") await expect(pending).rejects.toMatchObject({ code: "57014" });
      else { await expect(pending).rejects.toBeDefined(); expect(errors).toContain("25P03"); }
      expect((await test.setup.query("SELECT count(*)::int n FROM runner_devices WHERE seller_id=$1", [who.sellerId])).rows[0].n).toBe(0);
      const after = await probe();
      expect(after).toMatchObject({ ...before, pid: expect.any(Number) });
      expect(after.pid).not.toBe(before.pid);
      await tenant.run(identity, async context => {
        expect((await sql`select current_user role,so_seller_id() seller,so_user_id() uid`.execute(context.tx)).rows[0])
          .toEqual({ role: "sellerorder_app", seller: who.sellerId, uid: null });
      });
      expect(await probe()).toEqual(after);
    } finally { await db.destroy(); }
  }, 20_000);
  it("운영 HTTP 공개 Origin은 실제 owner 요청에서 503·쓰기 0이다", async () => {
    const who = await test.owner("운영 HTTP Origin 합성"), effect = vi.fn(async () => result);
    const original = request(who); original.headers.set("origin", "http://seller.invalid");
    vi.stubEnv("NODE_ENV", "production");
    try {
      const response = await new OwnerApi(test.db, new OwnerSessions(test.manifestDigest, "http://seller.invalid")).command(original, { ...operation, effect });
      expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
      expect(effect).not.toHaveBeenCalled();
      expect((await test.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1", [who.sellerId])).rows[0].n).toBe(0);
    } finally { vi.unstubAllEnvs(); }
  });
  it("owner user·seller·manifest와 제한 role, 두 timeout은 transaction-local이다", async () => {
    const response = await api().command(request(), { ...operation, effect: async context => {
      expect((await sql`select current_user role,so_user_id() uid,so_seller_id() seller,
        current_setting('app.consent_manifest_digest') manifest,current_setting('statement_timeout') statement,
        current_setting('idle_in_transaction_session_timeout') idle`.execute(context.tx)).rows[0]).toEqual({ role: "sellerorder_app", uid: owner.userId, seller: owner.sellerId, manifest: test.manifestDigest, statement: "10s", idle: "5s" });
      return result;
    } });
    expect(response.status).toBe(202);
    const flags = (await test.setup.query("SELECT rolsuper,rolbypassrls,rolinherit,pg_has_role($1,'sellerorder_owner','MEMBER') owner FROM pg_roles WHERE rolname=$1", [test.login])).rows[0];
    expect(flags).toEqual({ rolsuper: false, rolbypassrls: false, rolinherit: false, owner: false });
  });
  it("실제 DB 오류에서도 요청값·PII·SQL 원문 없이 응답과 같은 traceId만 기록한다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const req = request(); req.headers.set("x-personal-data", "synthetic-010-1234-5678");
      const response = await api().command(req, { ...operation, effect: async c => {
        await sql`select ${"합성 개인정보 010-1234-5678"}::integer`.execute(c.tx); return result;
      } });
      expect(response.status).toBe(503);
      const problem = await response.json();
      expect(log).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ event: "request_failed", traceId: problem.traceId, category: "database_failure" }));
      expect(response.headers.get("x-request-id")).toBe(problem.traceId);
    } finally { log.mockRestore(); }
  });
  it("일반 SQL 오류 후 rollback·commit·다른 owner에 같은 연결을 안전하게 재사용한다", async () => {
    const pool = new pg.Pool({ connectionString: test.appUrl, max: 1 });
    const db = createDb(pool);
    const probe = async () => (await sql`select pg_backend_pid() pid,current_user role,
      nullif(current_setting('app.user_id',true),'') uid,nullif(current_setting('app.seller_id',true),'') seller,
      nullif(current_setting('app.consent_manifest_digest',true),'') manifest,current_setting('statement_timeout') statement,
      current_setting('idle_in_transaction_session_timeout') idle`.execute(db)).rows[0];
    try {
      const before = await probe();
      await expect(db.transaction().execute(async tx => {
        await sql`select 1 / 0`.execute(tx);
      })).rejects.toMatchObject({ code: "22012" });
      expect(await probe()).toEqual(before);
      for (const who of [owner, await test.owner("연결 재사용 판매자")]) {
        expect((await api(test.manifestDigest, db).command(request(who), operation)).status).toBe(202);
        expect(await probe()).toEqual(before);
        expect((await api(test.manifestDigest, db).command(request(who), { ...operation, effect: async () => { throw new Error("합성 실패"); } })).status).toBe(503);
        expect(await probe()).toEqual(before);
      }
    } finally { await db.destroy(); }
    // Exercise the production pool factory too: no test-only client error listener.
    const production = createDb(test.appUrl);
    try {
      await expect(production.transaction().execute(async tx => {
        await limitTransaction(tx, { statementMs: 1000, idleMs: 40 });
        await new Promise(r => setTimeout(r, 120)); await sql`select 1`.execute(tx);
      })).rejects.toBeDefined();
      expect((await api(test.manifestDigest, production).command(request(), operation)).status).toBe(202);
    } finally { await production.destroy(); }
  });
  it("idle timeout은 PG가 세션을 종료하고 풀은 죽은 연결을 버리고 다시 연결한다", async () => {
    const errors: string[] = [];
    const pool = new pg.Pool({ connectionString: test.appUrl, max: 1 });
    pool.on("connect", c => c.on("error", error => errors.push((error as { code?: string }).code ?? "closed")));
    const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
    try {
      const before = (await sql`select pg_backend_pid() pid`.execute(db)).rows[0];
      await expect(db.transaction().execute(async tx => {
        await limitTransaction(tx, { statementMs: 1000, idleMs: 40 });
        await new Promise(r => setTimeout(r, 120));
        await sql`select 1`.execute(tx);
      })).rejects.toBeDefined();
      expect(errors).toContain("25P03");
      expect((await sql`select pg_backend_pid() pid`.execute(db)).rows[0]).not.toEqual(before);
      expect((await api(test.manifestDigest, db).command(request(), operation)).status).toBe(202);
    } finally { await db.destroy(); }
  });
  it("user를 기다리는 인증은 연결·세션·fence를 선점하지 않는다", async () => {
    const blocker = new pg.Client({ connectionString: test.appUrl }); await blocker.connect();
    const observer = new pg.Client({ connectionString: test.appUrl }); await observer.connect();
    let pending: Promise<Response> | undefined;
    try {
      await blocker.query("BEGIN; SET LOCAL ROLE sellerorder_auth");
      await blocker.query("SELECT set_config('app.user_id',$1,true)", [owner.userId]);
      await blocker.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [owner.userId]);
      const pid = (await blocker.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      pending = api().command(request(), operation); await waitForBlock(pid);
      await observer.query("BEGIN; SET LOCAL ROLE sellerorder_auth");
      await observer.query("SELECT set_config('app.user_id',$1,true)", [owner.userId]);
      await observer.query("SELECT id FROM kakao_connections WHERE id=$1 FOR UPDATE NOWAIT", [owner.connectionId]);
      await observer.query("SELECT id FROM seller_sessions WHERE id=$1 FOR UPDATE NOWAIT", [owner.sessionId]);
      await observer.query("ROLLBACK");
      await test.setup.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
      await test.setup.query("SELECT singleton FROM auth_consent_head FOR UPDATE NOWAIT");
      await test.setup.query("ROLLBACK");
      await blocker.query("COMMIT"); expect((await pending).status).toBe(202);
    } finally { await blocker.query("ROLLBACK"); await observer.query("ROLLBACK"); await blocker.end(); await observer.end(); await pending; }
  });
  it("owner 인증을 유지한 동안 판매자 행 갱신이 진행되고 세션 회수는 세션 잠금을 기다린다", async () => {
    const who = await test.owner("판매자 갱신 경합"), barrier = gate();
    const first = api().command(request(who), { ...operation, effect: async context => {
      barrier.enter(); await barrier.held;
      await sql`set local role sellerorder_auth`.execute(context.tx);
      await context.tx.updateTable("sellers").set({ name: "정상 쓰기" }).where("id", "=", who.sellerId).execute();
      await sql`set local role sellerorder_app`.execute(context.tx);
      return result;
    } });
    await barrier.entered;
    const revoker = new pg.Client({ connectionString: test.appUrl }); await revoker.connect();
    try {
      // No FOR SHARE on sellers from the authentication JOIN: this update must finish now.
      await test.setup.query("BEGIN; SET LOCAL lock_timeout='300ms'");
      await test.setup.query("UPDATE sellers SET name='동시 판매자 갱신' WHERE id=$1", [who.sellerId]); await test.setup.query("COMMIT");
      await revoker.query("BEGIN; SET LOCAL ROLE sellerorder_auth");
      await revoker.query("SELECT set_config('app.user_id',$1,true)", [who.userId]);
      const pid = (await revoker.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      const revoked = revoker.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [who.sessionId]);
      for (let i = 0; i < 200; i++) {
        if ((await test.setup.query("SELECT cardinality(pg_blocking_pids($1))>0 waiting", [pid])).rows[0].waiting) break;
        if (i === 199) throw new Error("회수의 세션 대기 없음");
        await new Promise(r => setTimeout(r, 5));
      }
      barrier.release(); expect((await first).status).toBe(202); await revoked; await revoker.query("COMMIT");
      expect((await api().command(request(who), operation)).status).toBe(401);
    } finally { barrier.release(); await first; await test.setup.query("ROLLBACK"); await revoker.query("ROLLBACK"); await revoker.end(); }
  });
  it("scheduler·worker·기기는 seller 문맥과 내부 user FOR SHARE만 사용하고 owner principal이 없다", async () => {
    const who = await test.owner("백그라운드 합성"), barrier = gate();
    const tenant = new TenantTransactions(test.db);
    const first = tenant.run({ sellerId: who.sellerId, actor: { type: "runner_device", id: randomUUID() } }, async c => {
      await c.tx.insertInto("runner_devices").values({ seller_id: who.sellerId, public_key: randomUUID(), key_generation: "1", device_name: "합성", os: "mac", app_version: "1", min_version_seen: "1", state: "연결됨" }).execute();
      expect((await sql`select so_user_id() uid,nullif(current_setting('app.consent_manifest_digest',true),'') manifest`.execute(c.tx)).rows[0]).toEqual({ uid: null, manifest: null });
      barrier.enter(); await barrier.held;
    });
    await barrier.entered;
    try {
      // A second worker can acquire the same SHARE and commit before the first finishes.
      await tenant.run({ sellerId: who.sellerId, actor: { type: "runner_device", id: randomUUID() } }, async c => {
        await sql`set local lock_timeout='300ms'`.execute(c.tx);
        const job = (await sql<{ id: string }>`insert into jobs
          (seller_id,kind,read_write,method,execution_location,connection_id,scheduled_at,available_at,idempotency_key,policy_revision,state,input_revision)
          values (${who.sellerId}::uuid,'order.collect','read','api','server',${who.channelId}::uuid,clock_timestamp(),clock_timestamp(),${randomUUID()},'r7','예약됨',0) returning id`.execute(c.tx)).rows[0]!.id;
        await sql`insert into job_input_snapshots
          (seller_id,job_id,input_revision,kind,policy_revision,initial_scheduled_at,read_deadline_at,enqueue_cause,query_start,query_end,status_policy_revision)
          select seller_id,id,0,kind,policy_revision,scheduled_at,scheduled_at+interval '30 minutes','scheduled',scheduled_at-interval '1 hour',scheduled_at,policy_revision
          from jobs where id=${job}::uuid`.execute(c.tx);
        await sql`insert into account_leases(seller_id,connection_id,job_id,generation,recovery_epoch,expires_at,external_write_uncertain)
          values (${who.sellerId}::uuid,${who.channelId}::uuid,${job}::uuid,1,1,clock_timestamp()+interval '1 minute',false)`.execute(c.tx);
        expect((await sql`select so_user_id() uid`.execute(c.tx)).rows[0]).toEqual({ uid: null });
      });
      await test.setup.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
      await expect(test.setup.query("SELECT id FROM users WHERE id=$1 FOR UPDATE NOWAIT", [who.userId])).rejects.toMatchObject({ code: "55P03" });
      await test.setup.query("ROLLBACK");
    } finally { barrier.release(); await first; await test.setup.query("ROLLBACK"); }
  });
  it("불명 연결·첫 종료 효력은 기존 owner의 신규 업무와 receipt 재생을 차단한다", async () => {
    for (const mode of ["ambiguous", "closure"]) {
      const who = await test.owner(`합성 ${mode}`), original = request(who), retry = original.clone();
      expect((await api().command(original, operation)).status).toBe(202);
      await test.setup.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
      if (mode === "ambiguous") {
        await test.setup.query(`WITH receipt AS (SELECT clock_timestamp() AS at)
          INSERT INTO kakao_unlink_inbox(user_id,provider_app_ref,observed_connection_id,observed_generation,referrer_type,first_received_at,last_received_at)
          SELECT $1,'격리시험',$2,1,'UNLINK_FROM_APPS',at,at FROM receipt`, [who.userId, who.connectionId]);
      } else {
        const source = { user: who.userId, seller: who.sellerId, connection: who.connectionId, session: who.sessionId,
          kind: "owner", policy: { manifest: test.manifestDigest } } as Context;
        await closeAccount(test.setup, source);
      }
      await test.setup.query("COMMIT");
      const before = (await test.setup.query("SELECT count(*) n FROM command_receipts WHERE seller_id=$1", [who.sellerId])).rows[0].n;
      const effect = vi.fn(async () => result);
      for (const req of [retry, request(who)]) {
        const response = await api().command(req, { ...operation, effect });
        expect(response.status).toBe(mode === "ambiguous" ? 403 : 401);
        expect(await response.json()).toMatchObject({ code: mode === "ambiguous" ? "OWNER_REQUIRED" : "UNAUTHENTICATED" });
      }
      expect(effect).not.toHaveBeenCalled();
      expect((await test.setup.query("SELECT count(*) n FROM command_receipts WHERE seller_id=$1", [who.sellerId])).rows[0].n).toBe(before);
    }
  });
  it("배포 fence 교체는 진행 중 요청을 기다리며 새판 뒤 기존 owner는 재동의 403·효과 0이다", async () => {
    const who = await test.owner("동의판 교체 합성"), barrier = gate();
    const original = request(who), retry = original.clone();
    const first = api().command(original, { ...operation, effect: async () => { barrier.enter(); await barrier.held; return result; } });
    await barrier.entered;
    const deploy = new pg.Client({ connectionString: test.adminUrl });
    // Deployment uses the isolated administrator connection, never the limited app login.
    await deploy.connect();
    const nextDigest = tokenHash("교체된 배포 snapshot");
    try {
      await deploy.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
      const activation = deploy.query("SELECT so_activate_consent_snapshot($1,$2,$3,$3,$3,$4,$5,$6)", ["합성-r8", nextDigest, "시험-r8", tokenHash("r8terms"), tokenHash("r8privacy"), tokenHash("r8news")]);
      const pid = (await test.setup.query("SELECT pid FROM pg_stat_activity WHERE query LIKE 'SELECT so_activate_consent_snapshot%' AND wait_event_type='Lock'" )).rows[0]?.pid;
      // Observe the head lock, rather than assuming a sleep proves serialization.
      let waiting = Boolean(pid);
      for (let i = 0; !waiting && i < 200; i++) {
        waiting = (await test.setup.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE query LIKE 'SELECT so_activate_consent_snapshot%' AND wait_event_type='Lock') waiting")).rows[0].waiting;
        if (!waiting) await new Promise(r => setTimeout(r, 5));
      }
      expect(waiting).toBe(true); barrier.release(); expect((await first).status).toBe(202); await activation; await deploy.query("COMMIT");
      const effect = vi.fn(async () => result), nextApi = api(nextDigest);
      for (const req of [retry, request(who)]) {
        const response = await nextApi.command(req, { ...operation, effect });
        expect(response.status).toBe(403); expect((await response.json()).code).toBe("RECONSENT_REQUIRED");
      }
      expect((await api().command(request(who), { ...operation, effect })).status).toBe(503);
      expect(effect).not.toHaveBeenCalled();
      expect((await test.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1", [who.sellerId])).rows[0].n).toBe(1);
    } finally { barrier.release(); await first; await deploy.query("ROLLBACK"); await deploy.end(); }
  });
});
