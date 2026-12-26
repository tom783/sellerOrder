import assert from "node:assert/strict";
import { bench, day, flush, judge, kinds, said, without, type Change, type Kind, type Order, type Run } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { download, mark, notYet, type Batch } from "./manual-handoff-fixture.ts";
import { sender, words } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-253 교환을 승인한 뒤 판매처가 알린 다른 결과, 그 이력, 재발송 건의 멈춤과 재개(DB.md §32.3·32.4). 거부마다 그 조건을 뺀 변이를 함께 본다. 격리 PG17 전용.
const e = await environment("exchangeoutcome");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db), other = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const { yes, no, killed } = judge(db, b, a), t = sender(db, b, a), at = day(8), late = day(9);
  type Swap = Order & { swap: string };
  const values = ["rejected", "returned", "withdrawn", "done"] as const, first = {} as Record<Kind, string>, next = {} as Record<Kind, string>;
  for (const k of kinds) await b.save(a, async c => { first[k] = await b.supplier(c, a, k); next[k] = await b.supplier(c, a, k, "다음"); });
  /** 승인된 교환과 재발송. sent가 false면 줄만 넣은 발주대기다. 원 이행은 day 1, 승인은 day 6이다. */
  const reship = async (k: Kind = "manual", sent = false): Promise<Swap> => { const o = await b.make(a, k, "발송처리완료"); return b.save(a, c => b.reship(c, a, o, first[k], day(6), sent)); };
  const write = (o: { swap: string }, value: string | null, when: Date | string | null = value === null ? null : at): Run => c => c.query("UPDATE claims SET exchange_outcome=$2,exchange_outcome_at=$3 WHERE id=$1", [o.swap, value, when]);
  /** 차례로 옮긴다. "=값"은 결과를 적고 "=값@"는 하루 늦은 시각으로 적는다. "="는 비운다. "비우며 RET-xx"는 같은 문장에서 비운다. "취소"는 새 취소가 열린다. 나머지는 보내기 시험의 이름과 같다. */
  const steps = (o: Swap, ...names: string[]): Run => async c => {
    for (const n of names) {
      if (n === "=") await write(o, null)(c); else if (n.startsWith("=")) await write(o, n.slice(1).replace("@", ""), n.endsWith("@") ? late : at)(c);
      else if (n.startsWith("비우며 ")) await b.move(c, a, o.swap, n.slice(4), at, { exchange_outcome: null, exchange_outcome_at: null }); else if (n.startsWith("RET")) await b.move(c, a, o.swap, n, at);
      else if (n === "취소") await b.claim(c, a, o, at); else if (n === "송장") await b.ship(c, a, o.run, at); else if (n === "대체") { await b.free(c, o); await b.move(c, a, o.run, "ORD-18", at, { supplier_id: next[o.kind] }); }
      else if (n.startsWith("ORD")) await b.move(c, a, o.run, b.step(o.kind, n) ?? n, at); else await t.play(o, n)(c);
    }
  };
  const go = (o: Swap, ...names: string[]) => b.save(a, steps(o, ...names));
  const RULE = "so_exchange_outcome_guard", REC = "so_exchange_outcome_record", HOLD = "so_exchange_hold_guard", START = "so_send_start_guard", RUN = "so_exchange_run_guard", STILL = "so_exchange_unheld";
  const msg = { still: "같은 결과를 다시 읽어도 교환 결과의 시각은 바뀌지 않음", ahead: "교환 결과의 시각은 앞날일 수 없음", early: "교환 결과의 시각은 교환 승인보다 하루 넘게 이를 수 없음", hold: "확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함", why: "재발송 건은 교환 확인이 필요하거나 다른 클레임이 열려 있을 때만 보류", resume: "멈출 까닭이 남은 재발송 건은 다시 발주대기로 갈 수 없음", start: "확인이 필요한 교환의 재발송 건은 보류하고 뺀 뒤에 보낼 수 있음", close: "판매처가 교환 완료가 아닌 결과를 알린 교환은 정상 종료로 닫을 수 없음", check: 'new row for relation "claims" violates check constraint "claims_exchange_outcome"' };
  const history = async (o: { swap: string }) => (await db.query("SELECT outcome,outcome_at FROM claim_exchange_outcomes WHERE claim_id=$1 ORDER BY recorded_at", [o.swap])).rows.map(r => [r.outcome, r.outcome_at?.toISOString() ?? null]);
  const unheld: Change = [RULE, "IF public.so_exchange_unheld(s,NEW.claim_id) THEN", "IF false THEN"];

  // EO01: 값과 시각.
  const gone = await reship("manual", true), hour = 3600000; let count = 0;
  for (const v of values) { await yes(`${v}`, write(gone, v)); count++; for (const w of values) if (v !== w) { await yes(`${v} 뒤 ${w}`, steps(gone, `=${v}`, `=${w}@`)); count++; } }
  for (const [label, v, when] of [["시각 없는 값", "rejected", null], ["값 없는 시각", null, at], ["모르는 값", "cancelled", at], ["infinity", "rejected", "infinity"], ["-infinity", "rejected", "-infinity"]] as const) await no(label, write(gone, v, when), msg.check);
  await no("앞날", write(gone, "rejected", new Date(Date.now() + 60000)), msg.ahead, [[REC, "IF NEW.exchange_outcome_at>clock_timestamp() THEN", "IF false THEN"]], "claim_exchange_outcome_value");
  await yes("승인보다 24시간 이름", write(gone, "rejected", new Date(day(6).getTime() - 24 * hour))); await no("승인보다 24시간 1초 이름", write(gone, "rejected", new Date(day(6).getTime() - 24 * hour - 1000)), msg.early, [[RULE, "IS NOT TRUE THEN RAISE EXCEPTION '교환 결과의 시각은", "IS NULL THEN RAISE EXCEPTION '교환 결과의 시각은"]]);
  // 재발송대기인 교환에만 적는다. 떠나면 비운다.
  const paths: Record<string, string[]> = { 접수감지: [], 판매자회수안내대기: ["RET-17"], 회수진행: ["RET-01"], 검수대기: ["RET-01", "RET-02"], 판매처처리대기: ["RET-01", "RET-02", "RET-03"] };
  const claims = async (kind: "return" | "exchange", path: string[]): Promise<Swap> => { const o = await b.make(a, "manual", "발송처리완료"); return b.save(a, async c => { const swap = await insert(c, "claims", { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: at, return_state: "접수감지" }); for (const n of path) await b.move(c, a, swap, n, day(7)); return { ...o, swap }; }); };
  for (const [state, path] of Object.entries(paths)) await no(`${state}인 교환`, write(await claims("exchange", path), "rejected"), msg.check);
  await no("반품", write(await claims("return", paths.판매처처리대기!), "rejected"), msg.check); const alone = await claims("exchange", [...paths.판매처처리대기!, "RET-06"]); await yes("재발송 건이 없는 교환", write(alone, "rejected"));
  await no("처음부터 값이 있는 교환", c => insert(c, "claims", { seller_id: a.seller, order_item_id: gone.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: at, return_state: "접수감지", exchange_outcome: "rejected", exchange_outcome_at: at }), msg.check);
  const back = await reship("manual", true); await go(back, "=rejected"); await no("값을 둔 채 재발송대기를 떠남", steps(back, "ORD-16", "RET-08"), msg.check); await yes("비우며 떠남", steps(back, "ORD-16", "비우며 RET-08"));
  // 같은 결과를 다시 읽음.
  const again: Change = [REC, "IF NEW.exchange_outcome=OLD.exchange_outcome THEN", "IF false THEN"], before: Change = [RULE, "IF before_value.outcome=NEW.outcome AND", "IF false AND"];
  await no("같은 값, 다른 시각", steps(back, "=rejected@"), msg.still, [again, before]); await yes("같은 값, 같은 시각", steps(back, "=rejected")); await no("비웠다가 같은 값을 다른 시각으로", steps(back, "=", "=rejected@"), msg.still, [before]); await no("다른 값을 거쳐 같은 값을 다른 시각으로", steps(back, "=done", "=rejected@"), msg.still, [before]);
  const cleared = await reship("manual", true); await go(cleared, "=rejected"); await go(cleared, "="); await yes("승인으로 돌아온 뒤 다시 거부", steps(cleared, "=rejected@"));
  process.stdout.write(`통과 EO01 값 4개와 바뀜 ${count - 4}가지, 짝 없는 값과 틀린 시각, 재발송대기가 아닌 상태 5개와 반품을 거부, 같은 결과를 다시 읽으면 시각이 그대로\n`);

  // EO02: 이력. 비운 뒤에도 언제 무엇이었는지 남고, 앱은 읽기만 한다.
  await go(cleared, "=done@"); assert.deepEqual(await history(cleared), [["rejected", at.toISOString()], [null, null], ["done", late.toISOString()]]);
  await go(back, "=rejected"); assert.deepEqual(await history(back), [["rejected", at.toISOString()]]);
  await b.save(a, async c => { assert.equal((await c.query("SELECT count(*)::int n FROM claim_exchange_outcomes WHERE claim_id=$1", [cleared.swap])).rows[0].n, 3); }); await b.save(other, async c => { assert.equal((await c.query("SELECT count(*)::int n FROM claim_exchange_outcomes")).rows[0].n, 0, "다른 판매자"); });
  for (const sql of ["INSERT INTO claim_exchange_outcomes(seller_id,claim_id,outcome,outcome_at) SELECT seller_id,claim_id,outcome,outcome_at FROM claim_exchange_outcomes LIMIT 1", "UPDATE claim_exchange_outcomes SET outcome='done'", "DELETE FROM claim_exchange_outcomes"]) await no(`앱의 ${sql.slice(0, 6)}`, c => c.query(sql), "permission denied for table claim_exchange_outcomes", [], "", "42501");
  const owner = async (sql: string, args: unknown[], seller = a.seller) => { await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); try { await db.query("SELECT set_config('app.seller_id',$1,true)", [seller]); await db.query(sql, args); await flush(db); return "저장됨"; } catch (x) { return said(x as never); } finally { await db.query("ROLLBACK"); } };
  for (const sql of ["UPDATE claim_exchange_outcomes SET outcome='done' WHERE claim_id=$1", "DELETE FROM claim_exchange_outcomes WHERE claim_id=$1"]) assert.match(await owner(sql, [cleared.swap]), /^(23514|55000) /, sql);
  assert.match(await owner("INSERT INTO claim_exchange_outcomes(seller_id,claim_id) VALUES($1,$2)", [other.seller, cleared.swap], other.seller), /^23503 .*claim_exchange_outcomes_claim/);
  process.stdout.write("통과 EO02 비우고 바꾼 이력 3줄, 다시 읽으면 줄이 늘지 않음, 다른 판매자는 0줄, 앱과 소유자의 고치기와 지우기, 다른 판매자의 클레임을 가리키는 줄을 거부\n");

  // EO03: 멈춤과 재개. 확인 필요인 교환의 재발송 건은 발주대기로 남지 않는다.
  let cells = 0;
  for (const k of kinds) for (const v of values) {
    const o = await reship(k); await no(`${k} ${v}: 발주대기로 남음`, steps(o, `=${v}`), msg.hold, [unheld]); await yes(`${k} ${v}: 보류와 함께`, steps(o, `=${v}`, "ORD-05", "빼기")); await yes(`${k} ${v}: 보류가 먼저`, steps(o, "ORD-05", "빼기", `=${v}`)); cells++;
  }
  for (const k of kinds) {
    const o = await reship(k), noWhy: Change = [HOLD, "IF NOT held AND others=0 THEN", "IF false THEN"], noHold: Change = [HOLD, "IF held OR others>0 THEN", "IF false THEN"], last: Change = [HOLD, "IF public.so_exchange_unheld(s,claim) THEN", "IF false THEN"];
    await no(`${k} 까닭 없는 보류`, steps(o, "ORD-05"), msg.why, [noWhy]); await yes(`${k} 취소가 열린 보류`, steps(o, "취소", "ORD-05"));
    await no(`${k} 값 없이 다른 값만 당김`, steps(o, "=rejected", "당김", "ORD-05"), msg.hold, [unheld]);
    await go(o, "=rejected", "ORD-05", "빼기"); await no(`${k} 값이 있는 재개`, steps(o, "ORD-06"), msg.resume, [noHold, last]); await no(`${k} 값이 있는 재개: 마지막 상태`, steps(o, "ORD-06"), msg.resume, [noHold], msg.hold); await yes(`${k} 비우고 재개`, steps(o, "=", "ORD-06")); await yes(`${k} 비우기만(재개는 나중)`, steps(o, "="));
    await no(`${k} 취소가 열린 재개`, steps(o, "=", "취소", "ORD-06"), msg.resume, [noHold]);
    await no(`${k} 비우고 재개한 뒤 다시 값`, steps(o, "=", "ORD-06", "=done"), msg.resume, [noHold, last, unheld]);
    // 승인으로 돌아온 재발송은 새 줄로 다시 보내고 정상으로 끝난다. 실제로 저장한다.
    await go(o, "=", "ORD-06"); const p = await b.save(a, c => b.place(c, a, { item: o.item, run: o.run }, k, first[k])); await b.save(a, c => b.send(c, a, { run: o.run, batch: p.batch }, k, at)); await go(o, "송장", "ORD-10"); await go(o, "RET-07", "ORD-45"); assert.equal((await b.facts(o)).state, "발송처리완료");
  }
  // 새는 길 (1) 판매 상품이 연결되지 않은 재발송 건이 연결된 때.
  const unmatched = async () => { const o = await reship(); await t.plant("UPDATE fulfillment_runs SET state='매칭필요' WHERE id=$1", [o.run]); await b.save(a, c => b.free(c, o)); return o; };
  const m = await unmatched(); await yes("매칭필요에 값", steps(m, "=rejected")); await go(m, "=rejected"); await no("값이 있는 매칭필요를 연결", steps(m, "ORD-03"), msg.hold, [[HOLD, "IF public.so_exchange_unheld(s,claim) THEN", "IF false THEN"]]); await yes("연결과 보류를 함께", steps(m, "ORD-03", "ORD-05"));
  // 재발송을 만들면서 값을 함께 적은 묶음.
  { const o = await claims("exchange", [...paths.판매처처리대기!, "RET-06"]), made = (hold: boolean): Run => async c => { await b.free(c, o); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [o.run]); await write(o, "rejected")(c); const r = await insert(c, "fulfillment_runs", { seller_id: a.seller, order_item_id: o.item, supplier_id: first.manual, kind: "replacement", replacement_claim_id: o.swap, prior_run_id: o.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); await b.move(c, a, r, "ORD-01", at); if (hold) await b.move(c, a, r, "ORD-05", at); }; await no("값이 있는 교환의 새 재발송이 발주대기", made(false), msg.hold, [unheld, [HOLD, "IF public.so_exchange_unheld(s,claim) THEN", "IF false THEN"]]); await yes("값이 있는 교환의 새 재발송을 보류", made(true)); }
  process.stdout.write(`통과 EO03 멈춤 ${cells}칸(값 4개 × 공급처 3종), 까닭 없는 보류와 까닭이 남은 재개를 거부, 다시 승인되면 새 줄로 보내 정상 종료까지 저장, 매칭필요에서 연결한 때와 새로 만든 재발송\n`);

  // EO04: 보내는 중과 그 결과. 연결된 공급처와 미가입 공급처.
  const held: Change = [HOLD, "THEN RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함' USING ERRCODE='23514',DETAIL", "AND false THEN RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함' USING ERRCODE='23514',DETAIL"], open: Change = [STILL, "public.so_send_result_open(l.seller_id,l.id)", "false"];
  for (const k of ["manual", "trade_link"] as const) {
    const flying = async (...more: string[]) => { const o = await reship(k); for (const n of ["PO-01", "PO-03", ...more]) await go(o, n); return o; };
    const o = await flying(); await yes(`${k} 보내는 중에 읽은 결과`, steps(o, "=rejected")); await no(`${k} 보내는 중의 보류`, steps(o, "=rejected", "ORD-05"), words.hold); await go(o, "=rejected");
    await yes(`${k} 받음`, steps(o, "PO-06", "ORD-08")); await no(`${k} 받지 않음, 발주대기인 채`, steps(o, "PO-07:post_failed"), msg.hold, [held]); await yes(`${k} 받지 않음, 보류하고 뺌`, steps(o, "PO-07:post_failed", "ORD-05", "빼기")); await yes(`${k} 까닭을 모르는 실패`, steps(o, "PO-07"));
    assert.equal(said(await b.attempt(a, steps(o, "=done"), async () => { await without(db, ...open); })), `23514 ${msg.hold}`, "보내는 중을 보지 않는 변이"); killed(1);
    await go(o, "PO-07"); await no(`${k} 까닭을 모르는 실패의 보류`, steps(o, "ORD-05"), words.hold); await yes(`${k} 까닭을 모르는 실패에서 다시 보내기`, steps(o, "PO-08")); assert.equal(said(await b.attempt(a, steps(o, "PO-08"), async () => { await without(db, START, " AND NOT unsure AND EXISTS(SELECT 1 FROM public.claims c", " AND EXISTS(SELECT 1 FROM public.claims c"); })), `23514 ${msg.start}`); killed(1);
    await go(o, "PO-08"); await go(o, "PO-07:post_failed", "ORD-05", "빼기"); await go(o, "="); await go(o, "ORD-06"); await yes(`${k} 실패한 발주서에서 뺀 재발송을 다시 넣음`, async c => { const p = await b.place(c, a, { item: o.item, run: o.run }, k, first[k]); await b.send(c, a, { run: o.run, batch: p.batch }, k, at); });
    // 새는 길 (2) 발주대기인 채 보내기 시작. 옛 자료나 받은 파일의 답 뒤에 생긴다.
    for (const [start, path] of [["PO-03", ["PO-01"]], ["PO-04", ["PO-01", "PO-02"]], ["PO-08", ["PO-01", "PO-03", "PO-07:post_failed"]]] as const) { const x = await reship(k); for (const n of path) await go(x, n); await t.plant("UPDATE claims SET exchange_outcome='rejected',exchange_outcome_at=$2 WHERE id=$1", [x.swap, at]); await no(`${k} ${start}: 발주대기인 채 보내기 시작`, steps(x, start), msg.start, [[START, "THEN '교환'", "THEN NULL"]]); await yes(`${k} ${start}: 보류하고 뺀 뒤`, async c => { await steps(x, "ORD-05", "빼기")(c); }); }
    // 보내기 전의 발주서마다 뺀 뒤 다시 승인돼 새 발주서에 넣는 길을 실제로 저장한다.
    for (const path of [[], ["PO-01"], ["PO-01", "PO-02"]]) { const x = await reship(k); for (const n of path) await go(x, n); await go(x, "=withdrawn", "ORD-05", "빼기"); await go(x, "=", "ORD-06"); const p = await b.save(a, c => b.place(c, a, { item: x.item, run: x.run }, k, first[k])); await b.save(a, c => b.send(c, a, { run: x.run, batch: p.batch }, k, at)); }
  }
  // 자체 출고는 발송 확정이 곧 보낸 것이다.
  { const o = await reship("self"), sent: Run = async c => { await b.send(c, a, { run: o.run, batch: o.batch }, "self", at); }; await yes("발송 확정 뒤에 읽은 결과", async c => { await sent(c); await write(o, "rejected")(c); }); await no("결과를 읽은 뒤 발송 확정", async c => { await write(o, "rejected")(c); await sent(c); }, msg.hold, [[HOLD, "IF held AND (SELECT", "IF false AND (SELECT"], ]); }
  process.stdout.write("통과 EO04 보내는 중에 읽은 결과는 받음과 받지 않음이 나온 뒤 멈춤, 까닭을 모르는 실패는 다시 보낼 수 있음, 발주대기인 채 보내기를 시작하는 길 3개를 거부, 자체 출고의 확정 앞뒤\n");

  // EO05: 받은 파일에 든 재발송. 이미 전했다는 답만 된다. 아직 안 전했다는 답은 T277-304의 일이다.
  for (const v of values) {
    const o = await reship(); for (const n of ["PO-01", "PO-03", "PO-07:post_failed"]) await go(o, n); const m = { ...a, batch: o.batch, supplier: first.manual, items: [{ item: o.item, run: o.run, line: o.line }] } as unknown as Batch;
    await b.save(a, c => download(c, m)); await yes(`${v}: 파일을 받은 뒤 읽은 결과`, steps(o, `=${v}`)); await no(`${v}: 파일을 받은 재발송의 보류`, steps(o, `=${v}`, "ORD-05"), words.file); await go(o, `=${v}`);
    await yes(`${v}: 이미 전했어요`, c => mark(c, m)); await no(`${v}: 그대로 다시 보내기`, steps(o, "PO-08"), msg.start); await assert.rejects(b.save(a, c => notYet(c, m)), /묻는 중이 아님/);
    assert.equal(said(await b.attempt(a, steps(o, "=done@"), async () => { await without(db, STILL, "h.superseded_at IS NULL", "false"); })), v === "done" ? `23514 ${msg.still}` : `23514 ${msg.hold}`, "받은 파일을 보지 않는 변이"); killed(1);
    if (v === "done") { await b.save(a, c => mark(c, m)); await go(o, "송장", "ORD-10"); await go(o, "비우며 RET-07", "ORD-45"); assert.equal((await b.facts(o)).state, "발송처리완료"); }
  }
  process.stdout.write("통과 EO05 받은 파일에 든 재발송은 결과를 적되 보류와 다시 보내기를 거부하고 '이미 전했어요'만 저장됨\n");

  // EO06: 늦은 송장으로 정상 종료하는 것은 값이 비었거나 교환 완료일 때뿐이다.
  const ended = async (...names: string[]) => { const o = await reship("manual", true); await go(o, "송장", "ORD-10"); for (const n of names) await go(o, n); return o; }, bad: Change = [RUN, "IF t='TRN-RET-07' AND EXISTS", "IF false AND EXISTS"];
  for (const v of ["rejected", "returned", "withdrawn"]) { const o = await ended(`=${v}`); for (const [label, ...names] of [["한 문장으로", "비우며 RET-07", "ORD-45"], ["비운 뒤", "=", "RET-07", "ORD-45"], ["비우고 당긴 뒤", "=", "당김", "RET-07", "ORD-45"], ["교환 완료를 거쳐", "=done@", "비우며 RET-07", "ORD-45"], ["짝이 먼저", "ORD-45", "비우며 RET-07"]] as const) await no(`${v} ${label}`, steps(o, ...names), msg.close, [bad]); await no(`${v} 값을 둔 채`, steps(o, "RET-07", "ORD-45"), msg.check); }
  for (const [label, ...path] of [["값 없음"], ["교환 완료", "=done"], ["거부 뒤 교환 완료", "=rejected", "=done@"], ["거부 뒤 승인 복귀", "=rejected", "="], ["거부, 승인 복귀, 교환 완료", "=rejected", "=", "=done@"]] as string[][]) { const o = await ended(...path); await yes(`${label}: 늦은 송장`, steps(o, "비우며 RET-07", "ORD-45")); await go(o, "비우며 RET-07", "ORD-45"); const h = await history(o); if (path.length) assert.equal(h.at(-1)![0], null); }
  { const o = await ended(); await no("한 번에 거부를 적고 정상 종료", steps(o, "=rejected", "비우며 RET-07", "ORD-45"), msg.close, [bad]); await yes("한 번에 교환 완료를 적고 정상 종료", steps(o, "=done", "비우며 RET-07", "ORD-45")); }
  process.stdout.write("통과 EO06 거부·반품 전환·철회가 있던 교환은 비우거나 다른 값을 거쳐도 정상 종료로 닫지 못함, 교환 완료와 승인 복귀는 닫힘\n");

  // EO07: 값이 있는 채 이미 보낸 재발송이 품절로 돌아온 뒤의 끝. 대체 공급처를 정했으면 재발송대기라 닫지 않고 확인 필요로 멈춘다.
  for (const k of kinds) for (const v of values) for (const n of ["RET-05", "RET-09", "RET-25"]) { const o = await reship(k, true); await go(o, `=${v}`); await go(o, "ORD-16", "비우며 RET-08"); await yes(`${k} ${v} 뒤 품절, ${n}`, steps(o, n, "ORD-42")); if (n === "RET-05") { await go(o, "RET-21", "대체"); const before2 = await b.facts(o); assert.equal(before2.state, "발주대기"); await assert.rejects(go(o, "RET-05", "ORD-42"), /앞 상태가 아님/); await no(`${k} 대체 공급처를 정한 뒤 교환 완료, 멈추지 않음`, steps(o, "=done@"), msg.hold, [unheld]); await go(o, "=done@", "ORD-05"); assert.equal((await b.facts(o)).state, "발주보류"); await assert.rejects(b.save(a, c => b.move(c, a, o.run, "ORD-42", at)), /앞 상태가 아님/); } }
  process.stdout.write("통과 EO07 결과를 안 뒤 품절로 돌아온 재발송의 끝 3개(값 4개 × 공급처 3종), 대체 공급처를 정한 뒤의 교환 완료는 닫지 않고 멈춤\n");
  process.stdout.write(`통과 변이 ${killed()}종이 모두 드러남\n`);
} finally { await e.close(); }
