import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import pgDriver from "pg";
import { Kysely, PostgresDialect, sql } from "kysely";
import type { Database } from "@sellerorder/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { tokenHash } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";
import { ReadProvider } from "../src/read-provider.ts";
import type { TenantContext } from "../src/transaction.ts";
import type { ReadQuery } from "../src/read-request.ts";
import { fixture } from "./pg-fixture.ts";
import { businessDay } from "./fixtures/business-day.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { awayBench, committed, testClock, type Seller } from "../../db/scripts/home-visit-fixture.ts";

let pg: Awaited<ReturnType<typeof fixture>>;
let owner: Awaited<ReturnType<typeof pg.owner>>;
let base: string;
let close: () => Promise<void>;
let startDay: Awaited<ReturnType<typeof businessDay>>;
const slowSellers = new Set<string>();
class SlowReads extends ReadProvider {
  override async getHomeSummary(context: TenantContext, query: ReadQuery) {
    if (slowSellers.has(context.sellerId)) await sql`select pg_sleep(0.7)`.execute(context.tx);
    return super.getHomeSummary(context, query);
  }
}

beforeAll(async () => {
  pg = await fixture(); startDay = await businessDay(pg); owner = await pg.owner("자리 비움 잠금 시험");
  pg.pool.options.max = 10;
  await pg.setup.query(testClock);
  const api = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, "http://seller.invalid"), undefined, new SlowReads());
  const anotherApi = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, "http://seller.invalid"));
  const server = createServer((req, res) => { void (async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks);
    const request = new Request(`${base}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, ...(body.length ? { body } : {}) });
    const response = await routeWebApi(request, () => request.headers.get("x-test-instance") === "second" ? anotherApi : api);
    res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(await response.text());
  })().catch(() => res.destroy()); });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => { await new Promise<void>(resolve => server.close(() => resolve())); };
});
beforeEach(() => startDay());
afterAll(async () => { await close?.(); await pg?.close(); });

function headers(who = owner) { return { cookie: `so_session=${who.token}`, origin: "http://seller.invalid", "x-csrf-token": who.csrf }; }
function get(path: string, who = owner) { return fetch(`${base}/v1${path}`, { headers: headers(who) }); }
function post(path: string, who = owner, body?: unknown) {
  return fetch(`${base}/v1${path}`, { method: "POST", headers: { ...headers(who), ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function waitForQuery(pattern: string, waitType: "Lock" | null = null) {
  const until = Date.now() + 5_000;
  while (Date.now() < until) {
    await pg.setup.query("SELECT pg_stat_clear_snapshot()");
    const pending = await pg.setup.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
      AND wait_event_type IS NOT NULL AND ($2::text IS NULL OR wait_event_type=$2) AND query LIKE $1`, [pattern, waitType]);
    if (pending.rowCount) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`대기 중인 쿼리를 찾지 못함: ${pattern}`);
}

async function secondDevice(who: typeof owner) {
  const sessionId = randomUUID(), oidcId = randomUUID();
  const token = `${who.userId}.${randomBytes(32).toString("base64url")}`, csrf = randomBytes(32).toString("base64url");
  const state = tokenHash(randomUUID()), cookie = tokenHash(randomUUID());
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_auth");
    await pg.setup.query("SELECT set_config('app.user_id',$1,true),set_config('app.seller_id',$2,true),set_config('app.consent_manifest_digest',$3,true),set_config('app.oidc_state_hash',$4,true),set_config('app.oidc_cookie_hash',$5,true)", [who.userId, who.sellerId, pg.manifestDigest, state, cookie]);
    const issued = (await pg.setup.query<{ now: string }>("SELECT clock_timestamp()::text now")).rows[0]!.now;
    await pg.setup.query("INSERT INTO oidc_login_transactions(id,provider_app_ref,state_hash,nonce_hash,login_cookie_hash,issued_at,expires_at,state) VALUES($1,'격리시험',$2,$3,$4,$5::timestamptz,$5::timestamptz+interval '10 minutes','pending')", [oidcId, state, tokenHash(randomUUID()), cookie, issued]);
    await pg.setup.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2", [who.userId, oidcId]);
    await pg.setup.query("INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,login_transaction_id) VALUES($1,$2,$3,'owner',$4,$5,$7::timestamptz,$7::timestamptz+interval '1 hour',$6)", [sessionId, who.userId, who.sellerId, tokenHash(token), tokenHash(csrf), oidcId, issued]);
    await pg.setup.query("UPDATE oidc_login_transactions SET state='completed',result_session_id=$1 WHERE id=$2", [sessionId, oidcId]);
    await pg.setup.query("COMMIT");
    return { ...who, token, csrf, sessionId };
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}

