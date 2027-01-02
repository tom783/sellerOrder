import assert from "node:assert/strict";
import type pg from "pg";
import { one, pid } from "./dispatch-calendar-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import { GONE, unsentGround, type Scene } from "./line-left-unsent-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";

// T277-295 줄 끝내기가 보내기 시작·결과·파일 받기·공급처 바꾸기와 겹칠 때 적히는 근거(DB.md §27.6.1). 앞 세션이 commit하기 전에 뒤 세션이 실제로 기다리는지 본다. 격리 PG17 전용.
const t = await unsentGround("leftrace"), { db, app, rival, ok, same, allow, deny, step, make, end, start, go, left, failed, arrive } = t;
type Act = (c: pg.Client) => Promise<unknown>; const pause = { by: "so_send_result_guard", message: "보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음" };
/** 두 세션을 차례로 겹친다. 뒤의 오류는 23514여야 하고, 교착(40P01)은 어디서도 나오지 않는다. */
async function pair(label: string, first: Act, second: Act, refused?: h.Rule) { await db.query("COMMIT"); const r = await t.race(first, second); if (refused) h.rejected(r.error, label, refused); else assert.equal(r.error, undefined, `${label}: ${r.error?.message}`); await t.begin(); return r; }
/** 서버처럼 공급처, 상품주문, 차수 차례로 먼저 잠근다. 한쪽만 잠그거나 파일 받기와 겹치며 잠그지 않으면 전부터 40P01이다. 처음부터 다시 하면 된다. */
const locked = (v: Scene, act: Act): Act => async c => { await t.roots(v, c); await act(c); };
const change = (v: Scene): Act => c => t.change(c, t.supplierPlan(v.g)), off = (v: Scene) => locked(v, c => end(v, c)), on = (v: Scene, name = "PO-04") => locked(v, c => start(v, name, c)), leave = (v: Scene) => locked(v, c => go(v, v.g.to, c));
/** 옮기기가 잠근 뒤 다시 읽은 대상이 다르면 처음부터 다시 한다(DB.md §27.6). */
const again = { code: "RETRY" };

