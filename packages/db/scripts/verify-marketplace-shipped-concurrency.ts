import assert from "node:assert/strict";
import { bench, day, said, without, type C, type Order, type Refused, type Run } from "./cancel-close-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { id, insert } from "./g11-fixture.ts";
import { usableFile } from "./file-asset-test.ts";
import * as h from "./manual-handoff-fixture.ts";
import { shipped, talk } from "./marketplace-shipped-fixture.ts";
import { refused, sender } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-242 판매처의 발송으로 끝내는 저장이 다른 저장과 겹칠 때(DB.md §36.9). 먼저 commit하는 쪽과 격리 수준을 바꾼다. 격리 PG17 전용.
const e = await environment("shippedrace");
try {
  await e.migrate(); const db = await e.client(), one = await e.client("sellerorder_app"), two = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, one); await b.load(); const t = sender(db, b, a), m = shipped(b, a), { end, track, ours, note, all } = m, s = { seller_id: a.seller };
  const pid = async (c: C) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number, p1 = await pid(one), p2 = await pid(two);
  for (const c of [db, one, two]) await c.query("SET lock_timeout='20s'");
  type Iso = "READ COMMITTED" | "REPEATABLE READ"; const isos: Iso[] = ["READ COMMITTED", "REPEATABLE READ"], ok = "저장됨", serial = "40001 could not serialize access due to concurrent update";
  /** first가 쓰고 commit하지 않은 동안 second가 쓴다. 기다리지 않고 끝나면 실패한다. cancel이면 first를 되돌린다. */
  async function race(iso: Iso, first: Run, second: Run, cancel = false, who: { seller: string | null; user: string } = a): Promise<[string, string]> {
    for (const c of [two, one]) { await c.query(`BEGIN ISOLATION LEVEL ${iso}; SET LOCAL ROLE sellerorder_app`); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]); await c.query("SELECT count(*) FROM order_items"); }
    const r1 = await outcome(first(one)), run = outcome(second(two).then(() => two.query("COMMIT")));
    if (r1.error) { await one.query("ROLLBACK"); const r = await run; if (r.error) await two.query("ROLLBACK"); return [said(r1.error as Refused), said(r.error as Refused)]; }
    await blocked(db, p2, p1); const c1 = await outcome(one.query(cancel ? "ROLLBACK" : "COMMIT")); if (c1.error) await one.query("ROLLBACK"); const r2 = await run; if (r2.error) await two.query("ROLLBACK"); return [cancel ? "되돌림" : said(c1.error as Refused), said(r2.error as Refused)];
  }
  const locked = (o: Order, run: Run): Run => async c => { await c.query("SELECT so_lock_mutation_roots($1,$2)", [["suppliers", "order_items", "purchase_orders"], [o.supplier, o.item, o.batch]]); return run(c); };
  const once = '23505 duplicate key value violates unique constraint "state_events_not_shipped_once"', gone = refused("허용 전이/버전 증분 위반"), /** 서버의 조건부 UPDATE가 앞 상태가 바뀐 것을 본다. */ moved = "ERR_ASSERTION TRN-ORD-51: 앞 상태가 아님\n\n0 !== 1\n", sent = ["PO-01", "PO-03"], leave = (o: Order) => locked(o, all(end(o, 51), t.drop(o)));
  /** 발주 파일을 받는다(DB.md §23). */
  const download = (o: Order) => locked(o, async c => { const file = await usableFile(c, {}); await insert(c, "asset_order_items", { ...s, asset_id: file, order_item_id: o.item }); const key = await insert(c, "batch_handoff_files", { ...s, batch_id: o.batch, file_no: 1, prior_file_id: null, asset_id: file }); await insert(c, "batch_handoff_downloads", { ...s, batch_id: o.batch, file_id: key, downloaded_by: a.user }); });
  type Pair = { name: string; lay: () => Promise<Order>; end: (o: Order) => Run; other: (o: Order) => Run; /** 끝내는 쪽이 먼저일 때와 나중일 때 [먼저, 나중] */ want: [[string, string], [string, string]] };
  const waits = () => b.make(a, "manual", "발주대기"), pairs: Pair[] = [
    { name: "51 ↔ 취소 감지", lay: waits, end: o => end(o, 51), other: o => c => b.claim(c, a, o, day(3)), want: [[ok, ok], [ok, refused(talk.cancel)]] },
    { name: "53 ↔ 취소 감지", lay: () => b.make(a, "manual", "발주전송됨"), end: o => all(end(o, 53), track(o, id())), other: o => c => b.claim(c, a, o, day(3)), want: [[ok, ok], [ok, refused(talk.cancel)]] },
    { name: "51(줄은 남김) ↔ 보내기 시작", lay: () => t.make("manual", "PO-01", "PO-02"), end: o => locked(o, end(o, 51)), other: o => locked(o, t.play(o, "PO-04")), want: [[ok, refused(talk.start)], [ok, refused(talk.result)]] },
    { name: "51(잠그는 차례 없이) ↔ 보내기 시작", lay: () => t.make("manual", "PO-01", "PO-02"), end: o => end(o, 51), other: o => locked(o, t.play(o, "PO-04")), want: [[ok, refused(talk.start)], [ok, refused(talk.result)]] },
    { name: "51 ↔ 보냄", lay: () => t.make("manual", ...sent), end: o => locked(o, end(o, 51)), other: o => locked(o, t.play(o, "PO-06", "ORD-08")), want: [[refused(talk.result), ok], [ok, moved]] },
    { name: "51 ↔ 확실한 실패", lay: () => t.make("manual", ...sent), end: leave, other: o => locked(o, t.play(o, "PO-07:post_failed")), want: [[refused(talk.result), ok], [ok, ok]] },
    { name: "51과 줄 빼기 ↔ 발주 파일 받기", lay: async () => { const o = await t.make("manual", ...sent, "PO-07:manual_handoff"); return o; }, end: leave, other: download, want: [[ok, refused("발주 파일의 상품주문이 남은 발주 줄과 다름")], [ok, refused(talk.file)]] },
    { name: "51 ↔ 보류", lay: waits, end: o => end(o, 51), other: t.hold, want: [[ok, gone], [ok, moved]] },
    { name: "판매처 송장(58) ↔ 판매처 반영 시작(ORD-20)", lay: () => b.make(a, "manual", "송장수령"), end: o => all(end(o, 58), track(o, id())), other: o => c => c.query("UPDATE fulfillment_runs SET state='송장반영중',version=version+1 WHERE id=$1", [o.run]), want: [[ok, gone], ["", ""]] },
  ];
  let ran = 0;
  for (const p of pairs) for (const iso of isos) for (const [n, first] of [[0, true], [1, false]] as const) {
    const want = [...p.want[n]]; if (!want[0]) continue; const o = await p.lay(), x = p.end(o), y = p.other(o), got = await race(iso, first ? x : y, first ? y : x), label = `${p.name} / ${iso} / ${first ? "끝내는" : "다른"} 쪽 먼저`;
    // 먼저 쓴 쪽이 저장되면 REPEATABLE READ의 나중 쪽은 늘 다시 해야 한다.
    if (iso === "REPEATABLE READ" && want[0] === ok) want[1] = serial; assert.deepEqual(got, want, label); ran++;
  }
  process.stdout.write(`통과 MC01 짝 ${pairs.length}개를 먼저 저장하는 쪽과 격리 수준을 바꿔 ${ran}번. 열린 취소와 함께 끝나거나 끝난 주문이 보내지는 일 0건, 40P01 0건\n`);

  { // 60과 62는 합쳐 한 번.
    const count = async (o: Order) => (await db.query("SELECT count(*)::int n FROM state_events WHERE fulfillment_id=$1 AND transition_id IN ('TRN-ORD-60','TRN-ORD-62')", [o.run])).rows[0].n as number;
    const done = async (masked: boolean) => { const o = await b.make(a, "manual", "발주전송됨"); await b.save(a, end(o, 53)); if (masked) await b.mask(a, o.item); return o; }, press = (o: Order, n: number, d = 41): Run => c => c.query("SELECT 1").then(() => note(o, n, { at: day(d) })(c));
    for (const iso of isos) for (const n of [60, 62]) { const o = await done(n === 62); assert.deepEqual(await race(iso, press(o, n), press(o, n, 42)), [ok, iso === "READ COMMITTED" ? once : serial], `${n} ${iso}`); assert.equal(await count(o), 1); const p = await done(n === 62); assert.deepEqual(await race(iso, press(p, n), press(p, n, 42), true), ["되돌림", ok], `${n} ${iso} 먼저 누른 쪽이 되돌림`); assert.equal(await count(p), 1); }
    // 60을 누르는 동안 가리기가 돈다. 가린 뒤의 62는 이미 눌렀으므로 거부된다. 거꾸로면 60은 앞 상태가 달라 거부되고 62로 한 번 된다.
    const mask = (o: Order): Run => async () => { await db.query("BEGIN; SET LOCAL ROLE sellerorder_cleanup"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await db.query("SELECT so_purge_pii('order_item',$1)", [o.item]); };
    { const o = await done(false); await one.query("BEGIN"); await one.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await one.query("SET LOCAL ROLE sellerorder_app"); await press(o, 60)(one); const run = outcome(mask(o)(db).then(() => db.query("COMMIT"))); await blocked(two, await pid(db), p1).catch(() => undefined); await one.query("COMMIT"); assert.equal((await run).error, undefined); assert.equal(said(await b.attempt(a, press(o, 62))), once); assert.equal(await count(o), 1); }
    { const o = await done(false); await mask(o)(db); await one.query("BEGIN"); await one.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await one.query("SET LOCAL ROLE sellerorder_app"); const run = outcome(press(o, 60)(one).then(() => one.query("COMMIT"))); await new Promise(r => setTimeout(r, 200)); await db.query("COMMIT"); const r = await run; await one.query("ROLLBACK"); assert.equal(said(r.error as Refused), "23514 상태 변경과 같은 transaction의 사건 필요"); await b.save(a, press(o, 62)); assert.equal(await count(o), 1); }
    // UNIQUE가 없으면 READ COMMITTED의 두 번째도 저장된다.
    await db.query("DROP INDEX state_events_not_shipped_once"); const o = await done(false); assert.deepEqual(await race("READ COMMITTED", press(o, 60), press(o, 60, 42)), [ok, ok]); assert.equal(await count(o), 2, "색인을 뺀 변이가 드러나지 않음");
    await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM state_events WHERE id=(SELECT id FROM state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-60' ORDER BY aggregate_version DESC LIMIT 1)", [o.run]); await db.query("COMMIT"); await db.query("CREATE UNIQUE INDEX state_events_not_shipped_once ON state_events(seller_id,fulfillment_id) WHERE transition_id IN ('TRN-ORD-60','TRN-ORD-62')");
    process.stdout.write("통과 MC02 60과 62를 두 세션이 함께 눌러도 한 번. 나중 쪽은 READ COMMITTED에서 23505, REPEATABLE READ에서 40001. 가리기와 겹쳐도 한 번이고 UNIQUE를 뺀 변이는 두 번 저장됨\n");
  }
  { // 판매처의 다른 번호로 바뀌며 풀린 번호를 다른 주문이 기다린다.
    const taken = '23505 duplicate key value violates unique constraint "tracking_reservations_seller_id_tracking_number_key_key"', lay = async () => { const o = await b.make(a, "manual", "송장수령"), q = await b.make(a, "manual", "공급사확인"), n = id(); await b.save(a, ours(o, n)); return { o, q, n }; };
    const held = async (n: string) => (await db.query("SELECT order_item_id i FROM tracking_reservations WHERE tracking_number_key=$1", [n])).rows.map(r => r.i as string);
    for (const iso of isos) {
      const x = await lay(); assert.deepEqual(await race(iso, all(end(x.o, 58), track(x.o, id())), ours(x.q, x.n)), [ok, ok], `${iso} 바꾸는 쪽 먼저`); assert.deepEqual(await held(x.n), [x.q.item]);
      const y = await lay(); assert.deepEqual(await race(iso, all(end(y.o, 58), track(y.o, id())), ours(y.q, y.n), true), ["되돌림", taken], `${iso} 바꾸는 쪽이 되돌림`); assert.deepEqual(await held(y.n), [y.o.item]);
      // 다른 주문이 먼저 넣으면 아직 예약이 있어 곧바로 거부되고, 바꾸는 쪽은 그대로 된다. 다시 넣으면 된다.
      const z = await lay(); assert.equal(said(await b.attempt(a, ours(z.q, z.n))), taken); await b.save(a, all(end(z.o, 58), track(z.o, id()))); await b.save(a, ours(z.q, z.n)); assert.deepEqual(await held(z.n), [z.q.item]);
      // 같은 번호면 예약이 남아 다른 주문은 계속 거부된다.
      const w = await lay(); await b.save(a, all(end(w.o, 58), track(w.o, w.n))); assert.equal(said(await b.attempt(a, ours(w.q, w.n))), taken); assert.deepEqual(await held(w.n), [w.o.item]);
    }
    process.stdout.write("통과 MC03 풀린 번호를 기다리던 다른 주문은 바꾸는 쪽이 끝나면 저장되고, 되돌리면 23505. 거꾸로면 먼저 거부되고 다시 넣으면 됨. 같은 번호의 예약은 남음\n");
  }
  { // 확인 시각과 받는 사람.
    const o = await waits(), seen = (d: number): Run => c => c.query("UPDATE order_items SET last_unshipped_at=$2 WHERE id=$1", [o.item, day(d)]); assert.deepEqual(await race("READ COMMITTED", seen(3), seen(2)), [ok, refused("발송 전이라고 확인한 시각은 뒤로 갈 수 없음")]); assert.deepEqual(await race("READ COMMITTED", seen(4), seen(5)), [ok, ok]);
    const never = refused("받는 사람을 가져오지 않은 주문에는 받는 사람 정보를 저장하지 않음"), skip = (p: Order): Run => all(end(p, 49), c => c.query("UPDATE order_items SET recipient_not_collected=true WHERE id=$1", [p.item])), put = (p: Order): Run => c => insert(c, "order_recipients", { ...s, order_item_id: p.item, encrypted_name: Buffer.from("합성"), privacy_state: "보관" });
    for (const iso of isos) { const p = await b.save(a, c => m.fresh(c)) as Order, r = await race(iso, put(p), skip(p)); assert.deepEqual(r, [ok, iso === "READ COMMITTED" ? never : serial], `받는 사람 먼저 ${iso}`); const q = await b.save(a, c => m.fresh(c)) as Order, u = await race(iso, skip(q), put(q)); assert.equal(u[0], ok); assert.notEqual(u[1], ok, "끝낸 쪽 먼저"); const both = (await db.query("SELECT count(*)::int n FROM order_items i JOIN order_recipients r ON r.order_item_id=i.id WHERE i.recipient_not_collected")).rows[0].n; assert.equal(both, 0); }
    process.stdout.write("통과 MC04 늦게 끝난 읽기가 확인 시각을 뒤로 돌리지 못하고, 가져오지 않음과 받는 사람 정보가 함께 저장되지 않음\n");
  }
  { // 51의 판정은 스스로 잠근다. so_send_result_guard가 상품주문과 차수를 잠그지 않으면 어긋난 모습이 저장되는지는 verify-send-result-concurrency.ts SC03이 본다.
    const o = await t.make("manual", ...sent, "PO-07:manual_handoff"), was = (await db.query("SELECT pg_get_functiondef('so_marketplace_dispatch_guard'::regproc) d")).rows[0].d as string;
    try { await without(db, "so_marketplace_dispatch_guard", "IF t='TRN-ORD-51' AND public.so_handoff_unanswered(s,f.order_item_id) THEN", "IF false THEN"); assert.deepEqual(await race("READ COMMITTED", download(o), leave(o)), [ok, ok], "받은 파일을 다시 보지 않는 변이가 드러나지 않음"); } finally { await db.query(was); }
    process.stdout.write("통과 MC05 파일을 받는 저장을 기다린 51은 commit 때 다시 보고 거부한다. 그 검사를 뺀 변이는 저장됨\n");
  }
  { // 받은 파일의 물음이 생기거나 사라지는 것과 다시 보내기, 답하기.
    const wait = refused("받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음"), rest = refused("판매처에서 이미 발송된 주문을 모두 빼야 함"), ask = (x: h.Batch): Run => c => h.move(c, x.seller, "ORD-61", x.items[0]!.run, { event: { reason_code: "dispatch_status" } });
    const read = (x: h.Batch, clear: boolean): Run => async c => c.query(`UPDATE order_items SET external_observed_at=t.t${clear ? ",undispatched_read_at=t.t" : ""} FROM (SELECT clock_timestamp() t) t WHERE id=$1`, [x.items[0]!.item]), again = (x: h.Batch): Run => c => h.move(c, x.seller, "PO-08", x.batch);
    const lay = async (n: number, ...steps: ((x: h.Batch) => Run)[]) => { const x = await h.batch(db, n); await h.tx(one, x, () => h.download(one, x)); for (const s of steps) await h.tx(one, x, async () => s(x)(one)); return x; };
    const answer = (x: h.Batch): Run => async c => { await h.lock(c, x); const cancel = (await h.waiting(c, x))[0]!, f = await h.current(c, x), ev = id(); await c.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [f.id, ev]); await h.drop(c, x, cancel); await h.move(c, x.seller, "PO-33", x.batch, { owner: x.user, eventId: ev }); };
    const asks = (x: h.Batch) => ask(x), clears = (x: h.Batch) => read(x, true), canceled = (x: h.Batch): Run => c => h.detect(c, x, x.items[1]!.item), goods = (x: h.Batch): Run => c => h.claim(c, x, x.items[0]!.item, "반품요청", "return");
    const pairs: { name: string; lay: () => Promise<h.Batch>; one: (x: h.Batch) => Run; two: (x: h.Batch) => Run; want: [[string, string], [string, string]]; /** 뒤쪽이 먼저면 이 주문의 행을 잠그기만 하고 고치지 않아 REPEATABLE READ에서도 이어서 저장된다. */ kept?: true }[] = [
      { name: "61 ↔ 다시 보내기", lay: () => lay(1), one: ask, two: again, want: [[ok, wait], [ok, ok]] },
      { name: "발송되지 않은 것으로 읽음 ↔ 다시 보내기", lay: () => lay(1, asks), one: clears, two: again, want: [[ok, ok], [wait, ok]] },
      { name: "다시 발송된 것으로 읽음 ↔ 다시 보내기", lay: () => lay(1, asks, clears), one: x => read(x, false), two: again, want: [[ok, wait], [ok, ok]] },
      { name: "반품이 들어옴 ↔ 다시 보내기", lay: () => lay(1, asks, clears), one: goods, two: again, want: [[ok, wait], [ok, ok]] },
      { name: "발송되지 않은 것으로 읽음 ↔ 다른 주문을 빼는 33", lay: () => lay(2, asks, canceled), one: clears, two: answer, want: [[ok, ok], [rest, ok]] },
      { name: "다시 발송된 것으로 읽음 ↔ 다른 주문을 빼는 33", lay: () => lay(2, asks, clears, canceled), one: x => read(x, false), two: answer, want: [[ok, rest], [ok, ok]], kept: true },
    ];
    let ran = 0; for (const p of pairs) for (const iso of isos) for (const n of [0, 1] as const) { const x = await p.lay(), [f, g] = n ? [p.two(x), p.one(x)] : [p.one(x), p.two(x)], want = [...p.want[n]]; if (iso === "REPEATABLE READ" && want[0] === ok && !(n && p.kept)) want[1] = serial; assert.deepEqual(await race(iso, f, g, false, x), want, `${p.name} / ${iso} / ${n ? "뒤" : "앞"}쪽 먼저`); ran++; }
    process.stdout.write(`통과 MC06 받은 파일의 물음이 생기거나 사라지는 짝 ${pairs.length}개를 순서와 격리 수준을 바꿔 ${ran}번. 묻는 중인 주문이 다시 보내지거나 새 파일에 남는 일 0건, 40P01 0건\n`);
  }
} finally { await e.close(); }