describe("홈 열기 잠금과 홈 읽기의 격리", () => {
  it("방문 기록과 세기의 앞뒤 확인은 저장용이고 홈 열기의 마지막 읽기는 읽기 전용이다", async () => {
    const who = await pg.owner("홈 열기 인증 경계");
    const checks: string[] = [], modes: string[] = [];
    // The fixture owns the pool. Log just the guard names sent by this request.
    const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool: pg.pool }), log(event) {
      if (event.level !== "query") return;
      const guard = /\b(so_assert_auth_access|so_assert_auth_read)\s*\(/.exec(event.query.sql)?.[1];
      if (guard) checks.push(guard);
    } });
    const sessions = new OwnerSessions(pg.manifestDigest, "http://seller.invalid");
    const authenticate = sessions.authenticate.bind(sessions);
    vi.spyOn(sessions, "authenticate").mockImplementation(async (tx, ...args) => {
      const principal = await authenticate(tx, ...args);
      const state = await sql<{ transaction_read_only: string }>`show transaction_read_only`.execute(tx);
      modes.push(state.rows[0]!.transaction_read_only);
      return principal;
    });
    const api = new OwnerApi(db, sessions);
    const response = await routeWebApi(new Request(`${base}/v1/home/open`, { method: "POST", headers: headers(who) }), () => api);
    expect(response.status).toBe(200);
    expect(checks).toEqual([...Array<string>(4).fill("so_assert_auth_access"), "so_assert_auth_read"]);
    expect(modes).toEqual(["off", "off", "off", "off", "on"]);
  });

  it("홈 열기 마지막 안내 조회가 앞선 방문 기록과 같은 10초 한도를 쓴다", async () => {
    const who = await pg.owner("마지막 안내 조회 한도"), sessions = new OwnerSessions(pg.manifestDigest, "http://seller.invalid");
    const authenticate = sessions.authenticate.bind(sessions);
    let attempts = 0, sqlState: unknown;
    vi.spyOn(sessions, "authenticate").mockImplementation(async (tx, ...args) => {
      attempts++;
      if (attempts === 1) await sql`select pg_sleep(4)`.execute(tx);
      // Recording and counting each authenticate before and after their effect.
      if (attempts === 5) {
        try { await sql`select pg_sleep(7)`.execute(tx); }
        catch (error) {
          sqlState = error && typeof error === "object" && "code" in error ? error.code : undefined;
          throw error;
        }
      }
      return authenticate(tx, ...args);
    });
    const api = new OwnerApi(pg.db, sessions);
    const started = performance.now();
    const response = await routeWebApi(new Request(`${base}/v1/home/open`, { method: "POST", headers: headers(who) }), () => api);
    expect(performance.now() - started).toBeLessThan(11_000);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
    // PostgreSQL may reach the local statement limit or the transaction limit first.
    await expect.poll(() => sqlState).toMatch(/^(25P04|57014)$/);
    expect((await pg.setup.query("SELECT 1 FROM seller_home_visits WHERE seller_id=$1", [who.sellerId])).rowCount).toBe(1);
    expect((await get("/home/away-notice", who)).status).toBe(200);
  }, 20_000);

  it("열기 기록이 잠겨도 홈 요약은 먼저 응답한다", async () => {
    await pg.setup.query("BEGIN");
    await pg.setup.query("LOCK TABLE seller_home_visits IN ACCESS EXCLUSIVE MODE");
    const opening = post("/home/open");
    try {
      await waitForQuery("%INSERT INTO seller_home_visits AS v%", "Lock");
      expect((await get("/home/summary")).status).toBe(200);
      await waitForQuery("%INSERT INTO seller_home_visits AS v%", "Lock");
    } finally {
      await pg.setup.query("ROLLBACK");
      await opening;
    }
    expect((await opening).status).toBe(200);
  });

  it("반복 GET과 CSRF 거절은 열기 기록을 만들지 않는다", async () => {
    const fresh = await pg.owner("기록되지 않는 조회 판매자");
    expect((await get("/home/summary", fresh)).status).toBe(200);
    expect((await get("/home/away-notice", fresh)).status).toBe(200);
    expect((await get("/home/away-notice", fresh)).status).toBe(200);
    const denied = await fetch(`${base}/v1/home/open`, { method: "POST", headers: { ...headers(fresh), "x-csrf-token": "wrong" } });
    expect(denied.status).toBe(403);
    const badCsrf = await fetch(`${base}/v1/home/away-notice/confirm`, { method: "POST", headers: { ...headers(fresh), "x-csrf-token": "wrong", "content-type": "application/json" }, body: JSON.stringify({ noticeDay: "잘못된 날짜" }) });
    expect(badCsrf.status).toBe(403);
    expect((await post("/home/away-notice/confirm", fresh, { noticeDay: "2026-02-30" })).status).toBe(400);
    expect((await post("/home/away-notice/confirm", fresh, { noticeDay: "0000-01-01" })).status).toBe(400);
    expect((await pg.setup.query("SELECT 1 FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rowCount).toBe(0);
    expect((await fetch(`${base}/v1/home/open`, { method: "POST" })).status).toBe(401);
  });

  it("세기 중에는 홈 요약이 응답하고 실패해도 열기 기록과 처음 기간이 남는다", async () => {
    const fresh = await pg.owner("세기 지연과 실패 판매자");
    await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at) VALUES($1,clock_timestamp()-interval '100 days')", [fresh.sellerId]);
    await pg.setup.query(`CREATE FUNCTION public.test_away_count() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.sent_day_counts IS DISTINCT FROM OLD.sent_day_counts THEN PERFORM pg_advisory_xact_lock(390,2); END IF; RETURN NEW; END $$;
      CREATE TRIGGER test_away_count BEFORE UPDATE ON seller_home_visits FOR EACH ROW EXECUTE FUNCTION public.test_away_count()`);
    await pg.setup.query("BEGIN; SELECT pg_advisory_xact_lock(390,2)");
    const opening = post("/home/open", fresh);
    try {
      await waitForQuery("%WITH p AS MATERIALIZED%", "Lock");
      expect((await get("/home/summary", fresh)).status).toBe(200);
      await waitForQuery("%WITH p AS MATERIALIZED%", "Lock");
    } finally {
      await pg.setup.query("ROLLBACK");
      await opening;
      await pg.setup.query("DROP TRIGGER test_away_count ON seller_home_visits; DROP FUNCTION public.test_away_count()");
    }
    expect((await opening).status).toBe(200);

    await pg.setup.query("UPDATE seller_home_visits SET last_opened_at=clock_timestamp()-interval '100 days',period_start_at=NULL,period_end_at=NULL,sent_day_counts=NULL,shipped_day_counts=NULL,confirmed_at=NULL WHERE seller_id=$1", [fresh.sellerId]);
    await pg.setup.query(`CREATE FUNCTION public.test_away_count() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.sent_day_counts IS DISTINCT FROM OLD.sent_day_counts THEN RAISE EXCEPTION '합성 집계 실패'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER test_away_count BEFORE UPDATE ON seller_home_visits FOR EACH ROW EXECUTE FUNCTION public.test_away_count()`);
    let original: { period_start_at: Date; period_end_at: Date } | undefined;
    try {
      const response = await post("/home/open", fresh);
      expect(response.status).toBe(200); expect(await response.json()).toEqual({ state: "unavailable" });
      const row = (await pg.setup.query("SELECT period_start_at,period_end_at,last_opened_at,sent_day_counts,shipped_day_counts FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rows[0];
      expect(row.period_start_at).toBeTruthy(); expect(row.period_end_at).toEqual(row.last_opened_at);
      expect(row.sent_day_counts).toBeNull(); expect(row.shipped_day_counts).toBeNull();
      original = { period_start_at: row.period_start_at, period_end_at: row.period_end_at };
      expect(await (await get("/home/away-notice", fresh)).json()).toEqual({ state: "unavailable" });
    } finally { await pg.setup.query("DROP TRIGGER test_away_count ON seller_home_visits; DROP FUNCTION public.test_away_count()"); }
    expect(await (await post("/home/open", fresh)).json()).toEqual({ state: "none" });
    const retried = (await pg.setup.query("SELECT period_start_at,period_end_at FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rows[0];
    expect(retried).toEqual(original);
  });

  it("열기 기록 자체가 실패해도 일반 홈 조회는 응답한다", async () => {
    const fresh = await pg.owner("열기 실패 판매자");
    await pg.setup.query(`CREATE FUNCTION public.test_away_open_fail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION '합성 열기 실패'; END $$;
      CREATE TRIGGER test_away_open_fail BEFORE INSERT ON seller_home_visits FOR EACH ROW EXECUTE FUNCTION public.test_away_open_fail()`);
    try {
      expect((await post("/home/open", fresh)).status).toBe(503);
      expect((await get("/home/summary", fresh)).status).toBe(200);
      expect((await pg.setup.query("SELECT 1 FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rowCount).toBe(0);
    } finally { await pg.setup.query("DROP TRIGGER test_away_open_fail ON seller_home_visits; DROP FUNCTION public.test_away_open_fail()"); }
  });

  it("쓰기 커밋 전 세션 회수가 확정되면 열기 기록을 되돌린다", async () => {
    const fresh = await pg.owner("철회 경합 판매자");
    await pg.setup.query("BEGIN");
    await pg.setup.query("LOCK TABLE seller_home_visits IN ACCESS EXCLUSIVE MODE");
    const opening = post("/home/open", fresh);
    try {
      await waitForQuery("%INSERT INTO seller_home_visits AS v%");
      const start = Date.now();
      await pg.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [fresh.sessionId]);
      await pg.setup.query("COMMIT");
      const response = await opening;
      console.log(`세션 회수 뒤 열기 응답 ${response.status}, ${Date.now() - start}ms`);
      expect(response.status).toBe(401);
      expect((await pg.setup.query("SELECT 1 FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rowCount).toBe(0);
    } finally { await pg.setup.query("ROLLBACK"); }
  });

  it("확인 쓰기가 잠긴 동안 세션을 회수하면 확인은 저장하지 않는다", async () => {
    const fresh = await pg.owner("확인 철회 경합 판매자");
    const row = (await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at,period_start_at,period_end_at,sent_day_counts,shipped_day_counts) VALUES($1,now(),now()-interval '4 days',now(),ARRAY[0,0,0,0,0,0,0,1],ARRAY[0,0,0,0,0,0,0,0]) RETURNING to_char(period_end_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS notice_day", [fresh.sellerId])).rows[0];
    await pg.setup.query("BEGIN"); await pg.setup.query("LOCK TABLE seller_home_visits IN ACCESS EXCLUSIVE MODE");
    const confirming = post("/home/away-notice/confirm", fresh, { noticeDay: row.notice_day });
    try {
      await waitForQuery("%UPDATE seller_home_visits v SET confirmed_at%");
      await pg.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [fresh.sessionId]);
      await pg.setup.query("COMMIT");
      expect((await confirming).status).toBe(401);
      expect((await pg.setup.query("SELECT confirmed_at FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rows[0].confirmed_at).toBeNull();
    } finally { await pg.setup.query("ROLLBACK"); }
  });

  it("앞 기간을 포함한 합계, 재열기, 기기 간 중복 확인과 옛 확인을 보존한다", async () => {
    const fresh = await pg.owner("기간 집계 판매자"), phone = await secondDevice(fresh);
    const saved = (await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at,period_start_at,period_end_at,sent_day_counts,shipped_day_counts) VALUES($1,now(),now()-interval '100 days',now(),ARRAY[5,0,0,0,0,0,0,2],ARRAY[4,0,0,0,0,0,0,0]) RETURNING to_char(period_end_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS notice_day", [fresh.sellerId])).rows[0];
    const first = await (await get("/home/away-notice", fresh)).json() as { state: string; noticeDay: string; sent: number; shipped: number; days: { day: string | null; sent: number; shipped: number }[] };
    expect(first.state).toBe("visible"); expect([first.sent, first.shipped]).toEqual([7, 4]);
    expect(first.noticeDay).toBe(saved.notice_day);
    expect(first.days.map(d => [d.day, d.sent, d.shipped])).toEqual([[null, 5, 4], [saved.notice_day, 2, 0]]);
    expect(first.days.reduce((n, d) => n + d.sent, 0)).toBe(first.sent);
    expect(first.days.reduce((n, d) => n + d.shipped, 0)).toBe(first.shipped);
    expect(await (await post("/home/open", phone)).json()).toEqual(first);
    const old = new Date(Date.parse(`${first.noticeDay}T00:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    expect((await post("/home/away-notice/confirm", phone, { noticeDay: old })).status).toBe(200);
    expect(await (await get("/home/away-notice", fresh)).json()).toEqual(first);
    const both = await Promise.all([post("/home/away-notice/confirm", fresh, { noticeDay: first.noticeDay }), post("/home/away-notice/confirm", phone, { noticeDay: first.noticeDay })]);
    expect(both.map(r => r.status)).toEqual([200, 200]);
    const confirmed = (await pg.setup.query("SELECT confirmed_at FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rows[0].confirmed_at;
    expect((await post("/home/away-notice/confirm", phone, { noticeDay: first.noticeDay })).status).toBe(200);
    expect((await pg.setup.query("SELECT confirmed_at FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rows[0].confirmed_at).toEqual(confirmed);
    expect(await (await get("/home/away-notice", fresh)).json()).toEqual({ state: "none" });
    expect(await (await get("/home/away-notice", phone)).json()).toEqual({ state: "none" });
    const stranger = await pg.owner("다른 판매자");
    expect(await (await get("/home/away-notice", stranger)).json()).toEqual({ state: "none" });
  });

  it("두 세션의 동시 열기가 하나의 기간만 만든다", async () => {
    const fresh = await pg.owner("동시 기기 판매자"), phone = await secondDevice(fresh);
    const initial = (await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at) VALUES($1,now()-interval '4 days') RETURNING last_opened_at", [fresh.sellerId])).rows[0].last_opened_at;
    const responses = await Promise.all([post("/home/open", fresh), post("/home/open", phone)]);
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    const row = (await pg.setup.query("SELECT last_opened_at,period_start_at,period_end_at FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rows[0];
    expect(row.period_start_at).toEqual(initial);
    expect(row.period_end_at.getTime()).toBeLessThanOrEqual(row.last_opened_at.getTime());
  });

  it("느린 홈 GET 여러 개와 같은 기기·다른 기기의 열기와 확인이 모두 완료된다", async () => {
    for (const action of ["open", "confirm"] as const) for (const otherDevice of [false, true]) {
      const fresh = await pg.owner(`느린 조회 ${action} ${otherDevice}`), phone = await secondDevice(fresh);
      const row = (await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at,period_start_at,period_end_at,sent_day_counts,shipped_day_counts) VALUES($1,now(),now()-interval '4 days',now(),ARRAY[0,0,0,0,0,0,0,1],ARRAY[0,0,0,0,0,0,0,0]) RETURNING to_char(period_end_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS notice_day", [fresh.sellerId])).rows[0];
      await pg.setup.query(`CREATE FUNCTION public.test_slow_visit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.seller_id='${fresh.sellerId}' AND (NEW.last_opened_at IS DISTINCT FROM OLD.last_opened_at OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at) THEN PERFORM pg_sleep(0.4); END IF;
        RETURN NEW; END $$; CREATE TRIGGER test_slow_visit BEFORE UPDATE ON seller_home_visits FOR EACH ROW EXECUTE FUNCTION public.test_slow_visit()`);
      slowSellers.add(fresh.sellerId);
      try {
        const operation = action === "open" ? post("/home/open", fresh) : post("/home/away-notice/confirm", fresh, { noticeDay: row.notice_day });
        await waitForQuery(action === "open" ? "%INSERT INTO seller_home_visits AS v%" : "%UPDATE seller_home_visits v SET confirmed_at%");
        const started = Date.now();
        const reads = [get("/home/summary", otherDevice ? phone : fresh), get("/home/summary", otherDevice ? phone : fresh)];
        const responses = await Promise.all([...reads, operation]);
        console.log(`느린 GET 2건 ${action}/${otherDevice ? "다른 기기" : "같은 기기"}: ${Date.now() - started}ms`);
        expect(responses.map(response => response.status)).toEqual([200, 200, 200]);
        const actual = (await pg.setup.query("SELECT confirmed_at,last_opened_at FROM seller_home_visits WHERE seller_id=$1", [fresh.sellerId])).rows[0];
        if (action === "confirm") expect(actual.confirmed_at).not.toBeNull();
        else expect(Date.now() - actual.last_opened_at.getTime()).toBeLessThan(60_000);
      } finally {
        slowSellers.delete(fresh.sellerId);
        await pg.setup.query("DROP TRIGGER test_slow_visit ON seller_home_visits; DROP FUNCTION public.test_slow_visit()");
      }
    }
  });

  it("서로 다른 판매자는 세 명까지 동시 집계하고 중복과 상한은 나중에 다시 센다", async () => {
    const people: (typeof owner)[] = [];
    for (const name of ["제한 A", "제한 B", "제한 C", "제한 D"]) people.push(await pg.owner(name));
    for (const person of people) await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at) VALUES($1,now()-interval '4 days')", [person.sellerId]);
    const phone = await secondDevice(people[0]!);
    await pg.setup.query("BEGIN; LOCK TABLE state_events IN ACCESS EXCLUSIVE MODE");
    const active = people.slice(0, 3).map(person => post("/home/open", person));
    try {
      const until = Date.now() + 5_000;
      let waiting = 0;
      while (Date.now() < until) {
        await pg.setup.query("SELECT pg_stat_clear_snapshot()");
        waiting = Number((await pg.setup.query("SELECT count(*) n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%WITH p AS MATERIALIZED%'")).rows[0].n);
        if (waiting === 3) break;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(3);
      const duplicate = await post("/home/open", phone);
      const full = await fetch(`${base}/v1/home/open`, { method: "POST", headers: { ...headers(people[3]!), "x-test-instance": "second" } });
      expect(await duplicate.json()).toEqual({ state: "unavailable" });
      expect(await full.json()).toEqual({ state: "unavailable" });
      await pg.setup.query("COMMIT");
      expect((await Promise.all(active)).map(response => response.status)).toEqual([200, 200, 200]);
      expect(await (await post("/home/open", people[3]!)).json()).toEqual({ state: "none" });
      expect(await (await get("/home/away-notice", phone)).json()).toEqual({ state: "none" });
    } finally { await pg.setup.query("ROLLBACK"); }
  });

  it("R313·R318 최초 발송과 확인 행위자를 실제 사건에서 세고 오래된 날도 합계에 넣는다", async () => {
    const fresh = await pg.owner("행위자 집계 판매자"), data = await seedReadProvider(pg, fresh);
    const { supplier } = await seedTodayDispatch(pg, fresh, data);
    const app = new pgDriver.Client({ connectionString: pg.appUrl }); await app.connect();
    try {
      const bench = await awayBench(pg.setup, app);
      const who = { seller: fresh.sellerId, user: fresh.userId, product: data.productIds[0], option: data.optionIds[0], supplier,
        secondSupplier: supplier, source: data.sourceId } as unknown as Seller;
      who.toss = await bench.tossSource(who);
      const clock = (await pg.setup.query<{ now: Date }>("SELECT clock_timestamp() now")).rows[0]!.now;
      const at = (days: number, minute = 0) => new Date(clock.getTime() - days * 86_400_000 + minute * 60_000);
      const tx = <T>(run: () => Promise<T>) => committed(app, who, run);
      const automatic = await tx(() => bench.order(app, who, at(60)));
      await tx(() => bench.send(app, who, [automatic], at(40)));
      await tx(() => bench.ship(app, who, automatic, at(39)));
      const manual = await tx(() => bench.order(app, who, at(60)));
      await tx(() => bench.send(app, who, [manual], at(4), ["TRN-PO-01!", "TRN-PO-03", "TRN-PO-06"]));
      const retried = await tx(() => bench.order(app, who, at(60)));
      await tx(() => bench.send(app, who, [retried], at(4), ["TRN-PO-01!", "TRN-PO-03", "TRN-PO-07"]));
      await tx(() => bench.release(app, retried, at(3)));
      await tx(() => bench.send(app, who, [retried], at(2)));
      const checkedByOwner = await tx(() => bench.order(app, who, at(60)));
      await tx(() => bench.send(app, who, [checkedByOwner], at(3)));
      await tx(() => bench.ship(app, who, checkedByOwner, at(2), ["송장:trade_link", "TRN-ORD-10", "TRN-ORD-20", "TRN-ORD-24!"]));
      const unsent = await tx(() => bench.order(app, who, at(60)));
      await tx(() => bench.send(app, who, [unsent], at(2), ["TRN-PO-01", "TRN-PO-03", "TRN-PO-07"]));
      await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at) VALUES($1,clock_timestamp()-interval '100 days')", [fresh.sellerId]);
      const started = Date.now();
      const response = await post("/home/open", fresh);
      const value = await response.json() as { state: string; sent: number; shipped: number; days: { day: string | null; sent: number; shipped: number }[] };
      console.log(`100일 기간 HTTP 집계 ${Date.now() - started}ms`);
      expect(response.status).toBe(200); expect(value.state).toBe("visible");
      expect([value.sent, value.shipped]).toEqual([3, 1]);
      expect(value.days[0]).toEqual({ day: null, sent: 1, shipped: 1 });
      expect(value.days.reduce((n, d) => n + d.sent, 0)).toBe(value.sent);
      expect(value.days.reduce((n, d) => n + d.shipped, 0)).toBe(value.shipped);
      expect(await (await post("/home/open", fresh)).json()).toEqual(value);
    } finally { await app.end(); }
  });

  it("한 판매자의 집계가 느려도 다른 판매자의 첫 열기는 실제 사건을 세어 안내한다", async () => {
    const a = await pg.owner("느린 집계 A"), b = await pg.owner("독립 집계 B");
    const data = await seedReadProvider(pg, b), { supplier } = await seedTodayDispatch(pg, b, data);
    const app = new pgDriver.Client({ connectionString: pg.appUrl }); await app.connect();
    try {
      const bench = await awayBench(pg.setup, app);
      const who = { seller: b.sellerId, user: b.userId, product: data.productIds[0], option: data.optionIds[0], supplier, secondSupplier: supplier, source: data.sourceId } as unknown as Seller;
      who.toss = await bench.tossSource(who);
      const time = (await pg.setup.query<{ now: Date }>("SELECT clock_timestamp() now")).rows[0]!.now;
      const before = new Date(time.getTime() - 2 * 86_400_000);
      const order = await committed(app, who, () => bench.order(app, who, before));
      await committed(app, who, () => bench.send(app, who, [order], before));
      for (const person of [a, b]) await pg.setup.query("INSERT INTO seller_home_visits(seller_id,last_opened_at) VALUES($1,now()-interval '4 days')", [person.sellerId]);
      await pg.setup.query(`CREATE FUNCTION public.test_slow_count() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.seller_id='${a.sellerId}' AND NEW.sent_day_counts IS DISTINCT FROM OLD.sent_day_counts THEN PERFORM pg_sleep(2); END IF;
        RETURN NEW; END $$; CREATE TRIGGER test_slow_count BEFORE UPDATE ON seller_home_visits FOR EACH ROW EXECUTE FUNCTION public.test_slow_count()`);
      try {
        const first = post("/home/open", a);
        await waitForQuery("%WITH p AS MATERIALIZED%");
        const start = Date.now(), response = await post("/home/open", b);
        const value = await response.json() as { state: string; sent: number };
        console.log(`A 집계 중 B 첫 열기 ${Date.now() - start}ms`);
        expect(response.status).toBe(200); expect(value.state).toBe("visible"); expect(value.sent).toBe(1);
        expect((await first).status).toBe(200);
      } finally { await pg.setup.query("DROP TRIGGER test_slow_count ON seller_home_visits; DROP FUNCTION public.test_slow_count()"); }
    } finally { await app.end(); }
  });
});
