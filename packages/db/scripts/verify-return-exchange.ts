import assert from "node:assert/strict";
import { bench, day, flush, judge, kinds, said, type C, type Change, type Kind, type Order, type Run } from "./cancel-close-fixture.ts";
import { insert, id } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-253 회수와 교환이 끝나는 전이, 교환과 재발송 건의 짝(DB.md §32.1·32.2). 거부마다 그 조건을 뺀 변이에서 저장되는지 함께 본다. 격리 PG17 전용.
const e = await environment("returnexchange");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const { yes, no, keep, killed } = judge(db, b, a), G = "so_exchange_run_guard", at = day(8), late = day(9);
  type Swap = Order & { swap: string };
  const step = (o: Swap, n: string) => o.kind === "self" ? ({ "ORD-10": "ORD-11", "ORD-16": "ORD-17" } as Record<string, string>)[n] ?? n : n;
  /** 차례로 옮긴다. ORD는 재발송 건, RET는 교환이다. "당김"은 그때까지의 검사를 먼저 돌리고, "송장"은 재발송 건의 송장, "대체"는 품절인 줄을 끝내고 다른 공급처를 고르는 것이다. @는 늦은 시각이다. */
  async function walk(c: C, o: Swap, names: readonly string[]) {
    for (const full of names) {
      const n = full.replace("@", ""), when = full.endsWith("@") ? late : at;
      if (n === "당김") await flush(c); else if (n === "송장") await b.ship(c, a, o.run, at);
      else if (n === "대체") { await b.free(c, o); await b.move(c, a, o.run, "ORD-18", when, { supplier_id: other[o.kind] }); }
      else await b.move(c, a, n.startsWith("ORD") ? o.run : o.swap, step(o, n), when);
    }
  }
  const play = (o: Swap, ...names: string[]): Run => c => walk(c, o, names), go = (o: Swap, ...names: string[]) => b.save(a, play(o, ...names));
  const first = {} as Record<Kind, string>, other = {} as Record<Kind, string>; for (const k of kinds) await b.save(a, async c => { first[k] = await b.supplier(c, a, k); other[k] = await b.supplier(c, a, k, "다음"); });
  /** 원 이행이 발송으로 끝난 주문의 교환 재발송. */
  const reship = async (k: Kind, sent = true) => { const o = await b.make(a, k, "발송처리완료"); return b.save(a, c => b.reship(c, a, o, first[k], day(6), sent)); };
  /** 원 이행이 끝난 주문의 반품·교환 하나를 정한 상태까지. 재발송 건은 없다. */
  const claims = async (kind: "return" | "exchange", path: string[], k: Kind = "manual"): Promise<Swap> => { const o = await b.make(a, k, "발송처리완료"); return b.save(a, async c => { const swap = await insert(c, "claims", { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: at, return_state: "접수감지" }); for (const n of path) await b.move(c, a, swap, n, day(7)); return { ...o, swap }; }); };
  const drop = (from: string, to: string): Change => [G, from, to];

  // RX01: 이번에 더한 전이. 표를 읽어 만들지 않고 직접 적는다.
  const planned: [string, string, string][] = [["TRN-RET-21", "판매처처리대기", "재발송대기"], ["TRN-RET-23", "판매자회수안내대기", "고객철회됨"], ["TRN-RET-24", "검수대기", "고객철회됨"], ["TRN-RET-25", "판매처처리대기", "고객철회됨"], ["TRN-ORD-42", "공급사불가", "이행중단"], ["TRN-ORD-45", "송장수령", "발송처리완료"]];
  for (const [t, from, to] of planned) { const r = b.rules.get(t)!; assert.deepEqual([r?.from_state, r?.to_state, r?.domain], [from, to, t.startsWith("TRN-RET") ? "return" : "fulfillment"], t); }
  for (const t of ["TRN-RET-20", "TRN-RET-22", "TRN-RET-26", "TRN-RET-27", "TRN-ORD-40"]) assert.equal(b.rules.get(t), undefined, `${t}: 다른 작업의 전이`);
  process.stdout.write(`통과 RX01 새 회수·교환 전이 4개와 재발송 이행 전이 2개, 별도 카드의 전이 5개 조회\n`);

  // RX02: 회수가 끝나는 길. 종류 × 앞 상태 × 공급처. 재발송 건이 없는 교환도 같다.
  const paths: Record<string, string[]> = { 접수감지: [], 판매자회수안내대기: ["RET-17"], 회수진행: ["RET-01"], 검수대기: ["RET-01", "RET-02"], 판매처처리대기: ["RET-01", "RET-02", "RET-03"] };
  const ends: Record<string, string> = { "RET-15": "접수감지", "RET-23": "판매자회수안내대기", "RET-16": "회수진행", "RET-24": "검수대기", "RET-25": "판매처처리대기", "RET-09": "판매처처리대기", "RET-05": "판매처처리대기" };
  let cells = 0;
  for (const kind of ["return", "exchange"] as const) for (const [state, path] of Object.entries(paths)) for (const k of kinds) {
    const o = await claims(kind, path, k);
    for (const [n, from] of Object.entries(ends)) { cells++; if (from === state) await yes(`${kind} ${state} ${k} ${n}`, play(o, n)); else await assert.rejects(b.save(a, play(o, n)), /앞 상태가 아님/); }
  }
  // 승인을 읽은 적 없이 바로 교환 완료가 읽힌 교환이다. 재발송 건을 만들지 않고 닫는다(R444). 판매처처리대기가 아니면 갈 전이가 없다.
  const before = await claims("exchange", paths.판매처처리대기!); await yes("재발송 건이 한 번도 없던 교환의 RET-05", play(before, "RET-05"));
  // 종결 시각은 주문한 때보다 하루까지만 이르다.
  const early = "반품과 교환의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음", hour = 3600000, base = day(0).getTime();
  for (const [o, n] of [[before, "RET-05"], [await claims("return", []), "RET-15"]] as const) {
    await yes(`${n} 주문보다 24시간 이름`, c => b.move(c, a, o.swap, n, new Date(base - 24 * hour)));
    await no(`${n} 주문보다 24시간 1초 이름`, c => b.move(c, a, o.swap, n, new Date(base - 24 * hour - 1000)), early, [drop("IF dom='return' AND reached=ANY(public.so_claim_terminal_states()) AND at<", "IF false AND at<")]);
    await no(`${n} -infinity`, c => b.move(c, a, o.swap, n, "-infinity"), early);
    await no(`${n} infinity`, c => b.move(c, a, o.swap, n, "infinity"), 'new row for relation "state_events" violates check constraint "state_events_check1"');
  }
  // 반품은 재발송을 기다리지 않는다.
  const back = await claims("return", paths.판매처처리대기!), only = "교환만 재발송을 기다릴 수 있음"; await no("반품의 RET-06", play(back, "RET-06"), only, [drop("AND c.kind<>'exchange' THEN", "AND false THEN")]); await no("반품의 RET-21", play(back, "RET-21"), only);
  process.stdout.write(`통과 RX02 끝나는 길 7개 × 상태 5개 × 종류 2개 × 공급처 3종 = ${cells}칸, 승인을 읽은 적 없는 교환 완료, 종결 시각의 하루 규칙\n`);

  // RX03: 교환과 재발송의 짝. 한쪽만, 시각이 다른 것, 먼저 당긴 것, 끝까지 옮긴 묶음을 공급처 3종에서 본다.
  const msg = { r07: "교환의 정상 종료는 같은 시각의 TRN-ORD-45와 함께 저장", o45: "재발송 건의 정상 종료는 같은 시각의 TRN-RET-07과 함께 저장", o42: "재발송하지 않는 이행중단은 같은 시각에 끝난 교환과 함께 저장", r08: "교환 불가는 재발송 건의 품절과 함께 저장", o16: "재발송 건의 품절은 TRN-RET-08과 함께 저장", r21: "다시 재발송을 기다리는 교환은 TRN-ORD-18과 함께 저장", o18: "재발송 건의 대체 공급처는 TRN-RET-21과 함께 저장", open: "끝나지 않은 재발송 건이 있는 교환은 끝낼 수 없음", sold: "품절인 재발송 건의 교환은 대체 공급처를 정해야 재발송을 기다림", ship: "재발송 건의 정상 종료에는 지금 송장이 필요", push: "교환 재발송 건의 송장은 판매처에 반영하지 않음", way: "교환 재발송 건은 교환과 함께 TRN-ORD-45로만 끝남", ours: "우리가 만든 교환 재발송 건만 가능한 전이" };
  const claimOnly = drop("IF p.claim_only IS NOT NULL AND NOT", "IF false AND NOT"), runOnly = drop("ELSIF p.run_only IS NOT NULL AND NOT public.so_event_beside(s,c.id,NULL,p.claim_transitions,CASE WHEN p.same_time THEN at END) THEN", "ELSIF false THEN");
  const left = drop("IF c.return_state=ANY(public.so_claim_terminal_states()) AND EXISTS", "IF false AND EXISTS"), sameTime = (n: string): Change => ["so_exchange_run_pairs", `ARRAY['${n}'],true`, `ARRAY['${n}'],false`];
  let pairs = 0;
  for (const k of kinds) {
    const got = await reship(k); await go(got, "송장", "ORD-10"); const sold = await reship(k); await go(sold, "ORD-16", "RET-08"); const live = await reship(k); pairs++;
    // 정상 종료.
    for (const p of [["RET-07", "ORD-45"], ["ORD-45", "RET-07"]]) await yes(`${k} ${p.join("+")}`, play(got, ...p));
    await no(`${k} RET-07만`, play(got, "RET-07"), msg.r07, [claimOnly, left]); await no(`${k} ORD-45만`, play(got, "ORD-45"), msg.o45, [runOnly]);
    await no(`${k} RET-07을 먼저 당김`, play(got, "RET-07", "당김", "ORD-45"), msg.r07, [claimOnly, left]); await no(`${k} ORD-45를 먼저 당김`, play(got, "ORD-45", "당김", "RET-07"), msg.o45, [runOnly]);
    await no(`${k} 시각이 다른 RET-07`, play(got, "ORD-45", "RET-07@"), msg.o45, [sameTime("TRN-ORD-45")]);
    await no(`${k} 송장을 판매처에 반영(ORD-20)`, play(got, "ORD-20"), msg.push, [drop("IF t IN ('TRN-ORD-20','TRN-ORD-21') THEN", "IF false THEN")]); await no(`${k} ORD-21`, play(got, "ORD-21"), msg.push);
    await no(`${k} 한 번에 ORD-20·24`, play(got, "ORD-20", "ORD-24"), msg.push, [drop("IF t IN ('TRN-ORD-20','TRN-ORD-21') THEN", "IF false THEN"), drop("AND t<>'TRN-ORD-45' THEN", "AND false THEN")]);
    // 품절로 돌아온 교환의 끝. 판매처가 거부, 철회, 반품으로 바꿈이나 교환 완료(RET-05)로 끝냈다.
    for (const n of ["RET-05", "RET-09", "RET-25"]) { await yes(`${k} ${n}+ORD-42`, play(sold, n, "ORD-42")); await yes(`${k} ORD-42+${n}`, play(sold, "ORD-42", n)); await no(`${k} ${n}만`, play(sold, n), msg.open, [left]); await no(`${k} ${n}을 먼저 당김`, play(sold, n, "당김", "ORD-42"), msg.open, [left]); await no(`${k} ${n}과 시각이 다른 ORD-42`, play(sold, n, "ORD-42@"), msg.o42, [sameTime("TRN-ORD-42")]); }
    await no(`${k} ORD-42만`, play(sold, "ORD-42"), msg.o42, [runOnly]); await no(`${k} ORD-42를 먼저 당김`, play(sold, "ORD-42", "당김", "RET-09"), msg.o42, [runOnly]);
    // 품절과 대체 공급처.
    await no(`${k} 품절만`, play(live, "ORD-16"), msg.o16, [runOnly, drop("IF c.return_state='재발송대기' AND r.state='공급사불가' THEN", "IF false THEN")]); await no(`${k} RET-08만`, play(live, "RET-08"), msg.r08, [claimOnly]); await no(`${k} RET-08을 먼저 당김`, play(live, "RET-08", "당김", "ORD-16"), msg.r08, [claimOnly]);
    // 판매처가 교환 불가를 알린 때와 공급처가 품절로 답한 때는 다를 수 있다. 대체 공급처도 같다.
    for (const p of [["ORD-16", "RET-08@"], ["ORD-16@", "RET-08"]]) await keep(`${k} 시각이 다른 ${p.join("+")}`, play(live, ...p), msg.o16, ["so_exchange_run_pairs", "ARRAY['TRN-ORD-16','TRN-ORD-17'],false", "ARRAY['TRN-ORD-16','TRN-ORD-17'],true"]);
    for (const p of [["대체", "RET-21@"], ["대체@", "RET-21"]]) await keep(`${k} 시각이 다른 ${p.join("+")}`, play(sold, ...p), msg.o18, ["so_exchange_run_pairs", "ARRAY['TRN-ORD-18'],false", "ARRAY['TRN-ORD-18'],true"]);
    await yes(`${k} RET-21+ORD-18`, play(sold, "RET-21", "대체")); await no(`${k} RET-21만`, play(sold, "RET-21"), msg.r21, [claimOnly, drop("IF c.return_state='재발송대기' AND r.state='공급사불가' THEN", "IF false THEN")]); await no(`${k} ORD-18만`, play(sold, "대체"), msg.o18, [runOnly]);
    await no(`${k} 품절인 채 다시 승인(RET-06)`, play(sold, "RET-06"), msg.sold, [drop("IF c.return_state='재발송대기' AND r.state='공급사불가' THEN", "IF false THEN")]);
    // 한 transaction에서 끝까지 옮긴 묶음.
    await yes(`${k} 품절, 교환 불가, 거부를 한 번에`, play(live, "ORD-16", "RET-08", "RET-09", "ORD-42")); await no(`${k} 한 번에 거부까지, 재발송은 품절인 채`, play(live, "ORD-16", "RET-08", "RET-09"), msg.open, [left]);
    await no(`${k} 한 번에 거부까지, 품절은 짝 없이`, play(live, "RET-08", "RET-09"), msg.r08, [claimOnly, left]);
    await no(`${k} 원 이행의 ORD-45`, async c => { const o = await b.make2(c, a, k, false); await b.ship(c, a, o.run, at); await b.move(c, a, o.run, k === "self" ? "ORD-11" : "ORD-10", at); await b.move(c, a, o.run, "ORD-45", at); }, msg.ours, [drop("IF t IN ('TRN-ORD-42','TRN-ORD-45') THEN RAISE", "IF false THEN RAISE")]);
    await no(`${k} 원 이행의 ORD-42`, async c => { const o = await b.make2(c, a, k); await b.move(c, a, o.run, "ORD-42", at); }, msg.ours, [drop("IF t IN ('TRN-ORD-42','TRN-ORD-45') THEN RAISE", "IF false THEN RAISE")]);
  }
  // 송장이 없거나 바뀐 옛 송장뿐이면 끝나지 않는다.
  const bare = await reship("manual"); await go(bare, "ORD-10"); const need = drop("IF t='TRN-ORD-45' AND NOT EXISTS", "IF false AND NOT EXISTS"); await no("송장 없는 정상 종료", play(bare, "RET-07", "ORD-45"), msg.ship, [need]);
  await b.save(a, c => b.ship(c, a, bare.run, at)); await yes("송장이 있는 정상 종료", play(bare, "RET-07", "ORD-45")); await b.save(a, c => c.query("UPDATE shipments SET superseded_at=clock_timestamp() WHERE fulfillment_id=$1", [bare.run]));
  await no("바뀐 옛 송장뿐인 정상 종료", play(bare, "RET-07", "ORD-45"), msg.ship, [drop(" AND h.superseded_at IS NULL)", ")")]);
  process.stdout.write(`통과 RX03 짝 4개를 공급처 ${pairs}종에서: 함께, 한쪽만, 다른 시각, 먼저 당긴 것, 한 번에 끝까지\n`);

  // RX04: 끝나는 길 × 재발송 이행의 상태 × 공급처. 저장되는 칸을 직접 적는다.
  const run: Record<string, string[]> = { 발주전송됨: [], 공급사확인: ["ORD-09"], 출고중지요청: ["ORD-12"], 출고중지됨: ["ORD-12", "ORD-14"], 송장수령: ["송장", "ORD-10"], 송장오류: ["송장", "ORD-10", "ORD-22"] };
  let combos = 0; const saved: string[] = [];
  for (const k of kinds) for (const [state, path] of [["발주대기", null], ...Object.entries(run)] as [string, string[] | null][]) {
    if (k === "self" && state === "공급사확인") continue; const o = await reship(k, path !== null); if (path?.length) await go(o, ...path.map(n => k === "self" && n === "ORD-12" ? "ORD-13" : n));
    for (const [label, names, want, ok] of [["정상 종료", ["RET-07", "ORD-45"], "", state === "송장수령"], ["교환 완료만", ["RET-07"], msg.r07, false], ["교환 불가만", ["RET-08"], msg.r08, false], ["교환 불가 뒤 거부", ["RET-08", "RET-09"], msg.r08, false], ["교환 불가 뒤 철회", ["RET-08", "RET-25"], msg.r08, false], ["교환 불가 뒤 반품 전환", ["RET-08", "RET-05"], msg.r08, false]] as const) {
      combos++; if (ok) { await yes(`${k} ${state} ${label}`, play(o, ...names)); saved.push(`${k} ${state}`); } else if (label === "정상 종료") await assert.rejects(b.save(a, play(o, ...names)), /앞 상태가 아님/); else await no(`${k} ${state} ${label}`, play(o, ...names), want);
    }
  }
  assert.deepEqual(saved, ["self 송장수령", "manual 송장수령", "trade_link 송장수령"]);
  process.stdout.write(`통과 RX04 끝나는 길 6개 × 재발송 상태 7개 × 공급처 3종 = ${combos}칸(직접 출고의 공급사확인은 발송 확정과 같은 상태)\n`);

  // RX05: 두 번째 교환. 앞 재발송은 앞 교환의 것이라 새 교환을 붙잡지 않는다.
  for (const k of kinds) {
    const one = await reship(k); await b.save(a, c => b.finish(c, a, one, at)); await b.save(a, async c => { await b.free(c, one); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [one.run]); });
    const next = await b.save(a, async c => { const swap = await insert(c, "claims", { seller_id: a.seller, order_item_id: one.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: at, return_state: "접수감지" }); for (const n of paths.판매처처리대기!) await b.move(c, a, swap, n, at); return { ...one, swap }; });
    for (const n of ["RET-05", "RET-09", "RET-25"]) await yes(`${k} 앞 교환의 재발송이 끝난 주문의 새 교환 ${n}`, play(next, n));
    const two = await b.save(a, async c => { await b.move(c, a, next.swap, "RET-06", at); const r = await insert(c, "fulfillment_runs", { seller_id: a.seller, order_item_id: one.item, supplier_id: first[k], kind: "replacement", replacement_claim_id: next.swap, prior_run_id: one.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); await b.move(c, a, r, "ORD-01", at); const p = await b.place(c, a, { item: one.item, run: r }, k, first[k]); await b.send(c, a, { run: r, batch: p.batch }, k, at); return { ...next, run: r, ...p }; }) as Swap;
    await go(two, "송장", "ORD-10"); await no(`${k} 두 번째 재발송의 RET-07만`, play(two, "RET-07"), msg.r07, [claimOnly, left]); await yes(`${k} 두 번째 재발송의 정상 종료`, play(two, "RET-07", "ORD-45"));
  }
  process.stdout.write("통과 RX05 앞 재발송이 끝난 뒤의 새 교환: 끝나는 길 3개와 두 번째 재발송의 짝, 공급처 3종\n");
  // RX06: 재발송하지 않는 이행중단의 시각을 수집 시각에서 얻었으면 그 교환을 끝낸 수집이 근거다(DB.md §26.3).
  { const o = await reship("manual"); await go(o, "ORD-16", "RET-08"); const text = "취소 완료를 확인한 수집 시각 근거 필요", part = (seen: Date | null, end = "RET-25", when = at): Run => async c => { if (seen) await c.query("UPDATE claims SET observed_at=$2 WHERE id=$1", [o.swap, seen]); await b.move(c, a, o.swap, end, when); await b.move(c, a, o.run, "ORD-42", when, {}, { terminal_time_source: "collection_confirmation" }); };
    for (const n of ["RET-05", "RET-09", "RET-25"]) await yes(`수집 시각으로 끝난 ${n}`, part(at, n)); const same: Change = ["so_stop_collection_basis", " AND c.observed_at=p_at", ""];
    await no("그 시각에 읽지 않은 교환", part(late), text, [same]); await no("처음 본 시각이 다른 교환", part(null), text, [same]); await no("취소 완료를 확인한 시각은 근거가 아님", async c => { await b.collect(c, o.item, at, true); await part(null)(c); }, text, [same]); }
  process.stdout.write("통과 RX06 수집 시각으로 끝난 재발송은 그 교환을 같은 시각에 읽은 수집만 근거\n");
  // RX07: 재발송 건이 없는 교환과, 재발송 건을 만들 때의 검사.
  for (const k of kinds) {
    const waiting = await claims("exchange", [...paths.판매처처리대기!, "RET-06"], k), open = await claims("exchange", paths.판매처처리대기!, k), none = "IF r.id IS NULL AND t='TRN-RET-07' THEN";
    await no(`${k} 재발송 건이 없는 RET-08`, play(waiting, "RET-08"), msg.r08, [drop(none, "IF r.id IS NULL THEN")]); await no(`${k} 재발송 건이 없는 RET-21`, play(open, "RET-21"), msg.r21, [drop(none, "IF r.id IS NULL THEN")]); await no(`${k} 한 번에 RET-08·09`, play(waiting, "RET-08", "RET-09"), msg.r08, [drop(none, "IF r.id IS NULL THEN")]);
    await keep(`${k} 판매처가 새 주문으로 재발송한 RET-07`, play(waiting, "RET-07"), msg.r07, drop(none, "IF false THEN")); for (const n of ["RET-05", "RET-09", "RET-25"]) await yes(`${k} 재발송 건이 없는 ${n}`, play(open, n));
    const make = (o: Swap): Run => async c => { await b.free(c, o); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [o.run]); await insert(c, "fulfillment_runs", { seller_id: a.seller, order_item_id: o.item, supplier_id: first[k], kind: "replacement", replacement_claim_id: o.swap, prior_run_id: o.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); };
    await yes(`${k} 승인된 교환의 재발송을 만듦`, make(waiting)); await yes(`${k} 승인을 읽기 전에 재발송을 만듦`, make(open));
    for (const n of ["RET-05", "RET-09", "RET-25"]) { const over = await claims("exchange", [...paths.판매처처리대기!, n], k), made = make(over); await no(`${k} ${n}로 끝난 교환에 재발송을 만듦`, made, msg.open, [left]); assert.equal(said(await b.attempt(a, made, () => db.query("DROP TRIGGER exchange_run_made ON fulfillment_runs"))), "저장됨"); killed(1); }
  }
  process.stdout.write("통과 RX07 재발송 건이 없는 교환은 RET-07과 끝나는 길 3개만 저장하고 RET-08·21은 거부, 끝난 교환에는 재발송 건을 만들 수 없음, 공급처 3종\n");
  // RX08: 결과를 적으면 화면이 읽는 상품주문의 판이 오르고, 결과의 시각은 주문보다도 하루 넘게 이를 수 없다.
  { const o = await reship("manual"), revision = async (c: C) => (await c.query("SELECT mutation_revision r FROM order_items WHERE id=$1", [o.item])).rows[0].r as string, write = (v: string | null, when: Date | null) => (c: C) => c.query("UPDATE claims SET exchange_outcome=$2,exchange_outcome_at=$3 WHERE id=$1", [o.swap, v, when]);
    const raised = (w: (c: C) => Promise<unknown>, first?: (c: C) => Promise<unknown>): Run => async c => { if (first) await first(c); const was = await revision(c); await w(c); if (await revision(c) === was) throw Object.assign(new Error("판이 오르지 않음"), { code: "판" }); };
    const columns = (from: string, to: string) => async () => { const d = (await db.query("SELECT pg_get_triggerdef(oid) d FROM pg_trigger WHERE tgrelid='claims'::regclass AND tgname='z_mutation_propagate'")).rows[0].d as string; assert.equal(d.split(from).length, 2, from); await db.query("DROP TRIGGER z_mutation_propagate ON claims"); await db.query(d.replace(from, to)); };
    const both = columns(",exchange_outcome,exchange_outcome_at'", "'"), value = columns(",exchange_outcome,exchange_outcome_at'", ",exchange_outcome_at'");
    for (const [label, run, without] of [["처음 적음", raised(write("rejected", at)), both], ["비움", raised(write(null, null), write("rejected", at)), both], ["같은 시각의 다른 값", raised(write("done", at), write("rejected", at)), value]] as const) { await yes(`판: ${label}`, run); assert.equal(said(await b.attempt(a, run, without)), "판 판이 오르지 않음", label); killed(1); }
    const old = await b.save(a, async c => { const p = await b.make2(c, a, "manual", false), swap = await insert(c, "claims", { seller_id: a.seller, order_item_id: p.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: at, return_state: "접수감지" }); for (const n of [...paths.판매처처리대기!, "RET-06"]) await b.move(c, a, swap, n, new Date(base - 120 * hour)); return swap; }) as string, set = (when: Date): Run => c => c.query("UPDATE claims SET exchange_outcome='rejected',exchange_outcome_at=$2 WHERE id=$1", [old, when]);
    await yes("승인이 주문보다 이른 교환: 주문보다 24시간 이른 결과", set(new Date(base - 24 * hour))); await no("승인이 주문보다 이른 교환: 주문보다 24시간 1초 이른 결과", set(new Date(base - 24 * hour - 1000)), "교환 결과의 시각은 교환 승인보다 하루 넘게 이를 수 없음", [["so_exchange_outcome_guard", "SELECT greatest(max(e.occurred_at),(SELECT o.ordered_at", "SELECT least(max(e.occurred_at),(SELECT o.ordered_at"]]); }
  process.stdout.write("통과 RX08 결과를 적거나 바꾸거나 비우면 상품주문의 판이 오름, 결과의 시각은 승인과 주문 가운데 늦은 것보다 하루까지만 이름\n");
  process.stdout.write(`통과 변이 ${killed()}종이 모두 드러남\n`);
} finally { await e.close(); }
