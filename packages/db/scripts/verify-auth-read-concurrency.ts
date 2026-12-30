import assert from "node:assert/strict";
import type pg from "pg";
import { submit } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { begin, body, check, f, loosen, mutate, NAMES, READ, revokes, SNAPSHOT, source, STRONG, work, type Iso, type One } from "./auth-read-access-fixture.ts";

// T277-381 읽기·저장과 권한을 빼앗는 일의 두 세션(DB.md §38.5). 기다렸는지는 시간이 아니라 pg_blocking_pids로, 결과는 오류 번호와 문구로 가린다. 격리 PG17 전용.
const e = await environment("authreadconcurrency"), out = (text: string) => process.stdout.write(`통과 ${text}\n`), saved = "저장됨";
try {
  await e.migrate(); const db = await e.client(), mon = await e.client(), R = await e.client("sellerorder_auth"), S = await e.client("sellerorder_auth"), V = await e.client("sellerorder_auth"), Q = await e.client("sellerorder_auth"), O = await e.client(), W = await e.client();
  const all = [R, S, V, Q, O, W], pids = new Map<pg.Client, number>(); for (const c of all) { await c.query("SET lock_timeout='15s'"); pids.set(c, await f.pid(c)); } const pid = (c: pg.Client) => pids.get(c)!;
  // 기다리다 교착을 알아채는 시간만 줄인다. 교착이 나는지는 바뀌지 않는다.
  for (const c of all) if (c === O || c === W) await c.query("SET deadlock_timeout='200ms'");
  await db.query("BEGIN"); const policy = await f.activate(db, "합성-판-1"); await db.query("COMMIT"); const kinds = revokes(policy);
  const person = async () => { if ((await f.policyOf(db)).revision !== policy.revision) { await db.query("BEGIN"); await f.activate(db, policy.revision); await db.query("COMMIT"); } return f.person(db, policy); };
  const waits = (run: Promise<unknown>, waiter: pg.Client, blocker: pg.Client) => f.waits(mon, run, pid(waiter), pid(blocker)), side = (name: string) => kinds[name]!.by === "auth" ? V : O;
  /** 끝난 말. 오류면 되돌린다. */
  const end = async (c: pg.Client, r: { error: Error | undefined }) => { if (!r.error) return f.commit(c); await c.query("ROLLBACK"); return f.told(r); };
  /** 서버처럼 40001이면 처음부터 다시 한 결과까지 본다. */
  const settle = async (c: pg.Client, p: One, iso: Iso, sql: string, r: { error: (Error & { code?: string }) | undefined }) => { if (r.error?.code !== "40001") { if (r.error) await c.query("ROLLBACK"); return r.error ? f.told(r) : "통과"; } await c.query("ROLLBACK"); await begin(c, iso); const z = await outcome(check(c, p, sql)); if (z.error) await c.query("ROLLBACK"); return z.error ? f.told(z) : "통과"; };
  /** 읽기가 기다리지 않고 확인을 마친다. */
  const free = async (c: pg.Client, p: One, holder: pg.Client) => { const r = outcome(check(c, p, READ)); assert.equal(await waits(r, c, holder), false); assert.ifError((await r).error); };
  const refused = /^(42501|23514|55000) /;

  // AY01 다섯 쌍. 저장은 상호를 고치는 저장까지 본다.
  { const p = await person(), rename = (c: pg.Client) => c.query("UPDATE sellers SET business_name='합성' WHERE id=$1", [p.u.seller]);
    for (const iso of ["RR", "RC"] as const) for (const [name, one, two, waiting] of [["읽기×읽기", READ, READ, false], ["읽기×저장", READ, STRONG, false], ["저장×읽기", STRONG, READ, false], ["저장×저장", STRONG, STRONG, true]] as const) {
      await begin(R, one === READ ? iso : "RC"); await check(R, p, one); if (one === STRONG) await rename(R); await begin(S, two === READ ? iso : "RC"); const run = outcome((async () => { await check(S, p, two); if (two === STRONG) await rename(S); })()); assert.equal(await waits(run, S, R), waiting, `${name} ${iso}`);
      if (waiting) assert.equal(await f.commit(R), saved); assert.ifError((await run).error); await body(S, p); if (!waiting) { await body(R, p); assert.equal(await f.commit(R), saved); } assert.equal(await f.commit(S), saved); }
    const five = [R, S, V, Q, W]; for (const c of five) { await begin(c, "RR"); await check(c, p, c === W ? SNAPSHOT : READ); } assert.equal((await mon.query("SELECT count(*)::int n FROM pg_locks WHERE NOT granted AND pid=ANY($1)", [five.map(pid)])).rows[0].n, 0); for (const c of five) { await work(c, p, c === W ? SNAPSHOT : READ); assert.equal(await f.commit(c), saved); } }
  out("AY01 읽기끼리, 읽기와 저장(상호 저장)은 두 순서 모두 함께 가고 저장끼리는 한 줄. 읽기 다섯을 함께 열어도 기다리지 않음");

  // AY02 빼앗는 일 × 읽기·저장 × 순서 셋. 빼앗긴 뒤에 지나간 것이 있으면 이름을 모은다.
  await loosen(db); type Cell = [string, Iso, string]; const PEERS: Cell[] = [["읽기", "RC", READ], ["읽기", "RR", SNAPSHOT], ["저장", "RC", STRONG]];
  async function matrix(peers: Cell[], names = Object.keys(kinds)) {
    const leaked: string[] = []; let cells = 0;
    for (const name of names) for (const [who, iso, sql] of peers) { const X = side(name), run = kinds[name]!.run;
      { // 읽기나 저장이 먼저
        const p = await person(); await begin(R, iso); await check(R, p, sql); await X.query("BEGIN"); const r = outcome(run(X, p)); cells++;
        if (await waits(r, X, R)) { await work(R, p, sql); assert.equal(await f.commit(R), saved, name); assert.equal(await end(X, await r), saved, name); } else { assert.equal(await end(X, await r), saved, name); leaked.push(`${name} ${who} ${iso} 먼저`); await R.query("ROLLBACK"); } }
      { // 빼앗는 일이 먼저, 아직 commit 전
        const p = await person(); await X.query("BEGIN"); await run(X, p); await begin(R, iso); const r = outcome(check(R, p, sql)); cells++; if (!await waits(r, R, X)) await r; assert.equal(await f.commit(X), saved, name); const z = await settle(R, p, iso, sql, await r); if (z === "통과") { leaked.push(`${name} ${who} ${iso} 뒤`); await R.query("ROLLBACK"); } else assert.match(z, refused, `${name} ${who}`); }
      if (iso === "RR") { // 스냅숏을 먼저 뜨고, 빼앗는 일이 끝난 뒤 확인
        const p = await person(); await begin(R, iso); await R.query("SELECT 1"); await X.query("BEGIN"); await run(X, p); assert.equal(await f.commit(X), saved, name); cells++; const z = await settle(R, p, iso, sql, await outcome(check(R, p, sql))); if (z === "통과") { leaked.push(`${name} ${who} ${iso} 스냅숏 먼저`); await R.query("ROLLBACK"); } else assert.match(z, refused, `${name} ${who}`); } }
    return { leaked, cells };
  }
  { const { leaked, cells } = await matrix(PEERS); assert.deepEqual(leaked, []); out(`AY02 빼앗는 일 ${Object.keys(kinds).length}가지 × 읽기 둘·저장, 순서까지 ${cells}칸: 먼저 온 쪽이 끝나기를 기다리고, 빼앗긴 뒤 지나간 것 0`); }

  // AY03 옛 서버의 읽기(저장용 확인을 RR로 부름)와 새 서버의 읽기가 함께 도는 동안. 옛 읽기의 구멍 넷은 이 판 전부터 있던 것이다. 동의 철회는 재동의에서 필수 동의를 거절하는 서버의 길로 지금도 난다(DB.md §38.6).
  const OLD: Cell[] = [["옛 읽기", "RC", STRONG], ["옛 읽기", "RR", STRONG]], HOLES = ["필수 동의 철회", "개인정보 동의 철회", "연결 해제 통지", "동의 기록 삭제"], KNOWN = HOLES.flatMap(k => [`${k} 옛 읽기 RR 뒤`, `${k} 옛 읽기 RR 스냅숏 먼저`]).sort();
  { const leaked: string[] = []; let cells = 0;
    for (const name of Object.keys(kinds)) for (const [who, oi, os] of OLD) for (const [, ni, ns] of PEERS.slice(0, 2)) for (const oldFirst of [true, false]) { const X = side(name), run = kinds[name]!.run; cells++;
      { // 둘 다 확인을 마친 뒤: 하나만 끝나서는 빼앗지 못한다
        const p = await person(), order: [pg.Client, Iso, string][] = oldFirst ? [[R, oi, os], [S, ni, ns]] : [[S, ni, ns], [R, oi, os]]; for (const [c, iso, sql] of order) { await begin(c, iso); await check(c, p, sql); } await X.query("BEGIN"); let done = false; const r = outcome(run(X, p)).then(x => { done = true; return x; }); const [[first, , one], [last, , two]] = order as [[pg.Client, Iso, string], [pg.Client, Iso, string]];
        const blockers = async () => { for (let n = 0; n < 300; n++) { const b = (await mon.query("SELECT pg_blocking_pids($1) b", [pid(X)])).rows[0].b as number[]; if (b.length || done) return b; await mon.query("SELECT pg_sleep(0.01)"); } return []; };
        assert((await blockers()).length, `${name}: 둘을 기다림`); await work(first, p, one); assert.equal(await f.commit(first), saved); await mon.query("SELECT pg_sleep(0.01)"); assert.deepEqual(await blockers(), [pid(last)], `${name}: 남은 하나를 기다림`); await work(last, p, two); assert.equal(await f.commit(last), saved); assert.equal(await end(X, await r), saved, name); }
      { // 빼앗는 일이 먼저: 둘 다 기다렸다가 거부된다
        const p = await person(); await X.query("BEGIN"); await run(X, p); await begin(R, oi); await begin(S, ni); const a = outcome(check(R, p, os)), b = outcome(check(S, p, ns)); assert(await waits(a, R, X), `${name} 옛 읽기`); assert(await waits(b, S, X), `${name} 새 읽기`); assert.equal(await f.commit(X), saved);
        // 옛 확인은 사용자 행을 쥐므로 새 확인보다 먼저 끝낸다.
        const z = await settle(R, p, oi, os, await a); if (z === "통과") { leaked.push(`${name} ${who} ${oi} 뒤`); await R.query("ROLLBACK"); } else assert.match(z, refused); assert.match(await settle(S, p, ni, ns, await b), refused, `${name} 새 읽기`); } }
    assert.deepEqual([...new Set(leaked)].sort(), KNOWN.filter(k => k.endsWith(" 뒤"))); const alone = await matrix(OLD); assert.deepEqual(alone.leaked.sort(), KNOWN);
    out(`AY03 옛 읽기와 새 읽기를 섞은 ${cells}조합: 빼앗는 일은 둘 다 끝나야 가고, 새 읽기가 빼앗긴 뒤 지나간 것 0. 옛 읽기(REPEATABLE READ)가 지나간 것은 전부터 있던 넷(${HOLES.join(", ")})뿐`); }

  // AY04 줄: 빼앗는 일이 기다리는 동안 새로 온 읽기는 앞지르지 못한다.
  const overtakes = async () => { const p = await person(); await begin(R, "RR"); await check(R, p, READ); await V.query("BEGIN"); const leave = outcome(kinds.로그아웃!.run(V, p)); assert(await waits(leave, V, R)); await begin(S, "RR"); const late = outcome(check(S, p, READ)), passed = !await waits(late, S, V); if (passed) { await late; await S.query("COMMIT"); } assert.equal(await f.commit(R), saved); assert.equal(await end(V, await leave), saved); const z = passed ? "앞지름" : await settle(S, p, "RR", READ, await late); if (z === "통과") await S.query("ROLLBACK"); return z; };
  assert.match(await overtakes(), /^42501 /); out("AY04 로그아웃이 읽기를 기다리는 동안 새로 온 읽기는 로그아웃 뒤에 서고 거부됨");

  // AY05 변이. 자리 하나를 빼면 위의 시험 가운데 하나가 떨어진다.
  { const probe = async (name: string, from: string, to: string) => { const was = await mutate(db, name, from, to), some = ["로그아웃", "필수 동의 철회", "계정 종료"], n = (await matrix(PEERS.slice(0, 2), some)).leaked.length, o = await overtakes() === "앞지름"; await db.query(was); assert.equal(await source(db, name), was); return [n > 0, o]; };
    assert.deepEqual(await probe(NAMES.revoke, "UPDATE auth_access_gates SET revision=revision+1 WHERE user_id=uid;", "PERFORM 1 FROM auth_access_gates WHERE user_id=uid FOR UPDATE;"), [true, false], "판을 올리지 않고 잠그기만 함");
    assert.deepEqual(await probe(NAMES.read, "PERFORM 1 FROM auth_access_gates WHERE user_id=me FOR SHARE;", "PERFORM 1 FROM auth_access_gates WHERE user_id=me;"), [true, false], "읽기가 행을 잠그지 않음");
    assert.deepEqual(await probe(NAMES.read, "PERFORM 1 FROM auth_access_gates WHERE user_id=me FOR SHARE;", "PERFORM 1 FROM auth_access_gates WHERE user_id=me FOR KEY SHARE;"), [true, false], "읽기가 더 약하게 잠금");
    assert.deepEqual(await probe(NAMES.read, "PERFORM pg_advisory_xact_lock_shared(381,so_auth_access_key(me));", "NULL;"), [false, true], "읽기가 줄에 서지 않음");
    assert.deepEqual(await probe(NAMES.revoke, "PERFORM pg_advisory_xact_lock(381,so_auth_access_key(uid));", "NULL;"), [false, true], "빼앗는 일이 줄에 서지 않음"); }
  out("AY05 변이 다섯: 판 올림을 빼거나 읽기의 행 잠금을 빼거나 낮추면 빼앗긴 뒤 지나가고, 줄을 빼면 읽기가 앞지름");

  // AY06 정해진 엇갈림. 동의 판은 가게 자료가 활성한 것(now)을 쓴다. 모두 끝나야 하고 40P01이 없어야 한다.
  const app = await e.client("sellerorder_app"), s = await f.shop(db, app), { a, b } = s, now = s.policy, me: One = { u: { user: a.user, seller: a.seller, connection: s.session.connection } as One["u"], session: s.session }, told: Record<string, string[]> = {};
  const parked = async (c: pg.Client) => { for (let n = 0; n < 300; n++) { if ((await mon.query("SELECT cardinality(pg_blocking_pids($1)) n", [pid(c)])).rows[0].n) return true; await mon.query("SELECT pg_sleep(0.01)"); } throw new Error("기다리지 않음"); };
  const asApp = async (c: pg.Client) => { await c.query("SET LOCAL ROLE sellerorder_app"); await c.query("SELECT set_config('app.seller_id',$1,true)", [a.seller]); };
  // 로그인 둘, 대표의 저장, 대표 인증 없는 송장 저장. 서버의 로그인이 users를 FOR UPDATE로 잡으면 40P01, FOR NO KEY UPDATE로 낮추면 없다. 이 판이 아니라 서버가 고칠 것이다(DB.md §38.7).
  for (const lock of ["UPDATE", "NO KEY UPDATE"]) { const o = await b.make(a, "manual", "발주전송됨"); await W.query("BEGIN"); await f.seller(W, a); await f.roots(W, o.item); await b.ship(W, a, o.run, new Date(Date.now() - 3600_000)); const login = async (c: pg.Client) => { await c.query("BEGIN"); await f.context(c, me.u, now); await c.query(`SELECT 1 FROM users WHERE id=$1 FOR ${lock}`, [a.user]); };
    await login(Q); const save = outcome((async () => { await V.query("BEGIN"); await f.sign(V, s.session); await asApp(V); await f.roots(V, o.item); })()).then(r => end(V, r)); await parked(V); const second = outcome(login(S)).then(r => end(S, r)); await parked(S); const ship = f.commit(W); if (lock === "UPDATE") await parked(W); const first = await f.commit(Q), r = await Promise.all([save, second, ship]); told[`로그인 ${lock}`] = [first, ...r]; }
  assert.equal(told["로그인 UPDATE"]!.filter(x => x.startsWith("40P01")).length, 1); assert.deepEqual(told["로그인 NO KEY UPDATE"], [saved, saved, saved, saved]);
  { // 읽기, 송장 저장, 대표의 저장
    const o = await b.make(a, "manual", "발주전송됨"); await begin(R, "RR"); await check(R, me, SNAPSHOT); await W.query("BEGIN"); await f.seller(W, a); await f.roots(W, o.item); await b.ship(W, a, o.run, new Date(Date.now() - 3600_000)); const save = outcome((async () => { await V.query("BEGIN"); await f.sign(V, s.session); await asApp(V); await f.roots(V, o.item); })()); await parked(V); assert.equal(await f.commit(W), saved); await work(R, me, SNAPSHOT); assert.equal(await f.commit(R), saved); assert.equal(await end(V, await save), saved); }
  { // 읽기 → 로그아웃이 기다림 → 동의 판 활성이 표를 기다림 → 나중에 온 읽기
    const p = await f.person(db, now); await begin(R, "RR"); await check(R, p, READ); await V.query("BEGIN"); const leave = outcome(kinds.로그아웃!.run(V, p)).then(r => end(V, r)); await parked(V); await O.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); const act = outcome(O.query("LOCK TABLE auth_consent_head IN EXCLUSIVE MODE")).then(r => end(O, r)); await parked(O); await begin(S, "RR"); const late = outcome(check(S, p, READ)); await parked(S);
    assert.equal(await f.commit(R), saved); assert.deepEqual(await Promise.all([leave, act]), [saved, saved]); assert.match(await settle(S, p, "RR", READ, await late), /^42501 /); }
  { // 재동의(users를 먼저 잠근 채 동의를 적음)와 그 사이에 온 읽기
    await db.query("BEGIN"); const again = await f.login(db, me.u, now, "reconsent"); await f.flush(db); await db.query("COMMIT"); await V.query("BEGIN"); await f.context(V, me.u, now); await V.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [a.user]); await begin(R, "RR"); await free(R, me, V); const consent = outcome(submit(V, again, now)); assert(await waits(consent, V, R)); assert.equal(await f.commit(R), saved); assert.equal(await end(V, await consent), saved); }
  { // 한 사람의 두 기기가 함께 로그아웃하고 읽기가 있음
    const p = await f.person(db, now); await db.query("BEGIN"); const other = await f.login(db, p.u, now, "owner"); await f.flush(db); await db.query("COMMIT"); await begin(R, "RR"); await check(R, p, READ); await V.query("BEGIN"); const one = outcome(kinds.로그아웃!.run(V, p)); await parked(V); await Q.query("BEGIN"); const two = outcome(kinds.로그아웃!.run(Q, { u: p.u, session: other })); await parked(Q); assert.equal(await f.commit(R), saved); assert.equal(await end(V, await one), saved); assert.equal(await end(Q, await two), saved); }
  { // 연결 행을 쥔 로그인이 이어서 옛 세션을 끝냄, 해제 통지를 적고 이어서 정지함. 그 사이에 온 읽기
    for (const [first, then] of [["SELECT id FROM kakao_connections WHERE id=$2 AND user_id=$1 FOR UPDATE", "UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1"], ["INSERT INTO kakao_unlink_inbox(user_id,provider_app_ref,observed_connection_id,observed_generation,referrer_type,first_received_at,last_received_at,assignment_state) VALUES($1,'G11-합성',$2,1,'UNLINK_FROM_APPS',clock_timestamp(),clock_timestamp(),'ignored')", "UPDATE users SET disabled_at=clock_timestamp() WHERE id=$1"]] as const) {
      const p = await f.person(db, now); await O.query("BEGIN"); await f.context(O, p.u, now, "sellerorder_owner"); await O.query("SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE", [p.u.user]); await O.query(first, [p.u.user, p.u.connection]); await begin(R, "RR"); await free(R, p, O); const stop = outcome(O.query(then, [p.u.user])); assert(await waits(stop, O, R)); await body(R, p); assert.equal(await f.commit(R), saved); assert.equal(await end(O, await stop), saved); } }
  { // 양식 저장의 확인(so_template_owner)이 저장용 확인을 다시 부르는 두 저장과 읽기
    const item = (c: pg.Client) => c.query("SELECT so_set_supplier_item_name($1,$2,0,'합성')", [f.id(), f.id()]); await begin(R, "RR"); await check(R, me, READ); await V.query("BEGIN"); await f.sign(V, s.session); await Q.query("BEGIN"); const second = outcome(f.sign(Q, s.session)); await parked(Q); await asApp(V); const one = await outcome(item(V)); assert.notEqual(one.error?.code, "40P01"); await V.query("ROLLBACK"); assert.ifError((await second).error); await asApp(Q); assert.notEqual((await outcome(item(Q))).error?.code, "40P01"); await Q.query("ROLLBACK"); assert.equal(await f.commit(R), saved); }
  out("AY06 정해진 엇갈림 여덟에서 40P01 없음. 서버의 로그인이 users를 FOR UPDATE로 잡는 엇갈림만 40P01이고, FOR NO KEY UPDATE로 낮추면 없음");
} finally { await e.close(); }
