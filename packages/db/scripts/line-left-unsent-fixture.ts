import assert from "node:assert/strict";
import type pg from "pg";
import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { lineGround } from "./mapping-line-fixture.ts";
import { tools, type Edit } from "./supplier-switch-fixture.ts";

// T277-295 보내기 전에 발주서에서 빠진 줄(po_lines.left_unsent, DB.md §27.6.1)의 시험 동작. 서버가 쓸 문장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
export const LEFT = "so_run_left_sent", MARK = "so_line_left_unsent", SENT = "so_batch_maybe_sent";
/** 나갔을 수 있는 차수의 주문을 옮길 때의 거부. 다른 검사가 대신 거부하면 시험이 통과하지 않는다. */
export const GONE = { by: "so_switch_leave_guard", message: "보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음" };
/** 새 근거를 뺀 판. 전부터 있던 근거만 볼 때 쓴다. */
export const WITHOUT: Edit = [LEFT, "l.left_unsent IS TRUE", "false"];
/** 마지막 실패만 보던 앞의 규칙(T277-401 전). */
export const LASTONLY: Edit = [SENT, "AND k.recorded_at<=p_at AND (k", "AND k.recorded_at<=p_at AND k.aggregate_version=(SELECT max(w.aggregate_version) FROM public.state_events w WHERE w.seller_id=p_seller AND w.batch_id=p_batch AND w.to_state='전달실패' AND w.from_state<>'전달실패' AND w.recorded_at<=p_at) AND (k"];
export const SURE = ["manual_handoff", "post_failed", "link_inactive"] as const;

