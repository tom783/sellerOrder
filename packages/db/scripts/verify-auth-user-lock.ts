import assert from "node:assert/strict";
import type pg from "pg";
import * as f from "./auth-user-lock-fixture.ts";
import { day } from "./cancel-close-fixture.ts";
import { environment } from "./g11-test-env.ts";

// T277-317 so_auth_lock_user를 FOR NO KEY UPDATE로 낮춘 뒤의 교착과 계정 종료(DB.md §35). 고치기 전의 FOR UPDATE와 나란히 돌린다. 격리 PG17 전용.
const e = await environment("authuserlock"), out = (text: string) => process.stdout.write(`통과 ${text}\n`);
try {
  await e.migrate();
  const db = await e.client(), mon = await e.client(), owner = await e.client(), app = await e.client("sellerorder_app"), W = await e.client("sellerorder_app"), P = await e.client("sellerorder_auth"), X = await e.client("sellerorder_auth");
  for (const c of [db, owner, W, P, X]) await c.query("SET lock_timeout='20s'");
  const [op, wp, pp, xp] = await Promise.all([owner, W, P, X].map(f.pid)) as [number, number, number, number];
  const s = await f.shop(db, app), { a, b, policy } = s, original = await f.definition(db), signup = await f.definition(db, "so_signup_guard()");
  // UPDATE는 고치기 전의 판이다. 그때는 가입 검사도 FOR UPDATE였다.
  const use = async (lock: f.Lock) => { await f.lockWith(db, original, lock); await f.signupWith(db, signup, lock === "UPDATE" ? "UPDATE" : "NO KEY UPDATE"); };
  const dead = "40P01 deadlock detected", saved = "저장됨", twice = ["UPDATE", "NO KEY UPDATE"] as const;

  /** 대표 요청은 users를 쥐고 상품주문을 기다리고, 대표 인증이 없는 저장은 상품주문을 쥐고 commit한다. */
  async function cross(item: string, save: f.Run, order: "저장 먼저" | "인증 먼저", lock = true) {
    await P.query("BEGIN"); if (order === "인증 먼저") await f.sign(P, s.session);
    await W.query("BEGIN"); await f.seller(W, a); if (lock) await f.roots(W, item); await save(W);
    // 미룬 외래 키는 문장에서 돌지 않는다. 저장은 여기까지 users를 잠그지 않았다.
    assert.equal((await db.query("SELECT count(*)::int n FROM pg_locks WHERE pid=$1 AND relation='users'::regclass AND mode='RowShareLock'", [wp])).rows[0].n, 0, "외래 키는 commit 전에 돌지 않음");
    if (order === "저장 먼저") await f.sign(P, s.session);
    await P.query("SET LOCAL ROLE sellerorder_app"); await P.query("SELECT set_config('app.seller_id',$1,true)", [a.seller]);
    const asked = f.outcome(f.roots(P, item)); assert(await f.waits(mon, asked, pp, wp), "요청은 상품주문을 기다린다");
    const stored = await f.commit(W), r = await asked, request = r.error ? f.told(r) : await f.commit(P); if (r.error) await P.query("ROLLBACK");
    return [stored, request];
  }
  const split = (r: string[]) => r.toSorted();

  // AL01 카드의 엇갈림. 시작 순서와 앞 잠금을 바꾼다.
  for (const lock of twice) { await use(lock);
    for (const order of ["저장 먼저", "인증 먼저"] as const) for (const pre of [true, false]) {
      const o = await b.make(a, "manual", "발주전송됨"), r = await cross(o.item, c => b.ship(c, a, o.run, day(3)), order, pre);
      assert.deepEqual(split(r), split(lock === "UPDATE" ? [saved, dead] : [saved, saved]), `${lock} ${order} 앞 잠금 ${pre}`);
      assert.equal((await db.query("SELECT count(*)::int n FROM shipments WHERE fulfillment_id=$1", [o.run])).rows[0].n, r[0] === saved ? 1 : 0);
    } }
  out("AL01 대표 요청과 대표 인증 없는 송장 저장이 엇갈림(시작 순서 2 × 앞 잠금 2): FOR UPDATE는 넷 다 40P01, 고친 뒤에는 넷 다 두 저장이 끝남. 외래 키는 COMMIT에서 돈다");

  // AL02 users를 가리키는 다른 업무 표의 외래 키도 같은 모양이다.
  const press = async (c: pg.Client, claim: string) => { const ev = f.id(); await f.insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(5), mark_event_id: ev }); await b.move(c, a, claim, "CAN-24", day(5), {}, { id: ev, actor_type: "owner", actor_id: a.user }); };
  const raw = (c: pg.Client, table: string, v: Record<string, unknown>) => c.query(`INSERT INTO ${table}(${Object.keys(v).join(",")}) VALUES(${Object.keys(v).map((_, i) => `$${i + 1}`).join(",")})`, Object.values(v));
  const push = (user: string, seller: string | null) => ({ seller_id: seller, user_id: user, endpoint_hash: f.id(), encrypted_endpoint: Buffer.from("합성"), encrypted_p256dh: Buffer.from("합성"), encrypted_auth: Buffer.from("합성"), device_type: "pc", consented_at: new Date() });
  type Made = Awaited<ReturnType<typeof b.make>>;
  const shapes: [string, (c: pg.Client, o: Made) => Promise<unknown>][] = [
    ["fk_126 delivery_attempts.confirmed_by", (c, o) => press(c, o.claim)],
    ["fk_068 orders.payment_confirmed_by", (c, o) => c.query("UPDATE orders SET payment_confirmed_by=$1 WHERE id=(SELECT order_id FROM order_items WHERE id=$2)", [a.user, o.item])],
    ["fk_245 desktop_push_subscriptions.user_id", c => raw(c, "desktop_push_subscriptions", push(a.user, a.seller))],
  ];
  for (const [name, save] of shapes) for (const lock of twice) { await use(lock);
    const o = await b.make(a, "manual", "발주전송됨"); if (name.startsWith("fk_126")) { o.claim = await b.save(a, c => b.claim(c, a, o, day(2))); await b.save(a, async c => { await b.move(c, a, o.run, "ORD-12", day(2)); await b.move(c, a, o.claim, "CAN-23", day(2)); }); }
    assert.deepEqual(split(await cross(o.item, c => save(c, o), "저장 먼저")), split(lock === "UPDATE" ? [saved, dead] : [saved, saved]), `${name} ${lock}`);
  }
  out(`AL02 같은 엇갈림을 다른 외래 키로: ${shapes.map(x => x[0]).join(", ")}. FOR UPDATE는 40P01, 고친 뒤에는 둘 다 저장됨`);

  // AL03 users만 잠그는 두 저장. 번호가 달라 UNIQUE로는 기다리지 않는다.
  const agree = (c: pg.Client, u: f.Subject, sequence: number) => f.insert(c, "user_consent_events", { user_id: u.user, sequence, consent_kind: "feature_news", policy_version: policy.news, action: "decline", occurred_at: new Date() });
  async function serial() {
    const { u } = await f.person(db, policy); await owner.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await agree(owner, u, 10);
    await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); const dp = await f.pid(db), run = f.outcome(agree(db, u, 11)), waited = await f.waits(mon, run, dp, op);
    const first = await f.commit(owner), r = await run; assert.deepEqual([first, r.error ? f.told(r) : await f.commit(db)], [saved, saved]); return waited;
  }
  for (const lock of twice) { await use(lock); assert.equal(await serial(), true, lock);
    await P.query("BEGIN"); await f.sign(P, s.session); await X.query("BEGIN"); const next = f.outcome(f.sign(X, s.session)); assert(await f.waits(mon, next, xp, pp)); assert.equal(await f.commit(P), saved); assert.ifError((await next).error); assert.equal(await f.commit(X), saved); }
  out("AL03 같은 사용자의 두 인증과, users만 잠그는 두 저장은 전과 같이 한 줄로 섬");

  // AL04 계정 종료와 겹치는 저장. 상대가 commit하지 않고 쥔 때, 외래 키 검사까지 마치고 쥔 때(COMMIT 도중과 같다), 종료가 먼저 쥔 때.
  type One = Awaited<ReturnType<typeof f.person>>; type Mode = "쥠" | "검사까지" | "종료 먼저";
  const oidc = async (c: pg.Client, p: One, lockFirst: boolean) => {
    await f.context(c, p.u, policy); if (lockFirst) await c.query("SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", [p.u.user]);
    const state = f.id(), cookie = f.id(), at = new Date(); await c.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)", [state, cookie]);
    const key = await f.insert(c, "oidc_login_transactions", { provider_app_ref: "G11-합성", state_hash: state, nonce_hash: f.id(), login_cookie_hash: cookie, issued_at: at, expires_at: new Date(at.getTime() + 600000), state: "pending" });
    await c.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2", [p.u.user, key]);
  };
  const acts: Record<string, (c: pg.Client, p: One) => Promise<unknown>> = {
    "새 세션": (c, p) => f.login(c, p.u, policy, "owner"),
    "다시 연결": async (c, p) => { await f.context(c, p.u, policy); await c.query("UPDATE kakao_connections SET state='unlinked',unlink_confirmed_at=clock_timestamp() WHERE id=$1", [p.u.connection]); const k = await f.insert(c, "kakao_connections", { user_id: p.u.user, provider_app_ref: "G11-합성", generation: 2, state: "linked", linked_at: new Date() }); await c.query("UPDATE users SET current_kakao_connection_id=$1 WHERE id=$2", [k, p.u.user]); },
    "기기 등록": async (c, p) => { await f.seller(c, p.u); await f.insert(c, "runner_devices", { seller_id: p.u.seller, public_key: f.id(), key_generation: 1, device_name: "합성", os: "mac", app_version: "1", min_version_seen: "1", state: "연결됨" }); },
    "알림 구독": async (c, p) => { await f.seller(c, p.u); await raw(c, "desktop_push_subscriptions", push(p.u.user, p.u.seller)); },
    "OIDC, users 먼저": (c, p) => oidc(c, p, true),
    "OIDC만": (c, p) => oidc(c, p, false),
  };
  const left = async (p: One) => { const r = (await db.query(`SELECT withdrawn_at IS NOT NULL closed,(SELECT count(*)::int FROM seller_sessions WHERE user_id=u.id AND revoked_at IS NULL) sessions,(SELECT count(*)::int FROM kakao_connections WHERE user_id=u.id AND state='linked') links,
    (SELECT count(*)::int FROM oidc_login_transactions WHERE verified_user_id=u.id AND state IN('pending','exchanging')) oidc,(SELECT count(*)::int FROM runner_devices WHERE seller_id=$2 AND revoke_requested_at IS NULL) devices FROM users u WHERE id=$1`, [p.u.user, p.u.seller])).rows[0];
    return `${r.closed ? "종료" : "종료 안 됨"} 세션${r.sessions} 연결${r.links} OIDC${r.oidc} 기기${r.devices}`; };
  async function against(act: (c: pg.Client, p: One) => Promise<unknown>, mode: Mode) {
    const p = await f.person(db, policy); await X.query("BEGIN"); await P.query("BEGIN");
    const [c1, c2, p1, p2] = mode === "종료 먼저" ? [P, X, pp, xp] as const : [X, P, xp, pp] as const, close: f.Run = c => f.closeAccount(c, p.session), other: f.Run = c => act(c, p);
    const [one, two] = mode === "종료 먼저" ? [close, other] : [other, close];
    await one(c1); if (mode === "검사까지") await f.flush(c1);
    const run = f.outcome(two(c2)); let r1: string, r2: string, wait = "안 기다림";
    if (await f.waits(mon, run, p2, p1)) { wait = "문장"; r1 = await f.commit(c1); const r = await run; if (r.error) { r2 = f.told(r); await c2.query("ROLLBACK"); } else r2 = await f.commit(c2); }
    else { assert.ifError((await run).error); const last = f.commit(c2); if (await f.waits(mon, last, p2, p1)) wait = "COMMIT"; r1 = await f.commit(c1); r2 = await last; }
    const [closing, partner] = mode === "종료 먼저" ? [r1, r2] : [r2, r1]; return { row: [wait, closing, partner, await left(p)], p };
  }
  const none = "종료 세션0 연결0 OIDC0 기기0", still = "종료 세션0 연결0 OIDC1 기기0", open = "종료 안 됨 세션1 연결1 OIDC1 기기0", unlinked = "23514 so_auth_current_connection: 종료/연결 불명 또는 무효", atomic = "23514 so_auth_closure_atomic: 첫 효력/회수/배정 원자성 위반";
  const again = "종료 안 됨 세션1 연결1 OIDC0 기기0", relink = "23514 so_auth_closure_accept: 현재 연결 판 귀속 필요";
  // [고치기 전, 고친 뒤]. 하나만 적은 줄은 둘이 같다.
  const expected: Record<string, Record<Mode, string[][]>> = {
    "새 세션": { 쥠: [["문장", saved, saved, none]], 검사까지: [["문장", saved, saved, none]], "종료 먼저": [["문장", saved, unlinked, none]] },
    "다시 연결": { 쥠: [["문장", relink, saved, again]], 검사까지: [["문장", relink, saved, again]], "종료 먼저": [["문장", saved, "23514 so_auth_connection_snapshot: 종료 중 재연결 금지", none]] },
    "기기 등록": { 쥠: [["문장", saved, saved, none]], 검사까지: [["문장", saved, saved, none]], "종료 먼저": [["문장", saved, "23514 so_account_admission_guard: 종료/연결 불명 신규 인수 차단", none]] },
    "알림 구독": { 쥠: [["안 기다림", saved, saved, none]], 검사까지: [["문장", saved, saved, none], ["안 기다림", saved, saved, none]], "종료 먼저": [["COMMIT", saved, saved, none], ["안 기다림", saved, saved, none]] },
    "OIDC, users 먼저": { 쥠: [["문장", saved, saved, none]], 검사까지: [["문장", saved, saved, none]], "종료 먼저": [["문장", saved, saved, still]] },
    "OIDC만": { 쥠: [["안 기다림", saved, saved, still]], 검사까지: [["문장", saved, saved, none], ["안 기다림", saved, saved, still]], "종료 먼저": [["COMMIT", saved, saved, still], ["안 기다림", atomic, saved, open]] },
  };
  for (const [name, act] of Object.entries(acts)) for (const mode of ["쥠", "검사까지", "종료 먼저"] as const) for (const [n, lock] of twice.entries()) {
    await use(lock); const { row, p } = await against(act, mode), want = expected[name]![mode]; assert.deepEqual(row, want[n] ?? want[0], `${name} ${mode} ${lock}`);
    // 종료가 거부된 뒤 다시 누르면 그 거래까지 끝낸다. 남은 거래로는 세션을 만들지 못한다.
    if (row[1] === atomic) { await P.query("BEGIN"); await f.closeAccount(P, p.session); assert.equal(await f.commit(P), saved); assert.equal(await left(p), none); }
    if (row[3] === still) { await X.query("BEGIN"); const r = await f.outcome(f.login(X, p.u, policy, "owner")); assert.equal(f.told(r), unlinked); await X.query("ROLLBACK"); }
  }
  out("AL04 계정 종료와 새 세션·다시 연결·기기 등록·알림 구독·OIDC가 겹친 18가지를 고치기 전과 나란히: 종료된 사용자에게 산 세션·연결·회수하지 않은 기기 0. OIDC가 users를 먼저 잠그지 않고 먼저 commit할 때만 종료가 23514로 거부되고 다시 누르면 끝남");

  // AL05 users를 먼저 잠그지 않은 로그인 거래와 종료. 쓴 순서와 commit 순서를 모두 바꾼다. 고친 뒤에 달라지는 것은 거래가 먼저 commit할 때 하나다.
  for (const [n, lock] of twice.entries()) for (const wrote of ["거래", "종료"]) for (const committed of ["거래", "종료"]) { await use(lock);
    const p = await f.person(db, policy), label = `${lock} 먼저 씀 ${wrote} 먼저 commit ${committed}`, close: f.Run = c => f.closeAccount(c, p.session), trade: f.Run = c => oidc(c, p, false); await X.query("BEGIN"); await P.query("BEGIN");
    if (wrote === "거래") { await trade(X); await close(P); } else { await close(P); await trade(X); }
    let closed: string, traded: string;
    if (committed === "종료") { closed = await f.commit(P); traded = await f.commit(X); }
    else { const last = f.commit(X); assert.equal(await f.waits(mon, last, xp, pp), n === 0, label); closed = await f.commit(P); traded = await last; }
    const refused = n === 1 && committed === "거래"; assert.deepEqual([closed, traded, await left(p)], refused ? [atomic, saved, open] : [saved, saved, still], label);
    if (refused) { await P.query("BEGIN"); await close(P); assert.equal(await f.commit(P), saved, label); assert.equal(await left(p), none, label); } }
  out("AL05 users를 먼저 잠그지 않은 로그인 거래와 종료(쓴 순서 2 × commit 순서 2): 거래가 먼저 commit하면 전에는 기다렸다가 종료와 거래가 모두 남았고, 이제는 종료가 23514로 거부되고 다시 누르면 거래까지 끝남. 종료가 먼저 commit하면 두 판이 같음");

  // AL06 세션 회수(로그아웃)와 새 로그인. 회수는 그 세션 하나만 끝낸다.
  for (const lock of twice) for (const first of ["로그인", "로그아웃"]) { await use(lock);
    const p = await f.person(db, policy), login: f.Run = c => f.login(c, p.u, policy, "owner"), logout: f.Run = async c => { await f.context(c, p.u, policy); await c.query("SELECT so_logout_owner_session($1)", [p.session.session]); };
    await X.query("BEGIN"); await (first === "로그인" ? login : logout)(X); await P.query("BEGIN"); const run = f.outcome((first === "로그인" ? logout : login)(P)); assert(await f.waits(mon, run, pp, xp), `${lock} ${first}`);
    assert.equal(await f.commit(X), saved); assert.ifError((await run).error); assert.equal(await f.commit(P), saved);
    assert.deepEqual((await db.query("SELECT count(*) FILTER (WHERE revoked_at IS NULL)::int live,count(*)::int n,bool_or(revoked_at IS NOT NULL AND id=$2) own FROM seller_sessions WHERE user_id=$1", [p.u.user, p.session.session])).rows[0], { live: 1, n: 2, own: true });
    await P.query("BEGIN"); assert.match(f.told(await f.outcome(f.sign(P, p.session))), /^42501 so_assert_auth_access: 목적/); await P.query("ROLLBACK"); }
  out("AL06 로그아웃과 새 로그인의 두 순서: 서로 기다리고 누른 세션만 끝남. 고치기 전과 같음");

  // AL07 판매자의 대표를 바꾸는 쓰기. 부르는 함수와 서버가 없어 owner 역할로만 흉내 낸다.
  for (const [n, lock] of twice.entries()) for (const first of ["바꿈", "종료"]) { await use(lock);
    await db.query("BEGIN"); const p = { u: await f.subject(db, policy) }, next = await f.subject(db, policy, false); await db.query("COMMIT");
    const change: f.Run = async c => { await c.query("SET LOCAL ROLE sellerorder_owner"); await c.query("UPDATE sellers SET owner_user_id=$1 WHERE id=$2", [next.user, p.u.seller]); };
    // 새 대표가 될 사람은 판매자가 없어 카카오 해제로 끝낸다(verify DB의 합성 배정).
    const close: f.Run = async c => { await c.query("SET LOCAL ROLE sellerorder_owner"); const at = new Date(), inbox = await f.insert(c, "kakao_unlink_inbox", { user_id: next.user, provider_app_ref: "G11-합성", observed_connection_id: next.connection, observed_generation: 1, referrer_type: "UNLINK_FROM_APPS", first_received_at: at, last_received_at: at, assignment_state: "ambiguous" });
      const closure = await f.insert(c, "account_closure_requests", { user_id: next.user, kakao_connection_id: next.connection, connection_generation: 1, source: "webhook", state: "accepted", device_revoke_state: "not_required", provider_unlink_state: "pending", ledger_apply_state: "pending", requested_at: at });
      await c.query("UPDATE kakao_unlink_inbox SET assignment_state='assigned',assigned_connection_id=$1,closure_request_id=$2,association_evidence_ref='합성 근거',verified_at=clock_timestamp(),verification_revision='synthetic_fixture_v1' WHERE id=$3", [next.connection, closure, inbox]); };
    const dp = await f.pid(db); await owner.query("BEGIN"); await db.query("BEGIN"); const [one, two] = first === "바꿈" ? [change, close] : [close, change]; await one(owner); assert.ifError((await f.outcome(two(db))).error);
    const last = f.commit(db), waited = await f.waits(mon, last, dp, op); assert.equal(waited, first === "종료" && n === 0, `${lock} ${first}`); assert.deepEqual([await f.commit(owner), await last], [saved, saved]);
    assert.deepEqual((await db.query("SELECT s.owner_user_id=u.id moved,u.withdrawn_at IS NOT NULL closed FROM sellers s,users u WHERE s.id=$1 AND u.id=$2", [p.u.seller, next.user])).rows[0], { moved: true, closed: true }); }
  // 옛 대표가 한 번이라도 로그인했으면 fk_253이 막는다. 잠금과 상관없다.
  for (const lock of twice) { await use(lock); const p = await f.person(db, policy); await db.query("BEGIN"); const next = await f.subject(db, policy, false); await db.query("COMMIT; BEGIN; SET LOCAL ROLE sellerorder_owner");
    await db.query("UPDATE sellers SET owner_user_id=$1 WHERE id=$2", [next.user, p.u.seller]); assert.match(await f.commit(db), /^23503 .*"fk_253"/); }
  out("AL07 대표를 바꾸는 쓰기와 새 대표의 종료 두 순서: 고치기 전에도 막지 않았고 남는 자료가 같음. 옛 대표의 세션이 있으면 두 판 모두 23503(대표를 바꾸는 함수와 서버는 없음)");

  const channel = async (u: { seller: string | null }) => { await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); const source = await f.insert(db, "sales_sources", { seller_id: u.seller, kind: "toss", label: "합성" }), link = await f.insert(db, "channel_connections", { seller_id: u.seller, sales_source_id: source, provider: "toss", external_account_id: f.id(), credential_generation: 1, state: "미연결" }); await db.query("COMMIT"); return link; };
  const enqueue = async (c: pg.Client, u: { seller: string | null }, link: string, at = new Date()) => {
    const job = await f.insert(c, "jobs", { seller_id: u.seller, connection_id: link, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", scheduled_at: at, available_at: at, idempotency_key: f.id(), policy_revision: "합성", state: "예약됨", input_revision: 0 });
    await f.insert(c, "job_input_snapshots", { seller_id: u.seller, job_id: job, input_revision: 0, kind: "order.collect", policy_revision: "합성", initial_scheduled_at: at, read_deadline_at: new Date(at.getTime() + 1800000), enqueue_cause: "scheduled", query_start: new Date(at.getTime() - 3600000), query_end: at, status_policy_revision: "합성" }); return job;
  };
  // AL08 종료가 users를 쥐고 임대를 기다리는데, 임대를 끝내던 작업이 commit에서 users를 기다린다.
  for (const lock of twice) { await use(lock); const p = await f.person(db, policy), at = new Date();
    const link = await channel(p.u); await db.query("BEGIN"); await f.context(db, p.u, policy, "sellerorder_owner"); const job = await enqueue(db, p.u, link, at);
    const lease = await f.insert(db, "account_leases", { seller_id: p.u.seller, connection_id: link, job_id: job, generation: 1, recovery_epoch: 1, lease_token_hash: null, expires_at: new Date(at.getTime() + 600000), external_write_uncertain: false }); await db.query("COMMIT");
    await W.query("BEGIN"); await f.seller(W, p.u); await W.query("UPDATE account_leases SET expires_at=expires_at-interval '1 minute' WHERE id=$1", [lease]); await raw(W, "desktop_push_subscriptions", push(p.u.user, p.u.seller));
    await P.query("BEGIN"); const closing = f.outcome(f.closeAccount(P, p.session)); assert(await f.waits(mon, closing, pp, wp)); const stored = await f.commit(W), r = await closing, closed = r.error ? f.told(r) : await f.commit(P); if (r.error) await P.query("ROLLBACK");
    assert.deepEqual(split([stored, closed]), split(lock === "UPDATE" ? [saved, dead] : [saved, saved]), lock); }
  out("AL08 임대를 끝내며 users를 가리키는 행을 넣던 작업과 계정 종료: FOR UPDATE는 40P01, 고친 뒤에는 둘 다 저장됨");

  // AL09 고치지 않은 것: 작업을 새로 맡는 표의 검사는 users를 FOR SHARE로 잡아 인증과 그대로 부딪친다. 상품주문보다 먼저 넣으면 교착이 없다.
  const shopLink = await channel(a), job: f.Run = c => enqueue(c, a, shopLink);
  for (const lock of twice) for (const jobFirst of [false, true]) { await use(lock); const o = await b.make(a, "manual", "발주전송됨"); await W.query("BEGIN"); await f.seller(W, a); let stored: string, request: string;
    if (jobFirst) { await job(W); await P.query("BEGIN"); const asked = f.outcome(f.sign(P, s.session)); assert(await f.waits(mon, asked, pp, wp)); await f.roots(W, o.item); stored = await f.commit(W); assert.ifError((await asked).error); request = await f.commit(P); }
    else { await f.roots(W, o.item); await P.query("BEGIN"); await f.sign(P, s.session); await P.query("SET LOCAL ROLE sellerorder_app"); await P.query("SELECT set_config('app.seller_id',$1,true)", [a.seller]); const asked = f.outcome(f.roots(P, o.item)); assert(await f.waits(mon, asked, pp, wp));
      const w = await f.outcome(job(W)); if (w.error) { stored = f.told(w); await W.query("ROLLBACK"); } else stored = await f.commit(W); const r = await asked; if (r.error) { request = f.told(r); await P.query("ROLLBACK"); } else request = await f.commit(P); }
    assert.deepEqual(split([stored, request]), split(jobFirst ? [saved, saved] : [saved, dead]), `${lock} ${jobFirst}`); }
  out("AL09 남은 엇갈림: 상품주문을 잠근 뒤 FOR SHARE로 users를 잡는 표(jobs)에 넣으면 고친 뒤에도 40P01, 상품주문보다 먼저 넣으면 교착 없음");

  // AL10 변이. 잠금을 되돌리거나 더 약하게 하면 위의 두 성질 가운데 하나가 깨진다.
  const seen: Record<string, string> = {};
  for (const lock of ["NO KEY UPDATE", "UPDATE", "SHARE", "KEY SHARE", "없음"] as const) { await use(lock); const o = await b.make(a, "manual", "발주전송됨"), r = await cross(o.item, c => b.ship(c, a, o.run, day(3)), "저장 먼저"); seen[lock] = `${r.includes(dead) ? "교착" : "둘 다 저장"}, ${await serial() ? "한 줄" : "나란히"}`; }
  assert.deepEqual(seen, { "NO KEY UPDATE": "둘 다 저장, 한 줄", UPDATE: "교착, 한 줄", SHARE: "둘 다 저장, 나란히", "KEY SHARE": "둘 다 저장, 나란히", 없음: "둘 다 저장, 나란히" });
  await use("NO KEY UPDATE"); assert.equal(await f.definition(db), original);
  out("AL10 변이 넷(FOR UPDATE, FOR SHARE, FOR KEY SHARE, 잠금 없음)을 모두 잡음");

  // AL11 users를 가리키는 외래 키의 목록과 미룬 검사 여부. 늘거나 바뀌면 DB.md §35.4를 다시 본다.
  const keys = (await db.query("SELECT conname n,conrelid::regclass::text||'.'||(SELECT string_agg(attname,',' ORDER BY attnum) FROM pg_attribute WHERE attrelid=conrelid AND attnum=ANY(conkey)) c,condeferred d FROM pg_constraint WHERE contype='f' AND confrelid='users'::regclass ORDER BY 1")).rows;
  assert.equal(keys.length, 26); assert.deepEqual(keys.filter(k => !k.d).map(k => k.n), ["auth_access_gates_user_id_fkey", "local_identity_verifications_user_id_fkey", "reconsent_command_receipts_user_id_fkey"]);
  const { readFile } = await import("node:fs/promises"), doc = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), section = doc.slice(doc.indexOf("### 35.4"), doc.indexOf("### 35.5"));
  for (const k of keys) assert(section.includes(`\`${k.n}\` \`${k.c}\``), `DB.md §35.4에 없음: ${k.n} ${k.c}`);
  out("AL11 users를 가리키는 외래 키 26개(미룬 검사 23, 문장 끝 3)가 DB.md §35.4의 목록과 같음");
} finally { await e.close(); }
