import type { Placed } from "./dispatch-calendar-fixture.ts";
import { unsentGround, type Scene } from "./line-left-unsent-fixture.ts";

// T277-401 받았는지 모르는 실패가 있던 차수의 주문(DB.md §31.2)의 시험 동작. 서버가 쓸 문장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
/** 발주서에서 빼는 세 길. 차수를 닫는 둘은 나머지 주문도 함께 뺀다. */
export const LEAVING = ["줄만 끝냄", "TRN-PO-36", "TRN-PO-39"] as const;
export type Leaving = typeof LEAVING[number];

export async function maybeGround(label: string, through?: string) {
  const t = await unsentGround(label, through), { db, step } = t;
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
  return { ...t, live, clear, shift, leave, load, again, STAGES, HISTORIES };
}
export type Maybe = Awaited<ReturnType<typeof maybeGround>>;
