import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { flush, id } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { talk, type Basis } from "./marketplace-shipped-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-242 받은 발주 파일에 든 주문이 판매처에서 이미 발송됨(DB.md §36.5). TRN-ORD-61과 51, TRN-PO-33~36·17·08, 물음이 사라지는 때. 격리 PG17 전용.
const question = /<!-- sql:marketplace-shipped-question -->\n```sql\n([\s\S]*?)```/.exec(await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"))?.[1]; assert(question, "문서의 물음 조회");
const x = await h.bench("shippedfile");
try {
  const EVENT = "so_handoff_event_guard", DISPATCH = "so_marketplace_dispatch_guard", asked = { message: "받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음", by: EVENT }, reason = "받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음"; let killed = 0;
  type Do = (db: pg.Client) => Promise<unknown>;
  const all = (...steps: Do[]): Do => async db => { for (const s of steps) await s(db); };
  const open = async (n: number, o: Parameters<typeof x.make>[1] = {}, file = true) => { const a = await x.make(n, o); if (file) await x.run(a, db => h.download(db, a)); return a; };
  /** 판매처에서 이미 발송됨을 보고 파일을 전했는지 묻는다(TRN-ORD-61). 까닭에 근거를 적는다. */
  const ask = (a: h.Batch, i: h.Item, basis: Basis | null = "dispatch_status", more: { owner?: string; event?: h.Row } = {}): Do => db => h.move(db, a.seller, "ORD-61", i.run, { ...more, event: { ...(basis ? { reason_code: basis } : {}), ...more.event } });
  /** 끝내고 차수에서 뺀다(TRN-ORD-51). ended_at은 그 사건의 시각과 같다. */
  const leave = (a: h.Batch, i: h.Item, o: { basis?: Basis; line?: boolean; ended?: string; at?: string } = {}): Do => async db => {
    const at = o.at ?? await h.now(db), basis = o.basis ?? "dispatch_status"; await h.move(db, a.seller, "ORD-51", i.run, { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: basis, marketplace_dispatched_at: basis === "dispatched_at" ? at : null }, event: { terminal_time_source: "shipment_confirmation" } });
    if (o.line === false) return; await db.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [i.line, o.ended ?? at]); await db.query("SELECT so_release_ended_assignment($1,$2)", [a.batch, i.item]);
  };
  /** "아직 안 전했어요". 파일을 대체로 표시하고, 줄을 빼고, 답을 적는다. */
  const answer = (a: h.Batch, name: string, ...outs: Do[]): Do => async db => { await h.lock(db, a); const f = await h.current(db, a), ev = id(); await db.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [f.id, ev]); await all(...outs)(db); await h.move(db, a.seller, name, a.batch, { owner: a.user, eventId: ev }); };
  const bad = async (label: string, a: h.Batch, rule: h.Rule, act: Do, change?: [string, string, string], then?: string) => { await x.deny(label, a, rule, act); if (!change) return; const r = await x.mutant(a, ...change, act); if (then) assert(r?.message.includes(then), `${label}: 변이에서 ${r?.message ?? "저장됨"}`); else assert.equal(r, undefined, `${label}: 변이에서 ${r?.message}`); killed++; };
  /** 가림 기한이 지난 주문의 받는 사람을 실제 함수로 가린다. */
  const mask = async (a: h.Batch, i: h.Item) => { await x.root.query("BEGIN; SET LOCAL ROLE sellerorder_cleanup"); await x.root.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await x.root.query("SELECT so_purge_pii('order_item',$1)", [i.item]); await x.root.query("COMMIT"); assert.equal((await h.one(x.root, "SELECT state FROM fulfillment_runs WHERE id=$1", [i.run])).state, "수취인가림"); };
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
    const again: Do = db => h.move(db, a.seller, "PO-08", a.batch); await bad("답하기 전 PO-08", a, asked, again, [EVENT, "public.so_handoff_dispatch_asked(s,m.order_item_id,x.created_at)", "false"]);
    await bad("발송된 주문을 빼지 않은 답", a, { message: "판매처에서 이미 발송된 주문을 모두 빼야 함" }, answer(a, "PO-33", leave(a, i)), [EVENT, "public.so_handoff_dispatch_asked(s,x.item,h.created_at)", "false"]);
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
  { // 묻는 것은 지금 파일이고, 아직 전하지 않은 발주서다.
    const only = { message: "전했는지 답하지 않은 발주 파일에 든 주문만 이미 발송됨을 물음", by: DISPATCH }, a = await open(2), [i, j] = a.items as [h.Item, h.Item]; await x.run(a, db => h.detect(db, a, j.item)); await x.run(a, db => h.notYet(db, a, { name: "PO-33" }));
    await bad("답한 뒤 새 파일을 받기 전", a, only, ask(a, i), [DISPATCH, " AND h.superseded_at IS NULL JOIN public.asset_order_items", " JOIN public.asset_order_items"]);
    const b = await open(1); await bad("전달함과 한 번에", b, only, all(ask(b, b.items[0]!), db => h.mark(db, b)), [DISPATCH, " AND p.delivered_at IS NULL", ""]);
    x.ok("MF12 답한 파일이나 전한 발주서의 주문으로는 묻지 못함");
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

    // 받는 사람을 가린 뒤에도 같다. 가린 주문이 든 파일을 만들지 않는다.
    const done = "(f.state='발송처리완료' OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL)", b = await open(2, {}, false), j = b.items[0]!; await x.root.query("BEGIN; SET LOCAL session_replication_role=replica"); await x.root.query("UPDATE orders SET ordered_at=now()-interval '50 days' WHERE id=(SELECT order_id FROM order_items WHERE id=$1)", [j.item]); await x.root.query("COMMIT"); await x.run(b, leave(b, j, { line: false, at: new Date(Date.now() - 40 * 864e5).toISOString() })); await mask(b, j);
    await bad("가린 주문의 줄이 남은 발주서", b, { message: "이미 발송된 주문은 발주 파일에 넣지 않음", by: "so_handoff_file_valid" }, db => h.download(db, b), ["so_handoff_file_valid", done, "(f.state='발송처리완료')"]);
    await x.run(b, async db => { await h.release(db, b, j); await h.download(db, b); });
    // 보낸 뒤 끝난 주문은 다시 보내다 실패한 발주서의 파일에 그대로 든다.
    const c = await x.make(2, { upto: "전달됨" }), k = c.items[0]!; await x.run(c, async db => { const at = await h.now(db); await h.move(db, c.seller, "ORD-53", k.run, { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: "dispatch_status" }, event: { terminal_time_source: "shipment_confirmation" } }); });
    for (const n of ["PO-12", "PO-14"]) await x.run(c, db => h.move(db, c.seller, n, c.batch)); await x.run(c, db => h.fail(db, c));
    const r = await x.mutant(c, "so_handoff_file_valid", " AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.to_state='발주전송됨' AND e.recorded_at>l.created_at)", "", db => h.download(db, c)); assert(r?.message.includes("이미 발송된 주문은 발주 파일에 넣지 않음"), r?.message); killed++; await x.run(c, db => h.download(db, c));
    x.ok("MF13 발송된 뒤 받는 사람을 가린 주문의 줄이 남아도 발주 파일을 받을 수 없음. 보낸 뒤 끝난 주문이 든 발주서는 받음");
  }
  { // 물은 뒤 판매처가 발송 전으로 돌아오면 물음이 사라진다(R497). 근거는 물은 뒤에 다시 물어 읽은 것이 마지막 읽기인 것이다.
    const ASKED = "so_handoff_dispatch_asked", FACT = "so_marketplace_fact_guard", rest33 = { message: "판매처에서 이미 발송된 주문을 모두 빼야 함" };
    /** 판매처에 물어 읽은 것을 저장한다. at은 묻기 직전의 DB 시각이고, clear면 발송되지 않은 것으로 읽었다. */
    const read = (i: h.Item, clear: boolean, at?: string): Do => async db => { const t = at ?? await h.now(db); await db.query(`UPDATE order_items SET external_observed_at=$2${clear ? ",undispatched_read_at=$2" : ""} WHERE id=$1`, [i.item, t]); };
    const again = (a: h.Batch): Do => db => h.move(db, a.seller, "PO-08", a.batch), sentAgain = async (a: h.Batch) => { await x.run(a, again(a)); await x.run(a, db => h.fail(db, a)); };
    /** 문서의 조회(DB.md §36.7). recorded는 이 파일 판에 61을 적었는지, asking은 지금 묻는 중인지다. */
    const look = (a: h.Batch) => x.run(a, async db => (await db.query(question, [a.seller, a.batch])).rows as { order_item_id: string; recorded: boolean; asking: boolean }[]);
    /** 이미 발송된 주문의 수(DB.md §36.5). 문서의 조회와 물음의 까닭이 같은 주문을 말하는지 본다. */
    const count = async (a: h.Batch) => { const now = await why(a), shippedOnly = now.filter(r => r.reason === "marketplace_shipped").map(r => r.item), cancelled = now.filter(r => r.reason === "cancelled").map(r => r.item); assert.deepEqual((await look(a)).filter(r => r.asking && !cancelled.includes(r.order_item_id)).map(r => r.order_item_id), shippedOnly, "문서의 조회"); return shippedOnly.length; }, why = (a: h.Batch) => x.run(a, async db => (await db.query("SELECT order_item_id item,reason FROM batch_handoff_question_reasons WHERE batch_id=$1 ORDER BY order_item_id", [a.batch])).rows as { item: string; reason: string }[]);
    const a = await open(1), i = a.items[0]!, early = await h.now(x.root), told = async (a: h.Batch) => (await look(a)).map(r => [r.recorded, r.asking]); assert.deepEqual(await told(a), [[false, false]]); await x.run(a, ask(a, i)); assert.equal(await count(a), 1); assert.deepEqual(await told(a), [[true, true]]); await bad("다시 읽지 않음", a, asked, again(a));
    // 묻기 전에 물어본 읽기가 늦게 저장됐다.
    await x.run(a, read(i, true, early)); await bad("61보다 먼저 물어본 읽기", a, asked, again(a), [ASKED, "i.undispatched_read_at>q.recorded_at AND ", ""]); assert.equal(await count(a), 1);
    const when = (await h.one(x.root, "SELECT recorded_at::text t FROM state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-61'", [i.run])).t as string; await x.run(a, read(i, true, when)); await bad("61과 같은 시각", a, asked, again(a), [ASKED, "i.undispatched_read_at>q.recorded_at", "i.undispatched_read_at>=q.recorded_at"]);
    await x.run(a, read(i, true)); assert.equal(await count(a), 0); await sentAgain(a); assert.equal(await x.state(a), "전달실패");
    // 마지막 읽기가 다시 발송됨이면 61을 새로 적지 않아도 묻는 중이다. 서버는 같은 파일 판에 61을 한 번만 적는다.
    await x.run(a, read(i, false)); await bad("그 뒤의 읽기가 발송되지 않음이 아님", a, asked, again(a), [ASKED, " AND i.undispatched_read_at=i.external_observed_at", ""]); assert.equal(await count(a), 1);
    await x.run(a, read(i, true)); assert.equal(await count(a), 0); await x.run(a, all(read(i, false), ask(a, i))); assert.equal(await count(a), 1); await bad("다시 발송되어 새로 물음", a, asked, again(a)); await x.run(a, read(i, true)); await x.run(a, db => h.mark(db, a)); assert.deepEqual([await x.state(a), ...await runs(a)], ["전달됨", "발주전송됨"]);
    x.ok("MF07 물은 뒤 다시 물어 발송되지 않은 것으로 읽었고 그것이 마지막 읽기면 물음이 사라져 같은 파일로 다시 보내거나 전달함을 누름. 늦은 읽기와 같은 시각은 아니고, 다시 발송되면 다시 막힘");

    const c = await open(1), k = c.items[0]!, late = await h.now(x.root), order = { message: "발송되지 않은 것으로 읽은 시각은 앞선 읽기보다 늦은 관측 시각과 함께 기록", by: FACT }, set = (sql: string, ...v: unknown[]): Do => db => db.query(`UPDATE order_items SET ${sql} WHERE id=$1`, [k.item, ...v]), guard = "NEW.undispatched_read_at>OLD.external_observed_at"; await x.run(c, ask(c, k)); await x.run(c, read(k, false));
    await bad("늦게 끝난 읽기", c, order, read(k, true, late), [FACT, guard, "true"]); const seen = (await h.one(x.root, "SELECT external_observed_at::text t FROM order_items WHERE id=$1", [k.item])).t as string; await bad("앞선 읽기와 같은 시각", c, order, read(k, true, seen), [FACT, guard, "NEW.undispatched_read_at>=OLD.external_observed_at"]);
    // 두 열을 두 문장으로 나눠 적으면 어느 순서든 거부되어 물음이 남는다.
    const same = "(SELECT external_observed_at FROM order_items WHERE id=$1)"; await bad("관측 시각을 먼저 따로 적음", c, order, all(set("external_observed_at=clock_timestamp()"), set(`undispatched_read_at=${same}`)), [FACT, guard, "true"]); await bad("발송되지 않음을 먼저 따로 적음", c, order, async db => { const t = await h.now(db); await set("undispatched_read_at=$2", t)(db); await set("external_observed_at=$2", t)(db); }, [FACT, "NEW.undispatched_read_at=NEW.external_observed_at AND ", ""]); assert.equal(await count(c), 1);
    await bad("관측 시각을 함께 적지 않음", c, order, set("undispatched_read_at=clock_timestamp()"), [FACT, "NEW.undispatched_read_at=NEW.external_observed_at AND ", ""]);
    await bad("앞날", c, { message: "발송되지 않은 것으로 읽은 시각은 지금보다 뒤일 수 없음", by: FACT }, read(k, true, new Date(Date.now() + 3600000).toISOString()), [FACT, "NEW.undispatched_read_at>clock_timestamp()", "false"]); await x.deny("무한 시각", c, {}, read(k, true, "infinity")); await x.run(c, read(k, true)); await bad("지우기", c, order, set("undispatched_read_at=NULL"));
    x.ok("MF08 발송되지 않은 것으로 읽은 시각은 관측 시각과 함께, 앞선 읽기보다 늦을 때만 적음");

    { // 발송되지 않은 것으로 읽은 적이 있으면 관측 시각이 뒤로 가지 못한다. 앞의 읽기를 다시 저장해 그 뒤에 읽은 발송됨을 지우면 이중 발송이 된다.
      const earlier = { message: "앞선 읽기보다 이른 관측 시각", by: FACT }, d = await open(1), j = d.items[0]!, observed = (at: string): Do => db => db.query("UPDATE order_items SET external_observed_at=$2 WHERE id=$1", [j.item, at]), check = "OLD.undispatched_read_at IS NOT NULL AND NEW.external_observed_at<OLD.external_observed_at", when = " OR (new.external_observed_at < old.external_observed_at)";
      /** trigger의 조건에서 관측 시각을 뺀 채 돌린다. 저장되면 그 조건이 막고 있던 것이다. */
      const unwatched = async (label: string, act: Do) => {
        await x.root.query("BEGIN"); const def = (await h.one(x.root, "SELECT pg_get_triggerdef(oid) d FROM pg_trigger WHERE tgname='marketplace_facts_update'")).d as string; assert.equal(def.split(when).length, 2, "변이 위치 하나 필요");
        await x.root.query(`DROP TRIGGER marketplace_facts_update ON order_items; ${def.replace(when, "")}`); await templateContext(x.root, d);
        const r = await outcome((async () => { await act(x.root); await flush(x.root); })()); await x.root.query("ROLLBACK"); assert.equal(r.error, undefined, `${label}: 변이에서 ${r.error?.message}`); killed++;
      };
      const first = await h.now(x.root), old = "2026-01-01T00:00:00Z", two = all(observed(old), read(j, true, "2026-01-02T00:00:00Z"));
      // 발송되지 않은 것으로 읽은 적이 없으면 전과 같이 되돌려도 저장된다.
      await x.run(d, observed(await h.now(x.root))); await x.run(d, observed(first)); const free = await x.mutant(d, FACT, "OLD.undispatched_read_at IS NOT NULL AND NEW.external_observed_at<", "NEW.external_observed_at<", observed(old)); assert(free?.message.includes(earlier.message), free?.message); killed++; await x.run(d, observed(old));
      await x.run(d, ask(d, j)); const t1 = await h.now(x.root); await x.run(d, read(j, true, t1)); assert.equal(await count(d), 0); await x.run(d, read(j, true, t1)); assert.equal(await count(d), 0, "바로 이어서 같은 읽기를 다시 저장");
      await x.run(d, read(j, false)); assert.equal(await count(d), 1);
      for (const [label, act] of [["앞의 읽기를 다시 저장", read(j, true, t1)], ["앞의 읽기를 다시 저장하고 다시 보냄", all(read(j, true, t1), again(d))], ["관측 시각을 되돌린 뒤 발송되지 않음을 적는 두 문장", two]] as [string, Do][]) { await bad(label, d, earlier, act, [FACT, check, "false"]); await unwatched(label, act); }
      assert.equal(await count(d), 1); await bad("거부된 뒤의 PO-08", d, asked, again(d)); await x.run(d, read(j, true)); assert.equal(await count(d), 0); await sentAgain(d);
      x.ok("MF16 발송되지 않은 것으로 읽은 주문은 관측 시각이 뒤로 가지 않아 앞의 읽기를 다시 저장해도 물음이 남음. 바로 이은 재시도와 읽은 적 없는 주문은 전과 같음");
    }

    // 반품·교환이 들어온 주문은 발송 상태가 돌아와도 남는다. 61을 다시 적지 않았어도, 클레임이 끝났어도 같다.
    for (const basis of ["dispatch_status", "claim"] as Basis[]) for (const closed of [false, true]) {
      const d = await open(1), j = d.items[0]!, goods: Do = db => h.claim(db, d, j.item, "반품요청", "return"); if (basis === "claim") await x.run(d, goods); await x.run(d, ask(d, j, basis)); if (basis !== "claim") await x.run(d, goods);
      if (closed) { await x.root.query("BEGIN; SET LOCAL session_replication_role=replica"); await x.root.query("UPDATE claims SET return_state='처리완료',closed_at=clock_timestamp() WHERE order_item_id=$1", [j.item]); await x.root.query("COMMIT"); }
      await x.run(d, read(j, true)); assert.equal(await count(d), 1); await bad(`${basis} 반품 ${closed ? "끝남" : "열림"}`, d, asked, again(d), [ASKED, "NOT EXISTS(SELECT 1 FROM public.claims c", "true OR NOT EXISTS(SELECT 1 FROM public.claims c"]);
    }
    { // 물음이 사라진 뒤에 반품이 들어와도, 상품주문을 다시 읽지 않아도 다시 묻는다.
      const d = await open(2), [j, o] = d.items as [h.Item, h.Item]; await x.run(d, ask(d, j)); await x.run(d, read(j, true)); assert.equal(await count(d), 0); await x.run(d, db => h.claim(db, d, j.item, "반품요청", "return")); assert.equal(await count(d), 1); await bad("사라진 뒤의 반품", d, asked, again(d));
      await x.run(d, db => h.detect(db, d, o.item)); const cancel = (await h.waiting(x.root, d))[0]!; await bad("사라진 뒤의 반품을 빼지 않은 답", d, rest33, answer(d, "PO-33", db => h.drop(db, d, cancel))); }
    { const d = await open(1), j = d.items[0]!; await x.run(d, ask(d, j)); await x.run(d, db => h.claim(db, d, j.item, "교환요청", "exchange")); await x.root.query("BEGIN; SET LOCAL session_replication_role=replica"); await x.root.query("UPDATE order_items SET external_order_type='EXCHANGE_REPLACEMENT' WHERE id=$1", [j.item]); await x.root.query("COMMIT"); await x.run(d, read(j, true));
      const r = await x.mutant(d, ASKED, "i.external_order_type='EXCHANGE_REPLACEMENT' OR ", "", again(d)); assert(r?.message.includes(asked.message), r?.message); killed++; await sentAgain(d); }
    x.ok("MF09 반품이나 교환이 들어온 주문은 발송 상태가 돌아와도 계속 물음. 그것만으로 끝내지 않는 판매처의 교환 재발송 주문은 물음이 사라짐");

    { // 다른 주문의 취소로 답할 때 사라진 물음의 주문은 남는다.
      const d = await open(3), [i, j, k] = d.items as [h.Item, h.Item, h.Item]; await x.run(d, all(ask(d, i), ask(d, k))); await x.run(d, db => h.detect(db, d, j.item)); const cancel = (await h.waiting(x.root, d))[0]!, only = answer(d, "PO-33", db => h.drop(db, d, cancel));
      assert.deepEqual(await why(d), [{ item: i.item, reason: "marketplace_shipped" }, { item: j.item, reason: "cancelled" }, { item: k.item, reason: "marketplace_shipped" }]);
      // 물은 뒤 취소도 들어온 주문은 취소로만 센다.
      { const y = await open(1), [z] = y.items as [h.Item]; await x.run(y, ask(y, z)); await x.run(y, db => h.detect(db, y, z.item)); assert.deepEqual(await why(y), [{ item: z.item, reason: "cancelled" }]); }
      await x.run(d, read(i, true)); await bad("아직 묻는 주문이 남음", d, rest33, only); await x.run(d, read(k, true)); assert.equal(await count(d), 0);
      // 51로 끝내고 줄을 남긴 것은 뺀 것이 아니다.
      const half = await open(2), [p, q] = half.items as [h.Item, h.Item]; await x.run(half, ask(half, p)); await x.run(half, db => h.detect(db, half, q.item)); const other = (await h.waiting(x.root, half))[0]!; await bad("51만 하고 줄을 남긴 33", half, rest33, answer(half, "PO-33", db => h.drop(db, half, other), leave(half, p, { line: false })), [ASKED, "f.state='발주대기' OR EXISTS(", "f.state='발주대기' OR false AND EXISTS("]);
      await x.run(d, only); assert.deepEqual([await x.state(d), ...await runs(d)], ["전달실패", "발주대기", "발주보류", "발주대기"]); await x.run(d, db => h.addFile(db, d, [i.item, k.item].sort()));
      // 새 파일에는 앞 파일의 물음이 없다. 새 파일을 받은 뒤 다시 발송되면 새로 적어야 묻는다.
      await x.run(d, read(i, false)); assert.equal(await count(d), 0); { const r = await x.mutant(d, ASKED, " AND q.recorded_at>=p_after", "", again(d)); assert(r?.message.includes(asked.message), r?.message); killed++; } await sentAgain(d); await x.run(d, ask(d, i)); assert.equal(await count(d), 1); await bad("새 파일의 물음", d, asked, again(d));
      // 물음이 사라진 뒤에도 답하는 때에 발송된 것을 새로 확인하면 뺀다.
      await x.run(d, read(i, true)); await x.run(d, answer(d, "PO-33", read(k, false), leave(d, k))); assert.deepEqual(await runs(d), ["발주대기", "발주보류", "발송처리완료"]);
      x.ok("MF10 사라진 물음의 주문은 답할 때 빼지 않아도 되고 남은 물음은 모두 빼야 함. 새 파일의 물음은 새로 적은 것만 셈");
    }
    // 물은 뒤 그 주문 자신이 취소되면 취소로 센다. 51을 요구하지 않고 취소로 빠진다. 취소가 요청만 됐거나 끝났거나 같다.
    for (const raw of ["취소요청", "취소완료"]) for (const basis of ["dispatch_status", "dispatched_at"] as Basis[]) for (const n of [1, 2]) for (const again of [false, true]) {
      const label = `${raw} ${basis} ${n}건 ${again ? "발송되지 않은 것으로 읽음" : "발송된 채"}`, d = await open(n), j = d.items[0]!; await x.run(d, ask(d, j, basis)); if (again) await x.run(d, read(j, true)); await x.run(d, db => h.detect(db, d, j.item, raw));
      assert.deepEqual(await why(d), [{ item: j.item, reason: "cancelled" }], label); assert.equal(await count(d), 0, label); await x.run(d, db => h.notYet(db, d)); assert.deepEqual([await x.state(d), ...await runs(d)], [n === 1 ? "취소됨" : "전달실패", raw === "취소완료" ? "이행중단" : "발주보류", ...(n === 1 ? [] : ["발주대기"])], label);
      if (n === 2) { await x.run(d, db => h.addFile(db, d, [d.items[1]!.item])); await x.run(d, db => h.mark(db, d)); assert.equal(await x.state(d), "전달됨", label); }
      // 이미 전했어요로 답해도 된다.
      const g = await open(n), l = g.items[0]!; await x.run(g, ask(g, l, basis)); if (again) await x.run(g, read(l, true)); await x.run(g, db => h.detect(db, g, l.item, raw)); await x.run(g, db => h.mark(db, g)); assert.equal(await x.state(g), "전달됨", label);
    }
    x.ok("MF14 물은 주문이 취소되면 취소로만 세고, 발송 근거가 남아 있어도 취소로 빠져 답이 저장됨");
    { // 앱이 직접 불러도 다른 판매자의 물음은 보이지 않는다.
      const d = await open(1), other = await open(1), j = d.items[0]!; await x.run(d, ask(d, j)); const call: (db: pg.Client) => Promise<boolean> = async db => (await h.one(db, "SELECT so_handoff_dispatch_asked($1,$2,'-infinity') yes", [d.seller, j.item])).yes as boolean; assert.equal(await x.run(d, call), true); assert.equal(await x.run(other, call), false);
      assert.equal(await x.run(other, async db => (await db.query("SELECT 1 FROM batch_handoff_question_reasons WHERE batch_id=$1", [d.batch])).rowCount), 0); assert.equal(await x.run(other, async db => (await db.query(question, [d.seller, d.batch])).rowCount), 0);
      x.ok("MF15 다른 판매자로는 함수, 물음의 까닭, 문서의 조회 모두에서 물음이 보이지 않음");
    }
    { // 같은 transaction.
      const d = await open(1), j = d.items[0]!; await x.run(d, ask(d, j)); await x.run(d, all(read(j, true), again(d))); await x.run(d, db => h.fail(db, d)); assert.equal(await count(d), 0);
      const e = await open(1), k = e.items[0]!; await x.run(e, async db => { const t = await h.now(db); await ask(e, k)(db); await read(k, true, t)(db); }); assert.equal(await count(e), 1); await bad("한 읽기로 61과 함께 적음", e, asked, again(e)); await bad("다시 보내기와 함께 발송됨을 읽음", d, asked, all(again(d), read(j, false)));
      // 판을 올리지 않는다. 읽는 행도 관측 시각만 적을 때와 같다.
      const rev = async () => Number((await h.one(x.root, "SELECT mutation_revision r FROM order_items WHERE id=$1", [k.item])).r), was = await rev(), tup = async (db: pg.Client) => Number((await h.one(db, "SELECT coalesce(sum(coalesce(seq_tup_read,0)+coalesce(idx_tup_fetch,0)),0) n FROM pg_stat_xact_user_tables")).n);
      const cost = (clear: boolean) => x.run(e, async db => { const from = await tup(db); await read(k, clear)(db); await flush(db); return await tup(db) - from; }), plain = await cost(false), both = await cost(true); assert.equal(await count(e), 0); assert(plain > 0); assert.equal(both, plain, "읽은 행"); assert.equal(await rev(), was, "발송되지 않은 것으로 읽은 시각은 판을 올리지 않음");
      x.ok("MF11 보내기 직전에 다시 읽은 것을 다시 보내기와 함께 저장하면 그 읽기로 판정하고, 한 읽기로 물음을 적으면서 지우지 못함");
    }
  }
  process.stdout.write(`통과 MF00 조건을 뺀 변이 ${killed}개가 모두 드러남\n`);
} finally { await x.e.close(); }