export async function unsentGround(label: string, through?: string) {
  const t = await lineGround(label, through), { db, a, step } = t, { plant, killed, needed, tally } = tools(t); let day = 310;
  type Shop = Awaited<ReturnType<typeof t.shop>>;
  /** 공급처 A의 차수 x에 든 주문 i와 나머지 rest. i의 줄이 line이다. */
  type Scene = { g: Shop; x: string; i: Placed; rest: Placed; line: string };
  /** 차수의 전이 하나와 그 사건에 더 적을 것 */
  type Turn = [name: string, more?: Record<string, unknown>];
  type Make = { upto?: "차수열림" | "전송전확인" | "검토대기"; snap?: boolean; frozen?: boolean; channel?: string; third?: (k: Placed) => void };
  const lineOf = (i: Placed, c = db) => one(c, "SELECT id FROM po_lines WHERE fulfillment_id=$1 ORDER BY created_at DESC LIMIT 1", [i.run]) as Promise<string>;
  const past = () => t.kst(-(day++), "16:00");
  /** 검토대기에서 확정까지 한 차수를 만든다. snap이면 두 주문이 모두 든 양식 고정본으로 확정한다. */
  async function make(o: Make = {}): Promise<Scene> {
    const g = await t.shop(db, o.channel === "self" ? { from: "self" } : {}), x = await t.open(db, g.s, past(), o.channel ? { channel_snapshot: o.channel } : {}), i = await t.order(db, g.s, x, g.option), rest = await t.order(db, g.s, x, (await t.option(db, g.s)).option); o.third?.(await t.order(db, g.s, x, (await t.option(db, g.s)).option));
    const v = { g, x, i, rest, line: await lineOf(i) }, upto = o.upto ?? "검토대기"; await step(); if (upto === "차수열림") return v; await t.move(db, x, "PO-01"); await step(); if (upto === "전송전확인") return v; await t.move(db, x, "PO-02"); await step();
    if (o.frozen !== false) { await db.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [x]); await step(); }
    if (o.snap) { const s = id(); await plant("INSERT INTO batch_template_snapshots(id,seller_id,batch_id,supplier_id,batch_revision,batch_date) SELECT $2,seller_id,id,supplier_id,mutation_revision,CURRENT_DATE FROM purchase_orders WHERE id=$1", [x, s]); await plant("INSERT INTO batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,order_quantity_text,unit_quantity_text) SELECT seller_id,batch_id,$2,id,order_item_id,'1','1' FROM po_lines WHERE batch_id=$1", [x, s]); await plant("UPDATE purchase_orders SET template_snapshot_id=$2 WHERE id=$1", [x, s]); await step(); }
    return v;
  }
  /** 줄을 끝내고 배정을 푼다. */
  const end = async (v: Scene, c: pg.Client = db, at = "clock_timestamp()") => { const r = await c.query(`UPDATE po_lines SET ended_at=${at} WHERE id=$1 AND ended_at IS NULL RETURNING to_jsonb(po_lines)->'left_unsent' u`, [v.line]); await c.query("SELECT so_release_ended_assignment($1,$2)", [v.x, v.i.item]); return r.rows[0]?.u as boolean | null | undefined; };
  /** 서버가 지킬 잠금 차례: 공급처, 상품주문, 차수(DB.md §27.6). */
  const roots = (v: Scene, c: pg.Client = db) => c.query("SELECT so_lock_mutation_roots($1,$2)", [["suppliers", "suppliers", "order_items", "purchase_orders"], [v.g.s, v.g.to, v.i.item, v.x]]);
  const start = (v: Scene, name = "PO-04", c: pg.Client = db) => t.move(c, v.x, name, name === "PO-04" ? ",frozen_at=coalesce(frozen_at,clock_timestamp())" : "");
  const fail = (v: Scene, reason: string | null) => t.move(db, v.x, "PO-07", "", { reason_code: reason });
  const sheet = (v: Scene, c: pg.Client = db) => t.sheet(c, v.g.s, v.x), arrive = async (v: Scene) => { await h.delivered(db, await sheet(v)); await step(); };
  const download = async (v: Scene) => { await h.download(db, await sheet(v)); await step(); }, mark = async (v: Scene) => { await h.mark(db, await sheet(v)); await step(); };
  const sendRest = async (v: Scene, name = "PO-04") => { await start(v, name); await step(); await arrive(v); };
  /** 이행의 공급처만 B로 바꾸고 옮긴 기록(TRN-ORD-46·47)을 남긴다. */
  const go = (v: Scene, to: string | null = v.g.to, c: pg.Client = db) => h.switched(c, a, v.i.run, to, {});
  const left = (v: Scene) => one(db, "SELECT left_unsent FROM po_lines WHERE id=$1", [v.line]) as Promise<boolean | null>;
  const exclude = (v: Scene) => insert(db, "po_exclusions", { seller_id: a.seller, batch_id: v.x, order_item_id: v.i.item, line_id: v.line, reason: "재조회 실패", checked_at: new Date() });
  /** 같은 공급처의 다음 발주에 싣는다. */
  const next0 = async (v: Scene) => { const y = await t.open(db, v.g.s, past()); await t.assign(db, v.g.s, y, v.i); return y; };
  /** 보내기를 시작해 확실히 실패한 차수. */
  const failed = async (reason: string = "post_failed", o: Make = {}) => { const v = await make(o); await start(v); await step(); await fail(v, reason); await step(); return v; };
  /** 받았는지 모르는 실패 뒤에 다시 보내 확실히 실패한 차수. */
  const unsure = async () => { const v = await failed(null as unknown as string); await start(v, "PO-08"); await step(); await fail(v, "post_failed"); await step(); return v; };
  /** 보내는 중에 뺀 옛 자료. 지금은 DB가 거부한다(DB.md §31). */
  const late = async (v: Scene, at?: string) => { await start(v); await step(); await t.before(() => end(v, db, at)); await step(); return v; };
  /** 직접 전달에서 파일을 받은 뒤 i의 취소로 "아직 안 전했어요"(PO-33)를 답하고, 취소가 철회돼 발주대기로 돌아온다. order는 한 저장에서 쓰는 차례다: S 파일 대체, O TRN-ORD-05와 TRN-CAN-02, E 줄 끝내기. */
  async function answered(order: string, base = () => failed("manual_handoff")): Promise<Scene> {
    const v = await base(); await download(v); const was = await sheet(v), key = await h.detect(db, was, v.i.item); await step(); await h.lock(db, was); const file = await h.current(db, was), ev = id(), at = await h.now(db);
    const acts: Record<string, () => Promise<unknown>> = { S: () => db.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [file.id, ev]), O: async () => { await h.move(db, a.seller, "ORD-05", v.i.run, { at }); await h.move(db, a.seller, "CAN-02", key); }, E: async () => { await db.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [v.line, at]); await db.query("SELECT so_release_ended_assignment($1,$2)", [v.x, v.i.item]); } };
    for (const k of order) await acts[k]!(); await h.move(db, a.seller, "PO-33", v.x, { owner: a.user, eventId: ev }); await step(); await h.withdraw(db, was, key); await step(); return v;
  }
  /** 직접 전달에서 셋째 주문의 취소로 받은 파일이 대체된 차수. out이면 파일을 받기 전에 i를 제외해 그 파일에 i가 없다. i의 줄은 아직 끝나지 않았다. */
  async function replaced(out = false): Promise<Scene> {
    let k!: Placed; const v = await failed("manual_handoff", { third: p => { k = p; } }); if (out) { await exclude(v); await step(); } await download(v); const was = await sheet(v); await h.detect(db, was, k.item); await step(); await h.notYet(db, was); await step(); return v;
  }
  /** 받은 차수에 남은 옛 보류 주문. 다시 보내다 확실히 실패했다. */
  async function kept(): Promise<Scene> { const v = await make(); await t.move(db, v.i.run, "ORD-05"); await t.before(() => start(v)); await step(); await arrive(v); await start(v, "PO-12"); await step(); await t.before(() => start(v, "PO-14")); await step(); await fail(v, "post_failed"); await step(); return v; }
  /** 발주전송됨까지 간 주문 하나. */
  const past0 = (g: Shop) => t.past(db, g.s, g.option, 1, "전달됨");
  const ended = async (v: Scene) => { await end(v); await step(); return v; }, sent = async (v: Scene, name?: string) => { await sendRest(v, name); return v; };
  /** 한 저장에서 상태를 차례로 바꾸고, early번째 사건만 먼저 적은 뒤 act를 하고, 나머지 사건을 그 뒤에 적는다. 차수를 닫는 차례면 나머지 주문의 줄도 act와 함께 끝낸다. miss번째 사건은 끝내 적지 않는다. */
  async function mixed(v: Scene, early: number[], turns: Turn[], act: () => Promise<unknown> = () => end(v), miss: number[] = []) {
    const at: string[] = []; for (const [name] of turns) at.push(await t.turn(db, v.x, name, name === "PO-04" ? ",frozen_at=coalesce(frozen_at,clock_timestamp())" : "")); const write = (k: number) => t.event(db, v.x, turns[k]![0], at[k]!, turns[k]![1] ?? {});
    for (const k of early) await write(k); await act(); if (["PO-36", "PO-39"].includes(turns.at(-1)![0])) await t.release(db, v.x, v.rest.item); for (const k of turns.keys()) if (!early.includes(k) && !miss.includes(k)) await write(k);
  }
  /** 확실한 실패 뒤 한 저장에서 다시 보내 모르는 실패까지 상태만 바꾸고, 아직 하지 않은 다음 보내기와 확실한 실패의 사건을 당겨 적은 뒤 줄을 끝낸다. 빠진 사건 둘과 당겨 적은 사건 둘의 수가 같다. */
  async function ahead(v: Scene) {
    const sure = { reason_code: "post_failed" }, a1 = await t.turn(db, v.x, "PO-08"), a2 = await t.turn(db, v.x, "PO-07"), next = (n: number) => String(BigInt(a2) + BigInt(n)); await t.event(db, v.x, "PO-08", next(1)); await t.event(db, v.x, "PO-07", next(2), sure); await end(v);
    await t.turn(db, v.x, "PO-08"); await t.turn(db, v.x, "PO-07"); await t.event(db, v.x, "PO-08", a1); await t.event(db, v.x, "PO-07", a2);
  }
  /** 사건을 다 적기 전에 줄을 끝내는 차례. T277-401부터 저장되지 않는다(DB.md §31.3). 전에 저장된 줄의 판정을 보려고 cases()는 그 검사가 없던 때의 자료로 만든다. */
  const unwritten: [no: string, name: string, ready: () => Promise<Scene>, act: (v: Scene) => Promise<unknown>][] = [
    ["52", "확실한 실패 뒤 한 저장에서 다시 보내 모르는 실패, 두 사건을 적기 전에 뺌", failed, v => mixed(v, [], [["PO-08"], ["PO-07"]])],
    ["53a", "한 저장에서 모르는 실패, 다시 보내 확실한 실패, 마지막 사건만 적고 뺌", make, v => mixed(v, [3], [["PO-04"], ["PO-07"], ["PO-08"], ["PO-07", { reason_code: "post_failed" }]])],
    ["53b", "53a와 같으나 확실한 실패가 이미 저장된 차수", failed, v => mixed(v, [3], [["PO-08"], ["PO-07"], ["PO-08"], ["PO-07", { reason_code: "post_failed" }]])],
    ...(["PO-36", "PO-39"] as const).flatMap((name, n) => ([["a", "첫 보내기", "PO-04", make], ["b", "확실한 실패가 이미 저장된 차수", "PO-08", failed]] as const).map(([k, when, go, ready]): [string, string, () => Promise<Scene>, (v: Scene) => Promise<unknown>] => [`${54 + n}${k}`, `한 저장에서 모르는 실패 뒤 차수를 닫음(TRN-${name}, ${when}), 닫은 사건만 적고 뺌`, ready, v => mixed(v, [2], [[go], ["PO-07"], [name, name === "PO-39" ? t.owner : {}]])])),
    ["56", "53b와 같으나 아직 하지 않은 보내기와 확실한 실패의 사건을 당겨 적고 뺌", failed, ahead],
  ];
  /** 함수 한 곳을 바꾼 판을 commit해 두고 여러 저장에 걸친 장면을 돌린 뒤 되돌린다. */
  async function installed<R>([name, from, to]: Edit, run: () => Promise<R>): Promise<R> {
    await db.query("COMMIT"); const def = await one(db, "SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name]) as string; assert.equal(def.split(from).length, 2, `${name}의 변이 위치 하나 필요: ${from}`);
    await db.query(def.replace(from, () => to)); await t.begin(); try { return await run(); } finally { await db.query("ROLLBACK"); await db.query(def); await t.begin(); }
  }
  /** 미룬 검사를 지금 당긴다. */
  const pull = async () => { await db.query("SET CONSTRAINTS ALL IMMEDIATE"); await db.query("SET CONSTRAINTS ALL DEFERRED"); };
  return { ...t, plant, needed, killedBy: killed, kills: tally, past, past0, lineOf, make, end, roots, start, fail, sheet, sheetOf: (s: string, x: string) => t.sheet(db, s, x), arrive, download, mark, sendRest, go, left, exclude, next0, failed, unsure, late, answered, replaced, kept, ended, sent, mixed, ahead, unwritten, installed, pull };
}
export type Unsent = Awaited<ReturnType<typeof unsentGround>>;
export type Scene = Awaited<ReturnType<Unsent["make"]>>;

