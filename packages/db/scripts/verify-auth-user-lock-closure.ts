import assert from "node:assert/strict";
import type pg from "pg";
import * as f from "./auth-user-lock-fixture.ts";
import { day } from "./cancel-close-fixture.ts";
import { environment } from "./g11-test-env.ts";

// T277-317 계정 종료와 가입이 commit에서 users를 다시 잠그는 so_signup_guard(DB.md §35.2). main, 인증 함수 하나만 낮춘 판, 둘 다 낮춘 판을 나란히 돌린다. 격리 PG17 전용.
const e = await environment("authuserlockclosure"), out = (text: string) => process.stdout.write(`통과 ${text}\n`);
try {
  await e.migrate();
  const db = await e.client(), mon = await e.client(), app = await e.client("sellerorder_app"), C = await e.client("sellerorder_app"), D = await e.client("sellerorder_app"), P = await e.client("sellerorder_auth"), X = await e.client("sellerorder_auth"), A = await e.client(), B = await e.client();
  for (const c of [db, C, D, P, X, A, B]) await c.query("SET lock_timeout='20s'");
  const [cp, dp, pp, xp, ap, bp] = await Promise.all([C, D, P, X, A, B].map(f.pid)) as [number, number, number, number, number, number];
  const auth = await f.definition(db), signup = await f.definition(db, "so_signup_guard()"), saved = "저장됨", dead = "40P01 deadlock detected";
  const versions = { main: ["UPDATE", "UPDATE"], 하나: ["NO KEY UPDATE", "UPDATE"], 둘: ["NO KEY UPDATE", "NO KEY UPDATE"] } as const, names = ["main", "하나", "둘"] as const;
  type Version = (typeof names)[number];
  const use = async (v: Version) => { await f.lockWith(db, auth, versions[v][0]); await f.signupWith(db, signup, versions[v][1]); };
  const finish = async (c: pg.Client, r: Awaited<ReturnType<typeof f.outcome>>) => { if (!r.error) return f.commit(c); await c.query("ROLLBACK"); return f.told(r); };

  const job = async (c: pg.Client, seller: string | null, link: string) => { const at = new Date();
    const key = await f.insert(c, "jobs", { seller_id: seller, connection_id: link, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", scheduled_at: at, available_at: at, idempotency_key: f.id(), policy_revision: "합성", state: "예약됨", input_revision: 0 });
    await f.insert(c, "job_input_snapshots", { seller_id: seller, job_id: key, input_revision: 0, kind: "order.collect", policy_revision: "합성", initial_scheduled_at: at, read_deadline_at: new Date(at.getTime() + 1800000), enqueue_cause: "scheduled", query_start: new Date(at.getTime() - 3600000), query_end: at, status_policy_revision: "합성" }); return key; };
  /** 종료할 대표마다 새로 만든다. 주문, 임대, 기기가 하나씩 있다. */
  async function make() {
    const s = await f.shop(db, app), { a } = s, order = await s.b.make(a, "manual", "발주전송됨"); await db.query("BEGIN"); await f.context(db, a, s.policy, "sellerorder_owner");
    const source = await f.insert(db, "sales_sources", { seller_id: a.seller, kind: "toss", label: "합성" }), link = await f.insert(db, "channel_connections", { seller_id: a.seller, sales_source_id: source, provider: "toss", external_account_id: f.id(), credential_generation: 1, state: "미연결" });
    const lease = await f.insert(db, "account_leases", { seller_id: a.seller, connection_id: link, job_id: await job(db, a.seller, link), generation: 1, recovery_epoch: 1, lease_token_hash: null, expires_at: new Date(Date.now() + 600000), external_write_uncertain: false });
    const device = await f.insert(db, "runner_devices", { seller_id: a.seller, public_key: f.id(), key_generation: 1, device_name: "합성", os: "mac", app_version: "1", min_version_seen: "1", state: "연결됨" }); await db.query("COMMIT");
    return { ...s, order, link, lease, device };
  }
  type Made = Awaited<ReturnType<typeof make>>; type Act = (c: pg.Client, s: Made) => Promise<unknown>;
  const close: Act = async (c, s) => { await f.sign(c, s.session); await f.closeAccount(c, s.session); };
  const suppliers = (c: pg.Client, s: Made) => c.query("SELECT so_lock_mutation_roots(ARRAY['suppliers'],ARRAY[$1::uuid])", [s.a.supplier]);
  const shorten: Act = (c, s) => c.query("UPDATE account_leases SET expires_at=expires_at-interval '1 minute' WHERE id=$1", [s.lease]);
  const rename: Act = (c, s) => c.query("UPDATE runner_devices SET device_name='합성2' WHERE id=$1", [s.device]);
  const enqueue: Act = (c, s) => job(c, s.a.seller, s.link);
  const closed = "23514 so_account_admission_guard: 종료/연결 불명 신규 인수 차단";

  // AC01 보통 저장 셋. D는 공급처를 쥐고 종료가 쥔 행을 기다린다. C는 외래 키로 users를 확인한 뒤 공급처를 기다린다. 종료는 commit한다.
  const task: Act = (c, s) => f.insert(c, "exceptions", { seller_id: s.a.seller, kind: "template_required_missing", cause_domain: "order_item", cause_id: s.order.item, supplier_id: s.a.supplier, assignee_id: s.a.user, category: "발주", due_at: new Date(), immediate_action: false, state: "열림" });
  for (const [name, touch, late] of [["임대 단축", shorten, saved], ["기기 고침", rename, saved], ["새 작업", enqueue, closed]] as const) for (const v of names) for (const first of v === "하나" ? [false, true] : [false]) {
    await use(v); const s = await make(), label = `${name} ${v} 앞 잠금 ${first}`;
    await D.query("BEGIN"); await f.seller(D, s.a); await suppliers(D, s); await P.query("BEGIN"); await close(P, s);
    await C.query("BEGIN"); await f.seller(C, s.a); let store: Promise<string>;
    if (first) store = f.outcome(suppliers(C, s).then(() => task(C, s))).then(r => finish(C, r)); else { await task(C, s); store = f.commit(C); }
    // main에서는 C가 users에서 종료를 기다린다. 낮춘 판에서는 users를 지나 공급처에서 D를 기다린다.
    assert(await f.waits(mon, store, cp, v === "main" ? pp : dp), label);
    const third = f.outcome(touch(D, s)); assert(await f.waits(mon, third, dp, pp), label);
    const [closing, other, mine] = await Promise.all([f.commit(P), third.then(r => finish(D, r)), store]), all = [closing, other, mine];
    if (v === "하나" && !first) { assert.equal(all.filter(x => x === dead).length, 1, `${label} ${all}`); assert.equal(closing === dead || closing === saved, true); }
    else assert.deepEqual(all, [saved, late, saved], label);
  }
  out("AC01 세 세션의 보통 저장(앞 잠금 없이 넣은 예외, 공급처를 쥔 임대 단축·기기 고침·새 작업, 종료): main은 교착 없음, 인증 함수 하나만 낮추면 셋 다 40P01, 둘 다 낮추면 없음. 공급처를 먼저 잠그면 하나만 낮춰도 없음");

  // AC02 외래 키를 SET CONSTRAINTS로 먼저 당긴 뒤 종료가 쥔 행을 만지는 저장.
  const push: Act = (c, s) => { const v = { seller_id: s.a.seller, user_id: s.a.user, endpoint_hash: f.id(), encrypted_endpoint: Buffer.from("합성"), encrypted_p256dh: Buffer.from("합성"), encrypted_auth: Buffer.from("합성"), device_type: "pc", consented_at: new Date() }; return c.query(`INSERT INTO desktop_push_subscriptions(${Object.keys(v).join(",")}) VALUES(${Object.keys(v).map((_, i) => `$${i + 1}`).join(",")})`, Object.values(v)); };
  const trade: Act = async (c, s) => { await f.context(c, s.a, s.policy); const state = f.id(), cookie = f.id(), at = new Date(); await c.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)", [state, cookie]);
    const key = await f.insert(c, "oidc_login_transactions", { provider_app_ref: "G11-합성", state_hash: state, nonce_hash: f.id(), login_cookie_hash: cookie, issued_at: at, expires_at: new Date(at.getTime() + 600000), state: "pending" }); await c.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2", [s.a.user, key]); };
  const app1 = (act: Act): Act => async (c, s) => { await f.seller(c, s.a); await act(c, s); };
  const pulled: [string, pg.Client, number, Act, Act, string][] = [
    ["구독 뒤 새 작업", C, cp, app1(push), enqueue, closed], ["송장 뒤 임대 단축", C, cp, app1(async (c, s) => { await f.roots(c, s.order.item); await s.b.ship(c, s.a, s.order.run, day(3)); }), shorten, saved],
    ["구독 뒤 기기 고침", C, cp, app1(push), rename, saved], ["로그인 거래 뒤 새 세션", X, xp, trade, (c, s) => f.login(c, s.a, s.policy, "owner"), "23514 so_auth_current_connection: 종료/연결 불명 또는 무효"],
  ];
  for (const [name, c, pid, one, two, late] of pulled) for (const v of names) for (const pullFirst of [true, false]) {
    await use(v); const s = await make(), label = `${name} ${v} ${pullFirst ? "당김" : "종료"} 먼저`; await c.query("BEGIN"); await P.query("BEGIN");
    const pull = async () => { await one(c, s); await f.flush(c); }; let closing: string, partner: string;
    if (v === "main" && pullFirst) { await pull(); const run = f.outcome(close(P, s)); assert(await f.waits(mon, run, pp, pid), label); partner = await finish(c, await f.outcome(two(c, s))); closing = await finish(P, await run); assert.deepEqual([closing, partner], [saved, saved], label); continue; }
    if (v === "main") { await close(P, s); const run = f.outcome(pull()); assert(await f.waits(mon, run, pid, pp), label); closing = await f.commit(P); assert.ifError((await run).error); partner = await finish(c, await f.outcome(two(c, s))); }
    else { if (pullFirst) { await pull(); await close(P, s); } else { await close(P, s); await pull(); } const run = f.outcome(two(c, s)); assert(await f.waits(mon, run, pid, pp), label); [closing, partner] = await Promise.all([f.commit(P), run.then(r => finish(c, r))]); }
    if (v === "하나") assert.equal([closing, partner].filter(x => x === dead).length, 1, `${label} ${closing} ${partner}`); else assert.deepEqual([closing, partner], [saved, late], label);
  }
  out("AC02 외래 키를 먼저 당긴 저장 넷(구독 뒤 새 작업, 송장 뒤 임대 단축, 구독 뒤 기기 고침, 로그인 거래 뒤 새 세션) × 시작 순서 2: main은 교착 없음, 하나만 낮추면 여덟 다 40P01, 둘 다 낮추면 없음");

  // AC03 가입 검사가 잠근 뒤 읽는 두 표(동의, 판매자)를 다른 세션이 바꿀 때. 잠금을 뺀 변이도 함께 돌린다.
  await db.query("BEGIN"); const policy = await f.activate(db, "합성-가입"); await db.query("COMMIT");
  const incomplete = "23514 가입 완료에는 최신 필수 동의와 판매자 필요", together = "23514 판매자 생성과 가입 완료는 같은 transaction 필요";
  const event = (c: pg.Client, user: string, sequence: number, kind: string, version: string, action: string) => f.insert(c, "user_consent_events", { user_id: user, sequence, consent_kind: kind, policy_version: version, action, occurred_at: new Date() });
  const newcomer = async () => { await db.query("BEGIN"); const u = await f.subject(db, policy, false); await event(db, u.user, 1, "terms", policy.terms, "agree"); await event(db, u.user, 2, "privacy_processing", policy.privacy, "agree"); await db.query("COMMIT"); return u.user; };
  const complete = (user: string): f.Run => c => c.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [user]);
  const open = (user: string): f.Run => c => f.insert(c, "sellers", { owner_user_id: user, name: "합성", registered_at: new Date() });
  const join = (user: string): f.Run => async c => { await complete(user)(c); await open(user)(c); };
  const withdraw = (user: string): f.Run => c => event(c, user, 3, "terms", policy.terms, "decline");
  const give = (seller: string, to: string): f.Run => c => c.query("UPDATE sellers SET owner_user_id=$1 WHERE id=$2", [to, seller]);
  /** 옛 대표와 새 대표를 id 순서로 먼저 잠근 뒤 바꾼다(§35.6). */
  const giveLocked = (seller: string, from: string, to: string): f.Run => async c => { await c.query("SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE", [[from, to]]); await give(seller, to)(c); };
  const owner = async () => { const user = await newcomer(); await db.query("BEGIN"); await join(user)(db); await db.query("COMMIT"); return { user, seller: (await db.query("SELECT id FROM sellers WHERE owner_user_id=$1", [user])).rows[0].id as string }; };
  /** 먼저 한 쪽을 쥔 채(checked면 외래 키 검사까지) 뒤를 시작한다. 기다리면 먼저를 commit하고, 아니면 뒤를 먼저 끝낸다. */
  async function pair(one: f.Run, two: f.Run, checked = false) {
    for (const c of [A, B]) await c.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await one(A); if (checked) await f.flush(A);
    const run = f.outcome(two(B)); if (await f.waits(mon, run, bp, ap)) { const r1 = await f.commit(A); return ["문장", r1, await finish(B, await run)]; }
    const r = await run; assert.ifError(r.error); const last = f.commit(B), waited = await f.waits(mon, last, bp, ap); if (waited) { const r1 = await f.commit(A); return ["COMMIT", r1, await last]; } const r2 = await last; return ["안 기다림", await f.commit(A), r2];
  }
  const without = async (user: string) => (await db.query("SELECT signup_completed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sellers WHERE owner_user_id=u.id) bad FROM users u WHERE id=$1", [user])).rows[0].bad as boolean;
  const guards = [...names, "뺌"] as const, guard = async (g: (typeof guards)[number]) => { await use(g === "뺌" ? "둘" : g); if (g === "뺌") await f.signupWith(db, signup, "없음"); };
  for (const g of guards) { await guard(g); let u = await newcomer();
    assert.deepEqual(await pair(withdraw(u), join(u)), ["문장", saved, incomplete], g); u = await newcomer(); assert.deepEqual(await pair(withdraw(u), join(u), true), ["문장", saved, incomplete], g);
    u = await newcomer(); assert.deepEqual(await pair(join(u), withdraw(u)), ["문장", saved, saved], g); u = await newcomer(); assert.deepEqual(await pair(join(u), withdraw(u), true), ["문장", saved, saved], g);
    u = await newcomer(); assert.deepEqual(await pair(open(u), complete(u)), ["안 기다림", together, incomplete], g); u = await newcomer(); assert.deepEqual(await pair(complete(u), open(u)), ["안 기다림", incomplete, together], g); }
  out("AC03 가입과 다른 세션의 동의 철회·판매자 추가를 두 순서로: 세 판과 잠금을 뺀 변이가 모두 같음. 철회가 먼저면 가입이 기다렸다가 23514, 가입이 먼저면 철회가 기다렸다가 저장");

  // AC04 남의 판매자를 넘겨받는 것과 자기 판매자를 만들지 않는 가입. 대표를 바꾸는 함수와 서버는 없어 owner 역할로 흉내 낸다.
  for (const g of guards) { await guard(g); const low = g === "둘" || g === "뺌"; let u = await newcomer(), o = await owner();
    assert.deepEqual(await pair(give(o.seller, u), complete(u), true), low ? ["안 기다림", saved, incomplete] : ["COMMIT", saved, saved], g); assert.equal((await db.query("SELECT signup_completed_at IS NOT NULL d FROM users WHERE id=$1", [u])).rows[0].d, !low);
    if (low) { await A.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await complete(u)(A); assert.equal(await f.commit(A), saved, "거부된 가입을 다시 하면 저장됨"); } assert.equal(await without(u), false);
    u = await newcomer(); o = await owner(); assert.deepEqual(await pair(giveLocked(o.seller, o.user, u), complete(u), true), ["문장", saved, saved], g); assert.equal(await without(u), false);
    u = await newcomer(); o = await owner(); assert.deepEqual(await pair(complete(u), give(o.seller, u)), ["안 기다림", saved, saved], g);
    u = await newcomer(); o = await owner(); assert.deepEqual(await pair(give(o.seller, u), async c => { await c.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [u]); await complete(u)(c); }, true), ["문장", saved, saved], `${g} 서버처럼 먼저 FOR UPDATE`); }
  out("AC04 판매자를 넘겨받는 중의 가입: main과 하나만 낮춘 판은 기다렸다가 저장, 둘 다 낮춘 판은 23514로 거부되고 다시 하면 저장. 넘기는 쪽이 두 대표를 먼저 잠그거나 가입이 users를 먼저 FOR UPDATE로 잡으면 네 판 모두 기다렸다가 저장");

  // AC05 전부터 있던 빈틈. 넘겨받은 판매자를 도로 넘기는 것과 가입이 겹치면 판매자 없는 가입이 남는다. 이 판이 만든 것이 아니다.
  const received = async () => { const u = await newcomer(), o = await owner(); await db.query("BEGIN"); await give(o.seller, u)(db); await db.query("COMMIT"); return { u, o }; };
  for (const g of guards) { await guard(g); for (const back of [true, false]) { const { u, o } = await received(), r = back ? await pair(give(o.seller, o.user), complete(u), true) : await pair(complete(u), give(o.seller, o.user), true); assert.deepEqual(r, ["안 기다림", saved, saved], g); assert.equal(await without(u), true, g); }
    const { u, o } = await received(); assert.deepEqual(await pair(giveLocked(o.seller, u, o.user), complete(u), true), ["문장", saved, incomplete], g); assert.equal(await without(u), false); }
  out("AC05 넘겨받은 판매자를 도로 넘기는 것과 가입의 두 순서: 네 판 모두 판매자 없는 가입이 남음(전부터 있던 빈틈). 도로 넘기는 쪽이 두 대표를 먼저 잠그고 먼저 하면 가입이 23514");

  // AC06 users를 FOR UPDATE로 잡는 DB 함수는 없다. 더하면 종료의 잠금이 다시 올라 교착이 돌아올 수 있다.
  const strong = async () => ((await db.query("SELECT proname n,prosrc s FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY 1")).rows as { n: string; s: string }[])
    .filter(x => x.s.replace(/--.*$/gm, "").split(";").some(q => /\b(from|join)\s+(only\s+)?(public\.)?"?users\b/i.test(q) && /\bfor\s+update\b/i.test(q))).map(x => x.n);
  await use("main"); assert.deepEqual(await strong(), ["so_auth_lock_user", "so_signup_guard"]); await use("하나"); assert.deepEqual(await strong(), ["so_signup_guard"]);
  await use("둘"); assert.deepEqual(await strong(), [], "DB.md §35.2를 다시 본다"); assert.equal(await f.definition(db), auth); assert.equal(await f.definition(db, "so_signup_guard()"), signup);
  assert.deepEqual((await db.query("SELECT tgrelid::regclass::text||' '||tgname t FROM pg_trigger WHERE tgfoid='so_signup_guard()'::regprocedure")).rows.map(r => r.t), ["users signup_complete"], "가입 검사는 자기가 쓴 users 행만 다시 잠근다");
  out("AC06 users를 FOR UPDATE로 잡는 DB 함수 0개(main 2, 하나만 낮추면 1), so_signup_guard를 부르는 trigger는 users의 signup_complete 하나");
} finally { await e.close(); }
