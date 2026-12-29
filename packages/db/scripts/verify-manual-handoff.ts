import assert from "node:assert/strict";
import * as h from "./manual-handoff-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import { publish, requiredExclusion, revision, templateContext } from "./supplier-template-test.ts";

// T277-157 발주 파일의 판, 받은 기록, 빠진 주문, 전달함, 양식, 보존(DB.md §23.2~23.9). 격리 PG17 전용.
const t = await h.bench("handoff"), { root, make, run, deny, state, count, ok } = t;
const valid = { by: "so_handoff_file_valid" }, ids = (a: h.Batch, ...n: number[]) => n.map(i => a.items[i]!.item);
try {
  // MH01 판과 다시 받기
  const a = await make(3); await run(a, db => h.download(db, a)); const f1 = (await h.current(root, a)).id, before = await revision(root, "purchase_orders", a.batch);
  assert.equal(await run(a, db => h.download(db, a)), f1); assert.equal(await count("batch_handoff_downloads WHERE file_id=$1", [f1]), 2); assert.equal(await revision(root, "purchase_orders", a.batch), before);
  ok("MH01 다시 받기는 같은 판이고 기록만 늘며 차수의 판(mutation_revision)은 그대로");

  // MH02 새 판의 내용(§23.6의 1~5)
  for (const [name, o] of [["확정 전", { upto: "검토대기" }], ["전달됨", { upto: "전달됨" }], ["전송중", { upto: "전송중" }]] as const) { const x = await make(2, o); await deny(`${name} 차수의 판`, x, { ...valid, message: "직접 전달을 기다리는 확정 차수만" }, db => h.addFile(db, x, ids(x, 0, 1))); }
  const b = await make(3), wrong = { ...valid, message: "상품주문이 남은 발주 줄과 다름" };
  await deny("주문이 없는 파일", b, wrong, db => h.addFile(db, b, [])); await deny("주문을 빠뜨린 첫 판", b, wrong, db => h.addFile(db, b, ids(b, 0, 1)));
  { const other = await make(1); await deny("다른 판매자의 주문이 든 파일", b, { code: "23503" }, async db => h.addFile(db, b, [...ids(b, 0, 1, 2), other.items[0]!.item])); }
  await deny("받은 기록 없는 판", b, { ...valid, message: "받은 기록이 없는" }, db => h.addFile(db, b, ids(b, 0, 1, 2), {}, false));
  await deny("1판이 아닌 번호로 시작", b, { constraint: "handoff_file_first" }, db => h.addFile(db, b, ids(b, 0, 1, 2), { file_no: 2 }));
  for (const [name, more] of [["다른 목적", { purpose: "inspection_photo" }], ["개인정보 표시 없음", { contains_pii: false }]] as const) await deny(`${name}의 파일`, b, { ...valid, message: "검사를 마친 발주 파일만" }, async db => h.addFile(db, b, [], { asset_id: await h.asset(db, b, ids(b, 0, 1, 2), more) }));
  await deny("확정한 차수에 줄 더하기", b, { by: "so_freeze_guard" }, async db => h.assign(db, b, b.items[0]!, b.batch, b.supplier));
  await deny("대체된 것으로 시작", b, { by: "so_handoff_file_write" }, db => h.addFile(db, b, ids(b, 0, 1, 2), { superseded_at: new Date(), superseded_event_id: id() }));
  await run(b, db => h.download(db, b)); const f = await h.current(root, b);
  await deny("현재 판이 있는데 새 판", b, { code: "23505" }, db => h.addFile(db, b, ids(b, 0, 1, 2)));
  await deny("같은 파일로 두 판", b, { code: "23505" }, async db => h.addFile(db, b, [], { asset_id: f.asset_id, file_no: 2, prior_file_id: f.id }));
  await deny("내려준 파일에 주문 더하기", b, { by: "so_handoff_membership_seal" }, async db => insert(db, "asset_order_items", { seller_id: b.seller, asset_id: f.asset_id, order_item_id: (await make(1)).item }));
  await deny("내려준 파일의 소속 바꾸기", b, { by: "so_asset_membership_immutable" }, db => db.query("UPDATE asset_order_items SET order_item_id=order_item_id,asset_id=gen_random_uuid() WHERE asset_id=$1", [f.asset_id]));
  await deny("내려준 파일의 내용 바꾸기(앱)", b, { code: "42501" }, db => db.query("UPDATE file_assets SET content_hash='x' WHERE id=$1", [f.asset_id]));
  for (const set of ["asset_id=gen_random_uuid()", "superseded_at=clock_timestamp()", "file_no=2"]) await deny(`판의 ${set}`, b, { code: "42501" }, db => db.query(`UPDATE batch_handoff_files SET ${set} WHERE id=$1`, [f.id]));
  await deny("답 없이 대체", b, { ...valid, message: "같은 transaction의 답 사건" }, db => db.query("UPDATE batch_handoff_files SET superseded_event_id=(SELECT id FROM state_events e WHERE e.batch_id=batch_handoff_files.batch_id AND e.transition_id='TRN-PO-07') WHERE id=$1", [f.id]));
  for (const table of ["batch_handoff_files", "batch_handoff_downloads"]) await deny(`${table} 삭제(앱)`, b, { code: "42501" }, db => db.query(`DELETE FROM ${table} WHERE batch_id=$1`, [b.batch]));
  for (const [sql, by] of [["DELETE FROM batch_handoff_files", "so_handoff_file_write"], ["DELETE FROM batch_handoff_downloads", "so_handoff_download_guard"], ["UPDATE batch_handoff_downloads SET downloaded_at=now()", "so_handoff_download_guard"], ["UPDATE batch_handoff_files SET file_no=9", "so_handoff_file_write"]] as const) h.rejected((await outcome(root.query(`${sql} WHERE batch_id=$1`, [b.batch]))).error, `소유자의 ${sql}`, { by });
  ok("MH02 새 판의 조건마다 거부, 저장한 판과 받은 기록은 고치거나 지우지 못함");

  // MH03 두 답과 새 판
  await run(b, db => h.detect(db, b, ids(b, 0)[0]!)); assert.equal(await h.asking(root, b), 1);
  assert.equal(await run(b, db => h.notYet(db, b)), 2); assert.equal(await state(b), "전달실패"); assert.equal(await count("po_assignments WHERE batch_id=$1", [b.batch]), 2);
  await deny("바뀐 파일 다시 받기", b, { by: "so_handoff_download_guard", constraint: "handoff_file_superseded" }, db => h.again(db, b, f.id));
  await deny("새 판 받기 전 전달함", b, { constraint: "delivery_mark_shape" }, db => h.mark(db, b));
  await deny("예전 판을 가리킨 전달함", b, { by: "so_handoff_event_guard", message: "지금 받은 발주 파일로만" }, db => h.mark(db, b, { attempt: { handoff_file_id: f.id } }));
  await deny("취소된 주문을 다시 넣음", b, wrong, db => h.addFile(db, b, ids(b, 0, 1, 2))); await deny("취소 아닌 주문도 뺌", b, wrong, db => h.addFile(db, b, ids(b, 1)));
  await deny("판 번호를 건너뜀", b, { ...valid, message: "바로 앞 판에서" }, db => h.addFile(db, b, ids(b, 1, 2), { file_no: 3 }));
  const c1 = await run(b, db => h.detect(db, b, ids(b, 1)[0]!)); assert.equal(await h.asking(root, b), 0, "새 판을 받기 전의 취소는 묻지 않음"); void c1;
  await run(b, db => h.download(db, b)); assert.deepEqual((await one("SELECT file_no,(SELECT array_agg(order_item_id) FROM asset_order_items m WHERE m.asset_id=h.asset_id) items FROM batch_handoff_files h WHERE batch_id=$1 AND superseded_at IS NULL", b)), { file_no: 2, items: ids(b, 2) });
  await run(b, db => h.mark(db, b)); assert.equal(await state(b), "전달됨");
  const z = await make(2); await run(z, db => h.download(db, z)); await run(z, async db => { await h.detect(db, z, ids(z, 0)[0]!); await h.detect(db, z, ids(z, 1)[0]!, "취소완료"); });
  assert.equal(await run(z, db => h.notYet(db, z)), 0); assert.equal(await state(z), "취소됨"); assert.equal(await count("batch_handoff_files WHERE batch_id=$1", [z.batch]), 1); assert.equal(await count("po_assignments WHERE batch_id=$1", [z.batch]), 0);
  await deny("취소된 차수의 새 판", z, valid, db => h.addFile(db, z, ids(z, 0)));
  ok("MH03 아직 안 전했어요: 뺀 새 판, 답 뒤에 더 들어온 취소, 남은 주문이 없으면 취소됨(CAN-01·02 두 길)");

  // MH04 빠진 주문의 까닭 하나, 취소(§23.6의 6)
  const removed = { ...valid, message: "취소되거나 다른 공급처로 옮긴 주문만" }, answer = { by: "so_handoff_event_guard" };
  const asked = async (n = 3, o?: Parameters<typeof make>[1]) => { const x = await make(n, o); await run(x, db => h.download(db, x)); await run(x, db => h.detect(db, x, x.items[0]!.item)); return x; };
  const answered = async (n = 3) => { const x = await asked(n); await run(x, db => h.notYet(db, x)); return x; };
  const endLine = (db: Parameters<typeof h.now>[0], x: h.Batch, n: number, at = "clock_timestamp()") => db.query(`UPDATE po_lines SET ended_at=${at} WHERE id=$1`, [x.items[n]!.line]);
  const without = (x: h.Batch, n: number, end = "clock_timestamp()") => async (db: Parameters<typeof h.now>[0]) => { await endLine(db, x, n, end); await h.addFile(db, x, await h.open(db, x)); };
  { const x = await answered(); await deny("취소 없이 줄을 끝내고 뺌", x, removed, without(x, 1)); }
  // 취소했다가 철회한 주문을 이 차수에 새 줄로 다시 넣은 자료. 끝난 줄은 되살리지 못하고(T277-194) 확정한 차수에는 앱이 넣지 못하므로 확정 전에 만든다.
  const returned = await make(3, { upto: "차수열림" });
  await run(returned, async db => { const key = await h.claim(db, returned, returned.items[1]!.item); await h.drop(db, returned, await h.one(db, "SELECT id,order_item_id item,external_status_raw raw,observed_at::text at FROM claims WHERE id=$1", [key]) as h.Cancel); await h.withdraw(db, returned, key); returned.items[1]!.line = await h.assign(db, returned, returned.items[1]!, returned.batch, returned.supplier); });
  await root.query("BEGIN"); await templateContext(root, returned, "sellerorder_owner"); await h.move(root, returned.seller, "PO-01", returned.batch); await h.move(root, returned.seller, "PO-03", returned.batch, { set: { frozen_at: await h.now(root) } }); await h.fail(root, returned); await root.query("COMMIT");
  await run(returned, db => h.download(db, returned)); await run(returned, db => h.detect(db, returned, returned.items[0]!.item));
  const old = `(SELECT max(occurred_at) FROM state_events WHERE fulfillment_id='${returned.items[1]!.run}' AND transition_id='TRN-ORD-05')`;
  for (const [name, at] of [["지금 시각", "clock_timestamp()"], ["예전 취소의 시각", old]] as const) await deny(`답에서 철회한 옛 취소로 뺌(${name})`, returned, at === old ? { by: "so_line_end_time", message: "그보다 이른 시각으로" } : { ...answer, message: "받은 파일 뒤에 줄을 끝낸 취소가 없는" }, db => h.notYet(db, returned, { dropping: async c => { await h.drop(db, returned, c); await endLine(db, returned, 1, at); await db.query("SELECT so_release_ended_assignment($1,$2)", [returned.batch, returned.items[1]!.item]); } }));
  await run(returned, db => h.notYet(db, returned));
  for (const [name, at] of [["지금 시각", "clock_timestamp()"], ["예전 취소의 시각", old]] as const) await deny(`새 판에서 철회한 옛 취소로 뺌(${name})`, returned, at === old ? { by: "so_line_end_time", message: "그보다 이른 시각으로" } : removed, without(returned, 1, at));
  assert.equal((await t.mutant(returned, "so_handoff_item_removed", " SELECT public.so_handoff_removed_by_cancel(", " SELECT true OR public.so_handoff_removed_by_cancel(", without(returned, 1)))?.message, undefined, "까닭 검사를 뺀 변이는 통과해야 함");
  { const x = await asked(1); await deny("남은 0건에서도 취소 없는 답", x, answer, db => h.notYet(db, x, { name: "PO-34", dropping: async c => { await endLine(db, x, 0); void c; } })); }
  { const x = await answered(), key = await run(x, db => h.claim(db, x, x.items[1]!.item)), c = await h.one(root, "SELECT id,order_item_id item,external_status_raw raw,observed_at::text at FROM claims WHERE id=$1", [key]) as h.Cancel;
    // ORD-05의 시각이 마이크로초까지 같지 않으면 잇지 못한다. 밀리초로 자른 값은 그 사건의 시각이 아니다.
    const cut = async (db: Parameters<typeof h.now>[0], trim: boolean) => { let at: string; do at = await h.now(db); while (/\.\d{3}0*\+/.test(at) || !/\.\d{4,}/.test(at)); await h.move(db, x.seller, "ORD-05", x.items[1]!.run, { at }); await h.move(db, x.seller, "CAN-02", c.id); await db.query(`UPDATE po_lines SET ended_at=${trim ? "date_trunc('milliseconds',$2::timestamptz)" : "$2::timestamptz"} WHERE id=$1`, [x.items[1]!.line, at]); await h.addFile(db, x, await h.open(db, x)); };
    await deny("마이크로초가 잘린 ended_at", x, removed, db => cut(db, true)); await run(x, db => cut(db, false)); }
  ok("MH04 취소는 직전 판 뒤에 그 줄을 끝낸 것만 까닭이 됨. 철회한 옛 취소, 취소 없는 종료, 어긋난 시각은 새 판과 두 답에서 거부");

  // MH05 빠진 주문의 까닭 둘, 다른 공급처로 옮김(카드 ㉘)
  /** 공급처 변경: 이행의 공급처를 바꾸고 옛 줄을 끝낸 뒤 배정을 지우고 새 발주서에 넣는다. 한 transaction이다. */
  const shift = async (db: Parameters<typeof h.now>[0], x: h.Batch, n: number, to: string, target?: string, from = x.batch, line = x.items[n]!.line) => {
    const i = x.items[n]!; await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line]); await db.query("SELECT so_release_ended_assignment($1,$2)", [from, i.item]);
    await h.switched(db, x, i.run, to); const next = target ?? await h.another(db, x, to); return { batch: next, line: await h.assign(db, x, i, next, to) };
  };
  { const x = await answered(); await run(x, db => shift(db, x, 1, x.secondSupplier)); await run(x, db => h.download(db, x)); assert.deepEqual((await root.query("SELECT order_item_id i FROM asset_order_items m JOIN batch_handoff_files f ON f.asset_id=m.asset_id WHERE f.batch_id=$1 AND f.file_no=2", [x.batch])).rows.map(r => r.i), ids(x, 2)); await run(x, db => h.mark(db, x)); }
  { const x = await answered(); await run(x, async db => { const i = x.items[1]!; await endLine(db, x, 1); await db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, i.item]); await h.switched(db, x, i.run, x.secondSupplier); await h.addFile(db, x, await h.open(db, x)); }); }
  { const x = await answered(), away = await run(x, db => shift(db, x, 1, x.secondSupplier)); await run(x, async db => shift(db, x, 1, x.supplier, await h.another(db, x, x.supplier, 5), away.batch, away.line)); await run(x, db => h.download(db, x)); assert.equal((await h.current(root, x)).file_no, 2); }
  { const x = await answered(); await run(x, async db => { const home = await h.another(db, x, x.supplier, 5); await endLine(db, x, 1); await db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, x.items[1]!.item]); await h.assign(db, x, x.items[1]!, home, x.supplier); await h.addFile(db, x, await h.open(db, x)); }); }
  { const x = await answered(); await deny("직전 판보다 먼저 끝난 줄", x, removed, async db => { await h.switched(db, x, x.items[1]!.run, x.secondSupplier); await without(x, 1, `(SELECT created_at-interval '1 microsecond' FROM batch_handoff_files WHERE batch_id='${x.batch}' AND file_no=1)`)(db); });
    for (const [name, after] of [["앞 판을 받은 때와 같은 시각", 0], ["1마이크로초 뒤", 1]] as const) { const y = await answered(), go = async (db: Parameters<typeof h.now>[0]) => { const i = y.items[1]!; await endLine(db, y, 1, `(SELECT created_at+interval '${after} microseconds' FROM batch_handoff_files WHERE batch_id='${y.batch}' AND file_no=1)`); await db.query("SELECT so_release_ended_assignment($1,$2)", [y.batch, i.item]); await h.assign(db, y, i, await h.another(db, y, y.supplier, 7), y.supplier); await h.addFile(db, y, await h.open(db, y)); }; if (after) await run(y, go); else await deny(`${name}에 끝난 줄`, y, removed, go); }
    // 발주대기인 주문의 공급처를 기록 없이 비우는 것은 이제 저장되지 않는다(T277-206). 그 전에 저장된 행을 심어 본다.
    { const y = await answered(); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE fulfillment_runs SET supplier_id=NULL WHERE id=$1", [y.items[1]!.run]); await root.query("COMMIT"); await deny("공급처가 빈 주문", y, removed, without(y, 1));
      assert.equal(await t.mutant(y, "so_handoff_item_removed", "f.supplier_id<>p.supplier_id", "f.supplier_id IS DISTINCT FROM p.supplier_id", without(y, 1)), undefined, "NULL을 다른 공급처로 보는 변이는 통과해야 함"); }
    await deny("새 줄이 끝나기 전에 생긴 것", x, removed, async db => { const early = await h.another(db, x, x.supplier, 6); await insert(db, "po_lines", { seller_id: x.seller, batch_id: early, fulfillment_id: x.items[1]!.run, order_item_id: x.items[1]!.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: x.supplier }); await without(x, 1)(db); });
    // 확정한 차수에는 줄을 더할 수 없어 같은 발주서의 새 줄은 so_freeze_guard가 먼저 막는다. 그 검사를 끈 채로도 까닭이 되지 않는다.
    await deny("같은 발주서의 새 줄(앱)", x, { by: "so_freeze_guard" }, async db => { await endLine(db, x, 1); await db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, x.items[1]!.item]); await h.assign(db, x, x.items[1]!, x.batch, x.supplier); });
    await root.query("BEGIN; ALTER TABLE po_lines DISABLE TRIGGER po_line_freeze"); await templateContext(root, x); const same = await outcome((async () => { await endLine(root, x, 1); const line = await insert(root, "po_lines", { seller_id: x.seller, batch_id: x.batch, fulfillment_id: x.items[1]!.run, order_item_id: x.items[1]!.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: x.supplier }); await root.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line]); await h.addFile(root, x, await h.open(root, x)); await flush(root); })()); await root.query("ROLLBACK"); h.rejected(same.error, "같은 발주서의 새 줄", removed); }
  { const x = await asked(); await deny("답에서는 취소만 봄", x, { ...answer, message: "받은 파일 뒤에 줄을 끝낸 취소가 없는" }, db => h.notYet(db, x, { dropping: async c => { await h.drop(db, x, c); const i = x.items[1]!; await h.release(db, x, i); await h.assign(db, x, i, await h.another(db, x, x.supplier, 7), x.supplier); } })); }
  ok("MH05 다른 공급처로 옮긴 주문도 까닭이 됨(A→B, A→B→A, 같은 공급처의 다른 발주서). 앞서 끝난 줄, 빈 공급처, 먼저 생긴 줄, 같은 발주서의 줄은 거부");

  // MH06 전달함 기록 1:1
  const m = await make(2); await run(m, db => h.download(db, m)); const markRule = { ...answer, message: "표시 기록 불일치" };
  await deny("시각이 다른 전달함", m, { by: "so_batch_facts" }, db => h.mark(db, m, { attempt: { confirmed_at: new Date(0) } }));
  await deny("시스템이 누른 전달함", m, markRule, db => h.mark(db, m, { event: { actor_type: "system", actor_id: null } }));
  await deny("사건 번호 없는 전달함", m, markRule, db => h.mark(db, m, { attempt: { mark_event_id: null, handoff_file_id: null } }));
  await deny("파일 판이 없는 표시", m, { constraint: "delivery_mark_shape" }, db => insert(db, "delivery_attempts", { seller_id: m.seller, batch_id: m.batch, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: m.user, confirmed_at: new Date(), handoff_file_id: null, mark_event_id: id() }));
  { const file = (await h.current(root, m)).id; await deny("전달함이 아닌 사건을 가리킨 표시", m, { by: "so_handoff_mark_guard" }, async db => insert(db, "delivery_attempts", { seller_id: m.seller, batch_id: m.batch, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: m.user, confirmed_at: new Date(), handoff_file_id: file, mark_event_id: (await h.one(db, "SELECT id FROM state_events WHERE batch_id=$1 AND transition_id='TRN-PO-07'", [m.batch])).id })); }
  await deny("파일을 받은 차수의 PO-25", m, { ...answer, message: "TRN-PO-17만" }, async db => { const at = await h.now(db), ev = id(), k = await insert(db, "delivery_attempts", { seller_id: m.seller, batch_id: m.batch, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: m.user, confirmed_at: at }); await h.move(db, m.seller, "PO-25", m.batch, { owner: m.user, at, eventId: ev, set: { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: k } }); for (const i of m.items) await h.move(db, m.seller, "ORD-08", i.run, { at }); });
  await run(m, db => h.mark(db, m)); await deny("전달함 기록 고치기", m, { by: "so_handoff_mark_guard" }, db => db.query("UPDATE delivery_attempts SET confirmed_at=confirmed_at+interval '1 second' WHERE batch_id=$1", [m.batch]));
  await deny("전달함 기록 비우기", m, { by: "so_handoff_mark_guard" }, db => db.query("UPDATE delivery_attempts SET mark_event_id=NULL,handoff_file_id=NULL WHERE batch_id=$1", [m.batch]));
  assert.equal(await count("delivery_attempts d JOIN state_events e ON e.id=d.mark_event_id AND e.transition_id='TRN-PO-17' JOIN batch_handoff_files f ON f.id=d.handoff_file_id WHERE d.batch_id=$1", [m.batch]), 1);
  // 출고 중지와 회수 안내의 전달함. 파일 판은 없다.
  const told = async (db: Parameters<typeof h.now>[0], name: string, key: string, shape: h.Row = {}, more: h.Row = {}) => { const at = await h.now(db), ev = id(); if (!("skip" in shape)) await insert(db, "delivery_attempts", { seller_id: m.seller, claim_id: key, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: m.user, confirmed_at: at, mark_event_id: ev, ...shape }); await h.move(db, m.seller, name, key, { owner: m.user, at, eventId: ev, event: more }); };
  const stopKey = await run(m, db => h.detect(db, m, m.items[0]!.item)), returnKey = await run(m, async db => { const k = await h.claim(db, m, m.items[1]!.item, "반품요청", "return"); await h.move(db, m.seller, "RET-17", k); return k; });
  for (const [name, key] of [["CAN-24", stopKey], ["RET-18", returnKey]] as const) { await deny(`${name}: 표시 없음`, m, markRule, db => told(db, name, key, { skip: true })); await deny(`${name}: 시각이 다름`, m, markRule, db => told(db, name, key, { confirmed_at: new Date(0) })); await deny(`${name}: 시스템`, m, markRule, db => told(db, name, key, {}, { actor_type: "system", actor_id: null })); await deny(`${name}: 파일을 가리킴`, m, { constraint: "delivery_mark_shape" }, async db => told(db, name, key, { handoff_file_id: (await h.current(db, m)).id })); await run(m, db => told(db, name, key)); assert.equal(await count("delivery_attempts WHERE claim_id=$1 AND mark_event_id IS NOT NULL", [key]), 1); }
  ok("MH06 전달함(PO-17·CAN-24·RET-18)은 사건과 1:1, 사람·시각·판이 다르면 거부, 뒤에 고치지 못함");

  // MH07 양식: 확정한 차수는 뒤에 등록하거나 고친 양식의 영향을 받지 않는다
  for (const bare of [true, false]) for (const edits of [1, 2]) {
    const who = await make(3, { bare }); for (let n = 0; n < edits; n++) await run(who, db => publish(db, who.supplier));
    await run(who, db => h.download(db, who)); await run(who, db => h.detect(db, who, who.items[0]!.item)); assert.equal(await h.asking(root, who), 1); await run(who, db => h.notYet(db, who)); await run(who, db => h.download(db, who)); await run(who, db => h.detect(db, who, who.items[1]!.item)); await run(who, db => h.mark(db, who)); assert.equal(await state(who), "전달됨");
    const last = await make(1, { bare }); await run(last, db => publish(db, last.supplier)); await run(last, db => h.download(db, last)); await run(last, db => h.detect(db, last, last.items[0]!.item)); assert.equal(await run(last, db => h.notYet(db, last)), 0);
  }
  { const x = await make(1, { upto: "차수열림" }); await run(x, db => publish(db, x.supplier)); await deny("양식이 있는데 고정하지 않고 확정", x, { by: "so_template_binding_guard" }, async db => { await h.move(db, x.seller, "PO-01", x.batch); await h.move(db, x.seller, "PO-03", x.batch, { set: { frozen_at: await h.now(db) } }); }); }
  { // 확정할 때 필수 칸이 비어 제외된 줄은 남은 줄이 아니다.
    let version = ""; const x = await make(2, { upto: "차수열림" }); await run(x, async db => { version = await publish(db, x.supplier); await db.query("SELECT so_set_supplier_item_name(sale_option_id,$2,(SELECT mutation_revision FROM sale_options o WHERE o.id=sale_option_id),'품목') FROM order_items WHERE id=ANY($1)", [x.items.map(i => i.item), x.supplier]); await requiredExclusion(db, x, version, 1); });
    const { snapshot } = await import("./supplier-template-test.ts"); await root.query("BEGIN"); await templateContext(root, x, "sellerorder_owner"); await h.move(root, x.seller, "PO-01", x.batch); const snap = await snapshot(root, x); await h.move(root, x.seller, "PO-03", x.batch, { set: { template_snapshot_id: snap, template_revision: 1, frozen_at: await h.now(root) } }); await h.fail(root, x); await root.query("COMMIT");
    await deny("제외된 주문이 든 파일", x, wrong, db => h.addFile(db, x, ids(x, 0, 1))); await run(x, db => h.download(db, x)); assert.equal(await count("asset_order_items m JOIN batch_handoff_files f ON f.asset_id=m.asset_id WHERE f.batch_id=$1", [x.batch]), 1); }
  ok("MH07 확정 뒤 등록·수정한 양식은 받기, 취소 감지, 두 답, 전달함을 막지 않음. 확정하는 순간의 거부는 그대로");

  // MH08 이유 값: 미가입과 연결의 PO-07을 차수 채널과 이유로 가른다
  for (const [channel, reason, sent] of [["manual", "manual_handoff", 0], ["trade_link", "post_failed", 1], ["trade_link", "link_inactive", 0]] as const) { const x = await make(1, { channel, reason }); const r = await h.one(root, "SELECT count(*)::int n,count(*) FILTER (WHERE b.channel_snapshot='trade_link' AND e.reason_code='post_failed')::int failed FROM state_events e JOIN purchase_orders b ON b.id=e.batch_id WHERE b.id=$1 AND e.transition_id='TRN-PO-07'", [x.batch]); assert.deepEqual(r, { n: 1, failed: sent }, reason); }
  { const x = await make(1); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE purchase_orders SET channel_snapshot='self' WHERE id=$1", [x.batch]); await root.query("SET LOCAL session_replication_role=origin"); await templateContext(root, x); const r = await outcome((async () => { await h.addFile(root, x, ids(x, 0)); await flush(root); })()); await root.query("ROLLBACK"); h.rejected(r.error, "자체 출고 차수의 판", { ...valid, message: "직접 전달을 기다리는 확정 차수만" }); }
  ok("MH08 PO-07의 manual_handoff·post_failed·link_inactive 구분, 자체 출고 차수는 파일 판이 없음");

  // MH09 판매자 격리
  const mine = await make(2), theirs = await make(2); await run(mine, db => h.download(db, mine)); await run(theirs, db => h.download(db, theirs)); const foreign = await h.current(root, theirs);
  assert.equal(await run(mine, async db => (await db.query("SELECT 1 FROM batch_handoff_files WHERE id=$1 UNION ALL SELECT 1 FROM batch_handoff_downloads WHERE file_id=$1", [foreign.id])).rowCount), 0);
  await deny("남의 판 받기", mine, { code: "42501", by: "so_handoff_download_guard" }, db => insert(db, "batch_handoff_downloads", { seller_id: mine.seller, batch_id: theirs.batch, file_id: foreign.id, downloaded_by: mine.user }));
  // 받기 trigger는 정의자 권한이라 남의 판을 본다. 행 정책이 저장을 막는다.
  await deny("남의 이름으로 받기", mine, { code: "42501", message: "row-level security" }, db => insert(db, "batch_handoff_downloads", { seller_id: theirs.seller, batch_id: theirs.batch, file_id: foreign.id, downloaded_by: theirs.user }));
  await deny("남의 이름으로 판 만들기", mine, { code: "42501" }, db => insert(db, "batch_handoff_files", { seller_id: theirs.seller, batch_id: theirs.batch, file_no: 2, prior_file_id: foreign.id, asset_id: foreign.asset_id }));
  await deny("대표가 아닌 사람의 받은 기록", mine, { code: "23503", constraint: "handoff_download_owner" }, async db => insert(db, "batch_handoff_downloads", { seller_id: mine.seller, batch_id: mine.batch, file_id: (await h.current(db, mine)).id, downloaded_by: theirs.user }));
  const fresh = await make(2); await deny("남의 파일로 판 만들기", fresh, { code: "23514", by: "so_handoff_download_guard" }, db => h.addFile(db, fresh, [], { asset_id: foreign.asset_id }));
  // 남의 줄은 끝났고 배정만 남은 상태다. 줄이 끝나지 않아서가 아니라 남의 것이라서 거부되는지 본다. 주인은 같은 배정을 풀 수 있다.
  const releaseTheirs = (db: Parameters<typeof h.now>[0]) => db.query("SELECT so_release_ended_assignment($1,$2)", [theirs.batch, theirs.items[0]!.item]), held = () => count("po_assignments a JOIN po_lines l ON l.id=a.line_id AND l.ended_at IS NOT NULL WHERE a.batch_id=$1 AND a.order_item_id=$2", [theirs.batch, theirs.items[0]!.item]);
  await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [theirs.items[0]!.line]); await root.query("COMMIT"); assert.equal(await held(), 1);
  await deny("남의 끝난 줄의 배정 풀기", mine, { code: "23514", by: "so_release_ended_assignment", message: "끝난 줄의 배정 없음" }, releaseTheirs); assert.equal(await held(), 1);
  await run(theirs, releaseTheirs); assert.equal(await held(), 0);
  await deny("배정 직접 지우기", mine, { code: "42501" }, db => db.query("DELETE FROM po_assignments WHERE batch_id=$1", [mine.batch]));
  await deny("안 끝난 줄의 배정 풀기", mine, { by: "so_release_ended_assignment", message: "끝난 줄의 배정 없음" }, db => db.query("SELECT so_release_ended_assignment($1,$2)", [mine.batch, mine.items[0]!.item]));
  assert.deepEqual((await root.query("SELECT p.proname FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND has_function_privilege('sellerorder_app',p.oid,'EXECUTE') AND (p.proname LIKE 'so\\_handoff\\_%' OR p.proname LIKE 'so\\_confirmation\\_%' OR p.proname IN ('so_batch_answer_counts','so_release_ended_assignment')) ORDER BY 1")).rows.map(r => r.proname), ["so_batch_answer_counts", "so_confirmation_due_at", "so_confirmation_started_at", "so_handoff_dispatch_asked", "so_handoff_exchange_question", "so_release_ended_assignment"]);
  assert.equal(await count("pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prosecdef AND (p.proname LIKE 'so\\_handoff\\_%' OR p.proname LIKE 'so\\_confirmation\\_%' OR p.proname='so_release_ended_assignment') AND NOT coalesce(p.proconfig::text LIKE '%search_path=pg_catalog, public, pg_temp%',false)"), 0);
  ok("MH09 다른 판매자의 판·기록·배정은 보이지도 바뀌지도 않음. 파일 전달 관련 앱 실행 허용 함수 6개");

  // MH10 보존: 원본 파기 뒤 판과 기록은 남고 다시 받지 못한다. 판이 하나인 차수의 5년 파기는 함께 지운다(판이 둘 이상일 때는 DB.md §23.10, T277-213)
  const k = await make(2, { bare: true }); await run(k, db => h.download(db, k)); const kept = await h.current(root, k); await run(k, db => h.mark(db, k));
  await root.query("BEGIN; SET LOCAL session_replication_role=replica"); for (const i of k.items) await root.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [i.item]); await root.query("COMMIT");
  // 객체 단계를 여는 앞부분(개인정보 삭제와 기한 고정)은 verify-retention이 본다. 여기서는 기한 고정만 두고 객체 단계를 실제 함수로 끝낸다.
  await root.query("BEGIN"); await templateContext(root, k, "sellerorder_owner"); const step = (await h.one(root, "SELECT so_prepare_asset_purge_primitive($1) id", [kept.asset_id])).id; await root.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await root.query("UPDATE file_assets SET retention_fixed_at=clock_timestamp() WHERE id=$1", [kept.asset_id]); await root.query("SET LOCAL session_replication_role=origin; SET LOCAL ROLE sellerorder_owner"); await root.query("SELECT so_finish_asset_purge($1,NULL)", [step]); await root.query("COMMIT");
  assert.deepEqual(await h.one(root, "SELECT f.object_key,f.content_hash IS NOT NULL hash,(SELECT count(*)::int FROM asset_order_items WHERE asset_id=f.id) items,(SELECT count(*)::int FROM batch_handoff_downloads WHERE file_id=$2) downloads FROM file_assets f WHERE id=$1", [kept.asset_id, kept.id]), { object_key: null, hash: true, items: 2, downloads: 1 });
  await deny("원본이 파기된 판 다시 받기", k, { by: "so_handoff_download_guard", constraint: "handoff_file_expired" }, db => h.again(db, k, kept.id));
  await root.query("BEGIN"); await templateContext(root, k, "sellerorder_owner"); let purged = 0; for (const i of k.items) purged += Number((await h.one(root, "SELECT so_purge_record_primitive('order_item',$1) n", [i.item])).n); await flush(root); assert(purged > 0);
  assert.deepEqual(await h.one(root, "SELECT (SELECT count(*)::int FROM batch_handoff_files WHERE batch_id=$1) files,(SELECT count(*)::int FROM batch_handoff_downloads WHERE batch_id=$1) downloads,(SELECT count(*)::int FROM purchase_orders WHERE id=$1) batches,(SELECT count(*)::int FROM delivery_attempts WHERE batch_id=$1) marks", [k.batch]), { files: 0, downloads: 0, batches: 0, marks: 0 }); await root.query("ROLLBACK");
  ok("MH10 원본 파기 뒤 판·받은 기록·소속·지문이 남고 다시 받기는 handoff_file_expired, 판이 하나인 차수의 5년 기록 파기는 함께 지움");
  process.stdout.write(`통과 직접 전달 발주 파일 ${t.total()}건\n`);
} finally { await t.e.close(); }
async function one(sql: string, x: h.Batch) { return h.one(root, sql, [x.batch]); }