/** 장면마다 줄에 적히는 값과, 나머지가 나간 뒤 다른 공급처로 옮기는 저장의 결과. 번호는 T277-295 1단계의 표를 따른다. */
export type Case = [no: string, name: string, left: boolean | null, moves: boolean, run: () => Promise<Scene>];
export function cases(t: Unsent): Case[] {
  const { db, step, make, end, start, fail, arrive, download, mark, failed, unsure, late, replaced, kept, ended, sent, plant } = t, sure = { reason_code: "post_failed" }, blank = async (v: Scene) => { await plant("UPDATE po_lines SET left_unsent=NULL WHERE id=$1", [v.line]); await step(); return v; };
  return [
    ["01", "고정본 없음: 확정 뒤 뺌, 나머지 받음", true, true, async () => sent(await ended(await make()))],
    ["02", "고정본에 든 채 확정 뒤 뺌, 나머지 받음", true, true, async () => sent(await ended(await make({ snap: true })))],
    ["03", "재확인: 같은 저장에서 빼고 보내기 시작, 나머지 받음", true, true, async () => { const v = await make({ upto: "전송전확인" }); await end(v); await start(v, "PO-02"); await start(v); await step(); await arrive(v); return v; }],
    ["04", "재확인: 전송전확인에서 빼고 아직 전송전확인", true, false, async () => ended(await make({ upto: "전송전확인" }))],
    ["09", "옛 자료: 보내는 중에 뺌, 받음", false, false, async () => { const v = await late(await make()); await arrive(v); return v; }],
    ["10", "옛 자료: 받았는지 모르는 실패 뒤 뺌", false, false, async () => { const v = await failed(null as unknown as string); await t.before(() => end(v)); await step(); return v; }],
    ["12", "옛 자료: 10 뒤 확실한 실패, 또 보내 받음", false, false, async () => { const v = await failed(null as unknown as string); await t.before(() => end(v)); await step(); await start(v, "PO-08"); await step(); await fail(v, "post_failed"); await step(); return sent(v, "PO-08"); }],
    ["13", "옛 자료: 보내는 중에 뺌, 확실한 실패, 다시 보내 받음", false, false, async () => { const v = await late(await make()); await fail(v, "post_failed"); await step(); return sent(v, "PO-08"); }],
    ...SURE.map((r, n): Case => [`14${"abc"[n]}`, `확실한 실패(${r}) 뒤 뺌, 다시 보내 받음`, true, true, async () => sent(await ended(await failed(r)), "PO-08")]),
    ["15", "확실한 실패 뒤 뺌, 다시 보내는 중", true, true, async () => { const v = await ended(await failed()); await start(v, "PO-08"); await step(); return v; }],
    ["16", "옛 자료: 받은 차수의 보류 주문, 다시 보내다 확실히 실패한 뒤 뺌", false, false, async () => ended(await kept())],
    ["17", "직접 전달: 뺀 뒤 파일을 받아 전함", true, true, async () => { const v = await ended(await failed("manual_handoff")); await download(v); await mark(v); return v; }],
    ["18", "직접 전달: 파일을 받은 뒤 뺌", false, false, async () => { const v = await failed("manual_handoff"); await download(v); return ended(v); }],
    ["20", "옛 자료: 보내는 중에 빼며 끝난 시각을 첫 사건까지 이르게 적음", false, false, async () => { const v = await make(); await late(v, `(SELECT min(occurred_at) FROM state_events WHERE batch_id='${v.x}')`); await arrive(v); return v; }],
    ["24", "09의 줄의 updated_at만 고침", false, false, async () => { const v = await late(await make()); await arrive(v); await db.query("UPDATE po_lines SET updated_at=clock_timestamp() WHERE id=$1", [v.line]); await step(); return v; }],
    ["26", "01과 같으나 근거가 생기기 전에 끝난 줄", null, false, async () => sent(await blank(await ended(await make())))],
    ["27", "09와 같으나 근거가 생기기 전에 끝난 줄", null, false, async () => { const v = await late(await make()); await arrive(v); return blank(v); }],
    ["28", "차수열림에서 뺌, 나머지 받음", true, true, async () => { const v = await ended(await make({ upto: "차수열림" })); await start(v, "PO-01"); await start(v, "PO-02"); return sent(v); }],
    ["30", "받았는지 모르는 실패 뒤 확실한 실패, 뺌, 다시 보내 받음", false, false, async () => sent(await ended(await unsure()), "PO-08")],
    ["31", "연결된 공급처(trade_link): 확정 뒤 뺌, 나머지 받음", true, true, async () => sent(await ended(await make({ channel: "trade_link" })))],
    ["32", "자체 출고: 목록을 굳히기 전에 뺌, 나머지를 발송 확정", true, true, async () => { const v = await ended(await make({ upto: "전송전확인", channel: "self" })); await t.move(db, v.x, "PO-30", ",frozen_at=clock_timestamp()"); await step(); return v; }],
    ["34", "같은 저장에서 확실한 실패를 적고 뺌, 다시 보내 받음", true, true, async () => { const v = await make(); await start(v); await step(); await fail(v, "post_failed"); return sent(await ended(v), "PO-08"); }],
    ["37", "받은 파일이 대체된 뒤 뺌, 나머지를 다시 보내 받음", false, false, async () => sent(await ended(await replaced()), "PO-08")],
    ["43", "제외한 뒤 받은 파일에 없는 주문, 줄을 끝내고 전함", true, true, async () => { const v = await failed("manual_handoff"); await t.exclude(v); await step(); await download(v); await ended(v); await mark(v); return v; }],
    ["44", "43에서 다른 주문의 취소로 TRN-PO-33이 있음", true, true, async () => { const v = await ended(await replaced(true)); await download(v); await mark(v); return v; }],
    ["45", "든 주문의 기록이 지워진 대체된 파일이 있음, 뺌, 다시 보내 받음", false, false, async () => { const v = await replaced(); await plant("DELETE FROM asset_order_items WHERE asset_id IN (SELECT asset_id FROM batch_handoff_files WHERE batch_id=$1)", [v.x]); await step(); return sent(await ended(v), "PO-08"); }],
    ["46", "사람 확인을 기다리다 끝난 실패 뒤 확실한 실패, 뺌, 다시 보내 받음", false, false, async () => { const v = await make(); await start(v); await start(v, "PO-09"); await step(); await t.move(db, v.x, "PO-16", "", { reason_code: "manual_handoff" }); await step(); await start(v, "PO-08"); await step(); await fail(v, "post_failed"); await step(); return sent(await ended(v), "PO-08"); }],
    ["47", "옛 자료: 상태만 전송중으로 바꾸고 사건을 적기 전에 뺌, 받음", false, false, async () => { const v = await make(); await t.before(async () => { const n = await t.turn(db, v.x, "PO-04"); await end(v); await t.event(db, v.x, "PO-04", n); }); await step(); await arrive(v); return v; }],
    ["48", "옛 자료: 상태만 전달실패까지 바꾸고 사건을 적기 전에 뺌, 확실한 실패로 적고 다시 보내 받음", false, false, async () => { const v = await make(); await t.before(async () => { const n = await t.turn(db, v.x, "PO-04"), m = await t.turn(db, v.x, "PO-07"); await end(v); await t.event(db, v.x, "PO-04", n); await t.event(db, v.x, "PO-07", m, { reason_code: "post_failed" }); }); await step(); return sent(v, "PO-08"); }],
    // 한 저장에서 여러 번 바꾼 상태의 사건을 나중에 적으면, 줄을 끝낼 때는 그사이 모르는 실패가 있었는지 알 수 없다. 닫은 차수(54·55)가 아니면 나머지를 다시 보낸다
    ...t.unwritten.map(([no, name, ready, act]): Case => [no, `옛 자료: ${name}${/^5[45]/.test(no) ? "" : ", 다시 보내 받음"}`, false, false, async () => { const v = await ready(); await t.before(() => act(v)); await step(); return /^5[45]/.test(no) ? v : sent(v, "PO-08"); }]),
    ["57", "실패를 적은 시각(occurred_at)이 보내기를 시작한 시각보다 이름: 확실한 실패 뒤 뺌, 다시 보내 받음", true, true, async () => { const v = await make(), early = await h.now(db); await start(v); await step(); await t.move(db, v.x, "PO-07", "", { ...sure, occurred_at: early }); await step(); return sent(await ended(v), "PO-08"); }],
  ];
}
/** 파일 대체(S), 취소(O), 줄 끝내기(E)를 한 저장에 적는 여섯 차례. 모두 취소로 뺀 주문의 예외로 옮겨진다(T277-401). left_unsent는 모두 거짓이라 줄에 적은 근거와는 상관없다. late는 취소를 파일 대체보다 먼저 적는 차례다. */
export const ORDERS: [order: string, late: boolean][] = [["SOE", false], ["SEO", false], ["ESO", false], ["OSE", true], ["OES", true], ["EOS", true]];
