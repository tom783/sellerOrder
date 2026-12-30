import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type pg from "pg";
import * as f from "./auth-user-lock-fixture.ts";

// T277-381 읽기용 확인(so_assert_auth_read)과 빼앗는 일을 겹치는 시험의 자료(DB.md §38). 격리 PG17 전용.
export type One = Awaited<ReturnType<typeof f.person>>;
export type Iso = "RC" | "RR";
export const STRONG = "SELECT so_assert_auth_access($1,'owner')", READ = "SELECT so_assert_auth_read($1)", SNAPSHOT = "SELECT so_assert_auth_read($1,true)";
export const begin = (c: pg.Client, iso: Iso = "RC") => c.query(`BEGIN ISOLATION LEVEL ${iso === "RR" ? "REPEATABLE READ" : "READ COMMITTED"}`);
/** 서버처럼 역할과 문맥을 두고 확인한다. */
export async function check(c: pg.Client, p: One, sql: string) { await f.context(c, p.u, p.session.policy); return (await c.query(sql, [p.session.session])).rows[0]; }
/** 확인한 뒤 앱 역할로 본문을 읽는다. */
export async function body(c: pg.Client, p: One) { await c.query("SET LOCAL ROLE sellerorder_app"); await c.query("SELECT set_config('app.seller_id',$1,true)", [p.u.seller]); assert.equal((await c.query("SELECT id FROM sellers")).rowCount, 1); }
/** 스냅숏을 만드는 읽기처럼 확인한 뒤 앱 역할로 실제 스냅숏(판매 상품 연결)을 넣는다. root가 외래 키로 sellers를 잡는 것까지 서버와 같다. */
export async function issue(c: pg.Client, p: One) {
  await body(c, p); const s = { seller_id: p.u.seller }, root = await f.insert(c, "read_snapshots", { ...s, actor_user_id: p.u.user, kind: "connection_rows", visibility_digest: randomBytes(32), request_fingerprint_salt: randomBytes(32) });
  await f.insert(c, "read_snapshot_coverage", { ...s, snapshot_id: root, dataset: "connection_rows", state: "complete", observed_as_of: new Date(), stale: false }); await f.insert(c, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "listing_connection_rows" });
}
/** 확인의 종류에 맞는 본문. 스냅숏 읽기면 실제로 넣는다. */
export const work = (c: pg.Client, p: One, sql: string) => sql === SNAPSHOT ? issue(c, p) : body(c, p);
export const revision = async (c: pg.Client, p: One) => (await c.query("SELECT revision FROM auth_access_gates WHERE user_id=$1", [p.u.user])).rows[0]?.revision as string | undefined;
export const source = async (c: pg.Client, name: string) => (await c.query("SELECT pg_get_functiondef($1::regprocedure) d", [name])).rows[0].d as string;
export const NAMES = { read: "so_assert_auth_read(uuid,boolean)", revoke: "so_auth_revoke_guard()", strong: "so_assert_auth_access(uuid,text)", connection: "so_auth_current_connection(uuid)", key: "so_auth_access_key(uuid)", fence: "so_lock_consent_fence(text)" } as const;
/** 글이 한 번만 있는지 보고 바꾼다. 원본을 돌려준다. */
export async function mutate(c: pg.Client, name: string, from: string, to: string) { const was = await source(c, name); assert.equal(was.split(from).length, 2, `${name}: 바꿀 글이 하나가 아님: ${from}`); await c.query(was.replace(from, to)); return was; }

export type Kind = { by: "auth" | "owner"; run: (c: pg.Client, p: One) => Promise<unknown> };
/** 권한을 빼앗는 일. DB 함수가 있는 것은 그것으로, 서버와 함수가 없는 것은 owner 역할로 행을 고친다. */
export function revokes(policy: f.Context["policy"]): Record<string, Kind> {
  const own = (sql: string, args: (p: One) => unknown[]): Kind => ({ by: "owner", run: async (c, p) => { await f.context(c, p.u, policy, "sellerorder_owner"); await c.query("SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE", [p.u.user]); assert((await c.query(sql, args(p))).rowCount); } });
  const user = (p: One) => [p.u.user], session = (p: One) => [p.session.session];
  return {
    로그아웃: { by: "auth", run: async (c, p) => { await f.sign(c, p.session); await c.query("SELECT so_logout_owner_session($1)", session(p)); } },
    "모든 기기 로그아웃": own("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL", user),
    "세션 회전": { by: "owner", run: async (c, p) => { const n = await f.login(c, p.u, policy, "owner"); await f.context(c, p.u, policy, "sellerorder_owner"); await c.query("UPDATE seller_sessions SET replaced_at=clock_timestamp(),replaced_by_session_id=$1 WHERE id=$2", [n.session, p.session.session]); } },
    "필수 동의 철회": own("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) VALUES($1,50,'terms',$2,'withdraw',clock_timestamp())", p => [p.u.user, policy.terms]),
    "개인정보 동의 철회": own("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) VALUES($1,50,'privacy_processing',$2,'withdraw',clock_timestamp())", p => [p.u.user, policy.privacy]),
    "계정 종료": { by: "auth", run: (c, p) => f.closeAccount(c, p.session) },
    "계정 정지": own("UPDATE users SET disabled_at=clock_timestamp() WHERE id=$1", user),
    "카카오 연결 끊김": own("UPDATE kakao_connections SET state='unlinked',unlink_confirmed_at=clock_timestamp() WHERE id=$1", p => [p.u.connection]),
    "연결 해제 통지": own("INSERT INTO kakao_unlink_inbox(user_id,provider_app_ref,observed_connection_id,observed_generation,referrer_type,first_received_at,last_received_at,assignment_state) VALUES($1,'G11-합성',$2,1,'UNLINK_FROM_APPS',clock_timestamp(),clock_timestamp(),'ambiguous')", p => [p.u.user, p.u.connection]),
    "새 필수판 활성": { by: "owner", run: c => f.activate(c, "합성-판-2") },
    // 아래 셋은 세션을 가리키는 외래 키와 불변 검사가 보통은 먼저 막는다. loosen()으로 뺀 DB에서만 된다.
    "세션 행 삭제": own("DELETE FROM seller_sessions WHERE id=$1", session),
    "세션 id 변경": own("UPDATE seller_sessions SET id=gen_random_uuid() WHERE id=$1", session),
    "동의 기록 삭제": { by: "owner", run: async (c, p) => { await scope(c, p); await c.query("DELETE FROM user_consent_events WHERE user_id=$1 AND consent_kind='terms'", user(p)); } },
  };
}
/** 파기 범위 표를 손으로 만들어 동의 기록의 불변 검사를 지난다. 지금 파기 함수는 이 표를 넣지 않는다. */
async function scope(c: pg.Client, p: One) { await f.context(c, p.u, p.session.policy, "sellerorder_owner"); await c.query("SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE", [p.u.user]); await c.query("CREATE TEMP TABLE so_retention_delete_scope(table_name text,id uuid) ON COMMIT DROP"); await c.query("INSERT INTO so_retention_delete_scope SELECT 'user_consent_events',id FROM user_consent_events WHERE user_id=$1", [p.u.user]); }
/** 세션을 가리키는 외래 키를 모두 뺀다. */
export async function loosen(db: pg.Client) { const keys = (await db.query("SELECT conname,conrelid::regclass::text t FROM pg_constraint WHERE contype='f' AND confrelid='seller_sessions'::regclass")).rows; assert(keys.length); for (const k of keys) await db.query(`ALTER TABLE ${k.t} DROP CONSTRAINT "${k.conname}"`); }
export { f };
