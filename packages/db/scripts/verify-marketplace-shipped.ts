import assert from "node:assert/strict";
import { bench, day, flush, judge, said, without, type Change, type Kind, type Order, type Run, type State } from "./cancel-close-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { before, endings, shipped, talk, type Basis, type Ending } from "./marketplace-shipped-fixture.ts";
import { sender } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-242 판매처에서 이미 발송된 주문을 끝내는 저장(DB.md §36). 되는 것과 막히는 것, 막는 조건마다 그것을 뺀 변이. 격리 PG17 전용.
const e = await environment("shipped");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const { yes, no, keep, killed } = judge(db, b, a), m = shipped(b, a), t = sender(db, b, a), { end, track, ours, note, all, goods, facts } = m;
  const GUARD = "so_marketplace_dispatch_guard", SHIP = "so_marketplace_shipment_guard", TERMINAL = "so_terminal_integrity", START = "so_send_start_guard", RESULT = "so_send_result_guard";
  const numbers = Object.keys(endings).map(Number) as Ending[], ok = (text: string) => process.stdout.write(`통과 ${text}\n`), pull: Run = c => flush(c);
  const make = (n: Ending, kind: Kind = "manual") => b.make(a, kind, endings[n] as State);
  const off = (from: string, to = "IF false THEN"): Change => [GUARD, from, to];
  const OPEN = off("IF EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN");
  /** trigger를 지운 변이. 함수가 아니라 부르는 때가 빠지면 저장되는지 본다. */
  const unhooked = async (label: string, run: Run, message: string, trigger: string, table: string) => { assert.equal(said(await b.attempt(a, run)), `23514 ${message}`, label); assert.equal(said(await b.attempt(a, run, () => db.query(`DROP TRIGGER ${trigger} ON ${table}`))), "저장됨", `${label}: 변이`); killed(1); };
  const made: Partial<Record<Ending, Order>> = {}; for (const n of numbers) made[n] = await make(n); const of = (n: Ending) => made[n]!;

  { // 전이 열하나를 근거마다. 우리 공급처, 자체 출고, 거래 연결 모두.
    let saved = 0;
    for (const n of numbers) for (const kind of ["self", "manual", "trade_link"] as Kind[]) {
      if (kind === "self" && n === 53) continue; // 자체 출고에는 발주전송됨이 없다.
      const o = kind === "manual" ? of(n) : await make(n, kind);
      for (const basis of ["dispatch_status", "dispatched_at"] as Basis[]) { await yes(`${n} ${kind} ${basis}`, end(o, n, basis)); saved++; }
      await yes(`${n} 발송 상태로 끝내며 발송 시각도 앎`, end(o, n, "dispatch_status", { time: day(1) })); saved++;
      for (const k of ["return", "exchange"] as const) {
        const claim: Run = c => goods(c, o, k), run = all(claim, end(o, n, "claim"));
        if (before(n)) { await yes(`${n} ${kind} ${k}`, run); saved++; } else assert.equal(said(await b.attempt(a, run)), `23514 ${talk.after}`, `${n} ${k}`);
        await yes(`${n} ${kind} ${k}가 있어도 발송 상태로`, all(claim, end(o, n))); saved++;
      }
    }
    await no("발주한 뒤 반품만으로", all(c => goods(c, of(53), "return"), end(of(53), 53, "claim")), talk.after, [off("IF t<>ALL(before_order||ARRAY['TRN-ORD-61']) THEN")]);
    // 끝난 반품도 근거다.
    await yes("51 고객이 철회한 반품", all(async c => { const k = await goods(c, of(51), "return"); await b.move(c, a, k, "RET-15", day(1)); }, end(of(51), 51, "claim")));
    ok(`MS01 TRN-ORD-49~59를 세 공급처 종류와 근거 셋으로 ${saved}번 저장. 반품·교환만으로는 49~52만`);
  }
  { // 끝내지 못하는 것.
    for (const n of numbers) { const o = await make(n); await b.save(a, c => b.claim(c, a, o)); await no(`${n} 열린 취소`, end(o, n), talk.cancel, [OPEN]); }
    // 사건의 검사를 먼저 당긴 뒤 같은 transaction에서 취소를 연다.
    await no("당긴 뒤 취소", all(end(of(54), 54), pull, c => b.claim(c, a, of(54))), talk.cancel, [off("IF EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.id AND c.cancel_state<>ALL(public.so_claim_terminal_states()))", "IF false")]);
    await yes("철회로 끝난 취소가 있음", all(async c => { const k = await b.claim(c, a, of(51)); await b.move(c, a, k, "CAN-17", day(2)); }, end(of(51), 51)));
    { const o = await make(53); await b.save(a, end(o, 53)); await yes("끝난 뒤에 온 취소는 감지로 받음", c => b.claim(c, a, o, day(3))); }
    await no("대표가 적음", end(of(53), 53, "dispatch_status", { event: { actor_type: "owner", actor_id: a.user } }), talk.system, [off("IF NEW.actor_type<>'system' THEN")]);
    await no("근거 없음", end(of(51), 51, null), talk.basis, [off("IF (basis IN ('dispatch_status','dispatched_at','claim')) IS NOT TRUE THEN")]);
    await no("반품·교환이 없는데 그것을 근거로", end(of(51), 51, "claim"), talk.claim, [off("IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=f.order_item_id AND c.kind IN ('return','exchange')) THEN")]);
    const typed: Run = c => c.query("UPDATE order_items SET external_order_type='EXCHANGE_REPLACEMENT' WHERE id=$1", [of(51).item]);
    await no("판매처가 만든 재발송을 교환만으로", all(typed, c => goods(c, of(51), "exchange"), end(of(51), 51, "claim")), talk.theirs, [off("IF EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=f.order_item_id AND i.external_order_type='EXCHANGE_REPLACEMENT') THEN")]);
    for (const basis of ["dispatch_status", "dispatched_at"] as Basis[]) await yes(`판매처가 만든 재발송을 ${basis}로`, all(typed, c => goods(c, of(51), "exchange"), end(of(51), 51, basis)));
    { // 우리가 만든 재발송은 근거와 상관없이 막는다. 기존 검사(TRN-ORD-45만)가 먼저 막고, 그것을 빼도 새 검사가 막는다.
      const old: Change = ["so_exchange_run_guard", "ELSIF dom='fulfillment' AND reached='발송처리완료' AND t<>'TRN-ORD-45' THEN", "ELSIF false THEN"], o = await b.make(a, "manual", "발송처리완료");
      const wait = await b.save(a, c => b.reship(c, a, o, o.supplier, day(6), false));
      for (const basis of ["dispatch_status", "dispatched_at", "claim"] as Basis[]) await no(`재발송 51 ${basis}`, end(wait, 51, basis, { at: day(7) }), "교환 재발송 건은 교환과 함께 TRN-ORD-45로만 끝남", [old], talk.ours);
      await no("재발송 51 두 검사를 모두 뺌", end(wait, 51, "dispatch_status", { at: day(7) }), "교환 재발송 건은 교환과 함께 TRN-ORD-45로만 끝남", [old, off("IF f.kind='replacement' THEN")]);
    }
    // 사건을 상태보다 먼저 쓰고 검사를 당긴다.
    { const o = of(53), early: Run = async c => { const v = (await c.query("SELECT version::int v FROM fulfillment_runs WHERE id=$1", [o.run])).rows[0].v as number, rule = b.rules.get("TRN-ORD-53")!;
      await c.query("INSERT INTO state_events(id,seller_id,domain,fulfillment_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id,terminal_time_source) VALUES(gen_random_uuid(),$1,'fulfillment',$2,$3,$4,$5,$6,'system',$7,'T277-242',gen_random_uuid(),'shipment_confirmation')", [a.seller, o.run, rule.transition_id, rule.from_state, rule.to_state, v + 1, day(2)]); await c.query("SET CONSTRAINTS marketplace_dispatch_event IMMEDIATE"); };
      await no("사건 먼저", early, talk.order); }
    // 근거와 발송 시각의 짝, 끝난 뒤에 고치기.
    const check = (name: string) => `new row for relation "fulfillment_runs" violates check constraint "${name}"`;
    for (const [label, run, name] of [["발송 시각이 근거인데 없음", end(of(51), 51, "dispatched_at", { time: null }), "fulfillment_runs_marketplace_facts"], ["반품이 근거인데 발송 시각이 있음", all(c => goods(c, of(51), "return"), end(of(51), 51, "claim", { time: day(1) })), "fulfillment_runs_marketplace_facts"], ["무한대", end(of(51), 51, "dispatched_at", { time: "infinity" }), "fulfillment_runs_marketplace_dispatched_at"], ["모르는 근거", end(of(51), 51, "seller" as Basis), "fulfillment_runs_marketplace_close_basis"], ["끝나지 않았는데 근거", c => c.query("UPDATE fulfillment_runs SET marketplace_close_basis='dispatch_status' WHERE id=$1", [of(51).run]), "fulfillment_runs_marketplace_facts"]] as [string, Run, string][]) assert.equal(said(await b.attempt(a, run)), `23514 ${check(name)}`, label);
    { const o = await make(51); await b.save(a, end(o, 51, "dispatched_at")); for (const [k, v] of [["marketplace_dispatched_at", day(0)], ["marketplace_dispatched_at", null], ["marketplace_close_basis", "claim"]] as const) assert.equal(said(await b.attempt(a, c => c.query(`UPDATE fulfillment_runs SET ${k}=$2 WHERE id=$1`, [o.run, v]))), `23514 ${talk.once}`, k); }
    { const o = await b.make(a, "manual", "송장반영중"); await yes("24는 판매처 발송 시각을 함께 적음", c => b.move(c, a, o.run, "ORD-24", day(2), { marketplace_dispatched_at: day(1) }));
      await no("24에 끝낸 근거", c => b.move(c, a, o.run, "ORD-24", day(2), { marketplace_close_basis: "dispatch_status" }), talk.other, [off("IF f.marketplace_close_basis IS NOT NULL THEN")]); }
    ok("MS02 열린 취소, 우리가 만든 재발송, 근거 없음, 발주 뒤 반품만, 판매처가 만든 재발송의 반품만은 거부. 검사를 당겨도 같음");
  }
  { // 저장된 값과 판.
    const o = await make(53), was = await facts(db, o); await b.save(a, all(end(o, 53, "dispatched_at"), track(o, "M-1"))); const now = await facts(db, o);
    assert.deepEqual([now.state, now.basis, now.at.getTime(), now.confirmed.getTime(), now.shipments], ["발송처리완료", "dispatched_at", day(1).getTime(), day(2).getTime(), "marketplace:M-1"]); assert(now.revision > was.revision, "판이 오르지 않음");
    // 발주서는 그 줄에 답이 온 것으로 본다(TRN-PO-11).
    await yes("발송된 줄로 발주서 확인완료", c => t.batch(c, o, "PO-11", day(2)));
    // 마지막으로 발송 전이라고 확인한 시각.
    const seen = (v: Date | string | null): Run => c => c.query("UPDATE order_items SET last_unshipped_at=$2 WHERE id=$1", [of(51).item, v]), back = "발송 전이라고 확인한 시각은 뒤로 갈 수 없음";
    await b.save(a, seen(day(2))); const rev = (await facts(db, of(51))).revision; await yes("앞으로", seen(day(3))); await yes("같은 시각", seen(day(2)));
    for (const v of [day(1), null]) assert.equal(said(await b.attempt(a, seen(v))), `23514 ${back}`); for (const v of ["infinity", new Date(Date.now() + 3600000)]) assert.equal(said(await b.attempt(a, seen(v))), "23514 발송 전이라고 확인한 시각은 지금보다 뒤일 수 없음"); assert.equal(said(await b.attempt(a, c => c.query("UPDATE order_items SET last_unshipped_at='-infinity' WHERE id=$1", [of(52).item]))), `23514 new row for relation "order_items" violates check constraint "order_items_last_unshipped"`);
    await unhooked("처음 넣을 때 앞날의 확인 시각", c => m.fresh(c, { last_unshipped_at: new Date(Date.now() + 3600000) }), "발송 전이라고 확인한 시각은 지금보다 뒤일 수 없음", "marketplace_facts_insert", "order_items");
    await unhooked("처음 넣을 때 앞날의 발송되지 않음", c => m.fresh(c, { undispatched_read_at: new Date(Date.now() + 3600000) }), "발송되지 않은 것으로 읽은 시각은 지금보다 뒤일 수 없음", "marketplace_facts_insert", "order_items");
    await b.save(a, seen(day(3))); assert.equal((await facts(db, of(51))).revision, rev, "발송 전 확인은 읽을 때마다 바뀌므로 판을 올리지 않음");
    ok("MS03 끝낸 근거·발송 시각·확인 시각을 저장하고 상품주문의 판이 오름. 발송 전 확인 시각은 뒤로 가지 않음");
  }
  { // 받는 사람 정보 없이 저장되는 주문(완료 기준 ⑥).
    const skip = { recipient_not_collected: true }, at = day(1), first = (more = {}, basis: Basis = "dispatch_status"): Run => async c => { const o = await m.fresh(c, more); if (basis === "claim") await goods(c, o, "return"); await end(o, 49, basis, { at })(c); return o; };
    const o = await b.save(a, first(skip)) as Order, f = await b.facts(o); assert.equal((await facts(db, o)).skipped, true);
    assert.equal(f.mask_due_at, null); assert(f.retention_base_at && f.record_purge_due_at && !f.retention_fixed_at, "발송을 확인한 때부터 기한을 셈");
    assert.equal(f.retention_base_at.getTime(), at.getTime() + 720 * 3600000); await b.mask(a, o.item); const g = await b.facts(o); assert(g.retention_fixed_at, "가리기를 마치면 기준이 고정됨");
    const later = await facts(db, o); assert.deepEqual([later.skipped, g.retention_base_at.getTime(), g.record_purge_due_at.getTime()], [true, f.retention_base_at.getTime(), f.record_purge_due_at.getTime()]); assert.equal(said(await b.purge(a, o.item)), "저장됨", "5년 뒤 기록 파기");
    { const p = await b.save(a, first(skip, "claim")) as Order, q = await b.facts(p); assert.equal(q.retention_base_at, null, "열린 반품이 있으면 기한이 서지 않음"); }
    const paired = "받는 사람을 가져오지 않았다는 표시는 처음 읽을 때 끝난 주문(TRN-ORD-49)과 함께 저장", never = "받는 사람을 가져오지 않은 주문에는 받는 사람 정보를 저장하지 않음", NOT = "so_recipient_not_collected_guard";
    await no("표시만", c => m.fresh(c, skip), paired, [[NOT, "IF NOT EXISTS(SELECT 1 FROM public.fulfillment_runs f", "IF false AND NOT EXISTS(SELECT 1 FROM public.fulfillment_runs f"]]);
    { const p = await b.save(a, first()) as Order; await no("뒤의 저장에서 표시", c => c.query("UPDATE order_items SET recipient_not_collected=true WHERE id=$1", [p.item]), paired); }
    await no("받는 사람을 넣고 표시", async c => { const p = await m.fresh(c, skip, true); await end(p, 49)(c); }, never, [[NOT, "IF EXISTS(SELECT 1 FROM public.order_items i", "IF false AND EXISTS(SELECT 1 FROM public.order_items i"]], never);
    await no("받는 사람이 있는데 표시로 고침", async c => { const p = await m.fresh(c, {}, true); await end(p, 49)(c); await c.query("UPDATE order_items SET recipient_not_collected=true WHERE id=$1", [p.item]); }, never, [[NOT, "IF EXISTS(SELECT 1 FROM public.order_recipients r", "IF false AND EXISTS(SELECT 1 FROM public.order_recipients r"]]);
    assert.equal(said(await b.attempt(a, c => c.query("UPDATE order_items SET recipient_not_collected=false WHERE id=$1", [o.item]))), "23514 받는 사람을 가져오지 않았다는 표시는 되돌릴 수 없음");
    ok("MS04 받는 사람 정보 없이 저장된 주문의 가림 기한, 가리기, 5년 기록 파기가 그대로 되고 표시는 가린 뒤에도 남음");
  }
  { // 판매처에서 읽은 송장.
    const o = await b.make(a, "manual", "송장수령"); await b.save(a, ours(o, "A-1")); const swap = all(end(o, 58), track(o, "M-9"));
    await b.save(a, swap); assert.deepEqual(((x) => [x.shipments.split(", ").at(-1), x.shipments.includes("manual:A-1(이력)"), x.reserved])(await facts(db, o)), ["marketplace:M-9", true, null], "우리 송장은 이력, 우리 예약은 지움");
    const same = await b.make(a, "manual", "송장수령"); await b.save(a, ours(same, "A-2")); await b.save(a, all(end(same, 58), track(same, "A-2"))); assert.equal((await facts(db, same)).reserved, "A-2", "같은 번호면 예약을 둠");
    for (const [state, name] of [["송장반영중", "ORD-24"], ["반영확인필요", "ORD-27"]] as const) { const p = await b.make(a, "manual", state); await b.save(a, ours(p, `${name}-우리`)); await b.save(a, all(c => b.move(c, a, p.run, name, day(2), { marketplace_dispatched_at: day(1) }), track(p, `${name}-판매처`))); const x = await facts(db, p); assert.deepEqual([x.reserved, x.shipments.endsWith(`marketplace:${name}-판매처`), x.basis], [null, true, null], name); }
    // 넣은 사람과 택배사.
    const q = await make(54), row = (more: Record<string, unknown>) => all(end(q, 54), track(q, "M-3", more)), check = (n: string) => `new row for relation "shipments" violates check constraint "${n}"`, who = "shipments_marketplace_submitter", carrier = "shipments_marketplace_carrier";
    await yes("택배사를 앎", row({ carrier_code: "합성" })); await yes("택배사를 모름", row({}));
    for (const [label, more, name] of [["판매처 송장에 넣은 사람", { submitted_by: a.user }, who], ["대표가 넣었는데 사람 없음", { source: "manual", carrier_code: "합성" }, who], ["대표가 넣었는데 택배사 없음", { source: "manual", submitted_by: a.user }, carrier], ["거래 연결 송장도 지금은 사람 필수", { source: "trade_link", carrier_code: "합성" }, who]] as const) await no(label, row(more), check(name));
    const early = "판매처에서 읽은 송장은 발송처리완료로 끝난 이행에만 기록"; await no("끝나지 않은 이행의 판매처 송장", track(q, "M-3"), early, [[SHIP, "IF NEW.source='marketplace' AND f.dispatched_confirmed_at IS NULL THEN", "IF false THEN"]]);
    await no("지금 송장으로 가리키지 않음", all(end(q, 54), track(q, "M-3", {}, false)), "판매처에서 읽은 송장이 지금 송장이어야 함", [[SHIP, "IF f.current_shipment_id IS DISTINCT FROM h.id THEN", "IF false THEN"]]);
    const r = await b.make(a, "manual", "송장수령"); await b.save(a, ours(r, "A-3")); const held = (await facts(db, r)).current as string, left = "판매처의 송장이 지금 송장이면 앞 송장은 이력이어야 함", kept = "이력이 된 송장의 번호 예약이 남음", reserved = "판매처에서 읽은 송장으로는 송장 번호를 예약하지 않음";
    await no("앞 송장을 이력으로 남기지 않음", all(end(r, 58), track(r, "M-4", {}, true, false)), left, [[SHIP, "IF EXISTS(SELECT 1 FROM public.shipments x WHERE x.seller_id=s AND x.fulfillment_id=run AND x.id<>h.id AND x.superseded_at IS NULL) THEN", "IF false THEN"]]);
    await no("당긴 뒤 옛 송장으로 되돌림", all(end(r, 58), track(r, "M-4"), pull, c => c.query("UPDATE fulfillment_runs SET current_shipment_id=$2 WHERE id=$1", [r.run, held])), "판매처에서 읽은 송장이 지금 송장이어야 함");
    await unhooked("끝난 뒤 이력이던 송장을 이력이 아니게 되돌림", c => c.query("UPDATE shipments SET superseded_at=NULL WHERE fulfillment_id=$1 AND source='manual'", [o.run]), left, "marketplace_shipment_update", "shipments");
    await no("당긴 뒤 옛 번호를 다시 예약", all(end(r, 58), track(r, "M-4"), pull, m.reserve(r, held, "A-3")), kept, [[SHIP, "IF EXISTS(SELECT 1 FROM public.tracking_reservations r JOIN", "IF false AND EXISTS(SELECT 1 FROM public.tracking_reservations r JOIN"]]);
    await no("예약을 지우지 않는 변이", all(end(r, 58), track(r, "M-4"), async c => { const n = (await c.query("SELECT count(*)::int n FROM tracking_reservations WHERE order_item_id=$1", [r.item])).rows[0].n; if (n) throw Object.assign(new Error("예약이 남음"), { code: "TEST" }); }, m.reserve(r, held, "A-3")), kept, [["so_release_replaced_tracking", "n.source='marketplace'", "false"]], "TEST 예약이 남음");
    await no("판매처 송장으로 예약", all(end(q, 54), async c => m.reserve(q, await track(q, "M-5")(c) as string, "M-5")(c)), reserved, [[SHIP, "IF h.source='marketplace' THEN", "IF false THEN"]]);
    assert.equal(said(await b.attempt(a, c => c.query("DELETE FROM tracking_reservations"))), "42501 permission denied for table tracking_reservations", "앱은 예약을 지우지 못함");
    // 다른 주문의 예약은 그대로다. 사람이 다른 주문에 판매처 송장의 번호를 넣어도 DB는 멈추지 않는다. 찾는 것은 서버이고 그 조회의 실행 계획은 verify-marketplace-shipped-load.ts가 본다.
    assert.equal((await facts(db, r)).reserved, "A-3"); await yes("판매처 송장의 번호를 다른 주문에", ours(q, "M-9"));
    ok("MS05 판매처 송장은 넣은 사람과 택배사 없이 지금 송장이 되고 우리 송장은 이력, 다른 번호의 예약만 지움.");
  }
  { // 공급처가 보낸 것이 아니에요(60, 62).
    const closed: Partial<Record<Ending, Order>> = {}; for (const n of numbers) { const o = closed[n] = await make(n); await b.save(a, all(end(o, n), ...(n >= 53 ? [track(o, `P-${n}`)] : []))); }
    for (const n of numbers) { const run = note(closed[n]!, 60); if ([53, 54, 56].includes(n)) await yes(`60 ← ${n}`, run); else await no(`60 ← ${n}`, run, talk.press, n === 52 || n === 57 ? [off("e.transition_id IN ('TRN-ORD-53','TRN-ORD-54','TRN-ORD-56')", `e.transition_id IN ('TRN-ORD-${n}')`)] : []); }
    { const o = await b.make(a, "manual", "발송처리완료"); await no("60 ← 24", note(o, 60), talk.press); }
    { const o = await make(54, "self"); await b.save(a, end(o, 54)); await no("자체 출고", note(o, 60), talk.self, [off("LIMIT 1)='self' THEN", "LIMIT 1)='없음' THEN")]); }
    { // 내보낸 곳은 마지막으로 든 차수다. 직접 출고 차수에 있다가 공급처 차수로 옮겨 보낸 주문(TRN-ORD-46)이다.
      const o = await make(53), q = await make(51, "self"); await b.save(a, end(o, 53)); await t.plant("INSERT INTO po_lines SELECT (jsonb_populate_record(l,jsonb_build_object('id',gen_random_uuid(),'line_number',NULL,'batch_id',$2::uuid,'created_at',l.created_at-interval '1 hour','ended_at',l.created_at-interval '30 min'))).* FROM po_lines l WHERE l.id=$1", [o.line, q.batch]);
      await keep("직접 출고 차수에서 공급처 차수로 옮겨 보낸 주문의 60", note(o, 60), talk.self, [GUARD, "ORDER BY l.created_at DESC,l.id", "ORDER BY l.created_at,l.id"]); }
    { const o = await make(54); await b.save(a, ours(o, "S-1")); await b.save(a, all(end(o, 54), track(o, "S-2"))); await no("공급처의 송장이 이력에 있음", note(o, 60), talk.sent, [off("IF EXISTS(SELECT 1 FROM public.shipments h WHERE h.seller_id=s AND h.fulfillment_id=f.id AND h.source<>'marketplace') THEN")]); }
    const o = closed[53]!, was = await facts(db, o); await no("시스템이 적음", note(o, 60, { event: { actor_type: "system", actor_id: null } }), talk.owner, [off("IF NEW.actor_type<>'owner' THEN")]);
    await no("끝난 때와 같은 시각", note(o, 60, { at: day(2) }), talk.press, [off("(NEW.occurred_at>f.dispatched_confirmed_at) IS NOT TRUE", "false")]);
    await no("한 transaction에 두 번", all(note(o, 60), note(o, 60, { at: day(4) })), 'duplicate key value violates unique constraint "state_events_not_shipped_once"', [], undefined, "23505");
    await b.save(a, note(o, 60)); const now = await facts(db, o); assert.deepEqual([now.state, now.version, now.confirmed.getTime(), now.shipments], [was.state, was.version + 1, was.confirmed.getTime(), was.shipments]);
    await no("다시 누름", note(o, 60, { at: day(4) }), 'duplicate key value violates unique constraint "state_events_not_shipped_once"', [], undefined, "23505");
    // 가린 뒤.
    const p = closed[54]!; await b.mask(a, p.item); const f = await b.facts(p), g = await facts(db, p);
    assert.equal((await facts(db, p)).state, "수취인가림"); await yes("62", note(p, 62, { at: day(41) })); await no("62를 시스템이", note(p, 62, { at: day(41), event: { actor_type: "system", actor_id: null } }), talk.owner);
    await b.save(a, note(p, 62, { at: day(41) })); const h = await b.facts(p), i = await facts(db, p); assert.deepEqual([i.state, i.confirmed.getTime(), h.masked_at.getTime(), h.mask_due_at.getTime(), h.named, h.retention_base_at.getTime(), h.record_purge_due_at.getTime(), h.retention_basis], ["수취인가림", g.confirmed.getTime(), f.masked_at.getTime(), f.mask_due_at.getTime(), false, f.retention_base_at.getTime(), f.record_purge_due_at.getTime(), f.retention_basis], "가림 시각, 가린 정보, 종결 시각이 그대로");
    await no("62를 다시", note(p, 62, { at: day(42) }), 'duplicate key value violates unique constraint "state_events_not_shipped_once"', [], undefined, "23505");
    await b.mask(a, o.item); await no("60 뒤의 62", note(o, 62, { at: day(41) }), 'duplicate key value violates unique constraint "state_events_not_shipped_once"', [], undefined, "23505"); assert.equal(said(await b.purge(a, p.item)), "저장됨", "표시한 주문의 5년 기록 파기");
    { const x = closed[55]!; await b.mask(a, x.item); await no("62 ← 55", note(x, 62, { at: day(41) }), talk.press); }
    ok("MS06 TRN-ORD-60은 53·54·56으로 끝난 주문만, 62는 가린 뒤. 합쳐 한 번이고 상태, 끝난 시각, 가림 시각, 가린 정보, 보관 근거는 그대로");

    // 종결 검사의 예외는 60 하나다.
    const R51 = "R51 유효 이행 종결/취소완료 원 사건·시각 불완전", target = closed[56]!, need = "상태 변경과 같은 transaction의 사건 필요", quiet: Change = ["so_state_event_required", "RAISE EXCEPTION '상태 변경과 같은 transaction의 사건 필요' USING ERRCODE='23514';", "NULL;"];
    await no("60에 종결 시각의 출처", note(target, 60, { event: { terminal_time_source: "shipment_confirmation" } }), "종결 외 typed 시각 출처 금지");
    // 60을 이름만 빌린 사건. 전이 표가 먼저 거부하고, 그 검사를 빼도 종결 검사가 거부한다.
    const rules: Change = ["so_event_guard", "IF NOT FOUND OR NEW.transaction_id<>pg_current_xact_id() THEN RAISE EXCEPTION '사건 전이/transaction 위반' USING ERRCODE='23514'; END IF;", "IF NOT FOUND THEN RETURN NULL; END IF;"];
    await no("다른 앞 상태의 60", note(target, 60, { event: { from_state: "송장수령" } }), need, [quiet, rules], R51);
    const other: Run = note(target, 60, { event: { transition_id: "TRN-ORD-56", from_state: "출고중지요청", actor_type: "system", actor_id: null, terminal_time_source: "shipment_confirmation" } });
    await no("다른 시각의 종결 사건", other, need, [quiet], R51);
    // 예외를 "앞뒤 상태가 같으면"이나 "모두"로 넓힌 변이는 위의 사건을 놓친다. 지금 검사가 좁다는 근거다.
    const wide = "NOT (e.transition_id='TRN-ORD-60' AND e.from_state='발송처리완료' AND e.to_state='발송처리완료') AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at", loose = said(await b.attempt(a, other, async () => { await without(db, ...quiet); await without(db, TERMINAL, wide, "false"); })); assert.equal(loose, "저장됨", "넓힌 예외"); killed(1);
    // 전이 번호만 보고 빼는 변이는 다른 앞 상태의 60을 놓친다.
    const named = said(await b.attempt(a, note(target, 60, { event: { from_state: "송장수령" } }), async () => { await without(db, ...quiet); await without(db, ...rules); await without(db, TERMINAL, wide, "e.transition_id<>'TRN-ORD-60' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at"); await without(db, "so_terminal_integrity_trigger", "NEW.from_state='발송처리완료' AND NEW.to_state='발송처리완료'", "true"); })); assert.equal(named, "저장됨", "전이 번호만 보는 예외"); killed(1);
    // 60은 끝난 근거가 되지 못한다.
    const without60 = said(await b.attempt(a, note(target, 60), async () => { await without(db, TERMINAL, wide, "e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at"); })); assert.equal(without60, `23514 ${R51}`); killed(1);
    ok("MS07 종결 검사의 예외는 전이 번호와 앞뒤 상태가 모두 60일 때뿐. 다른 시각의 종결 사건은 지금처럼 거부");
  }
  { // 보내는 중(R379)과 보내기 시작(R428).
    const LIVE: Change = [RESULT, "IF NEW.state='발송처리완료' THEN", "IF NEW.state='발송처리완료' THEN RETURN NULL;"];
    for (const [label, steps, want] of [["전송중", ["PO-01", "PO-03"], talk.result], ["모르는 실패", ["PO-01", "PO-03", "PO-07"], talk.result], ["확실한 실패", ["PO-01", "PO-03", "PO-07:post_failed"], null], ["전송전확인", ["PO-01"], null], ["검토대기", ["PO-01", "PO-02"], null]] as [string, string[], string | null][]) {
      const o = await t.make("trade_link", ...steps); if (want) await no(`51 ${label}`, end(o, 51), want, [LIVE]); else await yes(`51 ${label}`, all(end(o, 51), t.drop(o))); }
    const go = await t.make("trade_link", "PO-01", "PO-03"); await b.save(a, t.play(go, "PO-06", "ORD-08")); await yes("보낸 결과 뒤 53", end(go, 53));
    const CASE: Change = [START, "WHEN (f.state='발송처리완료' OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL) AND NOT sent.yes THEN '발송' END why", "END why"];
    for (const [steps, start] of [[["PO-01"], "PO-03"], [["PO-01", "PO-02"], "PO-04"], [["PO-01", "PO-03", "PO-07:post_failed"], "PO-08"]] as [string[], string][]) {
      const o = await t.make("trade_link", ...steps); await no(`51과 ${start}를 한 번에`, all(end(o, 51), t.play(o, start)), talk.start, [CASE]); await b.save(a, end(o, 51)); await no(`${start} 끝난 주문의 줄이 남음`, t.play(o, start), talk.start, [CASE]);
      await b.mask(a, o.item); assert.equal((await facts(db, o)).state, "수취인가림");
      await no(`${start} 가린 뒤`, t.play(o, start), talk.start, [CASE]);
      // 그 줄을 끝내면 나머지 주문을 보낸다.
      const p = await t.make("trade_link"), q = await b.make(a, "trade_link", "발주대기"); await b.save(a, async c => { await t.drop(q)(c); q.batch = p.batch; q.line = await t.put(c, q, p.batch, q.supplier); }); for (const n of steps) await b.save(a, t.play(p, n)); await b.save(a, end(q, 51)); await no(`${start} 둘 가운데 하나`, t.play(p, start), talk.start); await yes(`${start} 줄을 끝낸 뒤`, all(t.drop(q), t.play(p, start)));
    }
    { const o = await t.make("trade_link", "PO-01", "PO-03"); await b.save(a, t.play(o, "PO-06", "ORD-08")); await b.save(a, t.play(o, "PO-12")); await b.save(a, end(o, 53)); const SENT: Change = [START, CASE[1], CASE[1].replace(" AND NOT sent.yes", "")];
      await yes("무응답 발주서의 확인완료(PO-13)", c => b.move(c, a, o.batch, "PO-13", day(2), { confirmed_at: day(2) })); await keep("보낸 뒤 끝난 주문이 든 발주서의 PO-14", t.play(o, "PO-14"), talk.start, SENT); await b.mask(a, o.item); await keep("그 주문을 가린 뒤의 PO-14", t.play(o, "PO-14"), talk.start, SENT); }
    ok("MS08 보내는 중이거나 갔는지 모르는 발주서의 51은 결과 뒤에만. 보내기 전에 발송된 주문의 줄이 남으면 PO-03·04·08 시작을 막고 PO-14는 그대로");
  }
  { // 공급처가 보냈을 수 없는 주문의 반품·교환(TRN-RET-27, 완료 기준 ⑦).
    const back = (o: Order): Run => async c => { const k = await goods(c, o, "return", { observed_at: day(5) }); await b.move(c, a, k, "RET-27", day(5)); }, can = async (o: Order) => said(await b.attempt(a, back(o)));
    const sent = await can(await b.make(a, "manual", "발송처리완료")); assert.notEqual(sent, "저장됨", "공급처가 보낸 주문"); const got: string[] = [];
    for (const n of numbers) { const o = await make(n); await b.save(a, all(end(o, n), ...(n === 51 ? [t.drop(o)] : []))); const r = await can(o); assert.equal(r, [49, 50, 51, 52, 55, 57].includes(n) ? "저장됨" : sent, String(n)); got.push(`${n}:${r === "저장됨" ? "됨" : "막음"}`); if ([53, 54, 56].includes(n)) { await b.save(a, note(o, 60)); assert.equal(await can(o), "저장됨", `${n} 뒤 60`); } }
    // 끝난 주문을 뺀 발주서가 나중에 나가도 보낸 적이 없는 주문이다.
    const p = await t.make("trade_link"), q = await b.make(a, "trade_link", "발주대기"); await b.save(a, async c => { await t.drop(q)(c); q.batch = p.batch; q.line = await t.put(c, q, p.batch, q.supplier); }); await b.save(a, t.play(p, "PO-01")); await b.save(a, all(end(q, 51), t.drop(q))); await b.save(a, t.play(p, "PO-03")); await b.save(a, async c => { const now = (await c.query("SELECT clock_timestamp() t")).rows[0].t as Date; await t.batch(c, p, "PO-06", now); await b.move(c, a, p.run, "ORD-08", now); });
    assert.equal(await can(q), "저장됨", "뺀 뒤에 나간 발주서");
    // 줄에 적은 근거(DB.md §27.6.1)도 같은 주문을 봐준다. 그 근거가 없는 줄에서는 이 예외가 꼭 있어야 한다.
    const unmarked = () => without(db, "so_run_left_sent", "l.left_unsent IS TRUE", "false"); assert.equal(said(await b.attempt(a, back(q), unmarked)), "저장됨", "줄에 적은 근거가 없는 줄");
    const mutant = said(await b.attempt(a, back(q), async () => { await unmarked(); await without(db, "so_run_left_sent", "d.transition_id IN ('TRN-ORD-49','TRN-ORD-50','TRN-ORD-51','TRN-ORD-52')", "false"); })); assert.equal(mutant, sent, "변이"); killed(1);
    ok(`MS09 TRN-RET-27을 발주 기록으로 판정: ${got.join(" ")}, 60을 누르면 됨`);
  }
  process.stdout.write(`통과 MS00 조건을 뺀 변이 ${killed()}개가 모두 드러남\n`);
} finally { await e.close(); }
