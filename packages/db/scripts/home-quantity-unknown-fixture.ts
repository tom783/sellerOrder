import type pg from "pg";
import { attempt, excluded, home, orderTask, type Refused, type Row, type Shop } from "./home-snapshot-facts-fixture.ts";

// T277-355 빠진 주문이 받는 까닭과 짝(DB.md §30.12). 기대는 계약(API.md §21, openapi HomeExcludedOrderRow)에서 옮겨 적은 것이고 DB에서 읽어 오지 않는다. 격리 PG17 전용.
export const migration = "20261229020000_home_quantity_unknown.sql";
const X = "read_snapshot_excluded", REASON = `${X}_orders_reason_check`, GUARD = "so_read_snapshot_excluded_guard";
/** 받으면 ""이고, 거부하면 그 제약의 이름이나 "함수|글"이다. */
type Expected = string;
export type Case = { label: string; row: Row; before: Expected; after: Expected };
export type Ground = Awaited<ReturnType<typeof ground>>;

/** 상품 둘과 할 일 하나를 넣고 빠진 주문 하나를 받을 홈. 여는 transaction은 부르는 쪽이 정한다. */
export async function ground(client: pg.Client, a: Shop) {
  const { root } = await home(client, a, { excluded_order_count: 1 }, [a.product, a.other]);
  return { root, task: await orderTask(client, a, root) };
}

export async function cases(a: Shop, task: string): Promise<Case[]> {
  const now = new Date().toISOString(), found: Case[] = [];
  const put = (label: string, row: Row, after: Expected, before = after) => found.push({ label, row, before, after });
  // 까닭마다 상품이 있는 주문과 상품을 모르는 주문(연결이 끊긴 줄)에 할 일의 세 상태를 하나씩 넣는다.
  const states = [["none", {}], ["available", { task_id: task }], ["uncollected", {}]] as const;
  type Three = readonly [none: Expected, available: Expected, uncollected: Expected];
  const every: Three = ["", "", ""], ended: Three = ["", `${X}_ended`, `${X}_ended`], product: Three = [`${X}_product`, `${X}_product`, `${X}_product`], closed: Three = [REASON, REASON, REASON];
  const grid = (reason: string, more: Row, known: Three, unknown: Three, was?: Three) => states.forEach(([task_state, link], n) => {
    put(`${reason}, 상품 있음, ${task_state}`, { reason, ...more, task_state, ...link }, known[n]!, (was ?? known)[n]);
    put(`${reason}, 상품 모름, ${task_state}`, { reason, ...more, task_state, ...link, order_item_id: a.loose, product_id: null }, unknown[n]!, (was ?? unknown)[n]);
  });
  grid("marketplace_canceled", { ended_confirmed_at: now }, ended, ended);
  grid("marketplace_shipped", { ended_confirmed_at: now }, ended, ended);
  grid("cancel_requested", {}, every, every);
  grid("exchange_check", {}, every, every);
  grid("mapping_required", {}, every, every);
  grid("missing_supplier", {}, every, product);
  grid("supply_connection_removed", {}, every, product);
  grid("supply_product_changed", {}, every, product);
  grid("supply_out_of_stock", {}, every, product);
  grid("template_required_empty", { missing_columns: ["받는 곳"] }, every, product);
  grid("recheck_failed", {}, every, every);
  // 새 까닭: 상품이 있어야 하고 할 일이 "없음"일 수 없다.
  grid("quantity_unknown", {}, [`${X}_task_required`, "", ""], product, closed);
  // 아직 열지 않은 두 까닭(T277-310), 없는 까닭, 비슷한 글자
  for (const reason of ["ship_check", "recipient_unavailable", "etc", "", " ", "QUANTITY_UNKNOWN", "quantity_unknown ", "수량을 확인하지 못함"]) put(`까닭 "${reason}"`, { reason, task_state: "uncollected" }, REASON);
  put("까닭 NULL", { reason: null, task_state: "uncollected" }, "23502");
  const q = { reason: "quantity_unknown", task_state: "uncollected" };
  put("새 까닭, 차수", { ...q, batch_id: a.today }, "", REASON);
  put("새 까닭, 연결을 바꾼 주문의 옵션 상품", { ...q, order_item_id: a.moved, product_id: a.other }, "", REASON);
  put("새 까닭, 연결을 끊은 주문의 옵션 상품", { ...q, order_item_id: a.loose }, "", REASON);
  put("새 까닭, 지금 연결의 상품", { ...q, order_item_id: a.moved }, "", REASON);
  put("새 까닭, 끝난 때", { ...q, ended_confirmed_at: now }, `${X}_ended`, `${X}_ended`);
  put("새 까닭, 빠진 칸", { ...q, missing_columns: ["수량"] }, `${X}_columns`, `${X}_columns`);
  put("새 까닭, 할 일 없이 있음", { ...q, task_state: "available" }, `${X}_task`, REASON);
  put("새 까닭, 읽지 못했는데 할 일", { ...q, task_id: task }, `${X}_task`, REASON);
  put("새 까닭, 연결된 주문에 상품 없음", { ...q, product_id: null }, `${GUARD}|연결된 주문의 상품 필요`);
  put("새 까닭, 옵션 없이 연결만 있는데 상품 없음", { ...q, order_item_id: a.unset, product_id: null }, `${GUARD}|연결된 주문의 상품 필요`);
  put("새 까닭, 옵션도 연결도 아닌 상품", { ...q, order_item_id: a.moved, product_id: a.third }, `${GUARD}|빠진 주문과 상품 불일치`);
  put("새 까닭, 내일 차수", { ...q, batch_id: a.tomorrow }, `${GUARD}|내일 이후 차수`);
  return found;
}

const said = (error: Refused): Expected => !error ? "" : error.code === "23502" ? "23502" : error.constraint ?? `${/function (\w+)\(/.exec(error.where ?? "")?.[1]}|${error.message}`;
/** 열린 transaction에서 한 줄씩 넣었다 되돌린다. 기대와 다른 줄의 이름을 돌려준다. */
export async function mismatches(client: pg.Client, a: Shop, side: "before" | "after") {
  const { root, task } = await ground(client, a), wrong: string[] = [], all = await cases(a, task);
  for (const { label, row, ...expected } of all) {
    const error = await attempt(client, async () => { await excluded(client, a, root, row); await client.query("SET CONSTRAINTS ALL IMMEDIATE"); }), got = said(error), want = expected[side];
    if (!(want.includes("|") ? got.startsWith(want) : got === want) || error && !["23514", "23502"].includes(error.code)) wrong.push(`${label}: 기대 "${want}", 실제 "${got}"`);
  }
  return { wrong, accepted: all.filter(x => x[side] === "").length, refused: all.filter(x => x[side] !== "").length };
}
