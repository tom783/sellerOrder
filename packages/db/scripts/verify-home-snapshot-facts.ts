import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { attempt, begin, claimTask, excluded, expire, home, looseTask, orderTask, SECRET, shop, type Refused, type Row, type Shop } from "./home-snapshot-facts-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";

// T277-259 새 홈 조회 값(DB.md §30). 격리 PG17 전용. upgrade와 되돌리기는 verify-home-snapshot-facts-upgrade.ts.
const e = await environment("homefacts"), through = await mkdtemp(join(tmpdir(), "sellerorder-facts-"));
const throughVersion = process.argv[2] ?? "20261228060000";
const ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
type Case = [label: string, more: Row];
type Bad = [label: string, more: Row, by: string];
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x.slice(0, 14) <= throughVersion)) await copyFile(`migrations/${file}`, join(through, file));
  await e.migrate(through);
  const db = await e.client(), app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup"), other = await e.client();
  const a = await shop(db), b = await shop(db);
  const immediate = (client: pg.Client) => client.query("SET CONSTRAINTS ALL IMMEDIATE");
  // 거부한 것이 기대한 규칙인지 이름으로 본다. by가 제약 이름이면 제약, 함수 이름이면 그 함수의 글이다.
  function mismatch(label: string, error: Refused, by: string, table: string) {
    const [name, message, code = "23514"] = by.split("|") as [string, string?, string?];
    if (!error) return `${label}: 거부되지 않음`;
    if ([error.message, error.detail].some(x => x?.includes(SECRET))) return `${label}: 오류에 판매처 원문`;
    if (message === undefined) return error.constraint === name && error.table === table && ["23514", "23503"].includes(error.code) ? "" : `${label}: ${name}이어야 하는데 ${error.code} ${error.constraint} ${error.message}`;
    return error.code === code && error.message.includes(message) && error.where?.includes(`function ${name}(`) ? "" : `${label}: ${by}이어야 하는데 ${error.code} ${error.message}`;
  }
  async function table(target: string, make: (more: Row) => Promise<unknown>, good: Case[], bad: Bad[]) {
    const wrong: string[] = [];
    for (const [label, more] of good) { const error = await attempt(app, async () => { await make(more); await immediate(app); }); if (error) wrong.push(`${label}: 저장돼야 하는데 ${error.code} ${error.constraint} ${error.message}`); }
    for (const [label, more, by] of bad) { const text = mismatch(label, await attempt(app, () => make(more)), by, target); if (text) wrong.push(text); }
    assert.deepEqual(wrong, [], wrong.join("\n")); return `저장 ${good.length}종, 거부 ${bad.length}종`;
  }

  // HF01 할 일의 값마다 값 목록, NULL의 짝, 유한한 시각
  const day = "2026-12-15T23:59:59.999+09:00", hour = "2026-12-15T14:00:00+09:00", T = "read_snapshot_tasks", t = "read_snapshot_task", inf = ["infinity", "-infinity"];
  const badges = ["out_of_stock", "cancel_block", "cancel_check", "return_check", "exchange_check", "connection_required", "connection_check", "missing_supplier", "missing_order_time", "missing_item_name", "missing_sku", "supply_connection_removed", "supply_product_changed", "low_stock", "stock_discrepancy", "stock_check", "tracking_check", "tracking_input", "tracking_apply_check", "order_sheet_blank", "supplier_no_response"];
  await begin(app, a); const { root } = await home(app, a, {}, [a.product, a.other]);
  const everyFact: Row = { badge_kind: "order_sheet_blank", deadline_kind: "shipping", due_date_only: true, due_at: day, missing_fields: ["supplier"], ordered_at: hour, claim_type: "cancel", claim_state: "출고됨", claim_shipped: true, supplier_answer_state: "answered", supplier_answer_result: "stopped", supplier_answered_at: hour, detail_supplier_id: a.supplier, waiting_order_count: 1, earliest_shipping_due_at: day, last_collected_at: hour, claim_task: "already_shipped", claim_id: a.cancel, marketplace_dispatched: false, shipment_id: a.shipment, order_revision: 0 };
  const revision = async (item: string) => Number((await db.query("SELECT mutation_revision r FROM order_items WHERE id=$1", [item])).rows[0].r);
  everyFact.order_revision = await revision(a.linked);
  let counted = await table(T, more => orderTask(app, a, root, more), [
    ["새 열을 모르는 서버", { facts_version: null }], ["모두 모름", {}], ["모두 앎", everyFact],
    ...badges.map((badge_kind): Case => [`배지 ${badge_kind}`, { badge_kind }]),
    ...["shipping", "dispatch_schedule", "cancel_claim", "return_claim", "exchange_claim"].map((deadline_kind): Case => [`기한 ${deadline_kind}`, { deadline_kind, due_at: hour }]),
    ["날짜만", { due_date_only: true, due_at: day }], ["시각까지", { due_date_only: false, due_at: hour }], ["기한은 있고 종류와 날짜만은 모름", { due_at: hour }],
    ["빠진 칸 넷", { missing_fields: ["supplier", "order_time", "item_name", "sku"] }], ["빠진 칸 둘", { missing_fields: ["order_time", "sku"] }],
    ...["before_order", "self_ship", "needs_delivery", "waiting", "answered", "not_asked"].map((supplier_answer_state): Case => [`공급처 답 ${supplier_answer_state}`, { supplier_answer_state }]),
    ...["out_of_stock", "stopped", "already_shipped"].map((supplier_answer_result): Case => [`답 ${supplier_answer_result}`, { supplier_answer_state: "answered", supplier_answer_result, supplier_answered_at: hour }]),
    ["답은 왔는데 결과를 모름", { supplier_answer_state: "answered", supplier_answered_at: hour }], ["결과는 알고 때를 모름", { supplier_answer_state: "answered", supplier_answer_result: "stopped" }],
    ["기다리는 주문 0건", { waiting_order_count: 0 }], ["기다리는 주문이 있고 기한을 모름", { waiting_order_count: 2 }], ["기다리는 주문과 기한", { waiting_order_count: 2, earliest_shipping_due_at: hour }],
    ...["renamed", "first_seen", "sales_stopped", "product_removed"].map((connection_check_reason): Case => [`연결 확인 ${connection_check_reason}`, { badge_kind: "connection_check", connection_check_reason }]),
    // 배지, 기한, 급함의 조합은 서버가 지킨다. DB는 막지 않는다.
    ["재고 품절이 급하고 기한이 있음", { badge_kind: "out_of_stock", deadline_kind: "shipping", due_at: hour, urgent: true }], ["송장 입력과 취소 기한", { badge_kind: "tracking_input", deadline_kind: "cancel_claim", due_at: hour }],
    ["클레임을 모르는 취소된 주문 출고", { claim_type: "cancel", claim_task: "canceled_shipment" }], ["클레임을 아는 취소된 주문 출고", { claim_type: "cancel", claim_task: "canceled_shipment", claim_id: a.cancel }],
  ], [
    ["판 0", { facts_version: 0 }, `${T}_facts_version_check`], ["판 2", { facts_version: 2 }, `${T}_facts_version_check`],
    ...Object.entries(everyFact).filter(([key]) => key !== "due_at" && !["claim_state", "claim_shipped", "supplier_answer_result", "supplier_answered_at", "earliest_shipping_due_at", "claim_task", "marketplace_dispatched", "claim_id", "shipment_id", "order_revision"].includes(key))
      .map(([key, value]): Bad => [`판 없이 ${key}`, { facts_version: null, due_at: day, [key]: value }, `${t}_facts_known`]),
    ["판 없이 송장과 판", { facts_version: null, shipment_id: a.shipment, order_revision: 0 }, `${t}_facts_known`], ["판 없이 연결 확인의 까닭", { facts_version: null, connection_check_reason: "renamed" }, `${t}_connection_check`],
    ["모르는 배지", { badge_kind: "etc" }, `${T}_badge_kind_check`], ["모르는 기한", { deadline_kind: "etc", due_at: hour }, `${T}_deadline_kind_check`],
    ["기한 없이 종류", { deadline_kind: "shipping" }, `${t}_deadline`], ["기한 없이 날짜만", { due_date_only: false }, `${t}_deadline`], ["날짜만인데 시각", { due_date_only: true, due_at: hour }, `${t}_deadline`], ["시각까지인데 날짜만의 값", { due_date_only: false, due_at: day }, `${t}_deadline`],
    ...inf.map((due_at): Bad => [`기한 ${due_at}`, { deadline_kind: "shipping", due_at }, `${t}_deadline`]),
    ["빠진 칸 빈 배열", { missing_fields: [] }, `${t}_missing_fields`], ["빠진 칸 순서", { missing_fields: ["sku", "supplier"] }, `${t}_missing_fields`], ["빠진 칸 겹침", { missing_fields: ["sku", "sku"] }, `${t}_missing_fields`], ["모르는 빠진 칸", { missing_fields: ["supplier", "etc"] }, `${t}_missing_fields`], ["빠진 칸 NULL", { missing_fields: [null] }, `${t}_missing_fields`], ["빠진 칸 사이 NULL", { missing_fields: ["supplier", null] }, `${t}_missing_fields`],
    ...inf.map((ordered_at): Bad => [`주문한 날 ${ordered_at}`, { ordered_at }, `${t}_ordered`]),
    ["모르는 클레임", { claim_type: "etc" }, `${T}_claim_type_check`], ["종류 없이 상태", { claim_state: "출고됨" }, `${t}_claim`], ["종류 없이 출고", { claim_shipped: false }, `${t}_claim`], ["취소에 반품 상태", { claim_type: "cancel", claim_state: "회수진행" }, `${t}_claim`], ["반품에 취소 상태", { claim_type: "return", claim_state: "출고됨" }, `${t}_claim`],
    ["모르는 공급처 답", { supplier_answer_state: "etc" }, `${T}_supplier_answer_state_check`], ["모르는 결과", { supplier_answer_state: "answered", supplier_answer_result: "etc" }, `${T}_supplier_answer_result_check`],
    ...["before_order", "waiting", "not_asked"].flatMap((supplier_answer_state): Bad[] => [[`${supplier_answer_state}에 결과`, { supplier_answer_state, supplier_answer_result: "stopped" }, `${t}_answer`], [`${supplier_answer_state}에 시각`, { supplier_answer_state, supplier_answered_at: hour }, `${t}_answer`]]),
    ["상태 없이 결과", { supplier_answer_result: "stopped" }, `${t}_answer`], ...inf.map((supplier_answered_at): Bad => [`답한 때 ${supplier_answered_at}`, { supplier_answer_state: "answered", supplier_answered_at }, `${t}_answer`]),
    ["기다리는 주문 음수", { waiting_order_count: -1 }, `${T}_waiting_order_count_check`], ["수 없이 기한", { earliest_shipping_due_at: hour }, `${t}_waiting`], ["0건에 기한", { waiting_order_count: 0, earliest_shipping_due_at: hour }, `${t}_waiting`], ["초 아래가 있는 기한", { waiting_order_count: 1, earliest_shipping_due_at: "2026-12-15T14:00:00.5+09:00" }, `${t}_waiting`],
    ...inf.map((earliest_shipping_due_at): Bad => [`발송 기한 ${earliest_shipping_due_at}`, { waiting_order_count: 1, earliest_shipping_due_at }, `${t}_waiting`]), ...inf.map((last_collected_at): Bad => [`마지막으로 읽은 때 ${last_collected_at}`, { last_collected_at }, `${t}_collected`]),
    ["모르는 연결 확인", { badge_kind: "connection_check", connection_check_reason: "etc" }, `${T}_connection_check_reason_check`], ["다른 배지에 연결 확인", { badge_kind: "low_stock", connection_check_reason: "renamed" }, `${t}_connection_check`],
    ["클레임 아닌 할 일의 클레임 종류", { claim_task: "already_shipped" }, `${t}_claim_task`], ["판매 옵션에 송장", { action_key: "low", target_kind: "sale_option", target_id: a.option, shipment_id: a.shipment, order_revision: everyFact.order_revision }, "so_read_snapshot_task_facts|판 불일치"], ["주문 대상의 연결되지 않은 클레임", { relation: "unlinked_claim", product_ids: [], category: "클레임", claim_type: "cancel", listing_source_id: a.toss, listing_product_name: "이름", option_name: "옵션" }, `${t}_unlinked_claim`], ["클레임 종류 없이 클레임", { claim_id: a.cancel }, `${t}_claim_id`], ["판 음수", { shipment_id: a.shipment, order_revision: -1 }, "so_read_snapshot_task_facts|판 불일치"],
  ]);
  ok(`HF01 할 일의 값 ${counted}, 오류에 판매처 원문 없음`);

  // HF02 클레임 할 일: 원천과의 견줌, 연결되지 않은 클레임, 송장과 판
  const facts = "so_read_snapshot_task_facts", looseRevision = await revision(a.loose);
  counted = await table(T, more => claimTask(app, a, root, more), [
    ["취소", {}], ["취소 상태", { claim_state: "출고됨", claim_shipped: true }], ["교환", { target_id: a.exchange, claim_type: "exchange", claim_state: "재발송대기" }],
    ...["cancel_before_shipping", "cancel_while_sending", "already_shipped", "canceled_shipment", "claim_check", "collection_notice", "collection_delayed", "marketplace_processing"].map((claim_task): Case => [`종류 ${claim_task}`, { claim_task }]),
    ["이미 출고됨과 판매처의 발송", { claim_task: "already_shipped", marketplace_dispatched: true }], ...["none", "stopped", "shipped"].map((replacement_state): Case => [`재발송 ${replacement_state}`, { target_id: a.exchange, claim_type: "exchange", claim_task: "claim_check", replacement_state }]),
    ["송장과 판", { shipment_id: a.shipment, order_revision: everyFact.order_revision }], ["다른 상품의 할 일에 연결된 클레임", {}],
  ], [
    ["대상이 클레임인데 claim_id", { claim_id: a.cancel }, `${t}_claim_id`], ["모르는 종류", { claim_task: "etc" }, `${T}_claim_task_check`], ["원천과 다른 종류", { claim_type: "return" }, `${facts}|클레임 값과 원천 불일치`], ["원천과 다른 상태", { claim_state: "감지됨" }, `${facts}|클레임 값과 원천 불일치`],
    ["다른 종류에 판매처의 발송", { claim_task: "claim_check", marketplace_dispatched: true }, `${t}_claim_task`], ["종류를 모르는데 판매처의 발송", { marketplace_dispatched: false }, `${t}_claim_task`], ["취소에 재발송", { claim_task: "claim_check", replacement_state: "none" }, `${t}_claim_task`], ["회수 안내에 재발송", { target_id: a.exchange, claim_type: "exchange", claim_task: "collection_notice", replacement_state: "none" }, `${t}_claim_task`], ["모르는 재발송", { target_id: a.exchange, claim_type: "exchange", claim_task: "claim_check", replacement_state: "etc" }, `${T}_replacement_state_check`],
    ["송장만", { shipment_id: a.shipment }, `${facts}|송장과 상품주문의 판 불일치`], ["판만", { order_revision: 0 }, `${t}_shipment`], ["옛 판", { shipment_id: a.shipment, order_revision: Number(everyFact.order_revision) + 1 }, `${facts}|판 불일치`], ["다른 주문의 송장", { shipment_id: a.looseShipment, order_revision: everyFact.order_revision }, `${facts}|판 불일치`], ["다른 판매자의 송장", { shipment_id: b.shipment, order_revision: everyFact.order_revision }, `${facts}|판 불일치`],
    ["클레임에 주문한 날", { ordered_at: hour }, `${t}_ordered`], ["클레임이 아닌 종류의 관계", { relation: "unlinked_claim", product_ids: [] }, `${facts}|상품에 연결된 주문의 클레임`],
  ]);
  const looseCount = await table(T, more => looseTask(app, a, root, more), [["연결되지 않은 클레임", {}], ["서버가 넣은 이름은 원천으로 덮음", { listing_product_name: "지어낸 이름", listing_source_id: a.source, option_name: "지어낸 옵션" }], ["송장과 판", { shipment_id: a.looseShipment, order_revision: looseRevision }], ["상품 관계로 저장", { relation: "product", product_ids: [a.product] }], ["옵션이 비어 있고 줄은 뒤에 연결됨", { target_id: a.unsetClaim }]],
    [["옵션도 연결도 있고 상품이 다름", { target_id: a.movedClaim }, `${facts}|상품에 연결된 주문의 클레임`], ["판 없는 연결되지 않은 클레임", { facts_version: null, claim_type: null }, `${t}_unlinked_claim`], ["종류 없는 연결되지 않은 클레임", { claim_type: null }, `${t}_unlinked_claim`], ["다른 구분", { category: "송장" }, `${t}_unlinked_claim`], ["걸린 상품이 있음", { product_ids: [a.product] }, `${T}_check1`], ["상품 관계에 판매처 이름", { relation: "product", product_ids: [a.product], listing_source_id: a.toss, listing_product_name: "이름", option_name: "옵션" }, `${T}_frozen_names`]]);
  const orderClaim = await table(T, more => orderTask(app, a, root, more), [["취소된 주문 출고의 클레임", { claim_type: "cancel", claim_state: "출고됨", claim_id: a.cancel, shipment_id: a.shipment, order_revision: everyFact.order_revision }]],
    [["다른 주문의 클레임", { claim_type: "return", claim_id: a.looseClaim }, `${facts}|클레임과 상품주문 불일치`], ["다른 판매자의 클레임", { claim_type: "cancel", claim_id: b.cancel }, `${facts}|할 일의 클레임 없음|23503`], ["클레임과 다른 종류", { claim_type: "exchange", claim_id: a.cancel }, `${facts}|클레임 값과 원천 불일치`], ["송장만", { shipment_id: a.shipment }, `${facts}|판 불일치`]]);
  for (const [column, value, constraint] of [["detail_supplier_id", b.supplier, `${t}_detail_supplier`]] as const) assert.equal((await attempt(app, () => orderTask(app, a, root, { [column]: value })))?.constraint, constraint);
  // 재고 품절의 원인. 거래처가 든 품절만 급하고 기한이 있다(R401). 근거는 예외 행이고, 읽기 판정한 급한 품절은 전부터 있던 규칙이 막는다.
  const s = `${t}_stock`, own = ["own"], partner = ["trading_partner"], both = ["own", "trading_partner"], calm = {}, hot = { urgent: true, due_at: hour }, timed = { due_at: hour }, rush = { urgent: true };
  const stock = (more: Row) => orderTask(app, a, root, { action_key: "inventory_out_of_stock", target_kind: "sale_option", target_id: a.option, ...more });
  const stockCount = await table(T, stock, [
    ...[partner, both].flatMap((stock_causes): Case[] => [calm, hot, timed, rush].map((more, n): Case => [`${stock_causes} ${n}`, { stock_causes, ...more }])), ["내 재고, 급하지 않음", { stock_causes: own }], ["원인을 모름, 급하지 않음", {}], ["원인을 모르는 옛 서버", { facts_version: null }], ["원인을 아는 읽기 판정", { stock_causes: partner, derived_on_read: true, exception_ids: [] }],
  ], [
    ...[own, null].flatMap((stock_causes): Bad[] => [hot, timed, rush].map((more, n): Bad => [`${stock_causes} ${n}`, { stock_causes, ...more }, s])), ["옛 서버의 급한 품절", { facts_version: null, ...hot }, s],
    ["다른 할 일의 원인", { action_key: "inventory_low_stock", stock_causes: own }, s], ["빈 배열", { stock_causes: [] }, s], ["겹친 값", { stock_causes: ["own", "own"] }, s], ["뒤집힌 순서", { stock_causes: ["trading_partner", "own"], ...hot }, s], ["모르는 원인", { stock_causes: ["trading_partner", "etc"], ...hot }, s], ["NULL이 든 배열", { stock_causes: ["trading_partner", null], ...hot }, s],
    ["판 없이 원인", { facts_version: null, stock_causes: partner }, `${t}_facts_known`], ["읽기 판정한 급한 품절", { stock_causes: partner, derived_on_read: true, exception_ids: [], ...rush }, `${T}_catalog_target`], ["읽기 판정한 품절의 기한", { stock_causes: partner, derived_on_read: true, exception_ids: [], ...timed }, `${T}_catalog_target`],
  ]);
  const frozenName = async (key: string) => (await app.query("SELECT listing_source_id source,listing_external_product_id external,listing_product_name name,option_name option FROM read_snapshot_tasks WHERE id=$1", [key])).rows[0];
  assert.deepEqual(await frozenName(await looseTask(app, a, root, { listing_product_name: "지어낸 이름", listing_source_id: a.source, option_name: "지어낸 옵션" })), { source: a.toss, external: "P-2", name: SECRET, option: "끊긴 옵션" });
  await app.query("ROLLBACK");
  ok(`HF02 재고 품절의 원인 ${stockCount}`);
  ok(`HF02 클레임 할 일 ${counted}, 연결되지 않은 클레임 ${looseCount}, 주문 대상의 클레임 ${orderClaim}`);

  // HF03 빠진 주문
  const X = "read_snapshot_excluded_orders", x = "read_snapshot_excluded", xg = "so_read_snapshot_excluded_guard", now = new Date().toISOString(), listed = { product_id: null };
  await begin(app, a); const many = await home(app, a, { excluded_order_count: 1 }, [a.product, a.other]), task = await orderTask(app, a, many.root), away = await home(app, a, { excluded_order_count: 0 }, [a.product]);
  const planned = await a.kst(0, "23:59"), ended = { ended_confirmed_at: now };
  const drifting: [string, Row][] = [["marketplace_canceled", ended], ["marketplace_shipped", ended], ["cancel_requested", {}], ["exchange_check", {}]];
  // 기다리는 주문의 까닭. 이미 나갔을 수 있는 차수에서 빠진 주문은 연결을 바꾸거나 끊어도 옛 옵션 그대로다.
  const waiting: [string, Row][] = [...["recheck_failed", "missing_supplier", "supply_connection_removed", "supply_product_changed", "supply_out_of_stock"].map((reason): [string, Row] => [reason, {}]), ["template_required_empty", { missing_columns: ["가"] }]];
  counted = await table(X, more => excluded(app, a, many.root, more), [
    ["끝난 취소", { reason: "marketplace_canceled", ...ended }], ["끝난 발송", { reason: "marketplace_shipped", ...ended }], ["연결 없는 끝난 취소", { reason: "marketplace_canceled", ...ended, order_item_id: a.loose, ...listed }],
    ...["cancel_requested", "exchange_check", "recheck_failed", "missing_supplier", "supply_connection_removed", "supply_product_changed", "supply_out_of_stock"].map((reason): Case => [reason, { reason }]), ["연결 필요", { reason: "mapping_required", order_item_id: a.loose, ...listed }], ["직접 주문", { order_item_id: a.item }], ["직접 주문의 재조회 실패", { reason: "recheck_failed", order_item_id: a.item }], ["옵션 없는 직접 주문", { reason: "mapping_required", order_item_id: a.bare, ...listed }],
    ["빠진 칸", { reason: "template_required_empty", missing_columns: ["받는 곳", "열 3"] }], ["빠진 칸의 순서는 서버의 순서", { reason: "template_required_empty", missing_columns: ["하", "가"] }],
    ["할 일 있음", { task_state: "available", task_id: task }], ["할 일을 모름", { task_state: "uncollected" }], ["차수", { batch_id: a.today }], ["차수와 시각", { batch_id: a.today, scheduled_at: planned }], ["제외 기록 없이 발주 줄만 있는 차수", { order_item_id: a.item, batch_id: a.batch }],
    ...waiting.flatMap(([reason, more]): Case[] => [[`${reason}, 연결을 바꾼 주문의 옵션 상품`, { reason, ...more, order_item_id: a.moved, product_id: a.other }], [`${reason}, 연결을 끊은 주문의 옵션 상품`, { reason, ...more, order_item_id: a.loose }], [`${reason}, 지금 연결의 상품`, { reason, ...more, order_item_id: a.moved }]]),
    // 옵션이 비었거나 옛것일 수 있는 네 까닭: 지금 연결의 상품, 주문의 옵션 상품, 옵션이나 연결이 없을 때의 NULL
    ...drifting.flatMap(([reason, more]): Case[] => [[`${reason}, 지금 연결의 상품`, { reason, ...more, order_item_id: a.moved }], [`${reason}, 주문의 옵션 상품`, { reason, ...more, order_item_id: a.moved, product_id: a.other }], [`${reason}, 연결을 끊은 주문의 옵션 상품`, { reason, ...more, order_item_id: a.loose }], [`${reason}, 연결을 끊은 주문에 상품 없음`, { reason, ...more, order_item_id: a.loose, ...listed }],
      [`${reason}, 옵션 없는 주문에 상품 없음`, { reason, ...more, order_item_id: a.unset, ...listed }], [`${reason}, 옵션 없는 주문에 지금 연결의 상품`, { reason, ...more, order_item_id: a.unset }]]),
  ], [
    ["모르는 까닭", { reason: "etc" }, `${X}_reason_check`], ["모르는 할 일 상태", { task_state: "etc" }, `${X}_task_state_check`],
    ["끝난 때 없는 끝난 취소", { reason: "marketplace_canceled" }, `${x}_ended`], ["끝나지 않았는데 끝난 때", ended, `${x}_ended`], ["끝났는데 할 일 있음", { reason: "marketplace_shipped", ...ended, task_state: "available", task_id: task }, `${x}_ended`], ["끝났는데 할 일을 모름", { reason: "marketplace_canceled", ...ended, task_state: "uncollected" }, `${x}_ended`],
    ["어제 끝남", { reason: "marketplace_canceled", ended_confirmed_at: await a.kst(-1, "23:59:59.999999") }, `${xg}|오늘 끝난 것을 확인한 주문`], ["내일 끝남", { reason: "marketplace_canceled", ended_confirmed_at: await a.kst(1, "00:00") }, `${xg}|오늘 끝난 것을 확인한 주문`], ...inf.map((at): Bad => [`끝난 때 ${at}`, { reason: "marketplace_canceled", ended_confirmed_at: at }, `${xg}|오늘 끝난 것을 확인한 주문`]),
    ...["missing_supplier", "supply_connection_removed", "supply_product_changed", "supply_out_of_stock"].map((reason): Bad => [`상품 없는 ${reason}`, { reason, order_item_id: a.loose, ...listed }, `${x}_product`]), ["상품 없는 빠진 칸", { reason: "template_required_empty", missing_columns: ["가"], order_item_id: a.loose, ...listed }, `${x}_product`],
    ["연결된 주문에 상품 없음", listed, `${xg}|연결된 주문의 상품`], ["연결 필요, 연결을 끊은 주문의 옵션 상품", { reason: "mapping_required", order_item_id: a.loose }, `${xg}|빠진 주문과 상품 불일치`],
    ...drifting.flatMap(([reason, more]): Bad[] => [[`${reason}, 옵션도 연결도 아닌 상품`, { reason, ...more, order_item_id: a.moved, product_id: a.third }, `${xg}|빠진 주문과 상품 불일치`], [`${reason}, 옵션 없는 주문에 다른 상품`, { reason, ...more, order_item_id: a.unset, product_id: a.other }, `${xg}|빠진 주문과 상품 불일치`], [`${reason}, 옵션도 연결도 있는데 상품 없음`, { reason, ...more, order_item_id: a.moved, ...listed }, `${xg}|연결된 주문의 상품`]]),
    ...waiting.flatMap(([reason, more]): Bad[] => [[`${reason}, 옵션도 연결도 아닌 상품`, { reason, ...more, order_item_id: a.moved, product_id: a.third }, `${xg}|빠진 주문과 상품 불일치`], [`${reason}, 연결이 있는데 상품 없음`, { reason, ...more, order_item_id: a.moved, ...listed }, `${xg}|연결된 주문의 상품`], [`${reason}, 옵션은 없고 연결이 있는데 상품 없음`, { reason, ...more, order_item_id: a.unset, ...listed }, `${xg}|연결된 주문의 상품`]]),
    ["연결 필요, 연결된 줄에 상품 없음", { reason: "mapping_required", order_item_id: a.unset, ...listed }, `${xg}|연결된 주문의 상품`], ["연결 필요, 연결을 바꾼 주문의 옵션 상품", { reason: "mapping_required", order_item_id: a.moved, product_id: a.other }, `${xg}|빠진 주문과 상품 불일치`],
    ["옵션 있는 직접 주문에 상품 없음", { reason: "mapping_required", order_item_id: a.item, ...listed }, `${xg}|연결된 주문의 상품`], ["다른 상품", { product_id: a.other }, `${xg}|빠진 주문과 상품 불일치`], ["다른 판매자의 주문", { order_item_id: b.linked }, `${xg}|빠진 상품주문 없음|23503`],
    ["빠진 칸 없음", { reason: "template_required_empty" }, `${x}_columns`], ["다른 까닭에 빠진 칸", { missing_columns: ["가"] }, `${x}_columns`], ...([["빈 배열", []], ["빈 글자", [""]], ["공백", ["가", " \u3000"]], ["겹침", ["가", "가"]], ["NULL", ["가", null]]] as [string, unknown[]][]).map(([label, missing_columns]): Bad => [`빠진 칸 ${label}`, { reason: "template_required_empty", missing_columns }, `${xg}|빠진 칸 이름 위반`]),
    ["할 일 없이 있음", { task_state: "available" }, `${x}_task`], ["없는데 할 일", { task_id: task }, `${x}_task`],
    ["차수 없이 시각", { scheduled_at: planned }, `${x}_batch`], ["차수와 다른 시각", { batch_id: a.today, scheduled_at: now }, `${xg}|예정 시각 불일치`], ["내일의 차수", { batch_id: a.tomorrow }, `${xg}|내일 이후 차수`], ["이 주문이 없던 차수", { batch_id: a.batch }, `${xg}|이 주문이 들었던 차수`], ["다른 판매자의 차수", { batch_id: b.today }, `${xg}|이 주문이 들었던 차수`],
  ]);
  await excluded(app, a, many.root); guard(await attempt(app, () => excluded(app, a, many.root, { order_item_id: a.item })), "23514", "so_read_snapshot_excluded_limit", "확인한 수보다 많은");
  assert.equal((await attempt(app, () => excluded(app, a, many.root)))?.constraint, `${x}_once`);
  guard(await attempt(app, () => excluded(app, a, away.root)), "23514", "so_read_snapshot_excluded_limit", "확인한 수보다 많은"); await app.query("ROLLBACK");
  // 이 snapshot에 없는 상품과 할 일
  await begin(app, a); const bare = await home(app, a, { excluded_order_count: 2 }), full = await home(app, a, { excluded_order_count: 1 }, [a.product]), foreign = await orderTask(app, a, full.root);
  const late = async (more: Row) => (await attempt(app, async () => { await excluded(app, a, bare.root, more); await immediate(app); }))?.constraint;
  assert.equal(await late({}), `${x}_product_fk`); assert.equal(await late({ order_item_id: a.loose, ...listed, task_state: "available", task_id: foreign }), `${x}_task_fk`);
  await app.query("ROLLBACK");
  ok(`HF03 빠진 주문 ${counted}, 확인한 수를 넘는 행과 이 스냅샷에 없는 상품·할 일을 거부`);

  // HF04 확인한 수와 행 수, 미룬 검사의 우회
  const commit = async (count: number | null, rows: number, before = "") => {
    await begin(app, a); const { root } = await home(app, a, { excluded_order_count: count }, [a.product]);
    const r = await outcome((async () => { if (before) await app.query(before); if (rows > 0) await excluded(app, a, root); if (rows > 1) await excluded(app, a, root, { order_item_id: a.item }); await app.query("COMMIT"); })());
    if (r.error) await app.query("ROLLBACK"); return r.error as Refused;
  };
  for (const [count, rows] of [[null, 0], [0, 0], [1, 1], [2, 2]] as const) assert.equal(await commit(count, rows), undefined, `${count} ${rows}`);
  for (const [count, rows] of [[1, 0], [2, 1]] as const) guard(await commit(count, rows), "23514", "so_read_snapshot_excluded_total", "행 수 불일치");
  guard(await commit(null, 1), "23514", xg, "모두 확인한 홈 snapshot"); guard(await commit(1, 2), "23514", "so_read_snapshot_excluded_limit", "확인한 수보다 많은");
  // 검사를 먼저 돌려 행을 나중에 더하거나 빼지 못한다
  guard(await commit(1, 1, "SET CONSTRAINTS ALL IMMEDIATE"), "23514", "so_read_snapshot_excluded_total", "행 수 불일치"); guard(await commit(0, 1, "SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED"), "23514", "so_read_snapshot_excluded_limit", "확인한 수보다 많은");
  await begin(app, a); assert.equal((await attempt(app, () => home(app, a, { excluded_order_count: -1 })))?.constraint, "read_snapshots_excluded_order_count");
  assert.equal((await attempt(app, () => app.query("INSERT INTO read_snapshots(seller_id,actor_user_id,visibility_digest,kind,request_fingerprint_salt,excluded_order_count) VALUES($1,$2,sha256('x'),'connection_rows',sha256('y'),0)", [a.seller, a.user])))?.constraint, "read_snapshots_excluded_order_count", "홈이 아닌 root의 수"); await app.query("ROLLBACK");
  ok("HF04 확인하지 못함(NULL)·0·1·2는 저장, 수와 행이 다르면 commit에서 거부, SET CONSTRAINTS IMMEDIATE로도 넘기지 못함");

  // HF05 저장한 뒤의 변경, 늦은 추가, 앱의 권한, 다른 판매자
  await begin(app, a); const kept = await home(app, a, { excluded_order_count: 2 }, [a.product]), keptTask = await orderTask(app, a, kept.root, everyFact); const keptClaim = await looseTask(app, a, kept.root);
  await excluded(app, a, kept.root, { task_state: "available", task_id: keptTask, batch_id: a.today }); await excluded(app, a, kept.root, { order_item_id: a.loose, ...listed, reason: "mapping_required" }); await app.query("COMMIT");
  const stored = async (key = kept.root) => (await db.query("SELECT (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM read_snapshot_tasks x WHERE snapshot_id=$1) t,(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM read_snapshot_excluded_orders x WHERE snapshot_id=$1) x,(SELECT to_jsonb(s) FROM read_snapshots s WHERE id=$1) r", [key])).rows[0], frozen = await stored();
  const looseRow = (frozen.x as Row[]).find(r => r.order_item_id === a.loose)!, linkedRow = (frozen.x as Row[]).find(r => r.order_item_id === a.linked)!;
  assert.deepEqual([looseRow.listing_source_id, looseRow.listing_external_product_id, looseRow.listing_product_name, looseRow.option_name], [a.toss, "P-2", SECRET, "끊긴 옵션"]); assert.deepEqual([linkedRow.listing_source_id, linkedRow.option_name, new Date(linkedRow.scheduled_at as string).getTime()], [null, null, new Date(planned).getTime()]);
  const changes = ["UPDATE read_snapshot_excluded_orders SET task_state=task_state", "UPDATE read_snapshot_excluded_orders SET reason='recheck_failed'", "UPDATE read_snapshot_tasks SET badge_kind=NULL", "UPDATE read_snapshot_tasks SET shipment_id=NULL,order_revision=NULL"];
  for (const sql of changes) {
    await begin(app, a); const byApp = await attempt(app, () => app.query(`${sql} WHERE snapshot_id=$1`, [kept.root])); assert.equal(byApp?.code, "42501", sql); await app.query("ROLLBACK");
    await begin(db, a, "sellerorder_owner"); guard(await attempt(db, () => db.query(`${sql} WHERE snapshot_id=$1`, [kept.root])), "23514", sql.includes("excluded") ? xg : "so_read_snapshot_guard", "읽기 snapshot 변경 금지"); await db.query("ROLLBACK");
  }
  await begin(db, a, "sellerorder_owner"); guard(await attempt(db, () => db.query("UPDATE read_snapshots SET excluded_order_count=3 WHERE id=$1", [kept.root])), "23514", "so_read_snapshot_guard", "읽기 snapshot 변경 금지"); await db.query("ROLLBACK");
  await begin(app, a); assert.equal((await attempt(app, () => app.query("DELETE FROM read_snapshot_excluded_orders")))?.code, "42501"); guard(await attempt(app, () => excluded(app, a, kept.root, { order_item_id: a.item })), "23514", xg, "늦은 추가 금지"); await app.query("ROLLBACK");
  const seen = async (who: { seller: string | null; user: string }) => { await begin(app, who); const n = (await app.query("SELECT (SELECT count(*)::int FROM read_snapshot_excluded_orders WHERE snapshot_id=$1) x,(SELECT count(*)::int FROM read_snapshot_tasks WHERE snapshot_id=$1) t", [kept.root])).rows[0]; await app.query("ROLLBACK"); return n; };
  assert.deepEqual([await seen(a), await seen(b), await seen({ seller: a.seller, user: b.user }), await seen({ seller: b.seller, user: a.user })], [{ x: 2, t: 2 }, { x: 0, t: 0 }, { x: 0, t: 0 }, { x: 0, t: 0 }]);
  await begin(app, b); guard(await attempt(app, () => excluded(app, a, kept.root)), "42501", xg, "현재 seller snapshot 필요"); guard(await attempt(app, () => excluded(app, b, kept.root, {})), "23503", xg, "같은 seller snapshot 필요"); await app.query("ROLLBACK");
  await begin(app, { seller: a.seller, user: b.user }); guard(await attempt(app, () => excluded(app, a, kept.root)), "42501", xg, "현재 읽기 행위자 필요"); await app.query("ROLLBACK");
  for (const role of ["sellerorder_auth", "sellerorder_connector", "sellerorder_delivery", "sellerorder_cleanup"]) assert.equal((await db.query("SELECT has_table_privilege($1,'read_snapshot_excluded_orders','SELECT,INSERT,UPDATE,DELETE') p", [role])).rows[0].p, false, role);
  assert.deepEqual(await stored(), frozen); ok(`HF05 저장 뒤 변경 ${changes.length + 1}종과 늦은 추가를 거부, 다른 판매자와 다른 행위자는 0행, 다른 역할은 권한 없음`);

  // HF06 "오늘"은 clock이 아니라 as_of의 한국 날짜다. 시계를 옮길 수 없으므로 root의 as_of를 하루 뒤로 옮겨 자정을 넘긴 때처럼 두 날짜를 다르게 만든다.
  await begin(db, a, "sellerorder_owner"); const midnight = (await home(db, a, { excluded_order_count: 1 }, [a.product])).root;
  await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await db.query("UPDATE read_snapshots SET as_of=as_of+interval '1 day',expires_at=expires_at+interval '1 day',forget_at=forget_at+interval '1 day' WHERE id=$1", [midnight]); await db.query("SET LOCAL session_replication_role=origin; SET LOCAL ROLE sellerorder_owner");
  const endedOn = async (days: number) => { const more = { reason: "marketplace_canceled", ended_confirmed_at: await a.kst(days, "12:00") }; return attempt(db, () => excluded(db, a, midnight, more)); };
  for (const days of [0, 2]) guard(await endedOn(days), "23514", xg, "오늘 끝난 것을 확인한 주문"); assert.equal(await endedOn(1), undefined);
  assert.equal(await attempt(db, () => excluded(db, a, midnight, { batch_id: a.tomorrow })), undefined, "as_of의 날짜인 차수"); await db.query("ROLLBACK");
  ok("HF06 끝난 날과 차수의 날은 as_of의 한국 날짜로 판정. clock의 오늘이라도 as_of의 날짜가 아니면 거부");

  // HF07 두 세션: 서버가 주문을 읽은 뒤 다른 세션이 송장과 주문을 바꾸고 commit해도, 읽은 때의 송장과 판이 함께 저장된다.
  const pair = "SELECT i.mutation_revision::text r,h.id s FROM order_items i JOIN fulfillment_runs f ON f.seller_id=i.seller_id AND f.order_item_id=i.id JOIN shipments h ON h.seller_id=f.seller_id AND h.fulfillment_id=f.id AND h.superseded_at IS NULL WHERE i.id=$1";
  await begin(app, a); const race = await home(app, a, {}, [a.product]), read = (await app.query(pair, [a.linked])).rows; assert.equal(read.length, 1);
  await begin(other, a, "sellerorder_owner", "READ COMMITTED"); await other.query("UPDATE shipments SET superseded_at=clock_timestamp() WHERE id=$1", [a.shipment]); await a.ship(other, a.linkedRun, 2, "새 송장"); await other.query("COMMIT");
  const current = (await db.query(pair, [a.linked])).rows; assert(Number(current.at(-1)?.r) > Number(read[0].r), "판이 오르지 않음");
  const rows = [await claimTask(app, a, race.root, { claim_task: "already_shipped", shipment_id: read[0].s, order_revision: read[0].r }), await orderTask(app, a, race.root, { shipment_id: read[0].s, order_revision: read[0].r })];
  guard(await attempt(app, () => claimTask(app, a, race.root, { action_key: "fresh", shipment_id: read[0].s, order_revision: current.at(-1)!.r })), "23514", facts, "판 불일치"); await app.query("COMMIT");
  const held = (await db.query("SELECT t.order_revision::text r,h.tracking_number_raw n FROM read_snapshot_tasks t JOIN shipments h ON h.seller_id=t.seller_id AND h.id=t.shipment_id WHERE t.id=ANY($1::uuid[])", [rows])).rows; assert.deepEqual(held, [{ r: read[0].r, n: "옛 송장" }, { r: read[0].r, n: "옛 송장" }]);
  for (const set of ["carrier_code='다른'", "tracking_number_raw='다른'", "revision=9", "observed_at=now()", "created_at=now()"]) { await begin(db, a, "sellerorder_owner"); assert.equal((await attempt(db, () => db.query(`UPDATE shipments SET ${set} WHERE id=$1`, [a.shipment])))?.code, "23514", set); await db.query("ROLLBACK"); }
  await begin(app, a, "sellerorder_app", "READ COMMITTED"); assert.equal((await attempt(app, () => home(app, a)))?.code, "25001"); await app.query("ROLLBACK");
  // 새로 읽는 홈: 지금 판에는 지금 송장만 짝이다.
  await begin(app, a); const fresh = await home(app, a, {}, [a.product]), now7 = (await app.query(pair, [a.linked])).rows[0]; assert.notEqual(now7.s, a.shipment);
  for (const make of [claimTask, orderTask]) { guard(await attempt(app, () => make(app, a, fresh.root, { shipment_id: a.shipment, order_revision: now7.r })), "23514", facts, "판 불일치"); assert.equal(await attempt(app, () => make(app, a, fresh.root, { shipment_id: now7.s, order_revision: now7.r })), undefined, "지금 송장과 지금 판"); }
  await app.query("ROLLBACK");
  ok("HF07 읽은 뒤 다른 세션이 송장을 바꿔도 홈 저장이 끝나고 옛 송장과 옛 판이 함께 남음. 고쳐진 옛 송장은 지금 판과 저장되지 않음, READ COMMITTED는 25001");

  // HF08 스냅샷에 두는 열은 이 목록뿐이다. 받는 사람, 전화, 주소, 고객이 쓴 글, 칸에 적은 값은 넣지 않는다. 열을 더하면 이 목록도 고친다.
  const columns = async (name: string) => (await db.query("SELECT array_agg(attname::text ORDER BY attnum) n FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped", [name])).rows[0].n as string[];
  assert.deepEqual(await columns("read_snapshot_excluded_orders"), ["id", "seller_id", "snapshot_id", "order_item_id", "reason", "batch_id", "scheduled_at", "ended_confirmed_at", "product_id", "listing_source_id", "listing_external_product_id", "listing_product_name", "option_name", "missing_columns", "task_state", "task_id"]);
  const taskColumns = await columns("read_snapshot_tasks"); assert.deepEqual(taskColumns.slice(taskColumns.indexOf("facts_version"), taskColumns.indexOf("stock_causes") + 1), ["facts_version", "badge_kind", "deadline_kind", "due_date_only", "missing_fields", "ordered_at", "claim_type", "claim_state", "claim_shipped", "supplier_answer_state", "supplier_answer_result", "supplier_answered_at", "detail_supplier_id", "waiting_order_count", "earliest_shipping_due_at", "last_collected_at", "claim_task", "claim_id", "marketplace_dispatched", "replacement_state", "connection_check_reason", "shipment_id", "order_revision", "stock_causes"]);
  ok("HF08 T277-259에서 고정한 할 일 열 24개와 빠진 주문의 열 16개가 적어 둔 목록과 같음");

  // HF09 정리: 만료된 것과 남은 것이 섞여 있을 때
  await begin(app, a); const alive = await home(app, a, { excluded_order_count: 1 }, [a.product]); await excluded(app, a, alive.root, { task_state: "available", task_id: await orderTask(app, a, alive.root) }); await app.query("COMMIT");
  const aliveRows = await stored(alive.root), gone = [kept.root, kept.source, race.root, race.source]; await expire(db, gone);
  const purge = async (who: Shop) => { await begin(cleanup, who, "sellerorder_cleanup"); const n = (await cleanup.query("SELECT so_cleanup_read_snapshots(1000) n")).rows[0].n; await cleanup.query("COMMIT"); return n as number; };
  assert.equal(await purge(b), 0); assert.deepEqual((await stored()).x.length, 2); assert.equal(await purge(a), gone.length);
  const swept = await stored(); assert.deepEqual([swept.t, swept.x, swept.r.excluded_order_count, swept.r.payload_purged_at !== null], [null, null, null, true]); assert.deepEqual(await stored(alive.root), aliveRows, "만료 전 스냅샷은 그대로"); void keptClaim;
  ok("HF09 만료된 스냅샷의 할 일·빠진 주문·수를 지우고, 만료 전 스냅샷과 다른 판매자의 호출은 영향 없음");

  // HF10 5년 기록 파기: 만료 전 스냅샷이 있어도 그 주문의 할 일과 빠진 주문이 새 FK에 막히지 않고 함께 지워진다.
  const due = async (item: string) => { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE claims SET closed_at=now() WHERE order_item_id=$1", [item]); await db.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [item]); await db.query("COMMIT"); };
  const forget = async (who: Shop, item: string) => { await begin(db, who, "sellerorder_owner", "READ COMMITTED"); const r = await outcome((async () => { await db.query("SELECT so_purge_record_primitive('order_item',$1)", [item]); await db.query("SET CONSTRAINTS ALL IMMEDIATE"); })()); await db.query(r.error ? "ROLLBACK" : "COMMIT"); return r.error as Refused; };
  // 연결되지 않은 주문의 클레임 할 일(송장 포함)과 빠진 주문, 다른 주문의 할 일과 빠진 주문. shared면 다른 주문의 빠진 주문이 앞의 할 일을 가리킨다.
  const mixed = async (who: Shop, share: boolean) => {
    await begin(app, who); const made = await home(app, who, { excluded_order_count: 2 }, [who.product]), mine = await looseTask(app, who, made.root, { shipment_id: who.looseShipment, order_revision: await revision(who.loose) }), theirs = await orderTask(app, who, made.root);
    const sent = await orderTask(app, who, made.root, { target_id: who.loose, action_key: "canceled_shipment", category: "클레임", exception_ids: [], derived_on_read: false, listing_ids: [who.looseListing], claim_type: "return", claim_id: who.looseClaim });
    await excluded(app, who, made.root, { order_item_id: who.loose, ...listed, reason: "mapping_required", batch_id: who.today }); await excluded(app, who, made.root, { task_state: "available", task_id: share ? mine : theirs }); await app.query("COMMIT"); return { ...made, theirs, sent };
  };
  const apart = await mixed(b, false); await due(b.loose); assert.equal(await forget(b, b.loose), undefined, "만료 전 스냅샷이 있는 주문의 파기");
  const left = await stored(apart.root); assert.deepEqual([(left.t as Row[]).map(x => x.id), (left.x as Row[]).map(x => x.order_item_id), Number(left.r.excluded_order_count)], [[apart.theirs], [b.linked], 2], "다른 주문의 행은 남고 확인한 수는 그대로");
  const together = await mixed(a, true); await due(a.loose);
  const stuck = await forget(a, a.loose); assert.deepEqual([stuck?.code, stuck?.message.includes("공유 자식의 미도래 주문 참조")], ["55000", true]);
  await expire(db, [together.root, together.source]); assert.equal(await purge(a), 2); assert.equal(await forget(a, a.loose), undefined, "스냅샷을 정리한 뒤의 파기");
  assert.equal((await db.query("SELECT count(*)::int n FROM order_items WHERE id=ANY($1::uuid[])", [[a.loose, b.loose]])).rows[0].n, 0);
  ok("HF10 기록 파기가 할 일과 빠진 주문을 함께 지움. 다른 주문의 빠진 주문이 그 할 일을 가리키면 55000으로 미뤄지고 스냅샷을 정리한 뒤 이어짐");
} finally { await e.close(); await rm(through, { recursive: true }); }
