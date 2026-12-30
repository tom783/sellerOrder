import assert from "node:assert/strict";
import { environment, outcome } from "./g11-test-env.ts";
import { begin, check, f, loosen, mutate, NAMES, READ, revision, revokes, source, STRONG, type One } from "./auth-read-access-fixture.ts";

// T277-381 확인이 읽는 값과 trigger의 짝(DB.md §38.4). 표의 열은 DB에서 읽는다. 새 열과 새 표도 저절로 본다. 격리 PG17 전용.
// 열마다 다른 값을 넣고 행을 지운다. 막히거나, 판(auth_access_gates.revision)이 오르거나, 확인의 답이 그대로여야 한다. 답이 거부로 바뀌었는데 판이 그대로면 빈틈이다. 바꾼 뒤 저장용 확인과 읽기용 확인의 답이 다르면 한쪽의 조건만 고친 것이다.
const e = await environment("authreadcovers"), out = (text: string) => process.stdout.write(`통과 ${text}\n`), OWNER = "SET LOCAL ROLE sellerorder_owner";
try {
  await e.migrate(); const db = await e.client(), A = await e.client("sellerorder_auth"); await db.query("SET lock_timeout='5s'");
  await db.query("BEGIN"); const policy = await f.activate(db, "합성-판-1"); await db.query("COMMIT"); const kinds = revokes(policy), fresh = () => f.person(db, policy);

  type Where = (p: One) => [string, unknown[]]; const consent = (kind: "terms" | "privacy_processing"): Where => p => [`id=(SELECT id FROM user_consent_events WHERE user_id=$1 AND consent_kind='${kind}' ORDER BY sequence DESC LIMIT 1)`, [p.u.user]];
  // 확인이 읽는 표와 그 사람의 행. 아래 READERS의 본문에 나온 표가 여기나 ELSEWHERE에 없으면 실패한다.
  const TABLES: Record<string, Where> = {
    users: p => ["id=$1", [p.u.user]], seller_sessions: p => ["id=$1", [p.session.session]], kakao_connections: p => ["id=$1", [p.u.connection]],
    user_consent_events: p => consent("terms")(p),
    auth_consent_head: () => ["singleton", []], auth_consent_snapshots: () => ["id=(SELECT current_snapshot_id FROM auth_consent_head)", []],
    // 확인 함수가 아니라 서버가 먼저 찾을 때 읽는다.
    sellers: p => ["id=$1", [p.u.seller]],
  };
  // 행이 생기면 거부하는 표와, 확인이 행을 직접 잠그는 표. 아래 RC02와 verify-auth-read-access.ts·verify-auth-read-concurrency.ts가 본다.
  const ELSEWHERE = ["auth_access_gates", "account_closure_requests", "kakao_unlink_inbox", "auth_local_test_gate"];
  const READERS = ["so_assert_auth_read", "so_auth_required_agree", "so_lock_consent_fence", "so_is_local_identity", "so_lock_local_identity_gate", "so_user_id", "so_assert_auth_access", "so_auth_current_connection", "so_auth_lock_user"];
  // 넣을 값. 확인이 견주는 열은 거부로 바뀔 값을 고른다. 없으면 자료형마다의 다른 값을 넣는다.
  const VALUES: Record<string, string> = { "users.auth_subject": "'local-test:auth-1:'||id::text", "seller_sessions.session_kind": "'reconsent'", "seller_sessions.expires_at": "issued_at+interval '1 millisecond'", "kakao_connections.state": "'unlink_pending'", "user_consent_events.action": "'withdraw'", "user_consent_events.consent_kind": "'product_updates'", "sellers.role": "'supplier'" };
  // CHECK나 없는 부모 때문에 다른 값을 넣지 못한 열. 막힌 것으로 세지 않고, 까닭이 여기 있는 것만 받는다. 새 열이 여기 걸리면 넣을 값을 VALUES에 적는다.
  const ELSE: Record<string, string> = { "users.current_kakao_connection_id": "RC02", "users.first_effective_closure_request_id": "RC02 계정 종료", "seller_sessions.replaced_at": "RC02 세션 회전", "seller_sessions.replaced_by_session_id": "RC02 세션 회전", "sellers.timezone": "확인이 읽지 않음", "sellers.role": "값이 하나뿐" };
  const other = (t: string, c: { n: string; d: string }) => VALUES[`${t}.${c.n}`] ?? (c.d === "uuid" ? "gen_random_uuid()" : c.d.startsWith("timestamp") ? `coalesce(${c.n},clock_timestamp())-interval '1 second'` : ["bigint", "integer", "smallint", "numeric"].includes(c.d) ? `coalesce(${c.n},0)+1` : c.d === "boolean" ? `NOT coalesce(${c.n},false)` : c.d === "oid" ? "1::oid" : `coalesce(${c.n}::text,'')||'x'`);

  type Seen = { what: string; how: "막힘" | "판이 오름" | "답이 그대로" | "다른 곳에서" | "빈틈" | "두 확인이 다름" | "확인 필요"; why: string };
  /** 한 가지를 owner 역할로 하고 외래 키까지 당겨 본 뒤 되돌린다. */
  async function one(what: string, p: One, sql: string, args: unknown[], before?: string): Promise<Seen> {
    await db.query("BEGIN"); const answer = async (sql = READ) => { await db.query("SAVEPOINT a"); const r = await outcome(check(db, p, sql)); await db.query("ROLLBACK TO a"); await db.query(OWNER); return f.told(r); };
    try {
      await db.query(OWNER); if (before) await db.query(before); assert.equal(await answer(), "저장됨", `${what}: 바꾸기 전`); const was = await revision(db, p);
      const r = await outcome((async () => { const n = (await db.query(sql, args)).rowCount; await db.query("SET CONSTRAINTS ALL IMMEDIATE"); return n; })());
      if (r.error) { const why = f.told(r); if (!/violates check constraint|^23503 insert or update/.test(why)) return { what, how: "막힘", why }; return ELSE[what] ? { what, how: "다른 곳에서", why: ELSE[what] } : { what, how: "확인 필요", why }; }
      assert.equal(r.value, 1, `${what}: 고친 행`); const now = await answer(), strong = await answer(STRONG); if (now !== strong) return { what, how: "두 확인이 다름", why: `읽기 ${now} / 저장 ${strong}` };
      return { what, how: await revision(db, p) !== was ? "판이 오름" : now === "저장됨" ? "답이 그대로" : "빈틈", why: now };
    } finally { await db.query("ROLLBACK"); }
  }
  /** 모든 열과 DELETE, 그리고 확인 함수가 읽는 표의 목록. */
  async function covers() {
    const seen: Seen[] = [];
    for (const [t, where] of Object.entries(TABLES)) { const p = await fresh(), [w, a] = where(p);
      for (const c of (await db.query("SELECT attname n,format_type(atttypid,NULL) d FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' ORDER BY attnum", [t])).rows as { n: string; d: string }[]) seen.push(await one(`${t}.${c.n}`, p, `UPDATE ${t} SET ${c.n}=${other(t, c)} WHERE ${w}`, a));
      seen.push(await one(t, p, `DELETE FROM ${t} WHERE ${w}`, a)); }
    for (const [kind, name] of [["terms", "이용약관"], ["privacy_processing", "개인정보"]] as const) { const p = await fresh(), [w, a] = consent(kind)(p); seen.push(await one(`user_consent_events(${name}, 파기 범위에 넣음)`, p, `DELETE FROM user_consent_events WHERE ${w}`, a, "CREATE TEMP TABLE so_retention_delete_scope ON COMMIT DROP AS SELECT 'user_consent_events'::text table_name,id FROM user_consent_events")); }
    const real = new Set((await db.query("SELECT relname n FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','v','m','p')")).rows.map(r => r.n as string));
    const functions = new Set((await db.query("SELECT DISTINCT proname n FROM pg_proc WHERE pronamespace='public'::regnamespace")).rows.map(r => r.n as string));
    const bodies = (await db.query("SELECT proname n,prosrc s FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=ANY($1)", [READERS])).rows as { n: string; s: string }[]; assert.equal(bodies.length, READERS.length);
    for (const b of bodies) for (const word of new Set(b.s.replace(/--.*$|'[^']*'/gm, "").match(/[a-z_][a-z0-9_]*/g))) {
      if (real.has(word) && !TABLES[word] && !ELSEWHERE.includes(word)) seen.push({ what: word, how: "빈틈", why: `${b.n}이 이 시험이 모르는 표를 읽음` });
      if (functions.has(word) && !READERS.includes(word) && word !== "so_auth_access_key") seen.push({ what: word, how: "빈틈", why: `${b.n}이 이 시험이 모르는 함수를 부름` });
    }
    return seen;
  }
  const GONE = ["user_consent_events(개인정보, 파기 범위에 넣음)", "user_consent_events(이용약관, 파기 범위에 넣음)"];
  const bad = (seen: Seen[]) => seen.filter(s => ["빈틈", "두 확인이 다름", "확인 필요"].includes(s.how)).map(s => `${s.how} ${s.what}`).sort();

  const seen = await covers(), count = (how: Seen["how"]) => seen.filter(s => s.how === how).length; assert.deepEqual(bad(seen), [], JSON.stringify(seen.filter(s => ["빈틈", "두 확인이 다름", "확인 필요"].includes(s.how)), null, 1));
  // 판이 오르는 열이 줄면 trigger가 빠진 것이고, 늘면 다시 본다.
  assert.deepEqual(seen.filter(s => s.how === "판이 오름").map(s => s.what).sort(), ["kakao_connections.state", "seller_sessions.revoked_at", ...GONE, "users.disabled_at", "users.kakao_disconnected_at", "users.withdrawn_at"]);
  for (const what of Object.keys(ELSE)) assert(seen.some(s => s.what === what), `목록에 남은 옛 열: ${what}`);
  out(`RC01 확인이 읽는 표 ${Object.keys(TABLES).length}개의 열과 DELETE ${seen.length}가지: 막힘 ${count("막힘")}, 판이 오름 ${count("판이 오름")}, 답이 그대로 ${count("답이 그대로")}, 아래에서 따로 봄 ${count("다른 곳에서")}, 빈틈 0`);

  // RC02 한 열만으로는 만들지 못하는 것과 새 행으로 빼앗는 것
  for (const [name, k] of Object.entries(kinds)) { if (/삭제|변경|활성/.test(name)) continue; const p = await fresh(), was = await revision(db, p), c = k.by === "auth" ? A : db; await c.query("BEGIN"); await k.run(c, p); await c.query("COMMIT"); assert.notEqual(await revision(db, p), was, name); await db.query("BEGIN"); assert.notEqual(f.told(await outcome(check(db, p, READ))), "저장됨", name); await db.query("ROLLBACK"); }
  const swap: { sql: string; args: (p: One, x: string) => unknown[] } = { sql: "UPDATE users SET current_kakao_connection_id=$1 WHERE id=$2", args: (p, x) => [x, p.u.user] };
  const relink = async () => { const p = await fresh(), x = f.id(); await db.query("BEGIN"); await db.query(OWNER); await db.query("INSERT INTO kakao_connections(id,user_id,provider_app_ref,generation,state,linked_at,unlink_confirmed_at) SELECT $1,user_id,provider_app_ref,generation+1,'unlinked',clock_timestamp(),clock_timestamp() FROM kakao_connections WHERE id=$2", [x, p.u.connection]); await db.query("COMMIT"); return one("users.current_kakao_connection_id를 다른 연결로", p, swap.sql, swap.args(p, x)); };
  assert.equal((await relink()).how, "판이 오름");
  { const p = await fresh(); await A.query("BEGIN"); await f.closeAccount(A, p.session); await A.query("COMMIT"); await db.query("BEGIN"); await db.query(OWNER); assert.match(f.told(await outcome(db.query("UPDATE account_closure_requests SET user_id=gen_random_uuid() WHERE user_id=$1", [p.u.user]))), /^23514 so_auth_closure_accept/); await db.query("ROLLBACK"); }
  { const p = await fresh(); await db.query("BEGIN"); await kinds["연결 해제 통지"]!.run(db, p); await db.query("COMMIT"); await db.query("BEGIN"); await db.query(OWNER); assert.match(f.told(await outcome(db.query("UPDATE kakao_unlink_inbox SET user_id=gen_random_uuid() WHERE user_id=$1", [p.u.user]))), /^(42501|23514) /); await db.query("ROLLBACK"); }
  // 이미 적힌 통지의 분류가 뒤에 바뀌어 빼앗는 길. INSERT가 아니라 UPDATE라 kinds로는 보지 못한다.
  const LATER = "통지 ignored → ambiguous", later = async () => { const p = await fresh(); await db.query("BEGIN"); await db.query(OWNER); await db.query("INSERT INTO kakao_unlink_inbox(user_id,provider_app_ref,observed_connection_id,observed_generation,referrer_type,first_received_at,last_received_at,assignment_state) VALUES($1,'G11-합성',$2,1,'UNLINK_FROM_APPS',clock_timestamp(),clock_timestamp(),'ignored')", [p.u.user, p.u.connection]); await db.query("COMMIT"); return one(LATER, p, "UPDATE kakao_unlink_inbox SET assignment_state='ambiguous' WHERE user_id=$1", [p.u.user]); };
  { const r = await later(); assert.equal(r.how, "판이 오름"); assert.match(r.why, /^(42501|23514) /); }
  out("RC02 로그아웃, 회전, 이용약관 동의 철회, 개인정보 동의 철회, 종료, 정지, 연결 끊김, 해제 통지, 무시한 통지를 뒤에 불명으로 바꾸기, 연결 바꾸기는 판이 오르고 확인이 거부됨. 종료 요청과 통지는 다른 사람에게 옮길 수 없음");

  // RC03 세션 행의 id와 DELETE는 가리키는 외래 키가 있을 때만 막힌다. 외래 키가 없으면 판이 오른다.
  const loose = async () => { const p = await fresh(), [w, a] = TABLES.seller_sessions!(p); return [await one("세션 id(외래 키 없음)", p, `UPDATE seller_sessions SET id=gen_random_uuid() WHERE ${w}`, a), await one("세션 DELETE(외래 키 없음)", p, `DELETE FROM seller_sessions WHERE ${w}`, a)]; };
  for (const what of ["seller_sessions.id", "seller_sessions"]) assert.match(seen.find(s => s.what === what)!.why, /^23503 /);
  await loosen(db); assert.deepEqual((await loose()).map(s => s.how), ["판이 오름", "판이 오름"]);
  out("RC03 세션의 id 변경과 DELETE: 외래 키가 막고, 외래 키를 빼면 판이 오름");

  // RC04 trigger를 하나씩 끄면 그것이 맡은 값이 빈틈으로 나온다. (외래 키를 뺀 상태라 세션의 id와 DELETE도 함께 나온다.)
  const TRIGGERS: [string, string, string[]][] = [
    ["users", "auth_revoke_user", ["users.current_kakao_connection_id를 다른 연결로", "users.disabled_at", "users.kakao_disconnected_at", "users.withdrawn_at"]],
    ["seller_sessions", "auth_revoke_session", ["seller_sessions.id", "seller_sessions.revoked_at"]], ["seller_sessions", "auth_revoke_session_delete", ["seller_sessions"]],
    ["user_consent_events", "auth_revoke_consent", ["필수 동의 철회", "개인정보 동의 철회"]], ["user_consent_events", "auth_revoke_consent_delete", [...GONE]],
    ["kakao_connections", "auth_revoke_connection", ["kakao_connections.state"]], ["kakao_unlink_inbox", "auth_revoke_inbox", ["연결 해제 통지", LATER]],
  ];
  assert.deepEqual((await db.query("SELECT tgrelid::regclass::text||' '||tgname n FROM pg_trigger WHERE tgfoid='so_auth_revoke_guard()'::regprocedure ORDER BY 1")).rows.map(r => r.n), TRIGGERS.map(([t, n]) => `${t} ${n}`).sort());
  const byRow = async (name: string) => { const p = await fresh(), was = await revision(db, p); await db.query("BEGIN"); await kinds[name]!.run(db, p); const same = await revision(db, p) === was; await db.query("ROLLBACK"); return same ? [name] : []; };
  for (const [table, name, expected] of TRIGGERS) { await db.query(`ALTER TABLE ${table} DISABLE TRIGGER ${name}`);
    const found = [...bad(await covers()).map(x => x.replace(/^빈틈 /, "")), ...((await relink()).how === "빈틈" ? ["users.current_kakao_connection_id를 다른 연결로"] : []), ...await byRow("필수 동의 철회"), ...await byRow("개인정보 동의 철회"), ...await byRow("연결 해제 통지"), ...((await later()).how === "빈틈" ? [LATER] : [])].sort();
    assert.deepEqual(found, expected.sort(), name); await db.query(`ALTER TABLE ${table} ENABLE TRIGGER ${name}`); }
  assert.deepEqual(bad(await covers()), []);
  out(`RC04 빼앗는 trigger ${TRIGGERS.length}개를 하나씩 끈 변이를 모두 잡고, 잡힌 값이 그 trigger가 맡은 것과 같음`);

  // RC05 앞으로 생길 실수: 확인이 새 열이나 새 표, 새 함수를 읽게 하고 trigger를 빠뜨림
  await db.query("ALTER TABLE users ADD COLUMN frozen_at timestamptz"); assert.deepEqual(bad(await covers()), [], "확인이 읽지 않는 새 열");
  const was = await mutate(db, NAMES.read, "IF u.disabled_at IS NOT NULL", "IF u.frozen_at IS NOT NULL OR u.disabled_at IS NOT NULL"); assert.deepEqual(bad(await covers()), ["두 확인이 다름 users.frozen_at"], "읽기용 확인에만 더함");
  const strong = await mutate(db, NAMES.connection, "IF u.disabled_at IS NOT NULL", "IF u.frozen_at IS NOT NULL OR u.disabled_at IS NOT NULL"); assert.deepEqual(bad(await covers()), ["빈틈 users.frozen_at"], "둘 다 더하고 trigger를 빠뜨림"); await db.query(was);
  assert.deepEqual(bad(await covers()), ["두 확인이 다름 users.frozen_at"], "저장용 확인에만 더함"); await db.query(strong);
  await db.query("ALTER TABLE users DROP COLUMN frozen_at; ALTER TABLE users ADD COLUMN stage text DEFAULT '보통' CHECK (stage IN ('보통','멈춤'))"); assert.deepEqual(bad(await covers()), ["확인 필요 users.stage"], "넣을 값을 모르는 새 열"); await db.query("ALTER TABLE users DROP COLUMN stage");
  await mutate(db, NAMES.read, " IF u.id IS NULL THEN", " PERFORM 1 FROM runner_devices LIMIT 1; IF u.id IS NULL THEN"); assert.deepEqual(bad(await covers()), ["빈틈 runner_devices"]); await db.query(was);
  await mutate(db, NAMES.read, " IF u.id IS NULL THEN", " PERFORM so_seller_id(); IF u.id IS NULL THEN"); assert.deepEqual(bad(await covers()), ["빈틈 so_seller_id"]); await db.query(was);
  assert.equal(await source(db, NAMES.read), was); assert.deepEqual(bad(await covers()), []);
  out("RC05 새 열을 한쪽 확인에만 더하거나, 둘 다 더하고 trigger를 빠뜨리거나, 확인이 모르는 표나 함수를 읽으면 실패하고, 넣을 값을 모르는 새 열은 값을 적을 때까지 실패함");

  // RC06 문맥(app.user_id)은 A이고 빼앗기는 사람은 B. 관리 도구나 작업이 남을 다룰 때다. 행의 주인인 B의 판만 오르고, 먼저 스냅숏을 뜬 B의 읽기는 40001, A의 읽기는 그대로여야 한다. 외래 키를 뺀 DB라 세션 DELETE도 본다.
  const B = await e.client("sellerorder_auth"), INBOX = (state: string) => `INSERT INTO kakao_unlink_inbox(user_id,provider_app_ref,observed_connection_id,observed_generation,referrer_type,first_received_at,last_received_at,assignment_state) SELECT $1,'G11-합성',id,1,'UNLINK_FROM_APPS',clock_timestamp(),clock_timestamp(),'${state}' FROM kakao_connections WHERE user_id=$1`;
  const CONSENT = (kind: string, column: string) => `INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) SELECT $1,50,'${kind}',${column},'withdraw',clock_timestamp() FROM auth_consent_snapshots WHERE id=(SELECT current_snapshot_id FROM auth_consent_head)`;
  const OTHERS: [string, string, string?][] = [
    ["auth_revoke_user", "UPDATE users SET disabled_at=clock_timestamp() WHERE id=$1"], ["auth_revoke_session", "UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1"], ["auth_revoke_session_delete", "DELETE FROM seller_sessions WHERE user_id=$1"],
    ["auth_revoke_consent", CONSENT("terms", "terms_version")], ["auth_revoke_consent_delete", "DELETE FROM user_consent_events WHERE user_id=$1 AND consent_kind='terms'", "CREATE TEMP TABLE so_retention_delete_scope ON COMMIT DROP AS SELECT 'user_consent_events'::text table_name,id FROM user_consent_events"],
    ["auth_revoke_connection", "UPDATE kakao_connections SET state='unlinked',unlink_confirmed_at=clock_timestamp() WHERE user_id=$1"], ["auth_revoke_inbox", INBOX("ambiguous")], ["auth_revoke_inbox", "UPDATE kakao_unlink_inbox SET assignment_state='ambiguous' WHERE user_id=$1", INBOX("ignored")],
  ];
  assert.deepEqual([...new Set(OTHERS.map(([t]) => t))].sort(), TRIGGERS.map(([, t]) => t).sort());
  /** B의 판, A의 판, 먼저 스냅숏을 뜬 B와 A의 읽기. */
  const across = async ([, sql, before]: (typeof OTHERS)[number]) => { const a = await fresh(), b = await fresh();
    await db.query("BEGIN"); await f.context(db, a.u, policy, "sellerorder_owner"); if (before?.startsWith("INSERT")) { await db.query(before, [b.u.user]); await db.query("COMMIT; BEGIN"); await f.context(db, a.u, policy, "sellerorder_owner"); } const was = [await revision(db, b), await revision(db, a)];
    for (const c of [A, B]) { await begin(c, "RR"); await c.query("SELECT 1"); }
    await db.query("SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE", [b.u.user]); if (before?.startsWith("CREATE")) await db.query(before); assert.equal((await db.query(sql, [b.u.user])).rowCount, 1, sql); await db.query("COMMIT");
    const read = [f.told(await outcome(check(B, b, READ))).slice(0, 5), f.told(await outcome(check(A, a, READ)))]; for (const c of [A, B]) await c.query("ROLLBACK"); return [await revision(db, b) !== was[0], await revision(db, a) !== was[1], ...read]; };
  for (const o of OTHERS) assert.deepEqual(await across(o), [true, false, "40001", "저장됨"], o[1]);
  const guard = await mutate(db, NAMES.revoke, "PERFORM 1 FROM users WHERE id=uid", "uid:=coalesce(so_user_id(),uid); PERFORM 1 FROM users WHERE id=uid"); assert.deepEqual(bad(await covers()), [], "문맥이 없으면 보이지 않는 변이");
  for (const o of OTHERS) assert.deepEqual(await across(o), [false, true, "저장됨", "40001 could not serialize access due to concurrent update"], `변이: ${o[1]}`); await db.query(guard); assert.equal(await source(db, NAMES.revoke), guard);
  out(`RC06 다른 사람의 문맥에서 빼앗아도 trigger ${TRIGGERS.length}개가 모두 행의 주인의 판만 올리고 그 사람의 REPEATABLE READ 읽기는 40001, 문맥의 사람은 그대로. 문맥의 사용자를 쓰는 변이는 모두 잡음`);
} finally { await e.close(); }
