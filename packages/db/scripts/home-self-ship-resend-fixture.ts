import type pg from "pg";
import { insert } from "./g11-fixture.ts";
import { attempt, claimTask, home, looseTask, orderTask, type Refused, type Row, type Shop } from "./home-snapshot-facts-fixture.ts";

// T277-375 교환 재발송의 상태가 받는 값과 짝(DB.md §30.13). 기대는 계약(API.md §23, openapi HomeTaskDetail)에서 옮겨 적은 것이고 DB에서 읽어 오지 않는다. 격리 PG17 전용.
export const migration = "20261229030000_home_self_ship_resend.sql";
const t = "read_snapshot_task";
export const VALUES = `${t}s_replacement_state_check`, CLAIM = `${t}_claim_task`, SUPPLIER = `${t}_self_ship_resend`;
export const fresh = ["self_ship_shipped", "self_ship_tracking_pending"] as const;
/** 받으면 ""이고, 거부하면 그 제약의 이름이다. */
type Expected = string;
type Place = "claim" | "order" | "loose";
export type Case = { label: string; place: Place; row: Row; before: Expected; after: Expected };
export type Resend = Shop & { looseExchange: string };

/** 판매처의 상품과 연결되지 않은 주문에도 교환을 하나 둔다. 업무 trigger는 끄고 넣는다. */
export async function resend(db: pg.Client, a: Shop): Promise<Resend> {
  await db.query("BEGIN; SET LOCAL session_replication_role=replica");
  await db.query("UPDATE claims SET closed_at=now(),return_state='처리완료' WHERE id=$1", [a.looseClaim]);
  const looseExchange = await insert(db, "claims", { ...a.s, order_item_id: a.loose, sales_source_id: a.toss, external_claim_key: crypto.randomUUID(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: new Date(), return_state: "재발송대기" });
  await db.query("COMMIT");
  return { ...a, looseExchange };
}
/** 교환의 "클레임 확인 필요". 이 할 일만 재발송의 상태를 갖는다. */
export const check = (a: Resend, more: Row = {}): Row => ({ target_id: a.exchange, claim_type: "exchange", claim_task: "claim_check", claim_state: "재발송대기", ...more });
const put = { claim: claimTask, order: orderTask, loose: looseTask };

export function cases(a: Resend): Case[] {
  const found: Case[] = [];
  const add = (label: string, place: Place, row: Row, after: Expected, before = after) => found.push({ label, place, row, before, after });
  const loose = (more: Row): Row => check(a, { target_id: a.looseExchange, ...more });
  // 계약의 표(API.md §23): 연결된 주문과 연결되지 않은 주문에서 값마다 서버가 저장하는 줄. 공급처는 연결된 주문의 shipped에만 있다.
  for (const [value, was] of [["none", ""], ["stopped", ""], ["shipped", ""], ["self_ship_shipped", VALUES], ["self_ship_tracking_pending", VALUES], [null, ""]] as const) {
    add(`연결됨, ${value}`, "claim", check(a, { replacement_state: value }), "", was);
    add(`연결되지 않음, ${value}`, "loose", loose({ replacement_state: value }), "", was);
  }
  add("연결됨, shipped와 공급처", "claim", check(a, { replacement_state: "shipped", detail_supplier_id: a.supplier }), "");
  // 다른 할 일의 공급처에는 새 짝이 걸리지 않는다.
  for (const claim_task of ["cancel_before_shipping", "cancel_while_sending", "already_shipped", "canceled_shipment"]) add(`${claim_task}의 공급처`, "claim", { claim_task, detail_supplier_id: a.supplier }, "");
  for (const claim_task of ["collection_notice", "collection_delayed"]) add(`교환 ${claim_task}의 공급처`, "claim", check(a, { claim_task, detail_supplier_id: a.supplier }), "");
  add("클레임이 아닌 할 일의 공급처", "order", { detail_supplier_id: a.supplier }, "");
  // DB가 전부터 막지 않는 것은 그대로다. 공급처를 shipped에만 넣는 것은 서버가 지킨다.
  for (const value of ["none", "stopped", null]) add(`공급처와 ${value}`, "claim", check(a, { replacement_state: value, detail_supplier_id: a.supplier }), "");
  // 정해지지 않은 글자, 빈 글, 비슷한 글자
  for (const value of ["etc", "", " ", "unknown", "NULL", "self_ship", "self_ship_unknown", "tracking_pending", "self-ship-shipped", "selfShipShipped", "None", "SHIPPED", "shipped ", " stopped", "재발송을 이미 보냈어요",
    ...fresh.flatMap(v => [v.toUpperCase(), v[0]!.toUpperCase() + v.slice(1), `${v} `, ` ${v}`, `${v}\n`, v.slice(0, -1), `${v}s`])]) add(`값 ${JSON.stringify(value)}`, "claim", check(a, { replacement_state: value }), VALUES);
  for (const value of fresh) {
    // 공급처는 함께 둘 수 없다.
    add(`${value}와 공급처`, "claim", check(a, { replacement_state: value, detail_supplier_id: a.supplier }), SUPPLIER, VALUES);
    add(`연결되지 않음, ${value}와 공급처`, "loose", loose({ replacement_state: value, detail_supplier_id: a.supplier }), SUPPLIER, VALUES);
    // 교환의 claim_check가 아니면 앞 판에서도 이 짝이 먼저 막는다.
    add(`${value}, 취소의 클레임 확인`, "claim", { claim_task: "claim_check", replacement_state: value }, CLAIM);
    add(`${value}, 반품의 클레임 확인`, "claim", { target_id: a.movedClaim, claim_type: "return", claim_task: "claim_check", replacement_state: value }, CLAIM);
    for (const claim_task of ["collection_notice", "collection_delayed", "marketplace_processing", null]) add(`${value}, 교환의 ${claim_task}`, "claim", check(a, { claim_task, replacement_state: value }), CLAIM);
    for (const claim_task of ["cancel_before_shipping", "already_shipped"]) add(`${value}, 취소의 ${claim_task}`, "claim", { claim_task, replacement_state: value }, CLAIM);
    add(`${value}, 클레임이 아닌 할 일`, "order", { replacement_state: value }, CLAIM);
    add(`${value}, 직접 출고의 송장 입력`, "order", { action_key: "tracking_input", supplier_answer_state: "self_ship", replacement_state: value }, CLAIM);
    // 이 값을 모르는 서버의 행(facts_version NULL)일 수 없고, 앞 물건을 받은 공급처도 둘 수 없다.
    add(`${value}, 판 없음`, "claim", { target_id: a.exchange, claim_type: "exchange", claim_task: "claim_check", facts_version: null, replacement_state: value }, `${t}_facts_known`);
    add(`${value}와 앞 물건의 공급처`, "claim", check(a, { replacement_state: value, prior_return_type: "exchange", prior_return_supplier_id: a.supplier }), `${t}_prior_return`);
  }
  return found;
}

/** 열린 transaction에서 한 줄씩 넣었다 되돌린다. 기대와 다른 줄의 이름을 돌려준다. */
export async function mismatches(client: pg.Client, a: Resend, side: "before" | "after") {
  const { root } = await home(client, a, {}, [a.product]), wrong: string[] = [], all = cases(a);
  for (const { label, place, row, ...expected } of all) {
    const error: Refused = await attempt(client, async () => { await put[place](client, a, root, row); await client.query("SET CONSTRAINTS ALL IMMEDIATE"); }), got = !error ? "" : error.constraint ?? error.message, want = expected[side];
    if (got !== want || error && error.code !== "23514") wrong.push(`${label}: 기대 "${want}", 실제 "${got}"`);
  }
  return { wrong, accepted: all.filter(x => x[side] === "").length, refused: all.filter(x => x[side] !== "").length };
}
/** 앞 판과 뒤 판의 기대가 다른 줄. */
export const changed = (a: Resend) => cases(a).filter(x => x.before !== x.after).map(x => x.label);
