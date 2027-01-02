import assert from "node:assert/strict";
import { bench, said, without, type C, type Order, type Refused, type Run } from "./cancel-close-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { refused, sender, words } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-256 보내기의 시작과 결과를 적는 저장이 취소를 진행하는 저장과 겹칠 때(DB.md §31.5). 먼저 commit하는 쪽과 격리 수준을 바꾼다. 격리 PG17 전용.
const e = await environment("sendrace");
try {
  await e.migrate(); const db = await e.client(), one = await e.client("sellerorder_app"), two = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, one); await b.load(); const t = sender(db, b, a), { play } = t;
  const pid = async (c: C) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number, p1 = await pid(one), p2 = await pid(two);
  // 두 세션이 어긋나면 열린 transaction이 뒤의 ALTER를 막아 시험이 끝나지 않는다. 기다림은 20초까지만 둔다.
  for (const c of [db, one, two]) await c.query("SET lock_timeout='20s'");
  type Iso = "READ COMMITTED" | "REPEATABLE READ"; const isos: Iso[] = ["READ COMMITTED", "REPEATABLE READ"], ok = "저장됨", serial = "40001 could not serialize access due to concurrent update";
  /** first가 쓰고 commit하지 않은 동안 second가 쓴다. first가 쓰는 순간 거부되면 되돌리고 second만 남는다. 기다리지 않고 끝나면 실패한다. */
  async function race(iso: Iso, first: Run, second: Run): Promise<[string, string]> {
    for (const c of [two, one]) { await c.query(`BEGIN ISOLATION LEVEL ${iso}; SET LOCAL ROLE sellerorder_app`); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await c.query("SELECT count(*) FROM order_items"); }
    const r1 = await outcome(first(one)), run = outcome(second(two).then(() => two.query("COMMIT")));
    if (r1.error) { await one.query("ROLLBACK"); const r = await run; if (r.error) await two.query("ROLLBACK"); return [said(r1.error as Refused), said(r.error as Refused)]; }
    await blocked(db, p2, p1); const c1 = await outcome(one.query("COMMIT")); if (c1.error) await one.query("ROLLBACK"); const r2 = await run; if (r2.error) await two.query("ROLLBACK"); return [said(c1.error as Refused), said(r2.error as Refused)];
  }
  /** 서버가 잠그는 차례(DB.md §23.7): 공급처, 상품주문, 차수. */
  const locked = (o: Order, run: Run): Run => async c => { await c.query("SELECT so_lock_mutation_roots($1,$2)", [["suppliers", "order_items", "purchase_orders"], [o.supplier, o.item, o.batch]]); return run(c); };
  const now = async (o: Order) => (await db.query("SELECT p.state batch,f.state run,(SELECT c.cancel_state FROM claims c WHERE c.id=$2) claim,(SELECT count(*)::int FROM po_lines l WHERE l.batch_id=p.id AND l.ended_at IS NULL) lines FROM purchase_orders p,fulfillment_runs f WHERE p.id=$1 AND f.id=$3", [o.batch, o.claim || null, o.run])).rows[0] as { batch: string; run: string; claim: string | null; lines: number };
  /** 지켜야 할 것: 보내는 중이거나 받은 발주서에 든 주문이 보류되거나 빠지거나 발주 전 취소로 나가 있지 않다. */
  const sound = async (o: Order, label: string) => { const s = await now(o), out = ["전송중", "전달됨"].includes(s.batch); assert(!(out && s.lines && (s.run === "발주보류" || s.claim === "판매처처리가능" || s.claim === "취소완료")), `${label}: ${JSON.stringify(s)}`); return s; };
  type Pair = { name: string; base: string[]; send: string[]; other: (o: Order) => Run; /** 보내기 쪽이 먼저일 때와 나중일 때 두 저장의 결과 [먼저, 나중] */ want: [[string, string], [string, string]]; };
  const review = ["PO-01", "PO-02"], sent = ["PO-01", "PO-03"], hold = refused(words.hold), leave = refused(words.leave), cancel = refused(words.cancel), gone = refused("허용 전이/버전 증분 위반");
  // 줄을 끝내는 저장은 공급처부터 잠근다. 건너뛰면 commit 때의 FK 검사가 공급처를 뒤늦게 잡아 교착이 난다(§23.7, 전부터 같다).
  const whole = (o: Order) => locked(o, play(o, "확인", "ORD-05", "CAN-01", "ORD-07", "빼기")), handed = (o: Order) => locked(o, play(o, "CAN-02", "ORD-05", "빼기")), held = (o: Order) => locked(o, play(o, "ORD-05", "빼기")), out = (o: Order) => locked(o, t.drop(o));
  const pairs: Pair[] = [
    { name: "보내기 시작 ↔ 보류만(ORD-05)", base: review, send: ["PO-04"], other: t.hold, want: [[ok, hold], [ok, refused(words.start)]] },
    { name: "보내기 시작 ↔ 보류하고 빼기", base: review, send: ["PO-04"], other: held, want: [[ok, hold], [ok, ok]] },
    { name: "보내기 시작 ↔ 빼기", base: review, send: ["PO-04"], other: out, want: [[ok, leave], [ok, ok]] },
    { name: "보내기 시작 ↔ 취소를 판매처에서 처리(CAN-02·ORD-05·빼기)", base: review, send: ["PO-04"], other: handed, want: [[ok, cancel], [ok, ok]] },
    { name: "보내기 시작 ↔ 취소 완료(ORD-05·CAN-01·ORD-07·빼기)", base: review, send: ["PO-04"], other: whole, want: [[ok, hold], [ok, ok]] },
    { name: "다시 보내기 시작 ↔ 취소를 판매처에서 처리", base: [...sent, "PO-07:post_failed"], send: ["PO-08"], other: handed, want: [[ok, cancel], [ok, ok]] },
    { name: "보내기 시작 ↔ 보류하고 취소 완료, 줄은 남김", base: review, send: ["PO-04"], other: o => locked(o, play(o, "확인", "ORD-05", "CAN-01", "ORD-07")), want: [[ok, hold], [ok, refused(words.stopped)]] },
    { name: "다시 보내기 시작 ↔ 제외(줄은 남김)", base: [...sent, "PO-07:post_failed"], send: ["PO-08"], other: o => locked(o, t.exclude(o)), want: [[ok, ok], [ok, refused(words.excluded)]] },
    { name: "보냄 ↔ 보류", base: sent, send: ["PO-06", "ORD-08"], other: t.hold, want: [[ok, gone], [hold, ok]] },
    { name: "보냄 ↔ CAN-02", base: sent, send: ["PO-06", "ORD-08"], other: o => play(o, "CAN-02"), want: [[ok, refused(words.sent)], [cancel, ok]] },
    { name: "보냄 ↔ CAN-01", base: sent, send: ["PO-06", "ORD-08"], other: o => play(o, "확인", "CAN-01"), want: [[ok, refused("R51 유효 이행 종결/취소완료 원 사건·시각 불완전")], [cancel, ok]] },
    { name: "보냄 ↔ CAN-03", base: sent, send: ["PO-06", "ORD-08"], other: o => play(o, "CAN-03"), want: [[ok, ok], [cancel, ok]] },
    { name: "보냄 ↔ 빼기", base: sent, send: ["PO-06", "ORD-08"], other: out, want: [[ok, ok], [leave, ok]] },
    { name: "확실한 실패 ↔ 보류하고 빼기", base: sent, send: ["PO-07:post_failed"], other: held, want: [[ok, ok], [hold, ok]] },
    { name: "확실한 실패 ↔ CAN-02", base: sent, send: ["PO-07:manual_handoff"], other: handed, want: [[ok, ok], [cancel, ok]] },
    { name: "확실한 실패 ↔ CAN-01", base: sent, send: ["PO-07:link_inactive"], other: whole, want: [[ok, ok], [hold, ok]] },
    { name: "확실한 실패 ↔ CAN-03", base: sent, send: ["PO-07:post_failed"], other: o => play(o, "CAN-03"), want: [[ok, refused(words.notSent)], [cancel, ok]] },
    ...([["보류", t.hold, hold], ["CAN-02", handed, cancel], ["CAN-01", whole, hold], ["CAN-03", (o: Order) => play(o, "CAN-03"), cancel], ["빼기", out, leave]] as [string, (o: Order) => Run, string][]).map(([n, other, w]): Pair => ({ name: `모르는 실패 ↔ ${n}`, base: sent, send: ["PO-07"], other, want: [[ok, w], [w, ok]] })),
    // 줄 끝내기는 나중에 오면 결과를 보고 정한다. 모르는 실패가 있던 차수도 마지막 실패만 본다(T277-401)
    { name: "다시 보내기 시작 ↔ 빼기", base: [...sent, "PO-07:post_failed"], send: ["PO-08"], other: out, want: [[ok, leave], [ok, ok]] },
    { name: "모르는 실패 뒤 다시 보내기 시작 ↔ 빼기", base: [...sent, "PO-07"], send: ["PO-08"], other: out, want: [[ok, leave], [leave, ok]] },
    { name: "확실한 실패 ↔ 빼기", base: sent, send: ["PO-07:post_failed"], other: out, want: [[ok, ok], [leave, ok]] },
    ...([["빼기", out, leave], ["보류하고 빼기", held, hold], ["CAN-02", handed, cancel]] as [string, (o: Order) => Run, string][]).map(([n, other, w]): Pair => ({ name: `모르는 실패 뒤 다시 보낸 차수의 확실한 실패 ↔ ${n}`, base: [...sent, "PO-07", "PO-08"], send: ["PO-07:post_failed"], other, want: [[ok, ok], [w, ok]] })),
    { name: "확실한 실패 뒤 다시 보낸 차수의 모르는 실패 ↔ 빼기", base: [...sent, "PO-07:post_failed", "PO-08"], send: ["PO-07"], other: out, want: [[ok, leave], [leave, ok]] },
  ];
  const lay = async (base: string[]) => { const o = await t.make("manual", ...base); o.claim = await b.save(a, play(o, "감지")) as string; return o; };
  let ran = 0;
  for (const p of pairs) for (const iso of isos) for (const [n, sendFirst] of [[0, true], [1, false]] as const) {
    const o = await lay(p.base), send = locked(o, play(o, ...p.send)), other = p.other(o), got = await race(iso, sendFirst ? send : other, sendFirst ? other : send), want = [...p.want[n]], label = `${p.name} / ${iso} / ${sendFirst ? "보내기" : "취소"} 쪽 먼저`;
    // 먼저 쓴 쪽이 저장되면 REPEATABLE READ의 나중 쪽은 늘 다시 해야 한다.
    if (iso === "REPEATABLE READ" && want[0] === ok) want[1] = serial; assert.deepEqual(got, want, label); await sound(o, label); ran++;
  }
  process.stdout.write(`통과 SC01 짝 ${pairs.length}개를 먼저 저장하는 쪽과 격리 수준을 바꿔 ${ran}번. 어긋난 모습 0건, 40P01 0건, REPEATABLE READ의 나중 쪽은 40001\n`);

  // SC02: 보내기 시작과 감지만. 어느 쪽이 먼저든 둘 다 저장되고, 그 뒤의 진행은 결과를 기다린다.
  for (const [base, go] of [[review, "PO-04"], [["PO-01"], "PO-03"], [[...sent, "PO-07:post_failed"], "PO-08"]] as [string[], string][]) for (const sendFirst of [true, false]) {
    const o = await t.make("trade_link", ...base), send = locked(o, play(o, go)), see: Run = async c => { o.claim = await b.claim(c, a, o, t.at); }; assert.deepEqual(await race("READ COMMITTED", sendFirst ? send : see, sendFirst ? see : send), [ok, ok], go); const s = await now(o); assert.deepEqual([s.batch, s.run, s.claim], ["전송중", "발주대기", "감지됨"]);
    for (const [names, w] of [[["CAN-02"], cancel], [["CAN-03"], cancel], [["ORD-05"], hold], [["빼기"], leave]] as [string[], string][]) assert.equal(said(await b.attempt(a, play(o, ...names))), w, names.join()); assert.equal(said(await b.attempt(a, play(o, "CAN-17"))), ok); }
  process.stdout.write("통과 SC02 보내기 시작과 취소 감지가 겹치면 둘 다 저장되고 그 뒤 취소 진행·보류·빼기는 거부\n");

  // SC03: 판정하는 쪽이 스스로 잠그는지. 먼저 도는 trigger를 끄고 이름을 앞으로 바꿔도 결과가 같고, 거기서 잠그는 줄까지 빼면 어긋난 모습이 저장된다.
  const body = async (name: string) => (await db.query("SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).rows[0].d as string, GUARD = "so_send_result_guard", START = "so_send_start_guard";
  const itemLock = "PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;", batchLock = /PERFORM 1 FROM public\.purchase_orders p WHERE p\.seller_id=s AND p\.id=ANY[^\n]*FOR UPDATE;/.exec(await body(GUARD))![0], startLock = /PERFORM 1 FROM public\.order_items i [^\n]*FOR UPDATE;/.exec(await body(START))![0];
  const earlier: Record<string, string[]> = { claims: ["aa_claim_retention_lock", "z_mutation_propagate", "z_self_dispatch", "zz_claim_retention"], fulfillment_runs: ["aa_fulfillment_retention_lock", "z_mutation_propagate", "z_self_dispatch", "zz_fulfillment_retention"], po_lines: ["po_line_freeze", "po_line_left_unsent", "z_mutation_lock", "z_mutation_propagate_update", "z_self_dispatch", "zz_po_line_end_time"] };
  /** 확정할 때 줄에 연결 배수를 적는 것(DB.md §16.5)도 그 줄을 잠가, 줄을 빼는 쪽이 기다리게 한다. */
  const besides: Record<string, [string, string][]> = { po_lines: [["purchase_orders", "template_batch_multiplier"]] };
  /** 이 표의 판정이 맨 먼저 돌게 이름을 바꾼다. off면 앞서 잠그던 trigger도 끈다. */
  async function first(table: string, off: boolean, run: () => Promise<void>) { await db.query(`ALTER TRIGGER zz_send_result ON ${table} RENAME TO a0_send_result`); const quieted = [...earlier[table]!.map(n => [table, n]), ...besides[table] ?? []]; if (off) for (const [x, n] of quieted) await db.query(`ALTER TABLE ${x} DISABLE TRIGGER ${n}`); try { await run(); } finally { if (off) for (const [x, n] of quieted) await db.query(`ALTER TABLE ${x} ENABLE TRIGGER ${n}`); await db.query(`ALTER TRIGGER a0_send_result ON ${table} RENAME TO zz_send_result`); } }
  const only: [string, string, (o: Order) => Run, string][] = [["claims", "취소", o => c => b.move(c, a, o.claim, "CAN-02", t.at), cancel], ["fulfillment_runs", "보류", t.hold, hold], ["po_lines", "빼기", o => t.line(o), leave]];
  /** 앞서 잠그던 trigger가 꺼져 있어 나중 쪽이 기다리지 않을 수도 있으므로 기다림은 묻지 않는다. */
  async function loose(o: Order, other: Run) { for (const c of [two, one]) { await c.query("BEGIN; SET LOCAL ROLE sellerorder_app"); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); } await locked(o, play(o, "PO-04"))(one); const run = outcome(other(two).then(() => two.query("COMMIT"))); await Promise.race([run, blocked(db, p2, p1)]); await one.query("COMMIT"); const r = await run; if (r.error) await two.query("ROLLBACK"); return said(r.error as Refused); }
  for (const [table, label, other, w] of only) {
    await first(table, false, async () => { for (const p of pairs.filter(p => p.name.includes("보내기 시작"))) { const o = await lay(p.base), got = await race("READ COMMITTED", locked(o, play(o, ...p.send)), p.other(o)); assert.deepEqual(got, p.want[0], `${table} 이름을 앞으로: ${p.name}`); const q = await lay(p.base); assert.deepEqual(await race("READ COMMITTED", p.other(q), locked(q, play(q, ...p.send))), p.want[1], `${table} 이름을 앞으로, 취소 먼저: ${p.name}`); } });
    await first(table, true, async () => { const o = await lay(review); assert.equal(await loose(o, other(o)), w, `${label}: 앞서 잠그는 trigger 없이`);
      const was = await body(GUARD); try { await without(db, GUARD, itemLock, ""); const p = await lay(review); assert.equal(await loose(p, other(p)), w, `${label}: 상품주문 잠금만 뺀 변이는 차수 잠금이 대신 기다림`); await without(db, GUARD, batchLock, ""); const q = await lay(review); assert.equal(await loose(q, other(q)), ok, `${label}: 잠금을 모두 뺀 변이가 드러나지 않음`); } finally { await db.query(was); }
      const p = await lay(review); try { await without(db, GUARD, batchLock, ""); assert.equal(await loose(p, other(p)), w, `${label}: 차수 잠금만 뺀 변이는 상품주문 잠금이 대신 기다림`); } finally { await db.query(was); } });
  }
  { // 보내기 시작의 판정. 보류하는 쪽이 차수까지 잠그는 trigger를 끄면 상품주문 잠금만 남는다.
    const lay2 = async () => { const o = await t.make("manual", ...review); return o; }, late = async (o: Order) => { for (const c of [two, one]) { await c.query("BEGIN; SET LOCAL ROLE sellerorder_app"); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); } await c0(o)(one); const run = outcome(play(o, "PO-04")(two).then(() => two.query("COMMIT"))); await Promise.race([run, blocked(db, p2, p1)]); await one.query("COMMIT"); const r = await run; if (r.error) await two.query("ROLLBACK"); return said(r.error as Refused); }, c0 = (o: Order): Run => async c => { await c.query("SELECT 1 FROM order_items WHERE id=$1 FOR UPDATE", [o.item]); await t.hold(o)(c); };
    const quiet = [["fulfillment_runs", "z_mutation_propagate"], ["fulfillment_runs", "zz_send_result"], ["purchase_orders", "z_mutation_propagate_update"], ["purchase_orders", "z_self_dispatch"]] as const; await db.query("ALTER TRIGGER zz_send_start ON purchase_orders RENAME TO a0_send_start");
    assert.equal(await late(await lay2()), refused(words.start), "이름을 앞으로 바꿈"); for (const [x, n] of quiet) await db.query(`ALTER TABLE ${x} DISABLE TRIGGER ${n}`); const was = await body(START);
    try { assert.equal(await late(await lay2()), refused(words.start), "보내기 시작: 앞서 잠그는 trigger 없이"); await without(db, START, startLock, ""); assert.equal(await late(await lay2()), ok, "보내기 시작: 잠금을 뺀 변이가 드러나지 않음"); } finally { await db.query(was); for (const [x, n] of quiet) await db.query(`ALTER TABLE ${x} ENABLE TRIGGER ${n}`); await db.query("ALTER TRIGGER a0_send_start ON purchase_orders RENAME TO zz_send_start"); } }
  process.stdout.write("통과 SC03 이름 순서를 바꾸거나 앞서 잠그는 trigger를 꺼도 결과가 같고 40P01 없음, 판정하는 쪽의 잠금을 뺀 변이 4종이 드러남. 상품주문과 차수 잠금 가운데 하나만 빼면 다른 하나가 기다리게 해 살아남음\n");
} finally { await e.close(); }
