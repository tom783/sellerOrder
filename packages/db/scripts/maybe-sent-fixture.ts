import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { unsentGround, type Scene } from "./line-left-unsent-fixture.ts";

// T277-401 받았는지 모르는 실패가 있던 차수의 주문(DB.md §31.2)의 시험 동작. 서버가 쓸 문장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
/** 발주서에서 빼는 세 길. 차수를 닫는 둘은 나머지 주문도 함께 뺀다. */
export const LEAVING = ["줄만 끝냄", "TRN-PO-36", "TRN-PO-39"] as const;
export type Leaving = typeof LEAVING[number];

export async function maybeGround(label: string, through?: string) {
  const t = await unsentGround(label, through), { db, a, step } = t, nil = null as unknown as string;
  /** 뺀 뒤의 저장마다 따로 commit한다. 다음 발주에는 다른 주문도 함께 실어 비지 않게 한다. */
  type Gone = Scene & { how: Leaving; y?: string };
  const live = async (run: string, c = db) => (await c.query("SELECT id,batch_id b FROM po_lines WHERE fulfillment_id=$1 AND ended_at IS NULL", [run])).rows as { id: string; b: string }[];
  /** 살아 있는 줄을 모두 끝내고 배정을 푼다. */
  const clear = async (i: Placed, c = db) => { for (const l of await live(i.run, c)) { await c.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [l.id]); await c.query("SELECT so_release_ended_assignment($1,$2)", [l.b, i.item]); } };
  /** 줄을 끝내고 다른 공급처로 옮긴다. */
  const shift = async (v: Scene, to: string | null = v.g.to, c = db) => { await clear(v.i, c); await t.go(v, to, c); };
  async function leave(v: Scene, how: Leaving): Promise<Gone> {
    await t.end(v); if (how !== "줄만 끝냄") { await t.release(db, v.x, v.rest.item); await t.move(db, v.x, how.slice(4), "", how === "TRN-PO-39" ? t.owner : {}); } await step(); return { ...v, how };
  }
  async function load(v: Gone, upto: "차수열림" | "검토대기" | "실패" = "차수열림") {
    const y = await t.next0(v); await t.order(db, v.g.s, y, (await t.option(db, v.g.s)).option); v.y = y; await step(); if (upto === "차수열림") return;
    await t.move(db, y, "PO-01"); await step(); await t.move(db, y, "PO-02"); await step(); if (upto === "검토대기") return;
    await t.move(db, y, "PO-04", ",frozen_at=clock_timestamp()"); await step(); await t.move(db, y, "PO-07", "", { reason_code: "link_inactive" }); await step();
  }
  /** 뺀 뒤에 옮기기 전까지 거치는 일. later는 나머지가 아직 그 차수에 있을 때만 하는 일이다. */
  const STAGES: [name: string, run: (v: Gone) => Promise<unknown>, later?: true][] = [
    ["발주서 없이 기다리는 중", async () => undefined],
    ["같은 공급처의 다음 발주(차수열림)에 실린 뒤", v => load(v)],
    ["같은 공급처의 다음 발주(검토대기)에 실린 뒤", v => load(v, "검토대기")],
    ["다음 발주가 확실히 실패한 뒤", v => load(v, "실패")],
    ["다음 발주가 확실히 실패해 거기서도 뺀 뒤", async v => { await load(v, "실패"); await clear(v.i); await step(); }],
    ["보류했다가 푼 뒤", async v => { await t.move(db, v.i.run, "ORD-05"); await step(); await t.move(db, v.i.run, "ORD-06"); await step(); }],
    ["취소했다가 철회된 뒤", async v => { const key = await t.claim(db, v.i.item); await t.move(db, v.i.run, "ORD-05"); await t.move(db, key, "CAN-02"); await step(); await t.close(db, key, "CAN-18"); await t.move(db, v.i.run, "ORD-06"); await step(); }],
    ["나머지를 다시 보내 공급처가 받은 뒤", v => t.sendRest(v, "PO-08"), true],
    ["나머지까지 빼고 그 차수를 닫은 뒤", async v => { await t.release(db, v.x, v.rest.item); await t.move(db, v.x, "PO-36"); await step(); }, true],
  ];
  /** 받았는지 모르는 실패 뒤 확실히 실패한 차수와, 확실한 실패만 있던 차수. 둘째는 두 번 실패한 것도 본다. */
  const again = async (v: Scene, reason: string | null) => { await t.start(v, "PO-08"); await step(); await t.fail(v, reason); await step(); return v; };
  const HISTORIES: [name: string, maybe: boolean, run: () => Promise<Scene>][] = [
    ["모르는 실패 뒤 확실한 실패", true, t.unsure],
    ["확실한 실패 하나", false, () => t.failed()],
    ["확실한 실패 둘", false, async () => again(await t.failed("link_inactive"), "manual_handoff")],
  ];
  /** 품절로 답함(발주전송됨이면 TRN-ORD-16, 확인한 뒤면 17). 교환 재발송 건이면 교환도 함께 돌아온다(TRN-RET-08). */
  type Sold = Scene & { claim?: string };
  const soldOut = async (v: Sold) => { const s = await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [v.i.run]); await t.move(db, v.i.run, s === "공급사확인" ? "ORD-17" : "ORD-16"); if (v.claim) await t.move(db, v.claim, "RET-08"); };
  /** 대체 공급처를 정함(TRN-ORD-18, 재발송 건이면 TRN-RET-21). 남은 줄을 끝낸다. */
  const substitute = async (v: Sold, to: string) => { await clear(v.i); await h.move(db, a.seller, "ORD-18", v.i.run, { owner: a.user, set: { supplier_id: to } }); if (v.claim) await t.move(db, v.claim, "RET-21"); };
  const sendOff = async (x: string) => { await t.move(db, x, "PO-04", ",frozen_at=coalesce(frozen_at,clock_timestamp())"); await step(); }, resend = async (x: string, name = "PO-08") => { await t.move(db, x, name); await step(); };
  const lost = async (x: string, reason: string | null) => { await t.move(db, x, "PO-07", "", { reason_code: reason }); await step(); }, got = async (v: Scene, x = v.x) => { await h.delivered(db, await t.sheetOf(v.g.s, x)); await step(); };
  /** 모르는 실패 뒤 다시 보내 확실히 실패한다. */
  const maybe = async (x: string, reason = "post_failed") => { await lost(x, null); await resend(x); await lost(x, reason); };
  /** 이행을 같은 공급처의 다음 발주에 실어 검토대기까지 만든다. */
  const onward = async (v: Gone) => { await load(v, "검토대기"); return v.y!; };
  /** 계약대로 실은 주문(DB.md §27.6)이 공급처에 전해지기까지의 길. 검토대기인 차수에서 시작하고 끝나면 품절로 답할 수 있다. */
  const REACHED: [name: string, run: (v: Gone) => Promise<unknown>][] = [
    ["바로 받음", async v => { await sendOff(v.x); await got(v); }],
    ["모르는 실패, 다시 보내 받음", async v => { await sendOff(v.x); await lost(v.x, nil); await resend(v.x); await got(v); }],
    ["모르는 실패, 확실한 실패, 다시 보내 받음", async v => { await sendOff(v.x); await maybe(v.x); await resend(v.x); await got(v); }],
    ["모르는 실패, 발주 파일로 전함", async v => { await sendOff(v.x); await lost(v.x, nil); await t.download(v); await t.mark(v); }],
    ["모르는 실패, 연결이 끊긴 실패, 발주 파일로 전함", async v => { await sendOff(v.x); await maybe(v.x, "link_inactive"); await t.download(v); await t.mark(v); }],
    ["확실한 실패, 다시 보내 받음", async v => { await sendOff(v.x); await lost(v.x, "post_failed"); await resend(v.x); await got(v); }],
    ["받은 차수를 다시 보내 모르는 실패, 확실한 실패", async v => { await sendOff(v.x); await got(v); await t.move(db, v.x, "PO-12"); await step(); await resend(v.x, "PO-14"); await maybe(v.x); }],
    ["모르는 실패, 확실한 실패 뒤 빼서 같은 공급처의 다음 발주로 받음", async v => { await sendOff(v.x); await maybe(v.x); await t.end(v); await step(); const y = await onward(v); await sendOff(y); await got(v, y); }],
    ["앞 발주와 다음 발주가 모두 모르는 실패, 확실한 실패 뒤 다시 보내 받음", async v => { await sendOff(v.x); await maybe(v.x); await t.end(v); await step(); const y = await onward(v); await sendOff(y); await maybe(y); await resend(y); await got(v, y); }],
    ["모르는 실패, 확실한 실패, 다시 보내 받고 공급처가 확인함", async v => { await sendOff(v.x); await maybe(v.x); await resend(v.x); await got(v); await t.move(db, v.i.run, "ORD-09"); await h.reply(db, await t.sheet(v), { item: v.i.item, run: v.i.run, line: v.line }); await step(); }],
    ["모르는 실패, 확실한 실패, 다시 보내 받은 뒤 취소 요청이 철회됨", async v => { await sendOff(v.x); await maybe(v.x); await resend(v.x); await got(v); const b = await t.sheet(v), key = await h.detect(db, b, v.i.item); await step(); await h.withdraw(db, b, key); await step(); }],
  ];
  /** 교환을 승인한 뒤의 재발송 건을 검토대기인 차수에 싣는다. */
  async function exchanged(): Promise<Gone & { claim: string }> {
    const g = await t.shop(), r = await t.replacement(db, g.s, g.option); await step(); for (const n of ["RET-01", "RET-02", "RET-03", "RET-06"]) { await t.move(db, r.claim, n); await step(); }
    const x = await t.open(db, g.s, t.past()), i = { item: r.item, run: r.run }; await t.assign(db, g.s, x, i); const rest = await t.order(db, g.s, x, (await t.option(db, g.s)).option); await step(); await t.move(db, x, "PO-01"); await step(); await t.move(db, x, "PO-02"); await step();
    return { g, x, i, rest, line: await t.lineOf(i), how: "줄만 끝냄", claim: r.claim };
  }
  const plain = async (): Promise<Gone> => ({ ...await t.make(), how: "줄만 끝냄" });
  /** 공급처가 이미 받은 주문의 줄을 빼 같은 공급처의 다음 발주에 다시 싣는다. 실을 수 있는 주문의 조건(§27.6)을 어긴 자료이고 DB는 받는다. 그 발주가 모르는 실패 뒤 확실히 실패한다. first면 싣기 전에 품절로 답했다. */
  async function reloaded(first: boolean): Promise<Gone> {
    const v = await plain(); await sendOff(v.x); await got(v); if (first) { await soldOut(v); await step(); } await clear(v.i); await step(); const y = await onward(v); await sendOff(y); await maybe(y); return v;
  }
  /** 공급처를 바꾸지 않고 품절을 끝내는 길. 판매처의 품절 취소(TRN-ORD-19)와 판매처에서 발송됨(TRN-ORD-55). 남은 줄도 같은 시각으로 끝낸다. */
  const done = async (v: Scene, name: "ORD-19" | "ORD-55") => {
    const at = await h.now(db); if (name === "ORD-19") await db.query("UPDATE order_items SET external_observed_at=$2,cancel_confirmed_at=$2 WHERE id=$1", [v.i.item, at]); else await db.query("UPDATE order_items SET external_status_raw='배송중',external_observed_at=$2 WHERE id=$1", [v.i.item, at]);
    await h.move(db, a.seller, name, v.i.run, name === "ORD-19" ? { at, set: { stopped_at: at }, event: { terminal_time_source: "channel" } } : { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: "dispatch_status" }, event: { terminal_time_source: "shipment_confirmation" } });
    for (const l of await live(v.i.run)) { await db.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [l.id, at]); await db.query("SELECT so_release_ended_assignment($1,$2)", [l.b, v.i.item]); }
  };
  return { ...t, live, clear, shift, leave, load, again, STAGES, HISTORIES, soldOut, substitute, REACHED, plain, exchanged, reloaded, sendOff, resend, lost, got, maybe, onward, done };
}
export type Maybe = Awaited<ReturnType<typeof maybeGround>>;
