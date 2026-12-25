import assert from "node:assert/strict";
import { bench, day, kinds, said, without, type C, type Kind, type Order, type Refused, type State } from "./cancel-close-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-171 두 세션이 함께 저장할 때(DB.md §29.9). 짝마다 먼저 commit하는 쪽을 바꾸고 READ COMMITTED와 REPEATABLE READ에서 본다. 격리 PG17 전용.
const e = await environment("cancelrace");
try {
  await e.migrate(); const db = await e.client(), one = await e.client("sellerorder_app"), two = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, one); await b.load();
  const pid = async (c: C) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number, p1 = await pid(one), p2 = await pid(two), at = day(5);
  const suppliers = {} as Record<Kind, string>; for (const k of kinds) { await b.save(a, c => b.supplier(c, a, k)); suppliers[k] = await b.save(a, c => b.supplier(c, a, k, "다음")); }
  // 두 세션이 어긋나면 열린 transaction이 뒤의 ALTER를 막아 시험이 끝나지 않는다. 기다림은 20초까지만 둔다.
  for (const c of [db, one, two]) await c.query("SET lock_timeout='20s'");
  type Iso = "READ COMMITTED" | "REPEATABLE READ"; type Act = (c: C) => Promise<unknown>; const isos: Iso[] = ["READ COMMITTED", "REPEATABLE READ"];
  /** first가 쓰고 아직 commit하지 않은 동안 second가 쓴다. second는 first의 상품주문 잠금을 기다리다가 first가 commit한 뒤 이어 간다. */
  async function race(iso: Iso, first: Act, second: Act, waits = true) {
    for (const c of [two, one]) { await c.query(`BEGIN ISOLATION LEVEL ${iso}; SET LOCAL ROLE sellerorder_app`); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await c.query("SELECT count(*) FROM order_items"); }
    const r1 = await outcome(first(one)), run = outcome(second(two).then(() => two.query("COMMIT"))); if (r1.error) { await one.query("ROLLBACK"); await run; await two.query("ROLLBACK"); throw r1.error; }
    if (waits) await blocked(db, p2, p1); else await run; const c1 = await outcome(one.query("COMMIT")); if (c1.error) await one.query("ROLLBACK"); const r2 = await run; if (r2.error) await two.query("ROLLBACK");
    return [said(c1.error as Refused), said(r2.error as Refused)];
  }
  const serial = "40001 could not serialize access due to concurrent update", ok = "저장됨", no = (m: string) => `23514 ${m}`;
  const detect = (o: Order, more = {}): Act => c => b.claim(c, a, o, day(4), more), mv = (o: Order, k: string, ...names: string[]): Act => async c => { for (const n of names) await b.move(c, a, n.startsWith("ORD") ? o.run : k, n, at); };
  const due = async (o: Order) => (await b.facts(o)).mask_due_at?.toISOString() ?? null, after = (d: Date) => new Date(d.getTime() + 720 * 3600000).toISOString();
  type Pair = { name: string; state: State; prepare?: string[]; left: (o: Order, k: string) => Act; right: (o: Order, k: string) => Act; /** 먼저 commit한 쪽이 left / right일 때 나중 쪽의 결과 */ second: [string, string]; check?: (o: Order, leftFirst: boolean, saved: boolean) => Promise<void> };
  const swap = (o: Order): Act => async c => { await b.free(c, o); await b.move(c, a, o.run, "ORD-18", at, { supplier_id: suppliers[o.kind] }); };
  const stop = (o: Order, k: string, ...names: string[]): Act => async c => { await b.collect(c, o.item, at, true); await mv(o, k, ...names)(c); };
  const pairs: Pair[] = [
    { name: "취소 감지 ↔ 대체 공급처(ORD-18)", state: "공급사불가", left: o => detect(o), right: o => swap(o), second: [no("열린 취소 요청이 있으면 대체 공급처를 정할 수 없음"), ok], check: async (o, leftFirst, saved) => { const f = await b.facts(o); assert.equal(f.state, leftFirst ? "공급사불가" : "발주대기"); if (!leftFirst && saved) assert.deepEqual(f.claims, ["감지됨"]); } },
    { name: "취소 감지 ↔ 송장 받기(ORD-10)", state: "발주전송됨", left: o => detect(o), right: o => async c => { await b.ship(c, a, o.run, at); await mv(o, "", b.step(o.kind, "ORD-10")!)(c); }, second: [ok, ok] },
    { name: "공급처에 묻기(CAN-03) ↔ 송장 받기(ORD-10)", state: "발주전송됨", prepare: [], left: (o, k) => mv(o, k, "CAN-03"), right: o => async c => { await b.ship(c, a, o.run, at); await mv(o, "", b.step(o.kind, "ORD-10")!)(c); }, second: [ok, "23514 송장을 받은 주문의 취소는 출고 중지를 묻지 않음"] },
    { name: "취소 감지 ↔ 이행중단(ORD-19)", state: "공급사불가", left: o => detect(o), right: o => stop(o, "", "ORD-19"), second: [no("이행중단과 함께 처리하지 않은 취소가 남음"), ok], check: async (o, leftFirst) => { const f = await b.facts(o); assert.equal(f.state, leftFirst ? "공급사불가" : "이행중단"); assert.equal(await due(o), leftFirst ? null : after(at)); } },
    { name: "취소 철회(CAN-38) ↔ 발송 완료(ORD-24)", state: "송장반영중", prepare: ["CAN-42"], left: (o, k) => mv(o, k, "CAN-38"), right: o => mv(o, "", "ORD-24"), second: [ok, ok], check: async (o, _l, saved) => assert.equal(await due(o), saved ? after(at) : null) },
    { name: "취소 철회(CAN-38) ↔ 이행중단(ORD-31)", state: "송장수령", prepare: ["CAN-42"], left: (o, k) => mv(o, k, "CAN-38"), right: (o, k) => stop(o, k, "ORD-31"), second: [no("송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요"), no("취소 완료로 이행이 끝난 주문의 취소는 거부나 철회로 닫을 수 없음")], check: async (o, leftFirst) => assert.equal(await due(o), null, String(leftFirst)) },
    { name: "반송 처리(CAN-22) ↔ 발송 완료(ORD-24)", state: "송장반영중", prepare: ["CAN-42"], left: o => mv(o, "", "ORD-24"), right: (o, k) => mv(o, k, "CAN-22"), second: [ok, "먼저 거부"], check: async (o, leftFirst, saved) => assert.equal(await due(o), leftFirst && saved ? after(at) : null) },
    { name: "새 취소 ↔ 새 취소의 확인 필요(CAN-44)", state: "이행중단", prepare: [], left: (o, k) => mv(o, k, "CAN-44"), right: o => detect(o), second: [no("앞의 취소가 열려 있으면 그 기록에 이어야 함"), "먼저 거부"], check: async o => assert.equal(await due(o), after(day(1))) },
  ];
  let ran = 0;
  for (const p of pairs) for (const kind of kinds) for (const iso of kind === "manual" ? isos : isos.slice(0, 1)) for (const leftFirst of [true, false]) {
    if (kind === "self" && p.name.includes("CAN-03")) continue; const want = p.second[leftFirst ? 0 : 1]!; if (want === "먼저 거부") continue;
    const o = await b.make(a, kind, p.state), k = p.prepare ? await b.save(a, detect(o)) as string : ""; if (p.prepare?.length) await b.save(a, mv(o, k, ...p.prepare));
    const [l, r] = [p.left(o, k), p.right(o, k)], got = await race(iso, leftFirst ? l : r, leftFirst ? r : l), label = `${p.name} / ${kind} / ${iso} / ${leftFirst ? "앞" : "뒤"}쪽 먼저`;
    assert.deepEqual(got, [ok, iso === "REPEATABLE READ" ? serial : want], label); await p.check?.(o, leftFirst, iso === "READ COMMITTED" && want === ok); ran++;
  }
  process.stdout.write(`통과 CR01 짝 ${pairs.length}개를 commit 순서와 격리 수준을 바꿔 ${ran}번, 교착(40P01) 없음, REPEATABLE READ의 나중 쪽은 모두 40001\n`);

  // CR02: 같은 취소를 두 수집이 함께 읽음.
  for (const iso of isos) { const o = await b.make(a, "manual", "공급사확인"), key = { external_claim_key: `K${o.item}` }; assert.deepEqual(await race(iso, detect(o, key), detect(o, key)), [ok, iso === "READ COMMITTED" ? '23505 duplicate key value violates unique constraint "claims_channel_round_key"' : serial], iso); assert.equal((await b.facts(o)).claims.length, 1); }
  process.stdout.write("통과 CR02 같은 취소를 두 번 읽으면 한 줄만 남음\n");

  // CR03: 회차. 앞 회차 줄은 잠그지 않고 상품주문 행의 잠금에 기댄다.
  const notYet = no("같은 번호의 새 취소는 바로 앞 회차가 철회나 거부로 끝났을 때만 가능"), twice = '23505 duplicate key value violates unique constraint "claims_channel_round_key"', guard = "so_claim_round_guard";
  const lot = async (closed: boolean) => { const o = await b.make(a, "manual", "발주보류"), key = `K${o.item}`, k = await b.save(a, detect(o, { external_claim_key: key })) as string; if (closed) await b.save(a, mv(o, k, "CAN-17")); return { o, k, next: detect(o, { external_claim_key: key, claim_round: 2 }) }; };
  const parent = (o: Order): Act => c => c.query("SELECT 1 FROM order_items WHERE id=$1 FOR UPDATE", [o.item]);
  const rounds = async (o: Order) => (await db.query("SELECT claim_round,cancel_state FROM claims WHERE order_item_id=$1 ORDER BY claim_round", [o.item])).rows.map(r => `${r.claim_round} ${r.cancel_state}`);
  async function closing(iso: Iso) { const x = await lot(false), got = await race(iso, mv(x.o, x.k, "CAN-17"), x.next); return { got, rows: await rounds(x.o) }; }
  /** 수집이 상품주문을 쥔 채 2회차를 넣는 동안 다른 세션이 1회차를 닫는다. */
  async function crossing(iso: Iso, itemFirst: boolean) {
    const x = await lot(false); for (const c of [two, one]) { await c.query(`BEGIN ISOLATION LEVEL ${iso}; SET LOCAL ROLE sellerorder_app`); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await c.query("SELECT count(*) FROM claims"); }
    await parent(x.o)(one); const close = outcome((async () => { if (itemFirst) await parent(x.o)(two); await mv(x.o, x.k, "CAN-17")(two); await two.query("COMMIT"); })()); await blocked(db, p2, p1);
    const insert = await outcome(x.next(one)); await one.query("ROLLBACK"); const r = await close; if (r.error) await two.query("ROLLBACK"); return { got: [said(insert.error as Refused), said(r.error as Refused)], rows: await rounds(x.o) };
  }
  for (const iso of isos) {
    for (const itemFirst of [false, true]) assert.deepEqual(await crossing(iso, itemFirst), { got: [notYet, ok], rows: ["1 고객철회됨"] }, `${iso} 닫는 쪽이 ${itemFirst ? "주문" : "클레임"}부터`);
    const rr = iso === "REPEATABLE READ"; assert.deepEqual(await closing(iso), { got: [ok, rr ? serial : ok], rows: rr ? ["1 고객철회됨"] : ["1 고객철회됨", "2 감지됨"] }, iso);
    const x = await lot(true); assert.deepEqual(await race(iso, x.next, x.next), [ok, rr ? serial : twice], iso); assert.deepEqual(await rounds(x.o), ["1 고객철회됨", "2 감지됨"]);
  }
  process.stdout.write("통과 CR03 회차 네 경우를 두 격리 수준에서: 2회차는 하나만, 앞 회차가 열린 채 저장되지 않음, 교착 없음\n");

  // CR04: 회차가 기대는 잠금의 변이. 함수와 trigger를 실제로 바꾸고 되돌린다.
  const body = async (name: string) => (await db.query("SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).rows[0].d as string;
  async function mutated(change: () => Promise<unknown>, restore: () => Promise<unknown>, run: () => Promise<void>) { await change(); try { await run(); } finally { for (const c of [one, two]) await c.query("ROLLBACK"); await restore(); } }
  const parentLock = await body("so_retention_parent_lock"), roundGuard = await body(guard), unwaited = async () => { const r = await outcome(closing("READ COMMITTED")); for (const c of [one, two]) await c.query("ROLLBACK"); assert(r.error || r.value.got[1] === notYet, "기다리지 않고 읽는 변이가 드러나지 않음"); };
  // 상품주문을 먼저 잠그던 trigger를 끄거나, 잠그지 않게 하거나, 이름을 바꿔 뒤에 돌게 해도 회차 검사가 스스로 잠그므로 결과가 같고 교착도 없다(DB.md §30).
  const direct = " PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id FOR UPDATE;\n", earlier: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
    ["먼저 잠그는 trigger를 끔", () => db.query("ALTER TABLE claims DISABLE TRIGGER aa_claim_retention_lock"), () => db.query("ALTER TABLE claims ENABLE TRIGGER aa_claim_retention_lock")],
    ["먼저 도는 trigger가 잠그지 않음", () => without(db, "so_retention_parent_lock", " FOR UPDATE", ""), () => db.query(parentLock)],
    ["이름을 바꿔 뒤에 돎", () => db.query("ALTER TRIGGER aa_claim_retention_lock ON claims RENAME TO zz_a_claim_retention_lock"), () => db.query("ALTER TRIGGER zz_a_claim_retention_lock ON claims RENAME TO aa_claim_retention_lock")],
    ["회차 검사가 맨 먼저 돎", () => db.query("ALTER TRIGGER ab_claim_round ON claims RENAME TO a_claim_round"), () => db.query("ALTER TRIGGER a_claim_round ON claims RENAME TO ab_claim_round")]];
  for (const [label, change, restore] of earlier) {
    await mutated(change, restore, async () => { assert.deepEqual(await closing("READ COMMITTED"), { got: [ok, ok], rows: ["1 고객철회됨", "2 감지됨"] }, label); assert.deepEqual(await closing("REPEATABLE READ"), { got: [ok, serial], rows: ["1 고객철회됨"] }, label);
      for (const itemFirst of [false, true]) assert.deepEqual(await crossing("READ COMMITTED", itemFirst), { got: [notYet, ok], rows: ["1 고객철회됨"] }, label); });
    // 직접 잠그는 줄을 빼면 옛 결과로 돌아가 정상 2회차가 거부된다.
    await mutated(async () => { await change(); await without(db, guard, direct, ""); }, async () => { await restore(); await db.query(roundGuard); }, unwaited);
  }
  // 앞 회차 줄까지 잠그면 닫는 쪽과 서로 기다린다.
  await mutated(() => without(db, guard, "c.claim_round=NEW.claim_round-1;", "c.claim_round=NEW.claim_round-1 FOR UPDATE;"), () => db.query(roundGuard), async () => { const r = await crossing("READ COMMITTED", false); assert(r.got.includes("40P01 deadlock detected"), r.got.join()); });
  assert.deepEqual(await closing("READ COMMITTED"), { got: [ok, ok], rows: ["1 고객철회됨", "2 감지됨"] });
  process.stdout.write("통과 CR04 먼저 도는 trigger를 끄거나 잠그지 않거나 순서를 바꾼 4가지에서 정상 2회차가 저장되고 교착 없음, 거기서 직접 잠그는 줄을 뺀 변이 4종이 드러남, 앞 회차 줄을 잠그는 변이는 40P01\n");
} finally { await e.close(); }
