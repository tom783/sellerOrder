import assert from "node:assert/strict";
import type pg from "pg";
import { flush, id } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { talk, type Basis } from "./marketplace-shipped-fixture.ts";

// T277-242 받은 발주 파일에 든 주문이 판매처에서 이미 발송됨(DB.md §36.5). TRN-ORD-61과 51, TRN-PO-33~36·17·08. 격리 PG17 전용.
const x = await h.bench("shippedfile");
try {
  const EVENT = "so_handoff_event_guard", DISPATCH = "so_marketplace_dispatch_guard", asked = { message: "받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음", by: EVENT }, reason = "받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음"; let killed = 0;
  type Do = (db: pg.Client) => Promise<unknown>;
  const all = (...steps: Do[]): Do => async db => { for (const s of steps) await s(db); };
  const open = async (n: number, o: Parameters<typeof x.make>[1] = {}, file = true) => { const a = await x.make(n, o); if (file) await x.run(a, db => h.download(db, a)); return a; };
  /** 판매처에서 이미 발송됨을 보고 파일을 전했는지 묻는다(TRN-ORD-61). 까닭에 근거를 적는다. */
  const ask = (a: h.Batch, i: h.Item, basis: Basis | null = "dispatch_status", more: { owner?: string; event?: h.Row } = {}): Do => db => h.move(db, a.seller, "ORD-61", i.run, { ...more, event: { ...(basis ? { reason_code: basis } : {}), ...more.event } });
  /** 끝내고 차수에서 뺀다(TRN-ORD-51). ended_at은 그 사건의 시각과 같다. */
  const leave = (a: h.Batch, i: h.Item, o: { basis?: Basis; line?: boolean; ended?: string } = {}): Do => async db => {
    const at = await h.now(db), basis = o.basis ?? "dispatch_status"; await h.move(db, a.seller, "ORD-51", i.run, { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: basis, marketplace_dispatched_at: basis === "dispatched_at" ? at : null }, event: { terminal_time_source: "shipment_confirmation" } });
    if (o.line === false) return; await db.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [i.line, o.ended ?? at]); await db.query("SELECT so_release_ended_assignment($1,$2)", [a.batch, i.item]);
  };
  /** "아직 안 전했어요". 파일을 대체로 표시하고, 줄을 빼고, 답을 적는다. */
  const answer = (a: h.Batch, name: string, ...outs: Do[]): Do => async db => { await h.lock(db, a); const f = await h.current(db, a), ev = id(); await db.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [f.id, ev]); await all(...outs)(db); await h.move(db, a.seller, name, a.batch, { owner: a.user, eventId: ev }); };
  const bad = async (label: string, a: h.Batch, rule: h.Rule, act: Do, change?: [string, string, string], then?: string) => { await x.deny(label, a, rule, act); if (!change) return; const r = await x.mutant(a, ...change, act); if (then) assert(r?.message.includes(then), `${label}: 변이에서 ${r?.message ?? "저장됨"}`); else assert.equal(r, undefined, `${label}: 변이에서 ${r?.message}`); killed++; };
  const runs = async (a: h.Batch) => (await x.root.query("SELECT f.state FROM fulfillment_runs f WHERE f.id=ANY($1) ORDER BY array_position($1,f.id)", [a.items.map(i => i.run)])).rows.map(r => r.state as string);

  { // 묻기(61).
    const a = await open(2), [i, j] = a.items as [h.Item, h.Item], v = (await h.one(x.root, "SELECT version::int v FROM fulfillment_runs WHERE id=$1", [i.run])).v;
    for (const b of ["dispatch_status", "dispatched_at"] as Basis[]) assert.equal(await x.mutant(a, EVENT, "취소가 감지된 주문을 모두 빼야 함", "취소가 감지된 주문을 모두 빼야 함.", ask(a, i, b)), undefined, b);
    await bad("근거 없음", a, { message: talk.basis }, ask(a, i, null)); await bad("대표", a, { message: talk.system }, ask(a, i, "dispatch_status", { owner: a.user })); await bad("반품 없이 반품을 근거로", a, { message: talk.claim }, ask(a, i, "claim"));
    await bad("열린 취소", a, { message: talk.cancel }, all(db => h.claim(db, a, i.item), ask(a, i))); await bad("당긴 뒤 취소", a, { message: talk.cancel }, all(ask(a, i), flush, db => h.claim(db, a, i.item)));
    await x.run(a, all(db => h.claim(db, a, j.item, "교환요청", "exchange"), ask(a, j, "claim"))); await x.run(a, ask(a, i)); assert.deepEqual([(await h.one(x.root, "SELECT version::int v FROM fulfillment_runs WHERE id=$1", [i.run])).v, ...await runs(a)], [v + 1, "발주대기", "발주대기"]);
    const only = { message: "전했는지 답하지 않은 발주 파일에 든 주문만 이미 발송됨을 물음" }, none = await open(1, {}, false), cut: [string, string, string] = [DISPATCH, "IF t='TRN-ORD-61' AND NOT EXISTS(", "IF false AND NOT EXISTS("];
    await bad("받은 파일이 없음", none, only, ask(none, none.items[0]!), cut); x.ok("MF01 받은 파일에 든 발주대기 주문만 이미 발송됨을 묻고 상태는 그대로. 근거는 사건의 까닭에 남음");

    // 답하기 전에는 끝내지도 다시 보내지도 못한다.
    await bad("답하기 전 51", a, { message: talk.file }, leave(a, i), [DISPATCH, "IF t='TRN-ORD-51' AND public.so_handoff_unanswered(s,f.order_item_id) THEN", "IF false THEN"]);
    const again: Do = db => h.move(db, a.seller, "PO-08", a.batch); await bad("답하기 전 PO-08", a, asked, again, [EVENT, "q.transition_id='TRN-ORD-61' AND q.recorded_at>=x.created_at", "false"]);
    await bad("발송된 주문을 빼지 않은 답", a, { message: "판매처에서 이미 발송된 주문을 모두 빼야 함" }, answer(a, "PO-33", leave(a, i)), [EVENT, "e.transition_id='TRN-ORD-61' AND e.recorded_at>=h.created_at", "false"]);
    await bad("줄의 끝이 51과 다른 시각", a, { message: reason }, answer(a, "PO-34", leave(a, i), async db => leave(a, j, { basis: "claim", ended: await h.now(db) })(db)));
    await bad("답의 전이가 남은 수와 다름", a, { message: "답 뒤에 남은 주문과 전이가 맞지 않음" }, answer(a, "PO-33", leave(a, i), leave(a, j, { basis: "claim" })));
    await bad("51만 하고 줄을 남김", a, { message: "답 뒤에 남은 주문과 전이가 맞지 않음" }, answer(a, "PO-34", leave(a, i, { line: false }), leave(a, j, { basis: "claim", line: false })));
    const both = answer(a, "PO-34", leave(a, i), leave(a, j, { basis: "claim" })), m = await x.mutant(a, EVENT, "    AND NOT public.so_handoff_removed_by_dispatch(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())", "", both); assert(m?.message.includes(reason)); killed++;
    await x.run(a, both); assert.deepEqual([await x.state(a), ...await runs(a)], ["취소됨", "발송처리완료", "발송처리완료"]);
    x.ok("MF02 답하기 전의 51과 PO-08은 거부. 아직 안 전했어요(PO-34)는 이미 발송된 주문을 모두 빼고 끝냄");
  }
  { // 하나는 이미 발송됨, 하나는 취소, 하나는 남음. 새 파일을 받아 전한다.
    const a = await open(3), [i, j, k] = a.items as [h.Item, h.Item, h.Item]; await x.run(a, ask(a, i)); await x.run(a, db => h.detect(db, a, j.item)); const cancel = (await h.waiting(x.root, a))[0]!;
    await bad("취소만 뺀 답", a, { message: "판매처에서 이미 발송된 주문을 모두 빼야 함" }, answer(a, "PO-33", db => h.drop(db, a, cancel))); await bad("발송된 것만 뺀 답", a, { message: "취소가 감지된 주문을 모두 빼야 함" }, answer(a, "PO-33", leave(a, i)));
    await x.run(a, answer(a, "PO-33", leave(a, i), db => h.drop(db, a, cancel))); assert.deepEqual([await x.state(a), ...await runs(a)], ["전달실패", "발송처리완료", "발주보류", "발주대기"]);
    const next: Do = db => h.addFile(db, a, [k.item]), r = await x.mutant(a, "so_handoff_item_removed", "  OR public.so_handoff_removed_by_dispatch(p_seller,p_batch,p_item,p_after,NULL)\n", "", next); assert(r?.message.includes("앞 판 뒤에 취소되거나 다른 공급처로 옮긴 주문만 뺄 수 있음"), r?.message); killed++;
    await x.run(a, next); await x.run(a, db => h.mark(db, a)); assert.deepEqual([await x.state(a), ...await runs(a)], ["전달됨", "발송처리완료", "발주보류", "발주전송됨"]);
    // 묻지 않았어도 답할 때 새로 읽은 것으로 뺀다.
    const b = await open(2); await x.run(b, answer(b, "PO-33", leave(b, b.items[0]!, { basis: "dispatched_at" }))); assert.deepEqual(await runs(b), ["발송처리완료", "발주대기"]);
    x.ok("MF03 취소와 함께 있어도 답은 한 번이고 둘을 모두 빼야 함. 새 파일은 이미 발송된 주문을 뺀 것으로 받아 전함");
  }
  { // 이미 전했어요(PO-17).
    const a = await open(2), [i, j] = a.items as [h.Item, h.Item]; await x.run(a, all(ask(a, i), db => h.claim(db, a, j.item, "반품요청", "return"), ask(a, j, "claim")));
    const end = (k: h.Item, basis: Basis): Do => async db => { const at = await h.now(db); await h.move(db, a.seller, "ORD-53", k.run, { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: basis }, event: { terminal_time_source: "shipment_confirmation" } }); };
    await bad("반품만으로 53", a, { message: talk.after }, all(db => h.mark(db, a), end(j, "claim"))); await x.run(a, all(db => h.mark(db, a), end(i, "dispatch_status"))); assert.deepEqual([await x.state(a), ...await runs(a)], ["전달됨", "발송처리완료", "발주전송됨"]);
    x.ok("MF04 이미 전했어요는 PO-17, ORD-08, 53 순서로 한 번에. 반품·교환만 있는 주문은 끝내지 않고 발주전송됨에 남음");
  }
  { // 보낼 주문이 하나도 남지 않은 발주서(PO-35, PO-36).
    const review = await open(1, { upto: "검토대기" }, false), failed = await open(1, {}, false), left = { message: "보낼 상품주문이 하나도 없는 차수만 시스템이 취소" };
    for (const [a, name] of [[review, "PO-35"], [failed, "PO-36"]] as [h.Batch, string][]) { const i = a.items[0]!, close: Do = db => h.move(db, a.seller, name, a.batch); await bad(`${name} 줄이 남음`, a, left, all(leave(a, i, { line: false }), close)); await x.run(a, all(leave(a, i), close)); assert.deepEqual([await x.state(a), ...await runs(a)], ["취소됨", "발송처리완료"]); }
    // 새 파일을 받기 전에 나머지도 발송됨.
    const c = await open(2); await x.run(c, answer(c, "PO-33", leave(c, c.items[0]!))); await x.run(c, all(leave(c, c.items[1]!), db => h.move(db, c.seller, "PO-36", c.batch))); assert.equal(await x.state(c), "취소됨");
    // 묻는 중에는 시스템이 닫지 못한다. 51이 먼저 막힌다.
    const d = await open(1); await bad("묻는 중 PO-36", d, { message: talk.file }, all(leave(d, d.items[0]!), db => h.move(db, d.seller, "PO-36", d.batch)));
    x.ok("MF05 이미 발송되어 모두 빠진 발주서는 검토대기와 전달실패에서 시스템이 닫음. 묻는 중에는 닫지 못함");
  }
  { // 끝난 주문의 줄이 남은 채 발주 파일을 받지 못한다.
    const a = await open(2, {}, false), i = a.items[0]!; await x.run(a, leave(a, i, { line: false })); const get: Do = db => h.download(db, a);
    await bad("이미 발송된 주문이 든 파일", a, { message: "이미 발송된 주문은 발주 파일에 넣지 않음" }, get, ["so_handoff_file_valid", "OR ((f.state='발송처리완료'", "OR (false AND (f.state='발송처리완료'"]);
    await x.run(a, async db => { await h.release(db, a, i); await h.download(db, a); }); x.ok("MF06 보내기 전에 발송된 주문의 줄이 남으면 발주 파일을 받을 수 없고, 줄을 끝내면 나머지로 받음");
  }
  process.stdout.write(`통과 MF00 조건을 뺀 변이 ${killed}개가 모두 드러남\n`);
} finally { await x.e.close(); }
