import assert from "node:assert/strict";
import type pg from "pg";
import { bench } from "./cancel-close-fixture.ts";
import { activate, closeAccount, context, flush, id, insert, login, subject, type Context, type Policy, type Subject } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-317 인증 잠금(so_auth_lock_user)과 users를 가리키는 외래 키가 엇갈리는 시험의 자료(DB.md §35). 격리 PG17 전용.
export type Run = (c: pg.Client) => Promise<unknown>;
export type Lock = "NO KEY UPDATE" | "UPDATE" | "SHARE" | "KEY SHARE" | "없음";
const NOW = "WHERE id=p_user FOR NO KEY UPDATE;", BEFORE = "WHERE id=p_user FOR UPDATE;";

const SIGNUP_NOW = "WHERE id=NEW.id FOR NO KEY UPDATE;", SIGNUP_BEFORE = "WHERE id=NEW.id FOR UPDATE;";
/** 이 판이 바꾼 두 함수의 앞 판 본문을 새 잠금으로 옮긴다. 앞 판부터 올리며 함수를 견주는 시험이 나머지 본문까지 계속 보게 한다. */
export const lowered = <T extends { proname?: string; prosrc?: string }>(f: T): T => f.proname === "so_auth_lock_user" ? { ...f, prosrc: f.prosrc!.replace(BEFORE, NOW) } : f.proname === "so_signup_guard" ? { ...f, prosrc: f.prosrc!.replace(SIGNUP_BEFORE, SIGNUP_NOW) } : f;

/** 지금 판의 함수에서 users를 잠그는 말만 바꾼다. 말이 본문에 한 번 있고 실제로 바뀌었는지 먼저 본다. */
export async function lockWith(db: pg.Client, original: string, lock: Lock) {
  assert.equal(original.split(NOW).length, 2, "so_auth_lock_user의 잠금 문장은 하나");
  const body = original.replace(NOW, lock === "없음" ? "WHERE id=p_user;" : `WHERE id=p_user FOR ${lock};`);
  assert.equal(body === original, lock === "NO KEY UPDATE"); if (lock === "UPDATE") assert.equal(body.split(BEFORE).length, 2);
  await db.query(body); assert.equal(await definition(db), body);
}
export const definition = async (db: pg.Client, name = "so_auth_lock_user(uuid)") => (await db.query("SELECT pg_get_functiondef($1::regprocedure) d", [name])).rows[0].d as string;
/** 가입 검사가 users를 다시 잠그는 말만 바꾼다. */
export async function signupWith(db: pg.Client, original: string, lock: "NO KEY UPDATE" | "UPDATE" | "없음") {
  assert.equal(original.split(SIGNUP_NOW).length, 2, "so_signup_guard의 잠금 문장은 하나");
  const body = original.replace(SIGNUP_NOW, lock === "없음" ? "WHERE id=NEW.id;" : `WHERE id=NEW.id FOR ${lock};`); assert.equal(body === original, lock === "NO KEY UPDATE");
  await db.query(body); assert.equal(await definition(db, "so_signup_guard()"), body);
}
export const pid = async (c: pg.Client) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number;
/** 결과 한 줄: 저장됨, 또는 SQLSTATE와 거부한 말. */
export const told = (r: { error: Error & { code?: string } | undefined }) => r.error ? `${r.error.code} ${r.error.message.split("\n")[0]}` : "저장됨";

/** 주문·공급처가 있는 판매자와 그 대표의 로그인 세션. */
export async function shop(db: pg.Client, app: pg.Client) {
  await db.query("BEGIN"); const a = await fixture(db), policy = await policyOf(db);
  const session = await login(db, a, policy, "owner"); await flush(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); return { a, b, policy, session };
}
export const policyOf = async (db: pg.Client): Promise<Policy> => (await db.query("SELECT s.id,s.manifest_digest manifest,s.terms_version terms,s.privacy_version privacy,s.news_version news,s.deployment_revision revision FROM auth_consent_head h JOIN auth_consent_snapshots s ON s.id=h.current_snapshot_id")).rows[0];
/** 가입을 마친 새 대표와 로그인 세션. 주문은 없다. */
export async function person(db: pg.Client, policy: Policy) {
  await db.query("BEGIN"); const u = await subject(db, policy), session = await login(db, u, policy, "owner"); await flush(db); await db.query("COMMIT"); return { u, session };
}
/** 대표의 요청처럼 인증한다: 사용자 → 연결 → 세션 → 동의 판. */
export async function sign(c: pg.Client, s: Context, purpose = "owner") { await context(c, s, s.policy); await c.query("SELECT so_assert_auth_access($1,$2)", [s.session, purpose]); }
/** 서버의 작업이나 공급처의 저장처럼 대표 인증 없이 판매자 문맥만 둔다. */
export async function seller(c: pg.Client, who: { seller: string | null }) { await c.query("SET LOCAL ROLE sellerorder_app"); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id','',true)", [who.seller]); }
export const roots = (c: pg.Client, item: string) => c.query("SELECT so_lock_mutation_roots(ARRAY['order_items'],ARRAY[$1::uuid])", [item]);

/** 한 줄로 부를 수 있게 transaction을 끝까지 돌리고 결과만 남긴다. */
export async function commit(c: pg.Client) { const r = await outcome(c.query("COMMIT")); if (r.error) await c.query("ROLLBACK"); return told(r); }
/** second가 first를 기다리면 true, 기다리지 않고 끝나면 false. */
export async function waits(db: pg.Client, run: Promise<unknown>, waiter: number, blocker: number) {
  let done = false; void run.then(() => { done = true; }, () => { done = true; });
  for (let n = 0; n < 500; n++) {
    if (done) return false;
    if ((await db.query("SELECT $1=ANY(pg_blocking_pids($2)) w", [blocker, waiter])).rows[0].w) { await blocked(db, waiter, blocker); return true; }
    await db.query("SELECT pg_sleep(0.01)");
  }
  throw new Error("끝나지도 기다리지도 않음");
}
export { activate, closeAccount, context, flush, id, insert, login, outcome, subject, type Context, type Subject };
