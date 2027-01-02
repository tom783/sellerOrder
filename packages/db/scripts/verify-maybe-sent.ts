import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { one } from "./dispatch-calendar-fixture.ts";
import { GONE, LASTONLY, LEFT, ORDERS, type Scene } from "./line-left-unsent-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { LEAVING, maybeGround } from "./maybe-sent-fixture.ts";
import type { Edit } from "./supplier-switch-fixture.ts";

// T277-401 받았는지 모르는 실패가 한 번이라도 있던 차수에 들었던 주문은 뒤에 확실히 실패해도 전 공급처에 둔다(DB.md §31.2). 품절 뒤의 대체 공급처는 verify-maybe-sent-substitute.ts가 본다. 격리 PG17 전용.
const t = await maybeGround("maybesent"), { db, ok, same, deny, allow, step, plant, needed, killedBy, unsure, failed, answered, shift, go, end } = t, nil = null as unknown as string;
const gone = { by: GONE.by, message: GONE.message }, RESULT = { by: "so_send_result_guard", message: "보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음" };

try {
  await t.begin();
  { // 빼기만 해서 풀리지 않는다. 뺀 저장을 commit한 뒤 거치는 일마다 따로 commit하고, 마지막에 공급처를 바꾼다
    let held = 0, moved = 0;
    for (const how of LEAVING) for (const [stage, pass, later] of t.STAGES) { if (later && how !== "줄만 끝냄") continue;
      for (const [history, maybe, ready] of t.HISTORIES) {
        const v = await t.leave(await ready(), how), name = `${history}, ${how}, ${stage}`; await pass(v);
        if (!maybe) { await allow(name, () => shift(v)); moved++; continue; }
        await deny(name, gone, () => shift(v)); held++; same(`${name}: 그대로 전 공급처`, v.g.s, await t.supplierOf(v.i));
        // 나머지를 받은 차수는 받은 것만으로도 막힌다
        if (stage !== "나머지를 다시 보내 공급처가 받은 뒤") await killedBy(name, [LASTONLY], () => shift(v)); } }
    same("막힌 장면과 옮긴 장면", [23, 46], [held, moved]);
    ok(`MS01 모르는 실패가 있던 차수에서 뺀 주문은 빼는 세 길과 그 뒤의 일 어디서도 옮기지 못함(${held}), 확실한 실패만 있던 차수에서 뺀 주문은 같은 자리에서 모두 옮김(${moved})`);
  }
  { // 연결을 바꾸거나 해제할 때도 같다. 함께 옮기면 거부하고 두고 가면 저장한다. 뺀 뒤 기다리는 주문도 같다
    const link = { message: "연결을 바꾸거나 해제한 줄에 옛 연결을 따르는 보내지 않은 주문이 남음" };
    for (const maybe of [true, false]) for (const out of [false, true]) {
      const p = await t.goods(), q = await t.goods(), l = await t.line(db, p), i = await t.sale(db, l), rest = await t.order(db, p.s, null, (await t.option(db, p.s)).option), x = await t.batch(db, p.s, [i, rest], "전송중"), v = { g: { ...p, to: q.s }, x, i, rest, line: await t.lineOf(i) } as unknown as Scene; await step();
      await t.fail(v, maybe ? nil : "link_inactive"); await step(); await t.again(v, "post_failed"); if (out) await t.leave(v, "줄만 끝냄");
      const where = out ? "뺀 뒤 기다리는 주문" : "차수에 든 주문";
      for (const to of [q, null]) { const word = to ? "연결 변경" : "연결 해제", name = `${word}, ${where}`, together = () => t.relink(db, l, to, { bend: { blind: true } }), behind = () => t.relink(db, l, to, { skip: [i.item] }), facts = async () => { const f = await t.facts(i); return [f.state, f.s, f.o]; };
        if (maybe) { await deny(`${name}: 함께 옮김`, gone, together); await killedBy(`${name}: 함께 옮김`, [LASTONLY], together); await allow(`${name}: 두고 감`, async () => { await behind(); same(`${name}: 두고 간 주문`, ["발주대기", p.s, p.option], await facts()); }); await allow(`${name}: 고르는 조회가 두고 감`, async () => { const r = await t.relink(db, l, to); same(`${name}: 고르는 조회`, ["sent", 0], [r.fates[i.item], r.moved]); }); }
        else { await allow(`${name}: 함께 옮김`, async () => { const r = await t.relink(db, l, to); same(`${name}: 옮긴 주문`, ["move", 1, to ? "발주대기" : "매칭필요", to?.s ?? null], [r.fates[i.item], r.moved, ...(await facts()).slice(0, 2)]); }); await deny(`${name}: 확실한 실패만 있던 주문을 두고 감`, link, behind); } }
      // 상품의 공급처 바꾸기
      const plan = t.supplierPlan(v.g), change = async () => (await t.change(db, plan)).fates[i.item]; same(`공급처 바꾸기, ${where}`, maybe ? "sent" : "move", (await t.attempt(db, change)).value); if (maybe) { await deny(`공급처 바꾸기, ${where}: 함께 옮김`, gone, () => t.change(db, plan, { blind: true })); await killedBy(`공급처 바꾸기, ${where}: 함께 옮김`, [LASTONLY], () => t.change(db, plan, { blind: true })); } }
    ok("MS03 연결 변경·해제와 공급처 바꾸기에서 함께 옮기면 거부, 두고 가면 저장");
  }
  { // 둘이 겹치면 막는 쪽이 이긴다. 취소로 빠지며 "아직 안 전했어요"라고 답했어도 그 차수에 모르는 실패가 있었으면 옮기지 않는다
    for (const [order] of ORDERS) for (const maybe of [true, false]) {
      const v = await answered(order, async () => t.again(await failed(maybe ? nil : "post_failed"), "manual_handoff")), name = `${maybe ? "모르는 실패가 있던" : "확실한 실패만 있던"} 차수, 답한 차례 ${order}`, say = async (when: string) => { if (maybe) { await deny(`${name}, ${when}`, gone, () => go(v)); await killedBy(`${name}, ${when}`, [LASTONLY], () => go(v)); } else await allow(`${name}, ${when}`, () => go(v)); };
      await say("나머지를 아직 전하지 않음"); await t.download(v); await t.mark(v); await say("나머지를 새 파일로 전함"); }
    ok("MS05 모르는 실패와 \"아직 안 전했어요\"가 겹치면 여섯 차례 모두 막히고, 확실한 실패만 있었으면 모두 옮김");
  }
  { // 취소로 뺀 예외가 늦게 대체된 것으로 보는 파일은, 그 취소와 한 저장에서 이 차수에 답한 것뿐이다. 그런 자료는 정상 저장으로 생기지 않아 심는다
    const PART = (from: string, to = ""): Edit => [LEFT, from, to];
    const NAMED = " AND z.transition_id IN ('TRN-PO-33','TRN-PO-34')", TOGETHER = " AND z.transaction_id=o.transaction_id))))", HERE = " AND h.batch_id=l.batch_id AND z.transition_id";
    const fresh = async () => { const v = await answered("OES"); await t.download(v); await t.mark(v); const f = (await db.query("SELECT f.id,f.superseded_event_id e,f.superseded_at::text at FROM batch_handoff_files f WHERE f.batch_id=$1 AND f.superseded_at IS NOT NULL", [v.x])).rows[0] as { id: string; e: string; at: string }; await allow("심기 전에는 옮김", () => go(v)); return { v, f }; };
    { const { v, f } = await fresh(), other = await one(db, "SELECT e.id FROM state_events e JOIN state_events z ON z.id=$2 WHERE e.fulfillment_id=$1 AND e.transition_id='TRN-ORD-05' AND e.transaction_id=z.transaction_id", [v.i.run, f.e]); await plant("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [f.id, other]); await step(); await deny("답이 아닌 사건으로 대체된 파일", gone, () => go(v)); await killedBy("답한 사건인지", [PART(NAMED)], () => go(v)); }
    { const { v, f } = await fresh(); await plant("UPDATE state_events SET transaction_id=pg_current_xact_id() WHERE id=$1", [f.e]); await step(); await deny("취소와 다른 저장에서 답한 파일", gone, () => go(v)); await killedBy("취소와 한 저장인지", [PART(TOGETHER, "))))")], () => go(v)); }
    { const { v, f } = await fresh(), w = await failed("manual_handoff"); await t.download(w); await plant("UPDATE batch_handoff_files SET superseded_event_id=(SELECT id FROM state_events WHERE batch_id=$2 ORDER BY aggregate_version LIMIT 1) WHERE id=$1", [f.id, v.x]); await plant("UPDATE batch_handoff_files SET superseded_event_id=$2,superseded_at=$3 WHERE batch_id=$1", [w.x, f.e, f.at]); await step(); await deny("다른 차수의 답", gone, () => go(v)); await killedBy("이 차수의 파일인지", [PART(HERE, " AND z.transition_id")], () => go(v)); }
    ok("MS06 취소와 다른 저장에서, 다른 차수에서, 답이 아닌 까닭으로 대체된 파일은 취소로 뺀 예외를 넓히지 않음");
  }
  { // 다른 검사가 먼저 막는 모습과, 그래도 옮기는 검사까지 가는 모습. 받은 차수에 남은 옛 보류 주문과 보내는 중인 차수의 주문이다
    const OTHER = { by: "so_line_supplier_guard", message: "끝나지 않은 발주 줄과 이행의 공급처가 다름" }, STRAY = { by: GONE.by, message: "옮긴 주문은 아직 보내지 않은 차수 하나에만 남아야 함" };
    /** 공급처만 바꾸고, 앞서 도는 검사를 기다리지 않고 옮기는 검사만 먼저 당긴다. */
    const pulled = (v: Scene) => async () => { await go(v); await db.query("SET CONSTRAINTS switch_leave IMMEDIATE"); };
    { const v = await t.kept(); await deny("받은 차수의 보류 주문을 빼고 옮김", gone, () => shift(v)); await end(v); await step(); await deny("먼저 빼고 옮김", gone, () => go(v)); await t.move(db, v.i.run, "ORD-06"); await step(); same("받은 차수에서 빠진 발주대기 주문", "발주대기", await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [v.i.run])); await deny("먼저 빼고 보류를 푼 뒤 옮김", gone, () => go(v)); }
    { const v = await t.kept(); await t.move(db, v.i.run, "ORD-06"); await step(); await deny("받은 차수에 든 발주대기 주문은 결과를 적기 전이라 빼지 못함", RESULT, () => shift(v)); await deny("받은 차수에 든 발주대기 주문의 공급처만 바꿈", OTHER, () => go(v)); await deny("받은 차수에 든 발주대기 주문의 공급처만 바꾸고 옮기는 검사를 당김", STRAY, pulled(v)); }
    for (const reason of [nil, "post_failed"]) { const v = await failed(reason); await t.start(v, "PO-08"); await step(); const was = reason ? "확실한 실패" : "모르는 실패"; await deny(`${was} 뒤 다시 보내는 중에 빼고 옮김`, RESULT, () => shift(v)); await deny(`${was} 뒤 다시 보내는 중에 공급처만 바꿈`, OTHER, () => go(v)); await deny(`${was} 뒤 다시 보내는 중에 공급처만 바꾸고 옮기는 검사를 당김`, STRAY, pulled(v)); }
    { // 앞의 차수에서 이미 빠진 주문은 지금 차수를 보내는 중이어도 옮기는 검사가 앞의 차수를 보고 막는다
      const v = await t.leave(await unsure(), "줄만 끝냄"); await t.load(v, "검토대기"); await t.move(db, v.y!, "PO-04", ",frozen_at=clock_timestamp()"); await step(); await deny("다음 발주를 보내는 중에 공급처만 바꾸고 옮기는 검사를 당김", gone, pulled(v)); await needed("앞의 차수를 마지막 실패만 보면 지금 차수의 줄만 남음", [LASTONLY], pulled(v), STRAY); }
    ok("MS07 받은 차수의 보류 주문과 보내는 중인 주문: 줄을 끝내는 쪽은 결과를 기다리는 검사가, 공급처만 바꾸는 쪽은 줄과 공급처를 견주는 검사가 먼저 막고, 옮기는 검사만 당겨도 거부");
  }
  { // 같은 판정을 쓰는 다른 저장도 함께 막힌다. 공급처가 받지 않았다고 보고 하는 일들이다. 연결 해제와 변경은 MS03이 본다
    const owner = { actor_type: "owner", actor_id: t.a.user }, kept = { by: "so_unsent_return_guard", message: "공급처가 보냈을 수 있는" }, run = { by: "so_run_supplier_guard", message: GONE.message };
    for (const maybe of [true, false]) { const ready = async () => t.leave(maybe ? await unsure() : await failed(), "줄만 끝냄"), was = maybe ? "모르는 실패가 있던 차수" : "확실한 실패만 있던 차수";
      { const v = await ready(), back = async () => { await t.move(db, await t.claim(db, v.i.item, "return"), "RET-27"); }, name = `TRN-RET-27, ${was}`; if (maybe) { await deny(name, kept, back); await killedBy(name, [LASTONLY], back); } else await allow(name, back); }
      { // 연결이 풀린 채 실린 옛 주문. 지금은 이런 주문을 실은 채 보내지 못한다(DB.md §31.4)
        const g = await t.shop(), i = await t.order(db, g.s, null, g.option); await step(); await t.move(db, i.run, "ORD-35", "", owner); await step(); const x = await t.open(db, g.s, t.past()); await t.assign(db, g.s, x, i); const v = { g, x, i, rest: await t.order(db, g.s, x, (await t.option(db, g.s)).option), line: await t.lineOf(i) } as Scene; await step(); await t.move(db, x, "PO-01"); await t.move(db, x, "PO-02"); await step();
        await t.before(() => t.start(v)); await step(); if (maybe) { await t.fail(v, nil); await step(); await t.before(() => t.start(v, "PO-08")); await step(); } await t.fail(v, "post_failed"); await step(); await end(v); await step();
        const pick = () => t.move(db, i.run, "ORD-03", `,supplier_id='${g.to}'`), name = `공급처 처음 정하기, ${was}`; if (maybe) { await deny(name, run, pick); await killedBy(name, [LASTONLY], pick); } else await allow(name, pick); }
      { const v = await ready(); await plant("UPDATE order_items SET mapping_rule_id=NULL WHERE id=$1", [v.i.item]); const y = await t.next0(v); await step();
        const out = async () => { const r = (await db.query("SELECT p.excluded_order_item_ids o FROM purchase_orders b CROSS JOIN LATERAL so_exclude_unknown_order_quantities(b.id,b.mutation_revision,'T277-401',gen_random_uuid()) p WHERE b.id=$1", [y])).rows[0]; return [r.o, await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [v.i.run])]; }, name = `배수 미상 제외, ${was}`, gone2 = [[v.i.item], "매칭필요"];
        same(name, maybe ? [[], "발주대기"] : gone2, (await t.attempt(db, out)).value); if (maybe) await t.mutant(...LASTONLY, async () => same(`변이 ${name}: 마지막 실패만 보면 빠짐`, gone2, (await t.attempt(db, out)).value)); } }
    ok("MS09 공급처가 보내지 않은 주문의 반품(TRN-RET-27), 공급처 처음 정하기, 배수 미상 제외도 모르는 실패가 있던 차수의 주문이면 막히거나 두고, 확실한 실패만 있었으면 전과 같음");
  }
  { // 확인 창의 "이미 받았을 수 있는 주문 {n}건"은 고르는 조회가 두기로 한 주문에서 DB.md §27.6.1의 조회로 센다. 파일을 받은 주문과 겹치면 여기에만 센다
    const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), found = contract.split("<!-- sql:count-maybe-received -->\n```sql\n"); assert.equal(found.length, 2); const sql = found[1]!.split("\n```")[0]!;
    const count = async (runs: string[], text = sql) => (await db.query(text, [runs])).rows[0].maybe_received as number, file = async (v: Scene, x = v.x, s = v.g.s) => { await h.download(db, await t.sheetOf(s, x)); await step(); };
    /** 같은 공급처의 다음 발주가 직접 전달로 끝나 파일을 받는다. */
    const beyond = async (v: Scene) => { const w = { ...v, how: "줄만 끝냄" as const }, y = await t.onward(w); await t.sendOff(y); await t.lost(y, "manual_handoff"); await file(v, y); return v; };
    const scenes: [name: string, fate: "sent" | "move", n: number, v: Scene][] = [
      ["모르는 실패", "sent", 1, await failed(nil)],
      ["모르는 실패 뒤 확실한 실패", "sent", 1, await unsure()],
      ["그 차수에서 뺌", "sent", 1, await t.leave(await unsure(), "줄만 끝냄")],
      ["그 차수에서 빠져 다음 발주에서 파일을 받음", "sent", 1, await beyond(await t.leave(await unsure(), "줄만 끝냄"))],
      ["파일을 받음", "sent", 0, await (async () => { const v = await failed("manual_handoff"); await file(v); return v; })()],
      ["모르는 실패 뒤 직접 전달로 파일을 받음", "sent", 1, await (async () => { const v = await t.again(await failed(nil), "manual_handoff"); await file(v); return v; })()],
      ["모르는 실패 전에 빠져 다음 발주에서 파일을 받음", "sent", 0, await (async () => { const v = await t.ended(await t.make()); await t.start(v); await step(); await t.fail(v, nil); await step(); return beyond(v); })()],
      ["재확인에서 제외돼 나가지 않은 차수가 모르는 실패, 다음 발주에서 파일을 받음", "sent", 0, await (async () => { const v = await t.make({ frozen: false }); await t.exclude(v); await step(); await t.start(v); await step(); await t.fail(v, nil); await step(); await end(v); await step(); return beyond(v); })()],
      ["모르는 실패 뒤 받고 품절로 답해 대체 공급처로 간 뒤 거기서 파일을 받음", "sent", 0, await (async () => { const v = await unsure(); await t.resend(v.x); await t.got(v); await t.soldOut(v); await step(); await t.substitute(v, v.g.to); await step(); const w = { ...v, g: { ...v.g, s: v.g.to, to: v.g.s } }; return beyond(w); })()],
      ["확실한 실패", "move", 0, await failed()],
    ];
    const pick = async (v: Scene) => (await t.attempt(db, async () => (await t.change(db, t.supplierPlan(v.g))).fates[v.i.item])).value;
    for (const [name, fate, n, v] of scenes) { same(`${name}: 고르는 조회`, fate, await pick(v)); same(`${name}: 센 수`, n, await count([v.i.run])); }
    const sent = scenes.filter(([, fate]) => fate === "sent"), runs = sent.map(([, , , v]) => v.i.run), want = sent.reduce((n, [, , k]) => n + k, 0); same("함께 센 수", want, await count(runs)); same("둠에서 뺀 나머지는 파일을 받은 주문", 4, runs.length - want);
    for (const [label, cut] of [["공급처", " AND l.supplier_id = f.supplier_id"], ["모르는 실패 전에 빠진 줄", " AND l.left_unsent IS NOT TRUE"], ["받았는지 모르는 까닭", /\n {2}AND \(k\.transition_id[^\n]*/], ["재확인에서 제외된 줄", /\n {2}AND NOT EXISTS \(SELECT 1 FROM po_exclusions[\s\S]*'전송중'\)\)/]] as const) { const less = sql.replace(cut, ""); assert.notEqual(less, sql, `${label}: 뺄 자리`); assert.notEqual(await count(runs, less), want, `변이 ${label}: 수가 그대로`); process.stdout.write(`변이 세는 조회에서 ${label} 조건을 뺌: 수가 달라짐\n`); }
    ok(`MS08 앱 역할이 새 함수 없이 이미 받았을 수 있는 주문을 셈: 둔 주문 ${runs.length}건 가운데 ${want}건, 나머지 ${runs.length - want}건은 파일을 받은 주문`);
  }
  await db.query("ROLLBACK"); process.stdout.write(`T277-401 받았는지 모르는 실패가 있던 차수 ${t.total()}건 통과, 변이 ${t.kills()}가지\n`);
} finally { await t.e.close(); }
