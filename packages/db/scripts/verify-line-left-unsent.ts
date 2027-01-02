import assert from "node:assert/strict";
import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import { insert } from "./g11-fixture.ts";
import { cases, GONE, LASTONLY, LEFT, MARK, ORDERS, SENT, SURE, unsentGround, WITHOUT, type Scene } from "./line-left-unsent-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import type { Edit } from "./supplier-switch-fixture.ts";
import { preview, snapshot, upload } from "./supplier-template-test.ts";

// T277-295 보내기 전에 발주서에서 뺀 주문은 나머지가 나간 뒤에도 다른 공급처로 옮긴다(DB.md §27.6.1). 두 세션은 verify-line-left-unsent-concurrency.ts, 올리기와 되돌리기는 verify-line-left-unsent-upgrade.ts. 격리 PG17 전용.
const t = await unsentGround("leftunsent"), { db, a, ok, same, deny, allow, step, make, end, start, fail, go, left, failed, unsure, late, ended, sent, answered, replaced, installed, pull, plant, killedBy, needed, owner } = t; let marks = 0;
const table = cases(t), scene = (no: string) => { const c = table.find(x => x[0] === no); assert(c, no); return c; };
const saved = async (run: () => Promise<unknown>) => { const r = await t.attempt(db, run); if (r.error) assert.equal((r.error as h.Failure).code, "23514", r.error.message); return !r.error; };
/** 근거를 정하는 함수를 바꾼 판에서 장면을 처음부터 만든다. 적히는 값과 옮기는 저장의 결과가 함께 뒤집혀야 그 조건이 일한 것이다. moves가 false면 옛 근거도 여는 장면이라 값만 본다. */
async function marked(label: string, from: string, to: string, no: string, was: boolean, run: () => Promise<Scene>, moves = true, by = MARK) {
  const v = await installed([by, from, to], run), got = await left(v); assert.equal(got, !was, `변이 ${label}(${no}): 값 ${got}`); if (moves) assert.equal(await saved(() => go(v)), !was, `변이 ${label}(${no}): 옮긴 결과`); marks++; process.stdout.write(`변이 ${label}(${no}): ${was} → ${got}\n`);
}
/** 값만 견주는 변이. 지금 판의 값이 was이고 바꾼 판의 값이 다르다. */
async function valued(label: string, edit: [string, string], was: unknown, run: () => Promise<unknown>) { const look = async () => { const r = await t.attempt(db, run); assert.equal(r.error, undefined, `${label}: ${r.error?.message}`); return r.value; }; same(label, was, await look()); const got = await t.mutant(MARK, ...edit, look); assert.notDeepEqual(got, was, `변이 ${label}: 그대로 ${got}`); marks++; process.stdout.write(`변이 ${label}: ${was} → ${got}\n`); }
const touch = (v: Scene, set = "updated_at=clock_timestamp()") => async () => { await db.query(`UPDATE po_lines SET ${set} WHERE id=$1`, [v.line]); return left(v); };
const gone = { by: GONE.by, message: GONE.message }, KEEP = "NEW.left_unsent:=OLD.left_unsent;", BEFORE = ["차수열림", "전송전확인", "검토대기"],
  LAST = " AND p.state=(SELECT e.to_state FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id ORDER BY e.aggregate_version DESC LIMIT 1)", COUNT = "\n   AND p.version=(SELECT count(*) FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.aggregate_version<=p.version)",
  NOW = "EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.aggregate_version=p.version AND e.to_state=p.state)", ANY = "EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state=p.state)", FILE = "AND NOT EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE", KNOWN = "EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=NEW.order_item_id)", FAILED = "AND EXISTS(SELECT 1 FROM public.state_events k\n";