try {
  await t.begin();
  { // 줄 끝내기와 보내기 시작
    const v = await make(); await pair("줄 끝내기, 보내기 시작", off(v), on(v)); await arrive(v); same("보내기 전에 빠짐", true, await left(v)); await allow("줄 끝내기가 먼저면 나머지가 나간 뒤에도 옮김", () => go(v));
    const w = await make(); await pair("보내기 시작, 줄 끝내기", on(w), off(w), pause); await arrive(w); same("줄은 그대로 살아 있음", [null, null], Object.values((await db.query("SELECT ended_at,left_unsent FROM po_lines WHERE id=$1", [w.line])).rows[0])); await deny("나간 주문은 옮기지 못함", {}, () => go(w));
    const x = await failed(); await pair("줄 끝내기, 다시 보내기", off(x), on(x, "PO-08")); await arrive(x); same("확실한 실패 뒤에 빠짐", true, await left(x)); await allow("다시 보낸 뒤에도 옮김", () => go(x)); const y = await failed(); await pair("다시 보내기, 줄 끝내기", on(y, "PO-08"), off(y), pause);
    ok("LC01 줄 끝내기와 보내기 시작(처음, 다시)의 두 순서");
  }
  { // 줄 끝내기와 보내기의 결과
    const sending = async () => { const v = await make(); await start(v); await step(); return v; }, result = (v: Scene, reason: string | null) => locked(v, c => t.move(c, v.x, "PO-07", "", { reason_code: reason }));
    const v = await sending(); await pair("확실한 실패, 줄 끝내기", result(v, "post_failed"), off(v)); same("실패를 본 뒤 빠짐", true, await left(v)); await t.sendRest(v, "PO-08"); await allow("확실한 실패를 기다려 뺀 주문은 옮김", () => go(v)); const w = await sending(); await pair("까닭 모르는 실패, 줄 끝내기", result(w, null), off(w), pause);
    ok("LC02 보내기의 결과를 적는 동안 줄 끝내기는 기다렸다가 그 결과로 정함");
  }
  { // 줄 끝내기와 발주 파일 받기
    const take = (v: Scene): Act => async c => h.download(c, await t.sheet(v, c)), members = (v: Scene) => one(db, "SELECT count(*)::int FROM batch_handoff_files f JOIN asset_order_items m ON m.asset_id=f.asset_id WHERE f.batch_id=$1 AND m.order_item_id=$2", [v.x, v.i.item]) as Promise<number>;
    const v = await failed("manual_handoff"); await pair("줄 끝내기, 파일 받기", off(v), take(v)); same("파일에 없고 보내기 전에 빠짐", [0, true], [await members(v), await left(v)]); await t.mark(v); await allow("파일에 없는 주문은 전한 뒤에도 옮김", () => go(v));
    const w = await failed("manual_handoff"); await pair("파일 받기, 줄 끝내기", take(w), off(w)); same("파일에 들어 근거가 거짓", [1, false], [await members(w), await left(w)]); await deny("파일에 든 주문은 옮기지 못함", GONE, () => go(w));
    ok("LC03 줄 끝내기와 발주 파일 받기의 두 순서");
  }
  { // 줄 끝내기와 공급처 바꾸기
    const v = await make(); await pair("줄 끝내기, 공급처 바꾸기", off(v), change(v), again); same("다시 하면 옮김", "move", (await t.change(db, t.supplierPlan(v.g))).fates[v.i.item]); await step(); same("옮겨진 공급처", v.g.to, await t.supplierOf(v.i));
    const w = await make(); await pair("공급처 바꾸기, 줄 끝내기", change(w), off(w), { message: "끝난 줄의 배정 없음" }); same("이미 끝난 줄이라 그대로", [w.g.to, true], [await t.supplierOf(w.i), await left(w)]);
    const x = await make(); await pair("줄 끝내기, 옮긴 기록만 남기기", off(x), leave(x)); same("기다린 뒤 옮김", [x.g.to, true], [await t.supplierOf(x.i), await left(x)]);
    ok("LC04 줄 끝내기와 공급처 바꾸기의 두 순서");
  }
  { // 보내기 시작과 공급처 바꾸기. 줄이 살아 있으면 하나만 이기고, 먼저 뺀 주문이면 둘 다 된다
    const v = await make(); await pair("보내기 시작, 공급처 바꾸기", on(v), change(v), again); await deny("다시 해도 보내는 중이라 받지 않음", { code: "BUSY" }, () => t.change(db, t.supplierPlan(v.g))); await arrive(v); same("A로 나감", v.g.s, await t.supplierOf(v.i));
    const w = await make(); await pair("공급처 바꾸기, 보내기 시작", change(w), on(w)); await arrive(w); same("B로 옮겨지고 나머지만 나감", [w.g.to, "발주대기", "발주전송됨"], [await t.supplierOf(w.i), ...(await db.query("SELECT state FROM fulfillment_runs WHERE id=ANY($1) ORDER BY array_position($1,id)", [[w.i.run, w.rest.run]])).rows.map(r => r.state as string)]);
    const x = await t.ended(await make()); await pair("먼저 뺀 주문: 보내기 시작, 옮기기", on(x), leave(x)); same("보내는 중에도 옮김", x.g.to, await t.supplierOf(x.i)); const y = await t.ended(await make()); await pair("먼저 뺀 주문: 옮기기, 보내기 시작", leave(y), on(y)); await arrive(y); same("옮긴 뒤 나머지만 나감", y.g.to, await t.supplierOf(y.i));
    ok("LC05 보내기 시작과 공급처 바꾸기의 두 순서");
  }
  { // 차례를 정하지 않고 동시에. 뺀 것이 저장됐으면 반드시 보내기 전에 빠진 것이고, 나간 주문은 옮겨지지 않는다
    const count: Record<string, number> = {}, ROUNDS = 40;
    for (let n = 0; n < ROUNDS; n++) {
      const v = await make(); await db.query("COMMIT"); const run = async (c: pg.Client, act: Act) => { await t.begin(c); try { if (n % 2) await t.roots(v, c); await act(c); await c.query("COMMIT"); return "저장"; } catch (e) { await c.query("ROLLBACK"); return (e as h.Failure).code; } };
      const jobs = [() => run(app, c => end(v, c)), () => run(rival, c => start(v, "PO-04", c))], flip = n % 4 > 1, got = await Promise.all((flip ? [...jobs].reverse() : jobs).map(j => j())), [out, sent] = flip ? [got[1], got[0]] : got; await t.begin(); const key = `${out}/${sent}`; count[key] = (count[key] ?? 0) + 1;
      assert.equal(sent, "저장", `${n}번째 보내기 시작`); assert(out === "저장" || out === "23514", `${n}번째 줄 끝내기 ${out}`); await arrive(v); assert.equal(await left(v), out === "저장" ? true : null, `${n}번째 근거`); assert.equal((await t.attempt(db, () => go(v))).error === undefined, out === "저장", `${n}번째 옮김`);
    }
    assert(Object.keys(count).every(k => !k.includes("40P01"))); ok(`LC06 동시에 ${ROUNDS}번(줄 끝내기/보내기 시작) ${JSON.stringify(count)}, 교착 없음`);
  }
  { // 근거를 정하기 전에 차수를 잠근다. po_line_freeze와 so_line_left_unsent의 잠금 가운데 하나만 있어도 기다리고, 둘 다 빼면 파일을 받기 전의 모습으로 틀린 근거가 적힌다
    const take = (v: Scene) => locked(v, async c => h.download(c, await t.sheet(v, c))), unlocked = async (names: string[], run: () => Promise<void>) => { await db.query("COMMIT"); const was: string[] = []; for (const n of names) { const def = await one(db, "SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [n]) as string; assert.equal(def.split(" FOR SHARE").length, 2, n); was.push(def); await db.query(def.replace(" FOR SHARE", "")); } try { await run(); } finally { await db.query("ROLLBACK"); for (const d of was) await db.query(d); await t.begin(); } };
    for (const [names, wrong] of [[["so_freeze_guard"], false], [["so_line_left_unsent"], false], [["so_freeze_guard", "so_line_left_unsent"], true]] as [string[], boolean][]) { await t.begin(); const v = await failed("manual_handoff"); await unlocked(names, async () => { const r = await t.race(take(v), c => end(v, c)); assert.equal(r.error, undefined, r.error?.message); }); same(`${names.join("·")}의 잠금을 뺌: 적힌 근거`, wrong, await left(v)); if (wrong) await allow("둘 다 빼면 파일에 든 주문이 옮겨짐", () => go(v)); else await deny("하나가 남으면 막힘", GONE, () => go(v)); await db.query("COMMIT"); }
    await t.begin(); ok("LC07 차수의 잠금을 뺀 변이");
  }
  { // 줄 끝내기와, 그 전에 만들어 둔 두 주문의 파일 받기. 뒤는 차수 행에서 기다린다. READ COMMITTED에서는 남은 줄과 견줘 거부하고 REPEATABLE READ에서는 40001이다(처음부터 다시 하면 된다)
    const stale = { by: "so_handoff_file_valid", message: "발주 파일의 상품주문이 남은 발주 줄과 다름" }, take = (v: Scene, f: string): Act => async c => h.addFile(c, await t.sheet(v, c), [], { asset_id: f });
    const held = async (v: Scene) => [await one(db, "SELECT count(*)::int FROM batch_handoff_files f JOIN asset_order_items m ON m.asset_id=f.asset_id WHERE f.batch_id=$1 AND m.order_item_id=$2", [v.x, v.i.item]), await left(v)];
    const at = async (level: string, first: Act, second: Act) => { await db.query("COMMIT"); await t.begin(app, t.a, level); await t.begin(rival, t.a, level); const p1 = await pid(app), p2 = await pid(rival); try { await first(app); const later = outcome((async () => { await second(rival); await rival.query("COMMIT"); })()); await blocked(t.e.control, p2, p1); await app.query("COMMIT"); return (await later).error as h.Failure | undefined; } finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); await t.begin(); } };
    for (const level of ["READ COMMITTED", "REPEATABLE READ"]) for (const first of [false, true]) {
      const read = level === "READ COMMITTED", w = `${level}${first ? ", 먼저 잠금" : ""}`, on = (v: Scene, act: Act) => first ? locked(v, act) : act, ready = async () => { const v = await failed("manual_handoff"), f = await h.asset(db, await t.sheet(v), [v.i.item, v.rest.item]); await step(); return [v, f] as const; };
      { const [v, f] = await ready(), r = await at(level, on(v, c => end(v, c)), on(v, take(v, f))); if (read) h.rejected(r, `${w}: 줄 끝내기, 옛 파일 받기`, stale); else h.rejected(r, `${w}: 줄 끝내기, 옛 파일 받기`, { code: "40001" }); same(`${w}: 파일이 남지 않고 보내기 전에 빠짐`, [0, true], await held(v)); await deny(`${w}: 다시 해도 받지 못함`, stale, () => take(v, f)(db)); }
      { const [v, f] = await ready(), r = await at(level, on(v, take(v, f)), on(v, c => end(v, c))); if (read) assert.equal(r, undefined, r?.message); else { h.rejected(r, `${w}: 옛 파일 받기, 줄 끝내기`, { code: "40001" }); same(`${w}: 줄은 그대로`, [1, null], await held(v)); await end(v); await step(); } same(`${w}: 파일에 들어 근거가 거짓`, [1, false], await held(v)); await deny(`${w}: 파일에 든 주문은 옮기지 못함`, GONE, () => go(v)); }
    }
    ok("LC08 줄 끝내기와 그 전에 만든 발주 파일 받기의 두 순서, READ COMMITTED와 REPEATABLE READ");
  }
  { // 모르는 실패가 있던 차수(T277-401). 결과 적기나 다시 보내기와 옮기기가 겹쳐도 어느 순서든 전 공급처에 남는다. 확실한 실패만 있었으면 기다렸다가 옮긴다
    for (const [reason, maybe] of [[null, true], ["post_failed", false]] as [string | null, boolean][]) {
      const was = maybe ? "모르는 실패가 있던 차수" : "확실한 실패만 있던 차수", take = (v: Scene) => locked(v, async c => { await end(v, c); await go(v, v.g.to, c); }), fate = maybe ? "sent" : "move", to = (v: Scene) => maybe ? v.g.s : v.g.to, rule = maybe ? GONE : undefined;
      const resent = async () => { const v = await failed(reason as string); await start(v, "PO-08"); await step(); return v; }, sure = (v: Scene) => locked(v, c => t.move(c, v.x, "PO-07", "", { reason_code: "post_failed" })), out = async () => { const v = await resent(); await sure(v)(db); await step(); await end(v); await step(); return v; };
      const v = await resent(); await pair(`${was}: 확실한 실패 적기, 빼고 옮기기`, sure(v), take(v), rule); same(`${was}: 확실한 실패를 기다린 뒤`, to(v), await t.supplierOf(v.i));
      const w = await resent(); await pair(`${was}: 확실한 실패 적기, 상품의 공급처 바꾸기`, sure(w), change(w), again); same(`${was}: 다시 하면`, [fate, to(w)], [(await t.change(db, t.supplierPlan(w.g))).fates[w.i.item], await t.supplierOf(w.i)]); await step();
      const x = await out(); await pair(`${was}: 뺀 주문, 다시 보내기와 옮기기`, on(x, "PO-08"), leave(x), rule); same(`${was}: 뺀 주문, 다시 보내는 중에`, to(x), await t.supplierOf(x.i));
      const y = await out(); if (maybe) { const r = await outcome(pair(`${was}: 뺀 주문, 옮기기와 다시 보내기`, leave(y), on(y, "PO-08"))); h.rejected(r.error, `${was}: 먼저 온 옮기기`, GONE); for (const c of [app, rival]) await c.query("ROLLBACK"); await t.begin(); } else await pair(`${was}: 뺀 주문, 옮기기와 다시 보내기`, leave(y), on(y, "PO-08")); same(`${was}: 뺀 주문, 옮기기가 먼저`, to(y), await t.supplierOf(y.i)); }
    ok("LC09 모르는 실패가 있던 차수의 결과 적기·다시 보내기와 옮기기의 두 순서");
  }
  await db.query("ROLLBACK"); process.stdout.write(`T277-295 보내기 전에 빠진 줄의 두 세션 ${t.total()}건 통과\n`);
} finally { await t.e.close(); }
