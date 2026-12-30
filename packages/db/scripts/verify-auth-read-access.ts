import assert from "node:assert/strict";
import type pg from "pg";
import { environment, outcome } from "./g11-test-env.ts";
import { begin, body, check, f, mutate, NAMES, READ, revision, revokes, SNAPSHOT, source, STRONG, type One } from "./auth-read-access-fixture.ts";

// T277-381 저장용 확인(so_assert_auth_access)과 읽기용 확인(so_assert_auth_read)의 조건이 같은지, 읽기 확인 뒤의 저장, 권한, advisory 키(DB.md §38). 격리 PG17 전용.
const e = await environment("authreadaccess"), out = (text: string) => process.stdout.write(`통과 ${text}\n`);
try {
  await e.migrate(); const db = await e.client(), mon = await e.client(), R = await e.client("sellerorder_auth"), W = await e.client("sellerorder_auth"), O = await e.client(), X = await e.client();
  for (const c of [R, W, O, X]) await c.query("SET lock_timeout='15s'"); const [rp, wp, op] = await Promise.all([R, W, O].map(f.pid)) as [number, number, number];
  await db.query("BEGIN"); const policy = await f.activate(db, "합성-판-1"); await db.query("COMMIT"); const kinds = revokes(policy), fresh = () => f.person(db, policy);
  const told = async (run: Promise<unknown>) => f.told(await outcome(run));

  // 상태. trigger와 외래 키를 끈 채 행을 심어, 실제로는 함께 바뀌는 값도 하나씩만 어긋나게 한다. 확인마다 새 transaction에 같은 상태를 심고 되돌린다.
  type Tweak = (c: pg.Client, p: One) => Promise<unknown>; const put = (sql: string, args: (p: One) => unknown[]): Tweak => (c, p) => c.query(sql, args(p)).then(r => assert.equal(r.rowCount, 1, sql));
  const user = (p: One) => [p.u.user], session = (p: One) => [p.session.session], set = (name: string, value: string): Tweak => c => c.query("SELECT set_config($1,$2,true)", [name, value]);
  const consent = (sequence: number, kind: string, version: string, action: string) => put("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) VALUES($1,$2,$3,$4,$5,clock_timestamp())", p => [p.u.user, sequence, kind, version, action]);
  let life = 200, reached = false; db.on("notice", x => { if (x.message === "첫 검사를 지남") reached = true; });
  const STATES: Record<string, Tweak> = {
    정상: async () => undefined,
    정지: put("UPDATE users SET disabled_at=clock_timestamp() WHERE id=$1", user), 탈퇴: put("UPDATE users SET withdrawn_at=clock_timestamp() WHERE id=$1", user), "연결 끊긴 때가 있음": put("UPDATE users SET kakao_disconnected_at=clock_timestamp() WHERE id=$1", user), "첫 종료 요청을 가리킴": put("UPDATE users SET first_effective_closure_request_id=gen_random_uuid() WHERE id=$1", user),
    "현재 연결 없음": put("UPDATE users SET current_kakao_connection_id=NULL WHERE id=$1", user), "남의 연결을 가리킴": async (c, p) => { await c.query("UPDATE kakao_connections SET user_id=gen_random_uuid() WHERE id=$1", [p.u.connection]); }, "끊는 중인 연결": put("UPDATE kakao_connections SET state='unlink_pending' WHERE id=$1", p => [p.u.connection]), "끊긴 연결": put("UPDATE kakao_connections SET state='unlinked',unlink_confirmed_at=clock_timestamp() WHERE id=$1", p => [p.u.connection]),
    "종료 요청이 있음": put("INSERT INTO account_closure_requests SELECT (jsonb_populate_record(NULL::account_closure_requests,to_jsonb(q)||jsonb_build_object('id',gen_random_uuid(),'user_id',$1::uuid))).* FROM account_closure_requests q LIMIT 1", user),
    "불명 통지가 있음": put("INSERT INTO kakao_unlink_inbox(user_id,provider_app_ref,observed_generation,referrer_type,first_received_at,last_received_at,assignment_state) VALUES($1,'G11-합성',0,'UNLINK_FROM_APPS',clock_timestamp(),clock_timestamp(),'ambiguous')", user), "무시한 통지가 있음": put("INSERT INTO kakao_unlink_inbox(user_id,provider_app_ref,observed_generation,referrer_type,first_received_at,last_received_at,assignment_state) VALUES($1,'G11-합성',0,'UNLINK_FROM_APPS',clock_timestamp(),clock_timestamp(),'ignored')", user),
    "시험용 신원인데 스위치 없음": put("UPDATE users SET auth_subject='local-test:auth-1:'||id::text WHERE id=$1", user), "시험용 신원이고 스위치 있음": async (c, p) => { await c.query("UPDATE users SET auth_subject='local-test:auth-1:'||id::text WHERE id=$1", user(p)); await c.query("INSERT INTO auth_local_test_gate(database_name,database_oid) SELECT datname,oid FROM pg_database WHERE datname=current_database()"); },
    "없는 세션": put("UPDATE seller_sessions SET id=gen_random_uuid() WHERE id=$1", session), "남의 세션": put("UPDATE seller_sessions SET user_id=gen_random_uuid() WHERE id=$1", session), "로그아웃한 세션": put("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", session), "교체한 세션": put("UPDATE seller_sessions SET replaced_at=clock_timestamp(),replaced_by_session_id=gen_random_uuid() WHERE id=$1", session),
    "만료한 세션": put("UPDATE seller_sessions SET issued_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1", session), "다른 연결의 세션": put("UPDATE seller_sessions SET kakao_connection_id=gen_random_uuid() WHERE id=$1", session), "연결을 모르는 세션": put("UPDATE seller_sessions SET kakao_connection_id=NULL WHERE id=$1", session), "앞 세대의 세션": put("UPDATE seller_sessions SET connection_generation=connection_generation+1 WHERE id=$1", session), "세대를 모르는 세션": put("UPDATE seller_sessions SET connection_generation=NULL WHERE id=$1", session),
    "재동의 세션": put("UPDATE seller_sessions SET session_kind='reconsent' WHERE id=$1", session), "가입 세션": put("UPDATE seller_sessions SET session_kind='signup',seller_id=NULL WHERE id=$1", session),
    "약관 철회": consent(50, "terms", policy.terms, "withdraw"), "개인정보 철회": consent(50, "privacy_processing", policy.privacy, "withdraw"), "옛 약관에 동의": consent(50, "terms", "옛 판", "agree"), "선택 동의 철회": consent(50, "feature_news", policy.news, "withdraw"),
    "사용자 문맥 없음": set("app.user_id", ""), "다른 배포 판": set("app.consent_manifest_digest", "틀림"), "배포 판 없음": set("app.consent_manifest_digest", ""), "동의 판 없음": c => c.query("DELETE FROM auth_consent_head"),
    // 첫 만료 검사와 둘째 만료 검사 사이에 만료된다. 그 사이의 함수가 세션이 만료될 때까지 자고, 거기까지 갔음을 알린다.
    "확인하는 사이에 만료": async (c, p) => { await mutate(c, NAMES.fence, "\nBEGIN\n", "\nBEGIN\n RAISE NOTICE '첫 검사를 지남'; PERFORM pg_sleep(greatest(0,extract(epoch FROM current_setting('verify.expires')::timestamptz-clock_timestamp()))+0.01);\n"); await c.query("WITH s AS (UPDATE seller_sessions SET issued_at=clock_timestamp()-interval '1 hour',expires_at=clock_timestamp()+$2*interval '1 millisecond' WHERE id=$1 RETURNING expires_at) SELECT set_config('verify.expires',expires_at::text,true) FROM s", [p.session.session, life]); },
  };
  { const q = await fresh(); await R.query("BEGIN"); await f.closeAccount(R, q.session); await R.query("COMMIT"); } // 종료 요청의 본보기 행
  const p = await fresh(), normal = [STRONG, READ] as const;
  /** 상태를 심고 두 확인의 답을 받는다. 답은 오류 번호와 문구, 됐으면 돌려준 세션 행이다. */
  async function both(names: string[]) {
    // 느린 기계에서 첫 만료 검사에 닿기 전에 만료되면 보려던 상태가 아니다. 세션을 두 배로 길게 해 다시 본다.
    const early = (x: string) => names.includes("확인하는 사이에 만료") && !reached && x.endsWith("목적/현재 세션/TTL 무효");
    const r: string[] = []; for (const sql of normal) for (life = 200; ; life *= 2) { assert(life <= 6400, "첫 만료 검사를 지나지 못함"); reached = false; await db.query("BEGIN"); try { await f.context(db, p.u, policy, "sellerorder_owner"); await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); const planted = await outcome((async () => { for (const n of names) await STATES[n]!(db, p); })()); if (planted.error) throw new Error(`심지 못함: ${planted.error.message}`);
      await db.query("SET LOCAL session_replication_role=origin; SET LOCAL ROLE sellerorder_auth"); const x = await outcome(db.query(sql.replace("SELECT ", "SELECT to_jsonb(r) j FROM ") + " r", session(p))); const answer = x.error ? f.told(x) : JSON.stringify(x.value!.rows[0].j); if (early(answer)) continue; r.push(answer); break; } finally { await db.query("ROLLBACK"); } }
    return r as [string, string];
  }
  const PASS = ["정상", "무시한 통지가 있음", "시험용 신원이고 스위치 있음", "선택 동의 철회"], names = Object.keys(STATES), answers: Record<string, string> = {};
  for (const n of names) { const [a, b] = await both([n]); assert.equal(b, a, n); assert.equal(a.startsWith("{"), PASS.includes(n), `${n}: ${a}`); answers[n] = a.startsWith("{") ? "됨" : a; }
  assert.equal(new Set(Object.values(answers)).size, 8, "답의 종류"); assert.match(answers["확인하는 사이에 만료"]!, /^42501 so_assert_auth_access: 잠금 후 TTL 무효$/);
  out(`AR01 상태 ${names.length}가지에서 두 확인의 답(오류 번호와 문구, 돌려준 세션 행)이 같음. 되는 것은 ${PASS.join(", ")}뿐`);
  // 둘이 함께 어긋나면 먼저 거부하는 까닭도 같아야 한다. 만료를 기다리는 마지막 상태는 뺀다.
  let pairs = 0; const never: string[] = []; for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) { if ([a, b].some(n => n === "정상" || n === "확인하는 사이에 만료")) continue; const run = await outcome(both([a, b])); if (run.error) { assert(run.error.message.startsWith("심지 못함"), `${a} + ${b}: ${run.error.message}`); never.push(`${a} + ${b}`); continue; } assert.equal(run.value![1], run.value![0], `${a} + ${b}`); pairs++; }
  assert.equal(pairs + never.length, 32 * 31 / 2); assert(never.length <= 40, never.join("\n")); out(`AR02 두 상태를 함께 심은 ${pairs}쌍에서도 거부하는 차례까지 같음(함께 심을 수 없는 ${never.length}쌍은 뺌)`);

  // AR03 한쪽의 조건만 고친 변이. 조건을 하나씩 지우고 AR01이 떨어지는지 본다.
  const gone = "false", cut: [keyof typeof NAMES, string, string?][] = [];
  for (const side of ["connection", "read"] as const) for (const c of ["u.disabled_at IS NOT NULL", "u.withdrawn_at IS NOT NULL", "u.kakao_disconnected_at IS NOT NULL", "u.first_effective_closure_request_id IS NOT NULL", "c.id IS NULL OR c.state<>'linked'", "c.state<>'linked'", "EXISTS(SELECT 1 FROM account_closure_requests WHERE user_id=u.id)", "EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=u.id AND assignment_state='ambiguous')", " AND assignment_state='ambiguous'"]) cut.push([side, c, c.startsWith(" AND") ? "" : gone]);
  cut.push(["connection", "public.so_is_local_identity(u.auth_subject)", gone], ["read", "so_is_local_identity(u.auth_subject)", gone], ["connection", "user_id=u.id AND id=u.current", "id=u.current"], ["read", "user_id=u.id AND id=u.current", "id=u.current"], ["strong", "user_id=so_user_id() AND id=p_session", "id=p_session"], ["read", "user_id=u.id AND id=p_session", "id=p_session"], ["strong", "(p_purpose IN ('owner','logout') AND s.session_kind<>'owner')", gone], ["read", "s.session_kind<>'owner'", gone]);
  for (const side of ["strong", "read"] as const) { for (const c of ["s.id IS NULL", "s.revoked_at IS NOT NULL", "s.replaced_at IS NOT NULL", "s.kakao_connection_id IS DISTINCT FROM c.id", "s.connection_generation IS DISTINCT FROM c.generation", "NOT so_auth_required_agree(s.user_id,p.id)"]) cut.push([side, c, gone]); cut.push([side, "s.kakao_connection_id IS DISTINCT FROM c.id", "s.kakao_connection_id<>c.id"], [side, "s.connection_generation IS DISTINCT FROM c.generation", "s.connection_generation<>c.generation"], [side, "OR clock_timestamp()>=s.expires_at", ""], [side, "IF clock_timestamp()>=s.expires_at THEN", "IF false THEN"], [side, "p:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));", "SELECT x.* INTO p FROM auth_consent_snapshots x LIMIT 1;"]); }
  // s.id가 비면 세션의 연결도 비어 뒤의 조건이 같은 말로 거부한다. 지워도 답이 달라지는 상태가 없다.
  const same: string[] = [];
  for (const [side, from, to] of cut) { const was = await mutate(db, NAMES[side], from, to!); let caught = ""; for (const n of names) { const [a, b] = await both([n]); if (a !== b) { caught = n; break; } } await db.query(was); if (!caught) same.push(`${side} ${from}`); }
  assert.deepEqual(same, ["strong s.id IS NULL", "read s.id IS NULL"]);
  for (const n of [NAMES.read, NAMES.strong, NAMES.connection]) { const was = await mutate(db, n, n === NAMES.connection ? "종료/연결 불명 또는 무효" : "잠금 후 TTL 무효", "다른 말"); let caught = 0; for (const s of ["정지", "확인하는 사이에 만료"]) { const [a, b] = await both([s]); if (a !== b) caught++; } assert.equal(caught, 1); await db.query(was); }
  out(`AR03 한쪽의 조건만 지우거나 느슨하게 한 변이 ${cut.length}개와 문구만 바꾼 변이 3개: 답이 달라지지 않는 두 개(s.id IS NULL, 뒤의 조건과 같은 뜻)를 빼고 모두 잡음`);

  // AR04 전용 행이 없으면 읽기도 빼앗기도 거부하는 쪽으로 실패한다. 저장용 확인은 이 행을 보지 않는다.
  { const q = await fresh(); assert(await revision(db, q)); await db.query("DELETE FROM auth_access_gates WHERE user_id=$1", [q.u.user]);
    await begin(R); assert.equal(await told(check(R, q, READ)), "42501 so_auth_lock_user: user 없음"); await R.query("ROLLBACK"); await begin(R); assert.equal(await told(check(R, q, STRONG)), "저장됨"); await R.query("ROLLBACK");
    for (const k of ["로그아웃", "필수 동의 철회", "계정 종료", "계정 정지"]) { const c = kinds[k]!.by === "auth" ? W : O; await c.query("BEGIN"); assert.equal(await told(kinds[k]!.run(c, q)), "23514 so_auth_revoke_guard: 전용 행 없음", k); await c.query("ROLLBACK"); }
    const n = f.id(); await db.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$2,'합성')", [n, f.id()]); assert.equal((await db.query("SELECT revision FROM auth_access_gates WHERE user_id=$1", [n])).rows[0].revision, "0"); await db.query("DELETE FROM users WHERE id=$1", [n]); assert.equal((await db.query("SELECT 1 FROM auth_access_gates WHERE user_id=$1", [n])).rowCount, 0); }
  out("AR04 전용 행이 없으면 읽기 42501, 빼앗기 23514. 가입하면 행이 생기고 사용자를 지우면 함께 지워짐");

  // AR05 줄을 기다리는 사이에 만료되거나 로그아웃된 세션
  for (const sql of [READ, SNAPSHOT]) { await db.query("BEGIN"); const short = { u: p.u, session: await f.login(db, p.u, policy, "owner", 700) }; await f.flush(db); await db.query("COMMIT");
    await O.query("BEGIN"); await O.query("SELECT pg_advisory_xact_lock(381,so_auth_access_key($1))", [p.u.user]); await begin(R); const run = outcome(check(R, short, sql)); assert(await f.waits(mon, run, rp, op)); await mon.query("SELECT pg_sleep(greatest(0,extract(epoch FROM (SELECT expires_at FROM seller_sessions WHERE id=$1)-clock_timestamp()))+0.02)", [short.session.session]); await O.query("COMMIT"); assert.equal(f.told(await run), "42501 so_assert_auth_access: 목적/현재 세션/TTL 무효"); await R.query("ROLLBACK");
    const q = await fresh(); await W.query("BEGIN"); await kinds.로그아웃!.run(W, q); await begin(R); const late = outcome(check(R, q, sql)); assert(await f.waits(mon, late, rp, wp)); await W.query("COMMIT"); assert.equal(f.told(await late), "42501 so_assert_auth_access: 목적/현재 세션/TTL 무효"); await R.query("ROLLBACK"); }
  out("AR05 줄을 기다리는 사이에 만료되거나 로그아웃된 세션은 줄이 풀린 뒤 거부됨");

  // AR06 읽기로 확인한 뒤의 저장과 권한
  const save = "SELECT so_insert_command_receipt('owner',$1,'updateSellerBusinessName',$2,'x')", readonly = "25006 cannot execute INSERT in a read-only transaction";
  for (const [sql, saved] of [[READ, readonly], ["SELECT so_assert_auth_read($1,NULL)", readonly], [SNAPSHOT, "저장됨"], [STRONG, "저장됨"]] as const) { await begin(R); await check(R, p, sql); await body(R, p); assert.equal(await told(R.query(save, [p.u.user, f.id()])), saved, sql); await R.query("ROLLBACK");
    await begin(R); await check(R, p, sql); assert.equal(await told(R.query("SET TRANSACTION READ WRITE")), saved === readonly ? "25001 transaction read-write mode must be set before any query" : "저장됨", sql); await R.query("ROLLBACK");
    await begin(R); await check(R, p, sql); await R.query("SAVEPOINT s"); await R.query("ROLLBACK TO s"); assert.equal((await R.query("SHOW transaction_read_only")).rows[0].transaction_read_only, saved === readonly ? "on" : "off"); await R.query("COMMIT"); assert.equal((await R.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "off", "다음 transaction에 남지 않음");
    await begin(R); await R.query("SET LOCAL ROLE sellerorder_app"); assert.match(await told(R.query(sql, session(p))), /^42501 permission denied for function/); await R.query("ROLLBACK"); }
  for (const role of ["sellerorder_auth", "sellerorder_app"]) for (const sql of ["SELECT 1 FROM auth_access_gates", "UPDATE auth_access_gates SET revision=0", "DELETE FROM auth_access_gates", "SELECT so_auth_access_key(gen_random_uuid())"]) { await begin(R); await R.query(`SET LOCAL ROLE ${role}`); assert.match(await told(R.query(sql)), /^42501 permission denied/); await R.query("ROLLBACK"); }
  assert.deepEqual((await db.query("SELECT proname n,prosecdef d,proconfig c,has_function_privilege('sellerorder_auth',oid,'EXECUTE') auth,(SELECT count(*)::int FROM pg_roles r WHERE r.rolname LIKE 'sellerorder\\_%' AND r.rolname NOT IN ('sellerorder_owner','sellerorder_auth') AND NOT r.rolsuper AND NOT pg_has_role(r.oid,'sellerorder_owner','MEMBER') AND has_function_privilege(r.oid,p.oid,'EXECUTE')) others FROM pg_proc p WHERE proname=ANY($1) ORDER BY 1", [["so_assert_auth_read", "so_auth_revoke_guard", "so_auth_gate_create", "so_auth_access_key"]])).rows, ["so_assert_auth_read", "so_auth_access_key", "so_auth_gate_create", "so_auth_revoke_guard"].map(n => ({ n, d: n !== "so_auth_access_key", c: ["search_path=pg_catalog, public, pg_temp"], auth: n === "so_assert_auth_read", others: 0 })));
  { const was = await mutate(db, NAMES.read, "PERFORM set_config('transaction_read_only','on',true)", "NULL"); await begin(R); await check(R, p, READ); await body(R, p); assert.equal(await told(R.query(save, [p.u.user, f.id()])), "저장됨", "읽기 전용으로 바꾸는 문장을 뺀 변이"); await R.query("ROLLBACK"); await db.query(was); }
  out("AR06 읽기로 확인한 transaction의 저장은 25006, 되돌리기는 25001이고 다음 transaction에는 남지 않음. 스냅숏을 만드는 읽기만 저장됨. 함수는 auth만 부르고 전용 행은 두 역할 모두 만지지 못함");

  // AR07 advisory 키의 자리: 정수 두 개짜리 공간의 381번. 같은 비트의 bigint 키와 부딪치지 않는다.
  await begin(R); await check(R, p, READ); const mine = (await mon.query("SELECT classid::bigint c,objid::bigint o,objsubid s,mode FROM pg_locks WHERE locktype='advisory' AND pid=$1", [rp])).rows, key = (await db.query("SELECT so_auth_access_key($1)::int k,(so_auth_access_key($1)::bigint & 4294967295) o", [p.u.user])).rows[0]; await R.query("ROLLBACK");
  assert.deepEqual(mine, [{ c: "381", o: key.o, s: 2, mode: "ShareLock" }]);
  await O.query("BEGIN"); await O.query("SELECT pg_advisory_xact_lock((381::bigint<<32)|$1::bigint)", [key.o]); assert.deepEqual((await mon.query("SELECT classid::bigint c,objid::bigint o,objsubid s FROM pg_locks WHERE locktype='advisory' AND pid=$1", [op])).rows, [{ c: "381", o: key.o, s: 1 }]);
  await begin(R); const free = outcome(check(R, p, READ)); assert.equal(await f.waits(mon, free, rp, op), false); assert.ifError((await free).error); await R.query("ROLLBACK"); await O.query("ROLLBACK");
  // 이 저장소가 쓰는 advisory 키. 늘면 DB.md §38.3의 목록과 공간을 다시 본다.
  const users = (await db.query("SELECT proname n FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosrc ~ 'advisory' ORDER BY 1")).rows.map(r => r.n); assert.deepEqual(users, ["so_assert_auth_read", "so_auth_revoke_guard", "so_lock_dispatch_calendar"]);
  out("AR07 줄은 (381, 사용자 해시)이고 값이 같은 bigint 키를 남이 쥐어도 기다리지 않음. advisory를 쓰는 DB 함수는 셋");

  // AR08 해시가 겹침: 모두 같은 키로 바꿔도 기다리기만 하고 권한은 섞이지 않는다.
  const was = await mutate(db, NAMES.key, "hashtext(p_user::text)", "hashtext('모두 같음'||left(p_user::text,0))");
  for (const k of ["로그아웃", "계정 종료", "필수 동의 철회"]) { const a = await fresh(), b = await fresh(), before = await revision(db, a), c = kinds[k]!.by === "auth" ? W : O;
    await begin(R, "RR"); await check(R, a, READ); await c.query("BEGIN"); const run = outcome(kinds[k]!.run(c, b)); assert(await f.waits(mon, run, c === W ? wp : op, rp), `${k}: 키가 겹치면 기다림`); await body(R, a); assert.equal(await f.commit(R), "저장됨"); assert.ifError((await run).error);
    await begin(R, "RR"); const other = outcome(check(R, a, READ)); assert(await f.waits(mon, other, rp, c === W ? wp : op)); assert.equal(await f.commit(c), "저장됨"); assert.equal(f.told(await other), "저장됨", `${k}: 남의 일이 끝나면 그대로 됨`); await R.query("COMMIT");
    assert.equal(await revision(db, a), before, "남의 판은 오르지 않음"); await begin(R); assert.match(await told(check(R, b, READ)), /^(42501|23514) /); await R.query("ROLLBACK"); }
  // 두 사람을 한 transaction에서 빼앗을 때: users를 id 순서로 모두 먼저 잠그면 키가 겹쳐도 교착이 없다. 하나씩 하면 40P01이다.
  for (const first of [true, false]) { const [a, b] = [await fresh(), await fresh()], ids = [a.u.user, b.u.user], stop = (c: pg.Client, x: One) => c.query("UPDATE users SET disabled_at=clock_timestamp() WHERE id=$1", [x.u.user]), lock = (c: pg.Client) => first ? c.query("SELECT 1 FROM users WHERE id=ANY($1) ORDER BY id FOR NO KEY UPDATE", [ids]) : Promise.resolve();
    await O.query("BEGIN"); await lock(O); await stop(O, a); await X.query("BEGIN"); const xp = await f.pid(X), run = outcome((async () => { await lock(X); await stop(X, b); await stop(X, a); })()); assert(await f.waits(mon, run, xp, op)); const second = await outcome(stop(O, b)), r1 = second.error ? (await O.query("ROLLBACK"), f.told(second)) : await f.commit(O), r = await run, r2 = r.error ? (await X.query("ROLLBACK"), f.told(r)) : await f.commit(X);
    assert.deepEqual([r1, r2].filter(x => x.startsWith("40P01")).length, first ? 0 : 1, `${r1} / ${r2}`); }
  await db.query(was); assert.equal(await source(db, NAMES.key), was);
  out("AR08 키가 겹친 두 사람은 기다리기만 하고 판·답이 섞이지 않음. 여러 사람을 한꺼번에 빼앗을 때 users를 id 순서로 먼저 모두 잠그면 교착 없음, 하나씩 하면 40P01");

  // AR09 이미 쓰는 advisory 키와의 엇갈림: 서버의 명령 접수(commands.ts)와 발주 달력
  const command = (c: pg.Client) => c.query("SELECT pg_advisory_xact_lock(hashtextextended('합성 명령',0))"), calendar = (c: pg.Client, x: One, mode: "" | "_shared") => c.query(`SELECT pg_advisory_xact_lock${mode}(hashtextextended('dispatch_calendar:'||$1::text,0))`, [x.u.seller]);
  { // 읽기가 줄을 쥔 채 달력을 기다리고, 저장은 users와 명령 키와 달력을 쥐고, 로그아웃은 users를 기다린다.
    const q = await fresh(); await begin(R, "RR"); await check(R, q, SNAPSHOT); await O.query("BEGIN"); await f.context(O, q.u, policy); await O.query(STRONG, session(q)); await command(O); await calendar(O, q, "");
    const read = outcome(calendar(R, q, "_shared")); assert(await f.waits(mon, read, rp, op)); await W.query("BEGIN"); const leave = outcome(kinds.로그아웃!.run(W, q)); assert(await f.waits(mon, leave, wp, op));
    assert.equal(await f.commit(O), "저장됨"); assert.ifError((await read).error); assert.equal(await f.commit(R), "저장됨"); assert.ifError((await leave).error); assert.equal(await f.commit(W), "저장됨"); }
  { // 명령 접수를 쥔 채 빼앗는 일(계정 종료)이 읽기를 기다리고, 같은 명령 키를 다른 저장이 기다린다.
    const q = await fresh(), z = await fresh(); await begin(R, "RR"); await check(R, q, READ); await W.query("BEGIN"); await f.sign(W, q.session); await command(W); const close = outcome(f.closeAccount(W, q.session)); assert(await f.waits(mon, close, wp, rp));
    await O.query("BEGIN"); await f.context(O, z.u, policy); await O.query(STRONG, session(z)); const other = outcome(command(O)); assert(await f.waits(mon, other, op, wp)); assert.equal(await f.commit(R), "저장됨"); assert.ifError((await close).error); assert.equal(await f.commit(W), "저장됨"); assert.ifError((await other).error); assert.equal(await f.commit(O), "저장됨"); }
  out("AR09 명령 접수 키, 발주 달력 키와 엇갈린 두 순서에서 교착 없이 모두 끝남");

  // AR10 하면 안 되는 것: 스냅숏 읽기로 확인한 transaction에서 이어서 저장용 확인을 부르면 그 사이의 빼앗기와 교착한다. 기본 읽기 확인은 DB가 거부한다.
  { const q = await fresh(); await begin(R); await check(R, q, SNAPSHOT); await W.query("BEGIN"); const leave = outcome(kinds.로그아웃!.run(W, q)); assert(await f.waits(mon, leave, wp, rp)); const up = await outcome(check(R, q, STRONG)), l = await leave; assert([up, l].some(x => x.error?.message === "deadlock detected"), `${f.told(up)} / ${f.told(l)}`); await R.query("ROLLBACK"); await W.query("ROLLBACK");
    await begin(R); await check(R, q, READ); assert.match(await told(check(R, q, STRONG)), /^25006 /); await R.query("ROLLBACK"); }
  out("AR10 읽기 확인 뒤 저장용 확인으로 올리지 않는다: 스냅숏 읽기에서는 40P01, 기본 읽기에서는 25006");
} finally { await e.close(); }