try {
  await t.begin();
  { // 장면마다 적히는 값과 옮기는 저장. 참만 연다: 같은 장면에서 값만 거짓이나 NULL로 바꾸면 둘의 결과가 같다
    const old = ["28"]; let only = 0;
    for (const [no, name, mark, moves, run] of table) {
      const v = await run(); same(`${no} ${name}: 적힌 값`, mark, await left(v)); if (moves) await allow(`${no} ${name}`, () => go(v)); else await deny(`${no} ${name}`, gone, () => go(v));
      const without: boolean[] = []; for (const value of [false, null]) { await plant("UPDATE po_lines SET left_unsent=$2 WHERE id=$1", [v.line, value]); without.push(await saved(() => go(v))); await db.query("ROLLBACK"); await t.begin(); }
      assert.equal(without[0], without[1], `${no}: 거짓과 NULL의 판정이 다름`); if (moves && !old.includes(no)) { assert.equal(without[0], false, `${no}: 새 근거 없이도 옮겨짐`); only++; } else assert.equal(without[0], moves, no);
      if (no === "01") { await step(); const third = await t.partner(db); await go(v); await step(); await allow("옮긴 주문을 또 다른 공급처로", () => go(v, third)); await allow("옮긴 주문을 처음 공급처로", () => go(v, v.g.s)); await needed("새 근거를 뺌", [WITHOUT], () => go(v, third), gone); }
    }
    ok(`LU01 장면 ${table.length}개: 보내기 전에 뺀 주문만 나머지가 나간 뒤에도 옮김(새 근거로만 열리는 것 ${only}개), 거짓과 NULL은 판정이 같음`);
  }
  { // 보내는 중에 빼는 것(DB.md §31)과 줄 자체의 규칙은 그대로다
    const first = { by: "so_send_result_guard", message: "보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음" };
    { const v = await make(); await deny("05 한 저장에서 보내기 시작을 먼저 적고 뺌", first, async () => { await start(v); await end(v); }); await start(v); await step(); await deny("08 보내는 중에 뺌", first, () => end(v)); }
    { const v = await failed(null as unknown as string); await deny("받았는지 모르는 실패에서 뺌", first, () => end(v)); }
    for (const [no, name, ready, act] of t.unwritten) { const v = await ready(); await deny(`${no} 지금 저장: ${name}`, first, () => act(v)); }
    { const v = await ended(await make()), rule = { by: "so_line_end_guard", message: "끝난 발주 줄의 종료 시각" }; await deny("21 끝난 줄의 시각을 고침", rule, () => touch(v, "ended_at=clock_timestamp()")()); await deny("22 끝난 줄을 되살림", rule, () => touch(v, "ended_at=NULL")()); }
    { const v = await make(); await start(v); await step(); const y = await t.open(db, v.g.s, t.past()); await step(); await deny("33 보내는 중인 차수의 줄을 열린 차수로 바꾸며 끝냄", { message: "전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음" }, () => db.query("UPDATE po_lines SET batch_id=$2,ended_at=clock_timestamp() WHERE id=$1", [v.line, y])); }
    ok("LU02 보내는 중이나 받았는지 모르는 실패에서, 그리고 차수의 사건을 다 적기 전에는 뺄 수 없고, 끝난 줄은 고치거나 되살리거나 옮길 수 없음");
  }
  { // 한 저장에서 빼고, 차수를 움직이고, 옮긴다. 검사를 앞으로 당겨도 마지막 옮기기가 나갔을 수 있는 차수를 본다
    for (const early of [false, true]) { const v = await make(), run = async () => { await end(v); if (early) await pull(); await start(v); if (early) await pull(); await go(v); if (early) await pull(); }; await deny(`${early ? "07 06에서 검사를 당김" : "06 한 저장에서 빼고 보내기 시작하고 옮김"}`, gone, run); if (early) /* 당기지 않으면 줄을 끝낸 쪽의 검사(so_switch_leave_guard)도 막는다 */ await killedBy("이번 저장에서 움직인 차수(07)", [[LEFT, "AND NOT EXISTS(SELECT 1 FROM public.state_events b WHERE b.seller_id=p_seller AND b.batch_id=l.batch_id AND b.transaction_id=pg_current_xact_id())", ""]], run); }
    // 전이마다: 앞 저장에서 뺀 주문. 차수를 움직인 그 저장에서는 옮기지 못하고, 다음 저장에서는 옮긴다. 전송전확인만 다음 저장에서도 막는다
    type Turn = [name: string, prepare: () => Promise<Scene>, act: (v: Scene) => Promise<unknown>, later: boolean, now?: boolean];
    const ready = async () => ended(await make()), again = async () => ended(await failed("manual_handoff")), name = (n: string, set = "") => (v: Scene) => t.move(db, v.x, n, set), going = async (n = "PO-04") => { const v = await ready(); await start(v, n); await step(); return v; };
    const turns: Turn[] = [
      ["TRN-PO-01", async () => ended(await make({ upto: "차수열림" })), name("PO-01"), true, true], ["TRN-PO-02", async () => ended(await make({ upto: "전송전확인" })), name("PO-02"), true, true], ["TRN-PO-03", async () => ended(await make({ upto: "전송전확인" })), name("PO-03", ",frozen_at=clock_timestamp()"), true],
      ["TRN-PO-04", ready, name("PO-04"), true], ["TRN-PO-06", going, v => t.sheet(v).then(s => h.delivered(db, s)), true], ["TRN-PO-07(까닭 모름)", going, v => fail(v, null), true], ["TRN-PO-07(확실한 실패)", going, v => fail(v, "post_failed"), true, true],
      ["TRN-PO-08", again, name("PO-08"), true], ["TRN-PO-09", going, name("PO-09"), true], ["TRN-PO-17", async () => { const v = await again(); await t.download(v); return v; }, v => t.sheet(v).then(s => h.mark(db, s)), true], ["TRN-PO-18", going, name("PO-18"), true],
      ["TRN-PO-12", async () => { const v = await going(); await t.arrive(v); return v; }, name("PO-12"), true], ["TRN-PO-30", async () => ended(await make({ upto: "전송전확인", channel: "self" })), name("PO-30", ",frozen_at=clock_timestamp()"), true]];
    for (const [label, prepare, act, later, now = false] of turns) { const v = await prepare(), both = async () => { await act(v); await pull(); await go(v); await pull(); }; if (now) await allow(`${label}과 한 저장에서 옮김`, both); else await deny(`${label}과 한 저장에서 옮김`, gone, both); await act(v); await step(); if (later) await allow(`${label} 다음 저장에서 옮김`, () => go(v)); else await deny(`${label} 다음 저장에서 옮김`, gone, () => go(v)); }
    { const v = scene("04"), x = await v[4](); await killedBy("전송전확인", [[LEFT, "l.left_unsent IS TRUE AND p.state<>'전송전확인'", "l.left_unsent IS TRUE"]], () => go(x)); }
    { const x = await scene("26")[4](); await killedBy("NULL을 참으로 봄", [[LEFT, "l.left_unsent IS TRUE", "l.left_unsent IS NOT FALSE"]], () => go(x)); }
    { const x = await scene("09")[4](); await killedBy("값을 보지 않음", [[LEFT, "l.left_unsent IS TRUE", "true"]], () => go(x)); }
    ok(`LU03 전이 ${turns.length}가지와 한 저장에서 옮기는 길, 읽는 쪽의 조건마다 변이`);
  }
  { // 확정한 고정본의 파일을 그대로 올리는 Job(supplier.upload)에는 뺀 주문이 들어 있다
    await db.query("COMMIT"); const x = await h.batch(db, 2, { upto: "차수열림" }), gap = x.items[1]!, tx = (run: () => Promise<unknown>) => h.tx(t.app, x, run); await tx(async () => { await h.move(t.app, x.seller, "PO-01", x.batch); await h.move(t.app, x.seller, "PO-02", x.batch); });
    let snap = "", file = ""; await tx(async () => { snap = await snapshot(t.app, x); file = await preview(t.app, x, snap); await t.app.query("UPDATE purchase_orders SET template_snapshot_id=$2,frozen_at=clock_timestamp() WHERE id=$1", [x.batch, snap]); }); const version = String(await one(db, "SELECT template_revision FROM purchase_orders WHERE id=$1", [x.batch]));
    await tx(() => h.release(t.app, x, gap)); await tx(() => h.move(t.app, x.seller, "PO-04", x.batch)); const move = () => h.switched(db, x, gap.run, x.secondSupplier!, {}); await t.begin(db, x as never); same("뺀 주문이 고정본에 남고 보내기 전에 빠졌다고 적힘", [1, true], [await one(db, "SELECT count(*)::int FROM batch_template_line_snapshots WHERE snapshot_id=$1 AND order_item_id=$2", [snap, gap.item]), await one(db, "SELECT left_unsent FROM po_lines WHERE id=$1", [gap.line])]);
    await allow("그 파일을 올리는 Job이 없으면 옮김", move); await db.query("COMMIT"); await tx(() => upload(t.app, x, snap, file, version)); await t.begin(db, x as never); await deny("그 파일을 올리는 Job이 있으면 막음", gone, move); await killedBy("공급사 업로드 Job", [[LEFT, "AND NOT EXISTS(SELECT 1 FROM public.job_input_snapshots j WHERE j.seller_id=p_seller AND j.batch_id=l.batch_id AND j.kind='supplier.upload')", ""]], move); await step();
    ok("LU04 뺀 주문이 든 고정본의 파일을 올리는 차수는 그대로 막음");
  }
  { // 근거를 정하는 조건마다 변이. 값이 뒤집히고 옮기는 결과도 뒤집힌다
    const on = async (label: string, from: string, to: string, no: string, moves = true, by = MARK) => { const c = scene(no); await marked(label, from, to, no, c[2] === true, c[4], moves, by); }, sent = (label: string, from: string, to: string, no: string) => on(label, from, to, no, true, SENT);
    await on("차수열림", "p.state IN ('차수열림',", "p.state IN (", "28", false); await on("전송전확인에서 뺌", "'차수열림','전송전확인','검토대기'", "'차수열림','검토대기'", "03"); await on("검토대기에서 뺌", "'전송전확인','검토대기'", "'전송전확인'", "01"); await on("전달실패에서 뺌", "p.state IN ('전달실패','취소됨')", "p.state IN ('취소됨')", "14b");
    await on("차수의 상태", "(p.state IN ('차수열림','전송전확인','검토대기') OR", "(true OR", "47"); await on("사건을 적은 뒤인지", LAST + COUNT, "", "48");
    for (const no of ["52", "53a", "53b", "54a", "54b", "55a", "55b"]) await on("지금 판까지 빠진 사건이 없음", COUNT, "", no); for (const no of ["53b", "54b"]) await on("지금 판의 사건 하나만 봄", LAST + COUNT, ` AND ${NOW}`, no);
    await on("지금 상태와 같은 사건이 하나라도 있음", LAST + COUNT, ` AND ${ANY}`, "52"); await on("당겨 적은 사건은 세지 않음", " AND e.aggregate_version<=p.version)", ")", "56"); await on("마지막 사건을 판 번호로 고름", "ORDER BY e.aggregate_version DESC", "ORDER BY e.occurred_at DESC", "57");
    { // 마지막 사건과 지금 상태. 빠진 것이 없으면 commit 때 늘 같아지므로, 다음 전이의 사건을 상태보다 먼저 적은 때만 갈린다. 먼저 적힌 것이 있으면 거짓이 되는 쪽을 고른다
      const v = await failed(), write = async () => { const n = BigInt(await one(db, "SELECT version FROM purchase_orders WHERE id=$1", [v.x])) + 1n; await t.event(db, v.x, "PO-36", String(n)); await end(v); await t.release(db, v.x, v.rest.item); await t.turn(db, v.x, "PO-36"); return left(v); }, early = () => t.before(write);
      await deny("당겨 적은 사건이 있으면 지금은 뺄 수 없음", { by: "so_send_result_guard", message: "보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음" }, write);
      await valued("마지막 사건이 지금 상태", [LAST, ""], false, early); await valued("마지막 사건 대신 같은 상태의 사건이 하나라도 있으면 됨", [LAST, ` AND ${ANY}`], false, early); }
    same("보낸 뒤에 보내기 전의 세 상태로 돌아오는 전이가 없음", [], [...t.rules.values()].filter(r => r.domain === "batch" && BEFORE.includes(r.to_state!) && !BEFORE.includes(r.from_state!)).map(r => r.transition_id));
    await on("나갔을 수 있는 차수", "AND NOT public.so_batch_maybe_sent(NEW.seller_id,NEW.batch_id,NEW.order_item_id,'infinity')", "", "16");
    await on("받은 파일", FILE, "AND NOT EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE false AND", "37"); await on("대체된 판도 셈", FILE, `${FILE} h.superseded_at IS NULL AND`, "37"); await on("든 주문을 모르는 판", `\n    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)`, "", "45"); await on("이 주문이 든 판만", KNOWN, "true", "44");
    // 받았는지 모르는 실패가 있었는지는 so_batch_maybe_sent가 본다
    await sent("까닭 모르는 실패가 있었음", FAILED, `AND false ${FAILED}`, "30"); await sent("마지막 실패만 봄", LASTONLY[1], LASTONLY[2], "30"); for (const [n, r] of SURE.entries()) await sent(`확실한 실패(${r})`, { manual_handoff: "'manual_handoff',", post_failed: "'post_failed',", link_inactive: ",'link_inactive'" }[r], "", `14${"abc"[n]}`);
    await sent("실패를 적은 전이", "k.transition_id='TRN-PO-07' AND ", "", "46"); await sent("실패에서 실패로 가는 답", " AND k.from_state<>'전달실패'", "", "44");
    for (const order of ["OSE", "OES", "EOS"]) { const v = await installed([MARK, FILE, `${FILE} h.superseded_at IS NULL AND`], () => answered(order)), got = [await left(v)]; await t.download(v); await t.mark(v); got.push(await saved(() => go(v))); same(`대체된 판을 세지 않는 판의 차례 ${order}: 줄보다 먼저 대체했을 때만 근거가 참으로 바뀌고, 옮기는 것은 근거와 상관없음`, [order === "OSE", true], got); marks++; }
    { const v = await make({ upto: "검토대기", frozen: false }); await valued("취소된 차수에서 뺌", ["'전달실패','취소됨'", "'전달실패'"], true, async () => { await t.move(db, v.x, "PO-35"); await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1", [v.x]); for (const i of [v.i, v.rest]) await db.query("SELECT so_release_ended_assignment($1,$2)", [v.x, i.item]); return left(v); }); }
    ok("LU05 줄을 끝낼 때 적는 근거의 조건마다 하나씩 뺀 변이");
  }
  { // 앱이 근거 칸에 값을 적는 길. 적은 값은 쓰이지 않는다
    const row = (i: Placed, x: string, s: string, more: object) => insert(db, "po_lines", { seller_id: a.seller, batch_id: x, fulfillment_id: i.run, order_item_id: i.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: "[]", quantity: 1, supplier_id: s, ...more });
    const g = await t.shop(), x = await t.open(db, g.s, t.past()), i = await t.order(db, g.s, null, g.option), rest = await t.order(db, g.s, x, (await t.option(db, g.s)).option); await step(); void rest; const at = await one(db, "SELECT clock_timestamp()");
    await valued("처음부터 끝난 줄을 참으로 넣음", ["NEW.left_unsent:=NULL; RETURN NEW;", "RETURN NEW;"], null, async () => one(db, "SELECT left_unsent FROM po_lines WHERE id=$1", [await row(i, x, g.s, { ended_at: at, left_unsent: true })]));
    await row(i, x, g.s, { ended_at: at, left_unsent: true }); await step(); await t.move(db, x, "PO-01"); await t.move(db, x, "PO-02"); await t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()"); await step(); await h.delivered(db, await t.sheetOf(g.s, x)); await step(); await allow("25 차수가 움직이기 전에 끝난 줄로 넣은 주문은 전부터 옮김", () => h.switched(db, a, i.run, g.to, {}));
    { const v = await make({ frozen: false }), k = await t.order(db, v.g.s, null, v.g.option), line = await row(k, v.x, v.g.s, { ended_at: await one(db, "SELECT clock_timestamp()"), left_unsent: true }) as string; await step(); await db.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [v.x]); await step(); await t.sendRest(v); same("25 확정 전 차수에 끝난 줄로 넣음: 모름", null, await left({ ...v, line })); await deny("25 확정 전 차수에 끝난 줄로 넣은 주문", gone, () => go({ ...v, i: k })); }
    { const v = await make({ frozen: false }); await valued("살아 있는 줄에 참을 적음", [KEEP, ""], null, touch(v, "left_unsent=true")); await valued("살아 있는 줄에는 적지 않음", [" OR NEW.ended_at IS NULL THEN", " THEN"], null, touch(v)); same("끝내며 거짓을 적어도 참", true, (await t.attempt(db, touch(v, "ended_at=clock_timestamp(),left_unsent=false"))).value); }
    { const v = await make({ frozen: false }), k = await t.order(db, v.g.s, null, v.g.option), line = await row(k, v.x, v.g.s, { ended_at: await one(db, "SELECT clock_timestamp()") }) as string; await step(); await valued("끝난 줄에 참을 적음", [KEEP, ""], null, touch({ ...v, line }, "left_unsent=true")); await end(v); await step(); await valued("끝난 줄에 거짓을 적음", [KEEP, ""], true, touch(v, "left_unsent=false")); }
    { const v = await late(await make()); await deny("23 확정한 차수의 끝난 줄에 참을 적음", { message: "전송 확정 차수의 포함 목록 수정 금지" }, touch(v, "left_unsent=true")); await fail(v, "post_failed"); await step(); await valued("끝난 줄은 다시 정하지 않음", ["IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL THEN", "IF NEW.ended_at IS NULL THEN"], false, touch(v)); }
    { const v = await make(); await deny("확정한 차수의 살아 있는 줄에 적음", { message: "전송 확정 차수의 포함 목록 수정 금지" }, () => touch(v, "left_unsent=true")()); await allow("확정한 차수에서도 줄은 끝냄", () => end(v));
      await db.query("SAVEPOINT early; RESET ROLE"); await db.query("ALTER TRIGGER po_line_left_unsent ON po_lines RENAME TO a_line_left_unsent"); await t.as("app"); await needed("확정한 차수의 포함 목록보다 먼저 적음", [], () => end(v), { message: "전송 확정 차수의 포함 목록 수정 금지" }); await db.query("ROLLBACK TO SAVEPOINT early"); }
    ok("LU06 앱이 적은 값은 넣을 때도 고칠 때도 쓰이지 않음");
  }
  { // 함께 열리는 다섯. 저마다 보내기 전에 뺀 주문은 되고, 보내는 중에 뺀 옛 주문은 그대로 막힌다
    const before = async () => sent(await ended(await make())), during = async () => { const v = await late(await make()); await t.arrive(v); return v; };
    { const v = await before(), was = async () => { const r = await t.change(db, t.unlinkPlan(v.g)); same("연결 해제로 매칭필요", ["move", "매칭필요", null], [r.fates[v.i.item], ...Object.values((await db.query("SELECT state,supplier_id FROM fulfillment_runs WHERE id=$1", [v.i.run])).rows[0])]); }; await allow("연결 해제: 보내기 전에 뺀 주문", was); await needed("연결 해제", [WITHOUT], () => t.change(db, t.unlinkPlan(v.g), { blind: true }), gone);
      const w = await during(); same("연결 해제: 나갔을 수 있는 주문은 둠", "sent", (await t.attempt(db, async () => (await t.change(db, t.unlinkPlan(w.g))).fates[w.i.item])).value); await deny("연결 해제: 나갔을 수 있는 주문을 풂", gone, () => t.change(db, t.unlinkPlan(w.g), { blind: true })); }
    /** 이행 i를 같은 공급처의 다른 차수에 싣고, 나머지와 함께 보낸다. early면 보내기 전에 뺀다. */
    const through = async (g: Scene["g"], i: Placed, early: boolean) => { const x = await t.open(db, g.s, t.past()); await t.assign(db, g.s, x, i); const rest = await t.order(db, g.s, x, (await t.option(db, g.s)).option), v: Scene = { g, x, i, rest, line: await t.lineOf(i) }; await step(); await t.move(db, x, "PO-01"); await t.move(db, x, "PO-02"); await step(); if (early) await ended(v); await t.before(() => t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()")); await step(); if (!early) { await t.before(() => end(v)); await step(); } await t.arrive(v); same("다른 차수에서 뺀 때", early, await left(v)); return v; };
    const run = { by: "so_run_supplier_guard", message: GONE.message };
    for (const early of [true, false]) { const g = await t.shop(), i = (await t.past0(g)).items[0]!; await step(); await t.move(db, i.run, "ORD-16"); await t.release(db, (await t.batchOf(i.item))!, i.item); await step(); const v = await through(g, i, early), swap = () => t.move(db, i.run, "ORD-18", `,supplier_id='${g.to}'`); if (early) { await allow("대체 공급처: 보내기 전에 뺀 주문", swap); await needed("대체 공급처", [WITHOUT], swap, run); } else await deny("대체 공급처: 나갔을 수 있는 주문", run, swap); void v; }
    for (const early of [true, false]) { const g = await t.shop(), i = await t.order(db, g.s, null, g.option); await step(); await t.move(db, i.run, "ORD-35", "", owner); await step(); await through(g, i, early); const pick = () => t.move(db, i.run, "ORD-03", `,supplier_id='${g.to}'`); if (early) { await allow("공급처 처음 정하기: 보내기 전에 뺀 주문", pick); await needed("공급처 처음 정하기", [WITHOUT], pick, run); } else await deny("공급처 처음 정하기: 나갔을 수 있는 주문", run, pick); }
    { const back = (v: Scene) => async () => { await t.move(db, await t.claim(db, v.i.item, "return"), "RET-27"); }, v = await before(), kept = { by: "so_unsent_return_guard", message: "공급처가 보냈을 수 있는" }; await allow("TRN-RET-27: 보내기 전에 뺀 주문", back(v)); await needed("TRN-RET-27", [WITHOUT], back(v), kept); await deny("TRN-RET-27: 나갔을 수 있는 주문", kept, back(await during())); }
    { /** 배수를 모르는 주문을 같은 공급처의 열린 차수에 싣고 그 차수의 배수 미상 제외를 부른다. */
      const unknown = async (v: Scene) => { await plant("UPDATE order_items SET mapping_rule_id=NULL WHERE id=$1", [v.i.item]); await step(); const y = await t.next0(v); await step(); return async () => { const r = (await db.query("SELECT p.excluded_order_item_ids out FROM purchase_orders b CROSS JOIN LATERAL so_exclude_unknown_order_quantities(b.id,b.mutation_revision,'T277-295',gen_random_uuid()) p WHERE b.id=$1", [y])).rows[0]; return [r.out, await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [v.i.run])]; }; };
      const v = await before(), one1 = await unknown(v); same("배수 미상 제외: 보내기 전에 뺀 주문은 빠짐", [[v.i.item], "매칭필요"], (await t.attempt(db, one1)).value); await t.mutant(...WITHOUT, async () => same("배수 미상 제외: 새 근거가 없으면 그대로 남음", [[], "발주대기"], (await t.attempt(db, one1)).value)); marks++; const w = await during(), two = await unknown(w); same("배수 미상 제외: 나갔을 수 있는 주문은 그대로 남음", [[], "발주대기"], (await t.attempt(db, two)).value); }
    ok("LU07 연결 해제, 대체 공급처, 공급처 처음 정하기, TRN-RET-27, 배수 미상 제외");
  }
  { // 새로 거부하는 것: 판매처 줄의 연결을 바꾸며 이제 옮길 수 있는 주문을 두고 감(DB.md §34.3)
    for (const early of [true, false]) { const x = await t.goods(), y = await t.goods(), l = await t.line(db, x), i = await t.sale(db, l), j = await t.sale(db, l), b = await t.batch(db, x.s, [i, j], "검토대기"); await step(); const v = { x: b, i, rest: j, g: { ...x, to: y.s }, line: await t.lineOf(i) } as Scene; if (early) await ended(v); await t.move(db, b, "PO-04", ",frozen_at=clock_timestamp()"); await step(); if (!early) { await t.before(() => end(v)); await step(); } await h.delivered(db, await t.sheetOf(x.s, b)); await step();
      for (const to of [y, null]) { const word = to ? "변경" : "해제", skip = () => t.relink(db, l, to, { skip: [i.item] }), take = async () => { const r = await t.relink(db, l, to); same(`${word}: 그 주문만 옮김`, [early ? 1 : 0, early ? to?.s ?? null : x.s], [r.moved, (await t.facts(i)).s]); };
        if (early) { await deny(`${word}: 옮길 수 있는 주문을 두고 감`, { message: "연결을 바꾸거나 해제한 줄에 옛 연결을 따르는 보내지 않은 주문이 남음" }, skip); await killedBy(`${word}: 새 근거가 없으면 두고 가도 됨`, [WITHOUT], skip); await allow(`${word}: 함께 옮김`, take); } else { await allow(`${word}: 나갔을 수 있는 주문은 두고 감`, skip); await allow(`${word}: 나갔을 수 있는 주문은 옮기지 않음`, take); } } }
    ok("LU08 연결을 바꾸거나 해제할 때 보내기 전에 뺀 주문을 두고 가면 거부, 함께 옮기면 저장");
  }
  { // 한 저장에서 파일 대체·취소·줄 끝내기를 적는 여섯 차례. 결과가 모두 같다(T277-401)
    const WHY: Edit = [LEFT, "(public.so_handoff_removed_by_cancel(", "(false AND public.so_handoff_removed_by_cancel("];
    /** 취소와 한 저장에서 대체한 파일을 취소를 적은 때로 보던 앞의 규칙 */
    const ASIS: Edit = [LEFT, "greatest(o.recorded_at,(SELECT max(h.superseded_at)", "coalesce(o.recorded_at,(SELECT max(h.superseded_at)"];
    for (const [order, late] of ORDERS) { const v = await answered(order); same(`36-${order} 근거는 거짓`, false, await left(v)); await allow(`36-${order} 나머지를 아직 전하지 않음`, () => go(v)); await t.download(v); { const w = { ...v, i: v.rest, line: await t.lineOf(v.rest) }; await deny(`${order} 그 답이 있어도 새 파일에 든 주문`, gone, async () => { await end(w); await go(w); }); } await t.mark(v); same(`35-${order} 근거는 거짓`, false, await left(v));
      await allow(`35-${order} 나머지를 새 파일로 전함`, () => go(v)); await needed(`35-${order} 취소로 뺀 예외`, [WHY], () => go(v), gone); await t.mutant(...WITHOUT, () => allow(`35-${order} 줄에 적은 근거가 없어도 저장`, () => go(v)));
      if (late) await needed(`35-${order} 취소를 적은 때의 파일로 봄`, [ASIS], () => go(v), gone); else await t.mutant(...ASIS, () => allow(`35-${order} 파일 대체를 먼저 적은 차례는 전부터 저장`, () => go(v)));
      if (order === "SOE" || order === "OES") { await allow(`40·41 ${order} 같은 공급처의 다음 발주에 실음`, () => t.next0(v)); await allow(`42 ${order} 보류`, () => t.move(db, v.i.run, "ORD-05")); } }
    ok("LU09 여섯 차례가 모두 저장되고 모두 취소로 뺀 예외에서 나옴, 취소를 적은 때의 파일로 보면 OSE·OES·EOS만 막힘");
  }
  { // 받았는지 모르는 실패가 있던 차수의 주문은 뒤에 확실히 실패해도 옮기지 않는다(T277-401)
    { const v = await failed(null as unknown as string); await t.before(() => end(v)); await step(); await start(v, "PO-08"); await step(); await fail(v, "post_failed"); await step(); same("11 근거는 거짓", false, await left(v)); await deny("11 모르는 실패 뒤 뺀 옛 줄, 확실한 실패", gone, () => go(v)); await killedBy("11 마지막 실패만 봄", [LASTONLY], () => go(v)); await start(v, "PO-08"); await step(); await deny("11 다시 보내는 중", gone, () => go(v)); }
    { const v = await ended(await unsure()); same("29 근거는 거짓", false, await left(v)); await deny("29 모르는 실패, 확실한 실패 뒤에 뺌", gone, () => go(v)); await killedBy("29 마지막 실패만 봄", [LASTONLY], () => go(v)); await start(v, "PO-08"); await step(); await deny("29 다시 보내는 중", gone, () => go(v)); }
    { const v = await ended(await replaced()); same("38 근거는 거짓", false, await left(v)); await allow("38 파일이 대체된 뒤 뺌, 나머지를 아직 보내지 않음", () => go(v)); const y = await t.next0(v); await step(); await allow("38 같은 공급처의 다음 발주에 싣고 보류", () => t.move(db, v.i.run, "ORD-05")); await t.download(v); await t.mark(v); await t.release(db, y, v.i.item); await step(); await deny("39 나머지를 새 파일로 전한 뒤 다음 발주에서도 빼고 옮김", gone, () => go(v)); }
    ok("LU10 모르는 실패가 있던 차수의 주문은 다시 보내기 전에도 막히고, 파일이 대체된 주문은 지금 그대로");
  }
  { // 같은 공급처의 다음 발주, 보류, 취소는 근거와 상관없이 그대로다
    for (const no of ["01", "09", "26"]) { const v = await scene(no)[4](); await allow(`${no} 같은 공급처의 다음 발주`, () => t.next0(v)); await allow(`${no} 보류`, () => t.move(db, v.i.run, "ORD-05")); await allow(`${no} 취소`, async () => { const key = await t.claim(db, v.i.item); await t.move(db, v.i.run, "ORD-05"); await t.move(db, key, "CAN-02"); }); }
    { const v = await scene("01")[4](), y = await t.next0(v); await step(); const rest = await t.order(db, v.g.s, y, (await t.option(db, v.g.s)).option); await step(); void rest; await allow("옮기기: 다음 발주에서 빼고 옮김", async () => { await t.release(db, y, v.i.item); await go(v); }); await t.move(db, y, "PO-01"); await t.move(db, y, "PO-02"); await t.move(db, y, "PO-04", ",frozen_at=clock_timestamp()"); await step(); await deny("다음 발주로 나가는 중이면 옮기지 못함", {}, () => go(v)); await h.delivered(db, await t.sheetOf(v.g.s, y)); await step(); await deny("다음 발주로 나갔으면 옮기지 못함", {}, () => go(v)); }
    ok("LU11 같은 공급처의 다음 발주·보류·취소는 그대로이고, 다음 발주로 나간 주문은 옮기지 못함");
  }
  { // 줄을 끝내기 전에 만든 발주 파일에는 뺀 주문도 들어 있다. 근거는 줄을 끝낼 때 한 번만 정하므로, 그 뒤에 그 파일을 받지 못하게 막는 것은 파일의 주문과 남은 줄의 비교(so_handoff_file_valid)뿐이다
    const stale = { by: "so_handoff_file_valid", message: "발주 파일의 상품주문이 남은 발주 줄과 다름" }, COMPARE: Edit = ["so_handoff_file_valid", " OR items IS DISTINCT FROM public.so_handoff_open_items(s,NEW.batch_id)", ""];
    const old = async (v: Scene) => { const f = await h.asset(db, await t.sheet(v), [v.i.item, v.rest.item]); await step(); return f; }, take = async (v: Scene, f: string) => h.addFile(db, await t.sheet(v), [], { asset_id: f });
    const held = async (v: Scene) => [await one(db, "SELECT count(*)::int FROM batch_handoff_files f JOIN asset_order_items m ON m.asset_id=f.asset_id WHERE f.batch_id=$1 AND m.order_item_id=$2", [v.x, v.i.item]), await left(v)];
    for (const snap of [false, true]) {
      const w = snap ? "고정본 있음" : "고정본 없음", ready = async () => { const v = await failed("manual_handoff", { snap }); return [v, await old(v)] as const; };
      { const [v, f] = await ready(); await ended(v); await deny(`49 ${w}: 줄을 끝낸 뒤 옛 파일을 받음`, stale, () => take(v, f)); same(`49 ${w}: 파일에 없고 보내기 전에 빠짐`, [0, true], await held(v));
        await installed(COMPARE, async () => { await take(v, f); await step(); same(`변이 옛 파일과 남은 줄의 비교(49 ${w}): 받은 파일에 들었는데 근거는 참`, [1, true], await held(v)); await allow(`49 ${w}: 비교가 없으면 옮겨짐`, () => go(v)); await sent(v, "PO-08"); await allow(`49 ${w}: 비교가 없으면 전달된 뒤에도 옮겨짐`, () => go(v)); }); marks++; }
      { const [v, f] = await ready(); await take(v, f); await pull(); await end(v); await step(); same(`50 ${w}: 한 저장에서 파일을 받고 검사를 당긴 뒤 줄을 끝냄`, [1, false], await held(v)); await deny(`50 ${w}: 그 파일로 전달함`, { by: "so_handoff_event_guard", message: "전달함은 지금 받은 발주 파일로만 가능" }, async () => h.mark(db, await t.sheet(v))); await deny(`50 ${w}: 전하기 전에 옮김`, gone, () => go(v)); await sent(v, "PO-08"); await deny(`50 ${w}: 다시 보내 전달된 뒤 옮김`, gone, () => go(v)); }
      { const [v, f] = await ready(), run = async () => { await end(v); await take(v, f); }; await deny(`51 ${w}: 한 저장에서 줄을 끝내고 옛 파일을 받음`, stale, run); await killedBy(`옛 파일과 남은 줄의 비교(51 ${w})`, [COMPARE], async () => { await run(); await pull(); await go(v); }); await deny(`51 ${w}: 차례를 바꿔 파일을 먼저 넣음`, stale, async () => { await take(v, f); await end(v); }); }
    }
    ok("LU12 줄을 끝내기 전에 만든 발주 파일은 끝낸 뒤에 받을 수 없음(파일의 주문과 남은 줄의 비교)");
  }
  await db.query("ROLLBACK"); process.stdout.write(`T277-295 보내기 전에 빠진 줄 ${t.total()}건 통과, 변이 ${t.kills() + marks}가지\n`);
} finally { await t.e.close(); }
