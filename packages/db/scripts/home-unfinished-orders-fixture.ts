import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { attempt, home, type Refused, type Row, type Shop } from "./home-snapshot-facts-fixture.ts";

// T277-393 홈을 만든 때 연결 할 일의 끝나지 않은 상품주문 수(DB.md §30.3). 기대는 계약에서 옮겨 적은 것이고 DB에서 읽어 오지 않는다. 격리 PG17 전용.
export const migration = "20270102030000_home_unfinished_orders.sql";
export const T = "read_snapshot_tasks", COLUMN = "unfinished_order_count", UNFINISHED = "read_snapshot_task_unfinished";
/** JS가 정확히 담는 가장 큰 수와 bigint의 끝. 둘 다 저장한다. */
export const LARGE = ["9007199254740991", "9223372036854775807"] as const;

export type Unfinished = Shop & { connection: string; device: string; delayed: string; job: string; stopped: string };

/** 할 일의 대상이 될 수 있는 연결, 기기, 수집, 작업을 하나씩 둔다. 업무 trigger는 끄고 넣는다. */
export async function unfinished(db: pg.Client, a: Shop): Promise<Unfinished> {
  const at = new Date(Date.now() - 60_000);
  await db.query("BEGIN; SET LOCAL session_replication_role=replica");
  const connection = await insert(db, "channel_connections", { ...a.s, sales_source_id: a.toss, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
  const device = await insert(db, "runner_devices", { ...a.s, public_key: id(), key_generation: 1, device_name: "합성 기기", os: "macos", app_version: "1.0.0", min_version_seen: "1.0.0", state: "연결됨" });
  const job = await insert(db, "jobs", { ...a.s, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", connection_id: connection, scheduled_at: at, available_at: at, idempotency_key: id(), policy_revision: "합성", state: "예약됨" });
  const cause = (kind: string, cause_domain: string, cause_id: string, more: Row = {}) => insert(db, "exceptions", { ...a.s, kind, cause_domain, cause_id, category: "연결·실행기", immediate_action: false, state: "열림", ...more });
  const delayed = await cause("collection_delayed", "connection", connection, { read_operation_kind: "order.collect" }), stopped = await cause("human_check_timeout", "job", job);
  await db.query("COMMIT");
  return { ...a, connection, device, delayed, job, stopped };
}

/** 지난 기한. 급한 연결 할 일의 수를 읽는 때다. */
export const past = () => new Date(Date.now() - 3_600_000);
let position = 0;
const put = (client: pg.Client, a: Unfinished, root: string, row: Row) => insert(client, T, { ...a.s, snapshot_id: root, position: ++position, facts_version: 1, urgent: false, ...row });

/** 연결 할 일. 이 수를 갖는 것은 이것뿐이다. */
export const mapping = (a: Unfinished, more: Row = {}): Row => ({ action_key: "connect", target_kind: "mapping_group", category: "발주·상품", relation: "unlinked_sale", urgent: true, due_at: past(), listing_ids: [a.looseListing], ...more });
/** 나머지 대상 열 가지. 수가 없으면 모두 저장되는 줄이다. 상품은 기한을 가질 수 없어(read_snapshot_tasks_catalog_target) due_at이 없다. */
export function others(a: Unfinished): Record<string, Row> {
  const product = { category: "발주·상품", relation: "product", product_ids: [a.product], exception_ids: [a.cause], due_at: past() }, connected = { category: "연결·실행기", relation: "unrelated", exception_ids: [a.delayed], due_at: past() };
  return {
    order_item: { ...product, action_key: "template_input", target_kind: "order_item", target_id: a.linked },
    batch: { ...product, action_key: "dispatch_check", target_kind: "batch", target_id: a.today },
    claim: { ...product, category: "클레임", action_key: "claim", target_kind: "claim", target_id: a.cancel, claim_type: "cancel" },
    connection: { ...connected, action_key: "reconnect", target_kind: "connection", target_id: a.connection, exception_ids: [a.stopped] },
    device: { ...connected, action_key: "device_check", target_kind: "device", target_id: a.device, exception_ids: [a.stopped] },
    collection_scope: { ...connected, action_key: "collection_retry", target_kind: "collection_scope", target_id: a.connection, operation_kind: "order.collect" },
    operation_scope: { ...connected, action_key: "job_resume", target_kind: "operation_scope", target_id: a.connection, operation_kind: "order.collect", exception_ids: [a.stopped], job_ids: [a.job] },
    product: { action_key: "supplier_missing", target_kind: "product", target_id: a.product, category: "발주·상품", relation: "product", product_ids: [a.product], derived_on_read: true },
    sale_option: { ...product, action_key: "stock_check", target_kind: "sale_option", target_id: a.option },
    supplier: { ...product, action_key: "supplier_check", target_kind: "supplier", target_id: a.supplier },
  };
}

/** 받으면 ""이고, 거부하면 그 제약의 이름이다. stored는 저장된 수다. */
export type Case = { label: string; row: Row; expected: "" | typeof UNFINISHED; stored?: string | null };
export function cases(a: Unfinished): Case[] {
  const found: Case[] = [], add = (label: string, row: Row, expected: Case["expected"], stored?: string | null) => found.push({ label, row, expected, stored });
  const product = { relation: "product", product_ids: [a.product], listing_ids: [a.linkedListing] };
  // 새 서버는 급한지, 기한이 지났는지를 가리지 않고 넣는다.
  for (const [when, more] of [["급하고 기한이 지남", {}], ["급하지 않고 기한이 남음", { urgent: false, due_at: new Date(Date.now() + 3_600_000) }], ["상품에 연결된 줄", product]] as const)
    for (const count of ["0", "1", "2", ...LARGE]) add(`연결 할 일 ${count}건, ${when}`, mapping(a, { ...more, [COLUMN]: count }), "", count);
  // 옛 서버는 이 열을 적지 않는다. facts_version도 모르는 더 옛 서버의 줄도 들어간다.
  add("열을 적지 않은 연결 할 일", mapping(a), "", null);
  add("열을 적지 않은 연결 할 일, 상품에 연결된 줄", mapping(a, product), "", null);
  add("열을 적지 않은 연결 할 일, 판 없음", mapping(a, { facts_version: null }), "", null);
  add("열을 적지 않은 연결 할 일, 기한 없음", mapping(a, { due_at: null }), "", null);
  add("NULL을 적은 연결 할 일", mapping(a, { [COLUMN]: null }), "", null);
  for (const [kind, row] of Object.entries(others(a))) add(`${kind}, 수 없음`, row, "", null);
  // 거부. 수만 빼면 모두 저장되는 줄이라 다른 제약에는 걸리지 않는다(UO01이 확인한다).
  for (const count of ["-1", "-9223372036854775808"]) add(`음수 ${count}`, mapping(a, { [COLUMN]: count }), UNFINISHED);
  for (const count of ["0", "1"]) {
    add(`판 없음, ${count}건`, mapping(a, { facts_version: null, [COLUMN]: count }), UNFINISHED);
    add(`기한 없음, ${count}건`, mapping(a, { due_at: null, [COLUMN]: count }), UNFINISHED);
    for (const [kind, row] of Object.entries(others(a))) add(`${kind}, ${count}건`, { ...row, [COLUMN]: count }, UNFINISHED);
  }
  return found;
}

/** 열린 transaction에서 한 줄씩 넣었다 되돌린다. 기대와 다른 줄을 돌려준다. 저장된 수도 읽어 견준다. */
export async function mismatches(client: pg.Client, a: Unfinished, all = cases(a)) {
  const { root } = await home(client, a, {}, [a.product]), wrong: string[] = [];
  for (const { label, row, expected, stored } of all) {
    let got: string | null | undefined;
    const error: Refused = await attempt(client, async () => {
      const task = await put(client, a, root, row); await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      if (expected === "" && stored !== undefined) got = (await client.query(`SELECT ${COLUMN} v FROM ${T} WHERE id=$1`, [task])).rows[0].v;
    });
    const name = !error ? "" : error.code === "23514" && error.constraint ? error.constraint : `${error.code} ${error.message}`;
    if (name !== expected) wrong.push(`${label}: 기대 "${expected}", 실제 "${name}"`);
    else if (got !== stored) wrong.push(`${label}: 저장된 값 기대 ${stored}, 실제 ${got}`);
  }
  return wrong;
}
export { put as task };
