import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { registerFile } from "./file-asset-test.ts";
import { linkedOption, relink, withUnit } from "./order-link-fixture.ts";

// 이 스크립트는 합성 자료만 쓰는 전용 격리 DB 시험이다. 마지막 경합 자료는 DB 폐기로 정리한다.
const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/sellerorder-t27726-"));
const db = new pg.Client({ connectionString: url });
const id = randomUUID;
let passed = 0;
type Values = Record<string, unknown>;
async function insert(table: string, given: Values) {
  const values = await withUnit(db, table, given);
  if (table === "state_events" && values.domain === "fulfillment" && ["발송처리완료", "이행중단"].includes(String(values.to_state))) values.terminal_time_source = values.to_state === "이행중단" ? "channel" : "shipment_confirmation";
  const keys = Object.keys(values);
  return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, n) => `$${n + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
}
async function check(label: string, run: () => Promise<void>) {
  await run();
  process.stdout.write(`통과 ${++passed} ${label}\n`);
}
async function reject(code: string, run: () => Promise<unknown>) {
  await db.query("SAVEPOINT rejected");
  try {
    await run(); await flush();
  } catch (error) {
    await db.query("ROLLBACK TO SAVEPOINT rejected");
    assert.equal((error as { code: string }).code, code, (error as Error).message);
    return;
  }
  assert.fail(`SQLSTATE ${code} 거부 필요`);
}
async function flush() { await db.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED"); }
async function role(name: string, seller: string, run: () => Promise<void>) {
  await db.query(`SET LOCAL ROLE sellerorder_${name}`);
  await db.query("SELECT set_config('app.seller_id',$1,true)", [seller]);
  try { await run(); } catch (error) { await db.query("RESET ROLE").catch(() => undefined); throw error; }
  await db.query("RESET ROLE");
}
async function scalar(sql: string, values: unknown[] = []) { return (await db.query(sql, values)).rows[0].value; }
try {
  await db.connect();
  assert.match(await scalar("SELECT current_setting('server_version') value"), /^17\./);
  assert.equal(await scalar("SELECT current_setting('listen_addresses') value"), "");
  await db.query("BEGIN");
  const now = await scalar("SELECT clock_timestamp() value") as Date;
  async function owner() {
    const user = await insert("users", { auth_subject: id(), display_name: "합성" });
    for (const [n, kind] of ["terms", "privacy_processing", "feature_news"].entries()) {
      await insert("user_consent_events", { user_id: user, sequence: n + 1, consent_kind: kind, policy_version: "격리", action: n === 2 ? "decline" : "agree", occurred_at: now });
    }
    const seller = await insert("sellers", { owner_user_id: user, name: "합성", registered_at: now });
    await db.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [now, user]);
    const source = await insert("sales_sources", { seller_id: seller, kind: "manual", label: "합성" });
    return { user, seller, source };
  }
  const a = await owner(), b = await owner();
  await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]);
  async function event(table: string, target: string, domain: string, column: string, transition: string, from: string, to: string, at: Date, version: number) {
    await db.query(`UPDATE ${table} SET state=$1,version=$2 WHERE id=$3`, [to, version, target]);
    await insert("state_events", { seller_id: a.seller, domain, [column]: target, transition_id: transition, from_state: from, to_state: to, actor_type: "system", occurred_at: at, policy_revision: "원 사건 격리", correlation_id: id(), aggregate_version: version });
  }
  async function intake(created: string, state = "확인필요") {
    const at = new Date(created);
    const intakeId = await insert("intakes", { seller_id: a.seller, sales_source_id: a.source, intake_method: "paste", received_at: at, created_at: at, state: "접수됨", encrypted_original_text: Buffer.from("합성 PII") });
    await insert("intake_lines", { seller_id: a.seller, intake_id: intakeId, row_number: 1, quantity: 2, encrypted_recipient: Buffer.from("합성 PII"), field_errors: {}, field_confidence: {} });
    await event("intakes", intakeId, "intake", "intake_id", state === "확인필요" ? "TRN-INT-01" : "TRN-INT-07", "접수됨", state, at, 1);
    await flush();
    return intakeId;
  }
  await check("기간: UTC/KST·DST 경과 168/720시간·한국 달력 윤일 5년", async () => {
    for (const zone of ["UTC", "Asia/Seoul", "America/New_York"]) {
      await db.query("SELECT set_config('TimeZone',$1,true)", [zone]);
      assert.equal(await scalar("SELECT extract(epoch FROM (so_retention_hours('2026-03-07T12:00:00Z',168)-'2026-03-07T12:00:00Z'::timestamptz))::integer value"), 604800);
      assert.equal(await scalar("SELECT extract(epoch FROM (so_retention_hours('2026-03-07T12:00:00Z',720)-'2026-03-07T12:00:00Z'::timestamptz))::integer value"), 2592000);
      assert.equal((await scalar("SELECT so_retention_five_years('2028-02-29T01:00:00Z') value") as Date).toISOString(), "2033-02-28T01:00:00.000Z");
    }
  });
  await check("7일 >= / 입금 초과 >: 직전·정각·직후 및 확인된 결제대기 제외", async () => {
    for (const [delta, auto, payment] of [[-1, null, null], [0, "TRN-INT-10", null], [1, "TRN-INT-10", "TRN-INT-06"]] as const) {
      const instant = new Date(Date.parse("2026-12-08T01:00:00Z") + delta);
      assert.equal(await scalar("SELECT so_intake_discard_rule('확인필요',NULL,'2026-12-08T01:00Z',NULL,$1) value", [instant]), auto);
      assert.equal(await scalar("SELECT so_intake_discard_rule('결제대기','2026-12-01','2026-12-08T01:00Z','2026-12-08T01:00Z',$1) value", [instant]), payment);
    }
  });
  const expired = await intake("2018-12-01T01:00Z");
  const pending = await intake(now.toISOString());
  const sharedAsset = await insert("file_assets", { seller_id: a.seller, purpose: "intake", object_key: "synthetic-only", contains_pii: true, content_hash: "synthetic", inspection_state: "검사대기" });
  for (const target of [expired, pending]) await insert("asset_intakes", { seller_id: a.seller, asset_id: sharedAsset, intake_id: target });
  await check("만료 초안의 늦은 확인·구 writer·타 tenant·미도래 거부", async () => {
    await reject("23514", () => db.query("UPDATE intakes SET seller_confirmed_at=clock_timestamp() WHERE id=$1", [expired]));
    await role("app", a.seller, async () => {
      await reject("42501", () => db.query("UPDATE intakes SET state='폐기됨',version=version+1 WHERE id=$1", [expired]));
      await reject("42501", () => db.query("DELETE FROM intakes WHERE id=$1", [expired]));
      await reject("42501", () => db.query("SELECT so_purge_record('intake',$1)", [expired]));
      await reject("42501", () => db.query("UPDATE file_assets SET created_at='2010-01-01T00:00Z' WHERE id=$1", [sharedAsset]));
    });
    await role("owner", a.seller, () => reject("23514", () => db.query("UPDATE file_assets SET created_at='2010-01-01T00:00Z' WHERE id=$1", [sharedAsset])));
    await role("cleanup", b.seller, () => reject("42501", () => db.query("SELECT so_discard_intake($1,'auto')", [expired])));
    await role("cleanup", a.seller, () => reject("23514", () => db.query("SELECT so_discard_intake($1,'auto')", [pending])));
  });
  let firstEvent = "";
  await check("지연 자동 폐기 원 기한·사건/outbox 1개·재실행 동일 identity·금액/행 유지", async () => {
    await role("cleanup", a.seller, async () => { firstEvent = await scalar("SELECT so_discard_intake($1,'auto') value", [expired]); });
    await flush();
    const row = (await db.query("SELECT discarded_at,pii_purge_due_at,retention_base_at,record_purge_due_at,state_changed_at,discard_event_id FROM intakes WHERE id=$1", [expired])).rows[0];
    assert.equal(row.discarded_at.toISOString(), "2018-12-08T01:00:00.000Z");
    assert.equal(row.pii_purge_due_at.toISOString(), "2019-01-07T01:00:00.000Z");
    assert.equal(row.record_purge_due_at.toISOString(), "2024-01-07T01:00:00.000Z");
    assert.equal(row.state_changed_at.toISOString(), row.discarded_at.toISOString());
    await role("cleanup", a.seller, async () => assert.equal(await scalar("SELECT so_discard_intake($1,'auto') value", [expired]), firstEvent));
    assert.equal(await scalar("SELECT count(*)::integer value FROM outbox_events WHERE event_id=$1", [firstEvent]), 1);
    await reject("23505", () => db.query("INSERT INTO state_events(seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version) SELECT seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version FROM state_events WHERE id=$1", [firstEvent]));
    assert.equal(await scalar("SELECT count(*)::integer value FROM orders WHERE intake_id=$1", [expired]), 0);
    assert.equal(await scalar("SELECT quantity value FROM intake_lines WHERE intake_id=$1", [expired]), 2);
  });
  await check("저장된 PII/5년 기한의 후보 조회: 직전 제외·정각/직후 포함", async () => {
    for (const column of ["pii_purge_due_at", "record_purge_due_at"]) {
      const due = await scalar(`SELECT ${column} value FROM intakes WHERE id=$1`, [expired]) as Date;
      for (const delta of [-1, 0, 1]) {
        const included = await scalar(`SELECT EXISTS(SELECT 1 FROM intakes WHERE id=$1 AND ${column}<=$2) value`, [expired, new Date(due.getTime() + delta)]);
        assert.equal(included, delta >= 0);
      }
    }
  });
  await check("PII 제거 원자성·재실행·재기록 거부·원 시계 불변", async () => {
    await db.query("SAVEPOINT partial_failure");
    await role("cleanup", a.seller, async () => { await db.query("SELECT so_purge_pii('intake',$1)", [expired]); });
    await db.query("ROLLBACK TO SAVEPOINT partial_failure");
    assert.equal(await scalar("SELECT encrypted_original_text IS NOT NULL value FROM intakes WHERE id=$1", [expired]), true);
    assert.equal(await scalar("SELECT retention_fixed_at IS NULL value FROM file_assets WHERE id=$1", [sharedAsset]), true);
    let step = "";
    await role("cleanup", a.seller, async () => {
      step = await scalar("SELECT so_purge_pii('intake',$1) value", [expired]);
      assert.equal(await scalar("SELECT so_purge_pii('intake',$1) value", [expired]), step);
    });
    await flush();
    assert.equal(await scalar("SELECT count(*)::integer value FROM intake_lines WHERE intake_id=$1 AND encrypted_recipient IS NOT NULL", [expired]), 0);
    await reject("23514", () => db.query("UPDATE intake_lines SET encrypted_recipient=decode('00','hex') WHERE intake_id=$1", [expired]));
    await role("owner", a.seller, () => reject("23514", () => db.query("UPDATE intakes SET discarded_at=clock_timestamp() WHERE id=$1", [expired])));
    await role("app", a.seller, () => reject("42501", () => db.query("UPDATE intakes SET pii_purged_at=NULL WHERE id=$1", [expired])));
  });
  await check("폐기 후 늦은 AI/결제의 주문 INSERT를 DB에서 거부", async () => {
    await reject("23514", () => insert("orders", { seller_id: a.seller, sales_source_id: a.source, external_order_id: id(), origin: "manual", ordered_at: now, intake_id: expired }));
  });
  await check("수동 폐기는 DB 수용 시각·입금 지연 폐기는 원 payment_due_at+30일", async () => {
    const manual = await intake(now.toISOString());
    const before = await scalar("SELECT clock_timestamp() value") as Date;
    await role("app", a.seller, async () => { await db.query("SELECT so_discard_intake_manual($1)", [manual]); });
    await flush();
    const accepted = await scalar("SELECT discarded_at value FROM intakes WHERE id=$1", [manual]) as Date;
    assert(accepted >= before && accepted <= new Date());
    await db.query("SAVEPOINT late_manual");
    const late = await intake("2018-12-01T01:00Z");
    await role("app", a.seller, async () => { await db.query("SELECT so_discard_intake_manual($1)", [late]); });
    await flush();
    assert.equal(await scalar("SELECT discarded_at=auto_discard_due_at AND discard_reason='TRN-INT-10' value FROM intakes WHERE id=$1", [late]), true);
    assert.equal(await scalar("SELECT count(*)::integer value FROM outbox_events o JOIN state_events e ON e.id=o.event_id WHERE e.intake_id=$1 AND o.topic='intake.auto_discarded'", [late]), 1);
    await db.query("ROLLBACK TO SAVEPOINT late_manual");
    const payment = await intake("2020-01-01T00:00Z", "결제대기");
    await db.query("UPDATE intakes SET seller_confirmed_at='2020-01-01T00:00Z',payment_due_at='2020-01-03T00:00Z' WHERE id=$1", [payment]);
    await role("cleanup", a.seller, async () => {
      await reject("23514", () => db.query("SELECT so_discard_intake($1,'auto')", [payment]));
      await db.query("SELECT so_discard_intake($1,'payment')", [payment]);
    });
    await flush();
    assert.equal((await scalar("SELECT pii_purge_due_at value FROM intakes WHERE id=$1", [payment]) as Date).toISOString(), "2020-02-02T00:00:00.000Z");
  });
  await check("객체 부분 실패는 locator 보존·재시도 완료·공용 원본 최솟값", async () => {
    const asset = sharedAsset;
    await role("app", a.seller, async () => assert.equal(await scalar("SELECT count(*)::integer value FROM file_assets WHERE id=$1", [asset]), 0));
    await role("cleanup", a.seller, async () => {
      const step = await scalar("SELECT so_prepare_asset_purge($1) value", [asset]);
      await db.query("SELECT so_finish_asset_purge($1,'OBJECT_UNAVAILABLE')", [step]);
      assert.equal(await scalar("SELECT state value FROM retention_steps WHERE id=$1", [step]), "failed");
      assert.equal(await scalar("SELECT object_key value FROM file_assets WHERE id=$1", [asset]), "synthetic-only");
      await db.query("SELECT so_finish_asset_purge($1,NULL)", [step]);
      await db.query("SELECT so_finish_asset_purge($1,NULL)", [step]);
    });
    assert.equal(await scalar("SELECT object_key IS NULL AND deleted_at IS NOT NULL value FROM file_assets WHERE id=$1", [asset]), true);
    const restoredCopy = await insert("file_assets", { seller_id: a.seller, purpose: "synthetic-copy", object_key: "synthetic-copy", contains_pii: true, content_hash: "synthetic-copy", inspection_state: "검사대기" });
    await insert("asset_intakes", { seller_id: a.seller, asset_id: restoredCopy, intake_id: expired });
    await role("cleanup", a.seller, async () => {
      await db.query("SELECT so_purge_pii('intake',$1)", [expired]);
      const step = await scalar("SELECT so_prepare_asset_purge($1) value", [restoredCopy]);
      await db.query("SELECT so_finish_asset_purge($1,NULL)", [step]);
    });
    assert.equal((await scalar("SELECT delete_due_at value FROM file_assets WHERE id=$1", [restoredCopy]) as Date).toISOString(), "2019-01-07T01:00:00.000Z");
    let legacyDeleted = "";
    await role("owner", a.seller, async () => { legacyDeleted = await insert("file_assets", { seller_id: a.seller, purpose: "synthetic-legacy", contains_pii: true, content_hash: "synthetic-legacy", inspection_state: "파기됨", delete_due_at: "2019-01-07T01:00Z", deleted_at: "2019-01-08T01:00Z" }); });
    await insert("asset_intakes", { seller_id: a.seller, asset_id: legacyDeleted, intake_id: expired });
    await role("cleanup", a.seller, async () => { await db.query("SELECT so_purge_pii('intake',$1)", [expired]); });
    await role("owner", a.seller, () => reject("55000", () => db.query("SELECT so_purge_record_primitive('intake',$1)", [expired])));
    await role("cleanup", a.seller, async () => {
      const step = await scalar("SELECT so_prepare_asset_purge($1) value", [legacyDeleted]);
      await db.query("SELECT so_finish_asset_purge($1,NULL)", [step]);
    });
    assert.equal((await scalar("SELECT deleted_at value FROM file_assets WHERE id=$1", [legacyDeleted]) as Date).toISOString(), "2019-01-08T01:00:00.000Z");
  });
  await check("불변 사건 임의 삭제/가짜 temp 우회 거부·GAP-11 실행 차단", async () => {
    await role("cleanup", a.seller, async () => {
      await reject("55000", () => db.query("SELECT so_purge_account()"));
      await reject("55000", () => db.query("SELECT so_purge_record('intake',$1)", [expired]));
      await reject("42501", () => db.query("SELECT so_purge_record_primitive('intake',$1)", [expired]));
      await reject("42501", () => db.query("SELECT encrypted_original_text FROM intakes WHERE id=$1", [expired]));
      assert.equal(await scalar("SELECT count(*)::integer value FROM intakes WHERE id=$1", [expired]), 1);
    });
    await role("cleanup", b.seller, async () => assert.equal(await scalar("SELECT count(*)::integer value FROM intakes WHERE id=$1", [expired]), 0));
    await reject("23514", () => db.query("DELETE FROM state_events WHERE id=$1", [firstEvent]));
    await role("app", a.seller, async () => {
      await db.query("CREATE TEMP TABLE so_retention_delete_scope(table_name text,id uuid)");
      await db.query("INSERT INTO pg_temp.so_retention_delete_scope VALUES('state_events',$1)", [firstEvent]);
    });
    await role("owner", a.seller, () => reject("42P07", () => db.query("SELECT so_purge_record_primitive('intake',$1)", [expired])));
    await db.query("DROP TABLE pg_temp.so_retention_delete_scope");
  });
  await check("명시 FK 밖 receipt 응답의 귀속 불명은 55000·대상 보존", async () => {
    await db.query("SAVEPOINT unknown_receipt");
    await role("app", a.seller, async () => {
      const receipt = await scalar("SELECT so_insert_command_receipt('owner',$1,'synthetic',$2,'synthetic') value", [a.user, id()]);
      await db.query("UPDATE command_receipts SET response_ref=jsonb_build_object('synthetic_target',$1::text) WHERE id=$2", [expired, receipt]);
    });
    await role("owner", a.seller, () => reject("55000", () => db.query("SELECT so_purge_record_primitive('intake',$1)", [expired])));
    assert.equal(await scalar("SELECT count(*)::integer value FROM intakes WHERE id=$1", [expired]), 1);
    await db.query("ROLLBACK TO SAVEPOINT unknown_receipt");
    await db.query("SAVEPOINT unknown_asset");
    await insert("file_assets", { seller_id: a.seller, purpose: "synthetic", object_key: "synthetic-unowned", contains_pii: true, content_hash: "synthetic-unowned", inspection_state: "검사대기" });
    await role("owner", a.seller, () => reject("55000", () => db.query("SELECT so_purge_record_primitive('intake',$1)", [expired])));
    await db.query("ROLLBACK TO SAVEPOINT unknown_asset");
  });
  await check("5년 제한 파기: 순환 discard FK·불변 사건·outbox·PII 자식 제거/고아0", async () => {
    await role("owner", a.seller, async () => { assert((await scalar("SELECT so_purge_record_primitive('intake',$1) value", [expired])) > 0); });
    await flush();
    for (const [table, column, key] of [["intakes", "id", expired], ["intake_lines", "intake_id", expired], ["state_events", "id", firstEvent], ["outbox_events", "event_id", firstEvent]]) {
      assert.equal(await scalar(`SELECT count(*)::integer value FROM ${table} WHERE ${column}=$1`, [key]), 0);
    }
    assert.equal(await scalar("SELECT count(*)::integer value FROM intakes WHERE id=$1", [pending]), 1);
    await role("owner", a.seller, async () => assert.equal(await scalar("SELECT so_purge_record_primitive('intake',$1) value", [expired]), 0));
  });

  // 줄의 공급처는 이행의 공급처와 같아야 한다(T277-206).
  const supplier = await insert("suppliers", { seller_id: a.seller, name: "합성", kind: "supplier", contact_ref: "합성", delivery_channel: "portal_notification", send_mode: "review", confirmed_batch_count: 0, confirmation_due_rule: "합성" });
  // 연결되지 않은 주문은 발주보류가 될 수 없다(T277-174). 접수에서 온 주문은 내 상품을 바로 고른 것이다.
  const link = await linkedOption(db, a.seller, a.source);
  async function orderRecord(at: string, intake?: string) {
    const instant = new Date(at);
    const order = await insert("orders", { seller_id: a.seller, sales_source_id: a.source, external_order_id: id(), origin: "manual", ordered_at: instant, ...(intake ? { intake_id: intake } : {}) });
    const item = await insert("order_items", { ...(intake ? { quantity_unit: "sale_option", sale_option_id: link.sale_option_id } : link), seller_id: a.seller, order_id: order, sales_source_id: a.source, external_order_item_id: id(), quantity: 1,
      name_snapshot: "감귤", option_snapshot: "합성", external_status_raw: "SYNTHETIC", external_order_type: "SALE", external_observed_at: instant, gross_line_krw: null });
    const fulfillment = await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: item, supplier_id: supplier, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
    await insert("order_recipients", { seller_id: a.seller, order_item_id: item, encrypted_name: Buffer.from("합성"), privacy_state: "보관" });
    await event("fulfillment_runs", fulfillment, "fulfillment", "fulfillment_id", "TRN-ORD-04", "신규", "발주보류", instant, 1);
    await event("fulfillment_runs", fulfillment, "fulfillment", "fulfillment_id", "TRN-ORD-07", "발주보류", "이행중단", instant, 2);
    await db.query("UPDATE fulfillment_runs SET stopped_at=$1 WHERE id=$2", [instant, fulfillment]);
    if (intake) {
      await db.query("UPDATE intakes SET registered_order_id=$1 WHERE id=$2", [order, intake]);
      await event("intakes", intake, "intake", "intake_id", "TRN-INT-08", "접수됨", "등록됨", instant, 1);
    }
    await flush();
    return { order, item, fulfillment, instant };
  }
  const oldOrder = await orderRecord("2018-12-01T01:00Z");
  const newOrder = await orderRecord(now.toISOString());
  await check("주문 가림은 원 이행 사건+30일·5년 시계·일반 writer의 기한 위조 거부", async () => {
    assert.equal((await scalar("SELECT retention_base_at value FROM order_items WHERE id=$1", [oldOrder.item]) as Date).toISOString(), "2018-12-31T01:00:00.000Z");
    await role("app", a.seller, () => reject("42501", () => db.query("UPDATE order_items SET retention_base_at=clock_timestamp(),record_purge_due_at=so_retention_five_years(clock_timestamp()),retention_basis='{}' WHERE id=$1", [oldOrder.item])));
    await reject("23514", () => db.query("UPDATE fulfillment_runs SET stopped_at=clock_timestamp() WHERE id=$1", [oldOrder.fulfillment]));
    await role("cleanup", a.seller, () => reject("23514", () => db.query("SELECT so_purge_pii('order_item',$1)", [newOrder.item])));
    await role("owner", a.seller, () => reject("23514", () => db.query("SELECT so_purge_record_primitive('order_item',$1)", [newOrder.item])));
  });
  await check("등록 주문 PII 원자 가림·TRN-ORD-33·재실행 최초 기준 유지", async () => {
    await role("cleanup", a.seller, async () => {
      const step = await scalar("SELECT so_purge_pii('order_item',$1) value", [oldOrder.item]);
      assert.equal(await scalar("SELECT so_purge_pii('order_item',$1) value", [oldOrder.item]), step);
    });
    await flush();
    assert.equal(await scalar("SELECT state value FROM fulfillment_runs WHERE id=$1", [oldOrder.fulfillment]), "수취인가림");
    assert.equal(await scalar("SELECT count(*)::integer value FROM state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-33'", [oldOrder.fulfillment]), 1);
    assert.equal(await scalar("SELECT encrypted_name IS NULL AND masked_at IS NOT NULL value FROM order_recipients WHERE order_item_id=$1", [oldOrder.item]), true);
  });
  await check("가림 뒤 PII 재취득/새 claim 시계가 최초 기록 5년을 재기산하지 않음", async () => {
    const target = await orderRecord("2022-01-01T00:00Z");
    await role("cleanup", a.seller, async () => { await db.query("SELECT so_purge_pii('order_item',$1)", [target.item]); });
    await flush();
    const original = await scalar("SELECT record_purge_due_at value FROM order_items WHERE id=$1", [target.item]) as Date;
    const claim = await insert("claims", { seller_id: a.seller, order_item_id: target.item, sales_source_id: a.source, external_claim_key: id(), origin: "manual", kind: "return", external_status_raw: "SYNTHETIC", observed_at: now, return_state: "접수감지" });
    await role("app", a.seller, async () => { await db.query("UPDATE order_recipients SET masked_at=NULL,encrypted_name=decode('00','hex'),privacy_state='보관' WHERE order_item_id=$1", [target.item]); });
    const closed = new Date(now.getTime() - 31 * 86400000);
    await db.query("UPDATE claims SET return_state='고객철회됨',version=1,closed_at=$1 WHERE id=$2", [closed, claim]);
    await insert("state_events", { seller_id: a.seller, domain: "return", claim_id: claim, transition_id: "TRN-RET-15", from_state: "접수감지", to_state: "고객철회됨", actor_type: "system", occurred_at: closed, policy_revision: "새 PII 세대", correlation_id: id(), aggregate_version: 1 });
    await flush();
    let firstClaimStep = "";
    await role("cleanup", a.seller, async () => { firstClaimStep = await scalar("SELECT so_purge_pii('order_item',$1) value", [target.item]); });
    await flush();
    assert.equal((await scalar("SELECT record_purge_due_at value FROM order_items WHERE id=$1", [target.item]) as Date).toISOString(), original.toISOString());
    assert.equal((await scalar("SELECT mask_due_at value FROM order_recipients WHERE order_item_id=$1", [target.item]) as Date).getTime(), closed.getTime() + 30 * 86400000);
    const sameTimeClaim = await insert("claims", { seller_id: a.seller, order_item_id: target.item, sales_source_id: a.source, external_claim_key: id(), origin: "manual", kind: "return", external_status_raw: "SYNTHETIC", observed_at: now, return_state: "접수감지" });
    await role("app", a.seller, async () => { await db.query("UPDATE order_recipients SET masked_at=NULL,encrypted_name=decode('00','hex'),privacy_state='보관' WHERE order_item_id=$1", [target.item]); });
    await db.query("UPDATE claims SET return_state='고객철회됨',version=1,closed_at=$1 WHERE id=$2", [closed, sameTimeClaim]);
    await insert("state_events", { seller_id: a.seller, domain: "return", claim_id: sameTimeClaim, transition_id: "TRN-RET-15", from_state: "접수감지", to_state: "고객철회됨", actor_type: "system", occurred_at: closed, policy_revision: "동일 시각 다른 원 사건", correlation_id: id(), aggregate_version: 1 });
    await flush();
    await role("cleanup", a.seller, async () => {
      const nextStep = await scalar("SELECT so_purge_pii('order_item',$1) value", [target.item]);
      assert.notEqual(nextStep, firstClaimStep, "같은 기한의 다른 원 사건은 별도 완료 identity");
      assert.equal(await scalar("SELECT so_purge_pii('order_item',$1) value", [target.item]), nextStep);
    });
    assert.equal(await scalar("SELECT count(DISTINCT basis_event_key)::integer value FROM retention_steps WHERE target_kind='order_item' AND target_id=$1 AND basis_at=$2", [target.item, new Date(closed.getTime() + 30 * 86400000)]), 2);
  });
  await check("등록 접수 원본의 최초 PII 기한은 주문 재취득과 분리·직접 변경 차단", async () => {
    // 문구로 받은 주문은 접수를 먼저 두고 등록한다. 상품주문이 생긴 뒤에는 접수를 붙일 수 없다(DB.md §16.5).
    const at = new Date("2022-01-01T00:00Z");
    const raw = await insert("intakes", { seller_id: a.seller, sales_source_id: a.source, intake_method: "paste", received_at: at, created_at: at, seller_confirmed_at: at, payment_confirmed_at: at, state: "접수됨", encrypted_original_text: Buffer.from("합성") });
    const target = await orderRecord("2022-01-01T00:00Z", raw);
    await role("cleanup", a.seller, async () => { await db.query("SELECT so_purge_pii('order_item',$1)", [target.item]); });
    const originalDue = await scalar("SELECT pii_purge_due_at value FROM intakes WHERE id=$1", [raw]) as Date;
    assert.equal(originalDue.toISOString(), "2022-01-31T00:00:00.000Z");
    const claim = await insert("claims", { seller_id: a.seller, order_item_id: target.item, sales_source_id: a.source, external_claim_key: id(), origin: "manual", kind: "return", external_status_raw: "SYNTHETIC", observed_at: now, return_state: "접수감지" });
    await role("app", a.seller, async () => {
      await db.query("UPDATE order_recipients SET masked_at=NULL,encrypted_name=decode('00','hex'),privacy_state='보관' WHERE order_item_id=$1", [target.item]);
      await reject("42501", () => db.query("UPDATE intakes SET pii_purge_due_at=NULL,pii_purged_at=NULL WHERE id=$1", [raw]));
    });
    await role("cleanup", a.seller, async () => { await db.query("SELECT so_purge_pii('intake',$1)", [raw]); });
    assert.equal((await scalar("SELECT pii_purge_due_at value FROM intakes WHERE id=$1", [raw]) as Date).toISOString(), originalDue.toISOString());
    await db.query("SAVEPOINT registered_open_claim");
    await role("cleanup", a.seller, () => reject("23514", () => db.query("SELECT so_purge_pii('order_item',$1)", [target.item])));
    await db.query("ROLLBACK TO SAVEPOINT registered_open_claim");
    assert.equal(await scalar("SELECT closed_at IS NULL value FROM claims WHERE id=$1", [claim]), true);
  });
  await check("claim 보류가 과거 파일 기한을 이기며 DB PII 완료 세대만 객체 단계 개방", async () => {
    const target = await orderRecord("2022-01-01T00:00Z");
    const asset = await insert("file_assets", { seller_id: a.seller, purpose: "synthetic-claim", object_key: "synthetic-claim", contains_pii: true, content_hash: "synthetic-claim", inspection_state: "검사대기", delete_due_at: "2022-01-31T00:00Z" });
    await insert("asset_order_items", { seller_id: a.seller, asset_id: asset, order_item_id: target.item });
    await role("cleanup", a.seller, () => reject("42501", () => db.query("SELECT so_prepare_asset_purge_primitive($1)", [asset])));
    await role("cleanup", a.seller, () => reject("55000", () => db.query("SELECT so_prepare_asset_purge($1)", [asset])));
    const claim = await insert("claims", { seller_id: a.seller, order_item_id: target.item, sales_source_id: a.source, external_claim_key: id(), origin: "manual", kind: "return", external_status_raw: "SYNTHETIC", observed_at: now, return_state: "접수감지" });
    await role("app", a.seller, async () => assert.equal(await scalar("SELECT count(*)::integer value FROM file_assets WHERE id=$1", [asset]), 1));
    await role("cleanup", a.seller, () => reject("23514", () => db.query("SELECT so_purge_pii('order_item',$1)", [target.item])));
    assert.equal(await scalar("SELECT count(*)::integer value FROM retention_steps WHERE target_kind='asset' AND target_id=$1", [asset]), 0);
    const closed = new Date(now.getTime() - 31 * 86400000);
    await db.query("UPDATE claims SET return_state='고객철회됨',version=1,closed_at=$1 WHERE id=$2", [closed, claim]);
    await insert("state_events", { seller_id: a.seller, domain: "return", claim_id: claim, transition_id: "TRN-RET-15", from_state: "접수감지", to_state: "고객철회됨", actor_type: "system", occurred_at: closed, policy_revision: "파일 가림 근거", correlation_id: id(), aggregate_version: 1 });
    await flush();
    await role("cleanup", a.seller, async () => {
      await db.query("SELECT so_purge_pii('order_item',$1)", [target.item]);
      await db.query("SELECT so_prepare_asset_purge($1)", [asset]);
    });
    await flush();
    assert.equal((await scalar("SELECT delete_due_at value FROM file_assets WHERE id=$1", [asset]) as Date).getTime(), closed.getTime() + 30 * 86400000);
    assert.equal(await scalar("SELECT retention_fixed_at IS NOT NULL value FROM file_assets WHERE id=$1", [asset]), true);
    await role("owner", a.seller, () => reject("23514", () => db.query("UPDATE file_assets SET object_key='synthetic-replacement' WHERE id=$1", [asset])));
    await role("app", a.seller, async () => {
      await reject("55000", () => insert("asset_intakes", { seller_id: a.seller, asset_id: asset, intake_id: pending }));
      await db.query("INSERT INTO asset_order_items(seller_id,asset_id,order_item_id) VALUES($1,$2,$3) ON CONFLICT(seller_id,asset_id,order_item_id) DO NOTHING", [a.seller, asset, target.item]);
    });
    await db.query("SAVEPOINT late_generation");
    let lateAsset = "";
    await role("app", a.seller, async () => {
      lateAsset = (await registerFile(db, { purpose: "inspection_photo" })).id;
      await insert("asset_order_items", { seller_id: a.seller, asset_id: lateAsset, order_item_id: target.item });
    });
    assert((await scalar("SELECT created_at value FROM file_assets WHERE id=$1", [lateAsset]) as Date).getTime() > Date.parse("2010-01-01T00:00Z"));
    await role("cleanup", a.seller, () => reject("55000", () => db.query("SELECT so_purge_pii('order_item',$1)", [target.item])));
    await db.query("ROLLBACK TO SAVEPOINT late_generation");
  });
  const batch = await insert("purchase_orders", { seller_id: a.seller, supplier_id: supplier, scheduled_at: now, channel_snapshot: "portal_notification", mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
  const lines: string[] = [];
  for (const target of [oldOrder, newOrder]) lines.push(await insert("po_lines", { seller_id: a.seller, batch_id: batch, fulfillment_id: target.fulfillment, order_item_id: target.item,
    product_snapshot: "감귤", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: supplier }));
  const sold = await insert("products", { seller_id: a.seller, name: "감귤" });
  await relink(db, [oldOrder.item, newOrder.item], await insert("sale_options", { seller_id: a.seller, product_id: sold, name: "합성" }));
  await db.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [batch]);
  await flush();
  await check("공유 JSON 귀속 불명은 55000·기한 위반 차단으로 기록하고 자식 삭제0", async () => {
    await db.query("SAVEPOINT shared_json");
    await event("purchase_orders", batch, "batch", "batch_id", "TRN-PO-01", "차수열림", "전송전확인", now, 1);
    const ev = await scalar("SELECT id value FROM state_events WHERE batch_id=$1", [batch]);
    await insert("outbox_events", { seller_id: a.seller, event_id: ev, topic: "synthetic.shared", payload_version: "1", payload_redacted: { order_item_id: oldOrder.item } });
    await flush();
    await role("owner", a.seller, () => reject("55000", () => db.query("SELECT so_purge_record_primitive('order_item',$1)", [oldOrder.item])));
    assert.equal(await scalar("SELECT count(*)::integer value FROM po_lines WHERE batch_id=$1", [batch]), 2);
    await db.query("ROLLBACK TO SAVEPOINT shared_json");
  });
  await check("공유 참조가 미도래 주문 자식을 흡수하면 55000·중간 삭제 rollback", async () => {
    await db.query("SAVEPOINT mixed_child");
    const ev = await scalar("SELECT id value FROM state_events WHERE fulfillment_id=$1 ORDER BY aggregate_version DESC LIMIT 1", [oldOrder.fulfillment]);
    await insert("notifications", { seller_id: a.seller, event_id: ev, recipient_user_id: a.user, kind: "synthetic.shared", order_item_id: newOrder.item });
    await flush();
    await role("owner", a.seller, () => reject("55000", () => db.query("SELECT so_purge_record_primitive('order_item',$1)", [oldOrder.item])));
    assert.equal(await scalar("SELECT count(*)::integer value FROM order_items WHERE id=ANY($1)", [[oldOrder.item, newOrder.item]]), 2);
    await db.query("ROLLBACK TO SAVEPOINT mixed_child");
  });
  await check("여러 주문을 포함한 활성 Job은 한 대상만 도래해도 55000·업무 참조 보존", async () => {
    await db.query("SAVEPOINT shared_active_job");
    const job = await insert("jobs", { seller_id: a.seller, kind: "synthetic", read_write: "read", method: "connector", execution_location: "worker", scheduled_at: now, available_at: now, idempotency_key: id(), policy_revision: "합성", state: "예약됨" });
    for (const target of [oldOrder.item, newOrder.item]) await insert("job_targets", { seller_id: a.seller, job_id: job, order_item_id: target, target_revision: 0 });
    await flush();
    await role("owner", a.seller, () => reject("55000", () => db.query("SELECT so_purge_record_primitive('order_item',$1)", [oldOrder.item])));
    assert.equal(await scalar("SELECT count(*)::integer value FROM job_targets WHERE job_id=$1", [job]), 2);
    await db.query("ROLLBACK TO SAVEPOINT shared_active_job");
  });
  await check("늦은 DB 실패는 불변 사건/동결 차수 자식 삭제까지 rollback", async () => {
    await db.query(`CREATE FUNCTION so_retention_failure_probe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '합성 중간 실패' USING ERRCODE='P0001'; END $$`);
    await db.query("CREATE TRIGGER retention_failure_probe AFTER DELETE ON order_items FOR EACH ROW EXECUTE FUNCTION so_retention_failure_probe()");
    await role("owner", a.seller, () => reject("P0001", () => db.query("SELECT so_purge_record_primitive('order_item',$1)", [oldOrder.item])));
    assert.equal(await scalar("SELECT count(*)::integer value FROM po_lines WHERE id=$1", [lines[0]]), 1);
    assert.equal(await scalar("SELECT count(*)::integer value FROM state_events WHERE fulfillment_id=$1", [oldOrder.fulfillment]), 3);
    await db.query("DROP TRIGGER retention_failure_probe ON order_items; DROP FUNCTION so_retention_failure_probe()");
  });
  await check("명시 FK의 공유 차수: 도래한 자식만 제거·미도래 주문/동결 차수·마스터 보존", async () => {
    await role("owner", a.seller, async () => { assert((await scalar("SELECT so_purge_record_primitive('order_item',$1) value", [oldOrder.item])) > 0); });
    await flush();
    assert.equal(await scalar("SELECT count(*)::integer value FROM order_items WHERE id=$1", [oldOrder.item]), 0);
    assert.equal(await scalar("SELECT count(*)::integer value FROM po_lines WHERE id=$1", [lines[1]]), 1);
    assert.equal(await scalar("SELECT count(*)::integer value FROM purchase_orders WHERE id=$1", [batch]), 1);
    assert.equal(await scalar("SELECT gross_line_krw value FROM order_items WHERE id=$1", [newOrder.item]), null);
    assert.equal(await scalar("SELECT count(*)::integer value FROM suppliers WHERE id=$1", [supplier]), 1);
  });
  await flush();
  await db.query("ROLLBACK");
  process.stdout.write(`보관·파기 ${passed}개 그룹 통과, 합성 자료 rollback\n`);
} finally { await db.end(); }
