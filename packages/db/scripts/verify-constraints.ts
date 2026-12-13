import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

// 업무 fixture/seed가 아닌 DB 직접 제약 시험이다. 모든 검증 데이터는 마지막에 rollback한다.
const url = process.env.DB_VERIFY_DATABASE_URL;
if (!url || process.env.DB_VERIFY_ISOLATED !== "1") throw new Error("격리 DB 전용 URL과 DB_VERIFY_ISOLATED=1이 필요합니다.");
const parsed = new URL(url);
if (!parsed.pathname.startsWith("/sellerorder_verify") || !parsed.searchParams.get("host")?.startsWith("/tmp/")) {
  throw new Error("/tmp Unix socket의 sellerorder_verify* DB만 허용합니다.");
}
const client = new pg.Client({ connectionString: url });
let passed = 0;
const id = randomUUID;
const epoch = "9223372036854775807";
const now = new Date();
const later = new Date(now.getTime() + 60_000);
const far = new Date(now.getTime() + 3_600_000);
type Row = Record<string, unknown>;
async function insert(table: string, values: Row): Promise<string> {
  assert.match(table, /^[a-z_]+$/);
  const keys = Object.keys(values);
  const result = await client.query<{ id: string }>(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`, Object.values(values));
  return result.rows[0]!.id;
}
async function test(name: string, run: () => Promise<void>) {
  await run();
  passed++;
  process.stdout.write(`통과 ${String(passed).padStart(2, "0")} ${name}\n`);
}
async function rejects(code: string, run: () => Promise<unknown>, message?: string) {
  await client.query("SAVEPOINT negative_case");
  try {
    await run();
    await client.query("SET CONSTRAINTS ALL IMMEDIATE");
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT negative_case");
    assert.equal((error as { code?: string }).code, code, (error as Error).message);
    if (message) assert.equal((error as Error).message, message);
    return;
  }
  throw new Error(`거부되어야 하는 쓰기가 허용됐습니다. 예상 SQLSTATE=${code}`);
}
async function asRole(role: string, seller: string, run: () => Promise<void>) {
  assert.match(role, /^sellerorder_[a-z]+$/);
  await client.query(`SET LOCAL ROLE ${role}`);
  await client.query("SELECT set_config('app.seller_id',$1,true)", [seller]);
  try { await run(); } finally { await client.query("RESET ROLE"); }
}
async function flush() { await client.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED"); }
try {
  await client.connect();
  const engine = await client.query("SELECT current_database() name,current_setting('server_version') version,current_setting('listen_addresses') listener");
  assert.match(engine.rows[0].version, /^17\./);
  assert.equal(engine.rows[0].listener, "");
  process.stdout.write(`대상 ${engine.rows[0].name}, PostgreSQL ${engine.rows[0].version}, TCP 수신 없음\n`);
  await client.query("BEGIN");
  await insert("platform_control", { singleton_key: "platform", recovery_epoch: "1", recovery_state: "ready", applied_ledger_revision: "격리시험" });
  async function owner(label: string) {
    const user = await insert("users", { auth_subject: label, display_name: label });
    for (const [i, kind] of ["terms", "privacy_processing", "feature_news"].entries()) {
      await insert("user_consent_events", { user_id: user, sequence: String(i + 1), consent_kind: kind, policy_version: "격리-r1", action: kind === "feature_news" ? "decline" : "agree", occurred_at: now });
    }
    const seller = await insert("sellers", { owner_user_id: user, name: label, registered_at: now });
    await client.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [now, user]);
    return { user, seller };
  }
  const a = await owner("격리-A"), b = await owner("격리-B");
  const snapshotTables = ["ai_claims", "runner_commands", "job_attempts", "human_checks", "job_write_permits"];
  const contextError = "snapshot 판매자 문맥 누락/불일치";
  // owner 정책은 모든 행을 허용한다. RLS가 아닌 guard 자체의 오류/실행 순서를 대조한다.
  await test("보안 snapshot 5종: 설정되지 않은 판매자 문맥을 조회/필수 열 검사 전에 거부", async () => {
    assert.equal((await client.query("SELECT current_setting('app.seller_id',true) seller")).rows[0].seller, null);
    await client.query("SET LOCAL ROLE sellerorder_owner");
    try {
      for (const table of snapshotTables) await rejects("42501", () => insert(table, { seller_id: a.seller }), contextError);
    } finally { await client.query("RESET ROLE"); }
  });
  await test("보안 snapshot 5종: 빈 문맥과 NULL 판매자를 owner 정책에서도 거부", async () => {
    await asRole("sellerorder_owner", "", async () => {
      for (const table of snapshotTables) {
        await rejects("42501", () => insert(table, { seller_id: a.seller }), contextError);
        await rejects("42501", () => insert(table, { seller_id: null }), contextError);
      }
    });
  });
  await test("보안 snapshot 5종: A 문맥의 B 행 삽입을 보안 정의자 조회 전에 거부", async () => {
    await asRole("sellerorder_owner", a.seller, async () => {
      for (const table of snapshotTables) await rejects("42501", () => insert(table, { seller_id: b.seller }), contextError);
    });
  });
  await test("보안 신규 함수: 실제 migration owner 생성·PUBLIC/비허가 역할 EXECUTE 거부·명시 grant", async () => {
    await asRole("sellerorder_owner", a.seller, async () => {
      await client.query("CREATE FUNCTION public.so_default_execute_probe() RETURNS integer LANGUAGE sql AS 'SELECT 27724'");
      const acl = (await client.query(`SELECT pg_get_userbyid(proowner) owner,
        EXISTS(SELECT 1 FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) WHERE grantee=0 AND privilege_type='EXECUTE') public_execute
        FROM pg_proc WHERE oid='public.so_default_execute_probe()'::regprocedure`)).rows[0];
      assert.deepEqual(acl, { owner: "sellerorder_owner", public_execute: false });
      assert.equal((await client.query("SELECT public.so_default_execute_probe() value")).rows[0].value, 27724);
    });
    for (const role of ["app", "auth", "connector", "delivery", "cleanup"]) {
      await asRole(`sellerorder_${role}`, a.seller, () => rejects("42501", () => client.query("SELECT public.so_default_execute_probe()")));
    }
    await asRole("sellerorder_owner", a.seller, async () => {
      await client.query("GRANT EXECUTE ON FUNCTION public.so_default_execute_probe() TO sellerorder_app");
    });
    await asRole("sellerorder_app", a.seller, async () => {
      assert.equal((await client.query("SELECT public.so_default_execute_probe() value")).rows[0].value, 27724);
      assert.equal((await client.query("SELECT so_seller_id() seller")).rows[0].seller, a.seller);
    });
    await asRole("sellerorder_auth", a.seller, () => rejects("42501", () => client.query("SELECT public.so_default_execute_probe()")));
    await asRole("sellerorder_owner", a.seller, async () => { await client.query("DROP FUNCTION public.so_default_execute_probe()"); });
  });
  const source = await insert("sales_sources", { seller_id: a.seller, kind: "toss", label: "시험 판매 경로" });
  const otherSource = await insert("sales_sources", { seller_id: a.seller, kind: "toss", label: "다른 계정" });
  const sourceB = await insert("sales_sources", { seller_id: b.seller, kind: "toss", label: "B" });
  const connection = await insert("channel_connections", { seller_id: a.seller, sales_source_id: source, provider: "toss", external_account_id: "00001", credential_generation: "1", state: "미연결" });
  const product = await insert("products", { seller_id: a.seller, name: "감귤" });
  const option = await insert("sale_options", { seller_id: a.seller, product_id: product, name: "3kg" });
  const supplier = await insert("suppliers", { seller_id: a.seller, name: "공급처", kind: "supplier", contact_ref: "격리참조", delivery_channel: "portal_notification", send_mode: "review", confirmed_batch_count: 0, confirmation_due_rule: "격리규칙" });
  const order = await insert("orders", { seller_id: a.seller, sales_source_id: source, external_order_id: "000001", origin: "toss", ordered_at: now });
  async function item(key: string) { return insert("order_items", { seller_id: a.seller, order_id: order, sales_source_id: source, external_order_item_id: key, quantity: 1, name_snapshot: "감귤", option_snapshot: "3kg", external_status_raw: "UNKNOWN", external_order_type: "SALE", external_observed_at: now }); }
  const item1 = await item("00001"), item2 = await item("00002");
  const fulfillment = await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: item1, kind: "primary", state: "신규", supplier_id: supplier, option_snapshot: {}, components_snapshot: [] });
  const scope = await insert("execution_scopes", { seller_id: a.seller, connection_id: connection });
  await flush();

  await test("V01 tenant 복합 FK가 타 판매자 부모 거부", () => rejects("23503", () => insert("sale_options", { seller_id: b.seller, product_id: product, name: "교차" })));
  await test("V01 같은 tenant의 다른 source 주문/상품주문 소속 거부", () => rejects("23503", () => insert("order_items", { seller_id: a.seller, order_id: order, sales_source_id: otherSource, external_order_item_id: "wrong", quantity: 1, name_snapshot: "x", option_snapshot: "x", external_status_raw: "x", external_order_type: "SALE", external_observed_at: now })));
  await test("V01 음수 수량 CHECK 거부", () => rejects("23514", () => insert("option_components", { seller_id: a.seller, sale_option_id: option, sku_id: id(), units: -1 })));
  await test("V01 모르는 금액은 NULL 보존·앞자리 0 식별자 보존", async () => {
    const r = await client.query("SELECT external_order_item_id,gross_line_krw,discount_line_krw FROM order_items WHERE id=$1", [item1]);
    assert.deepEqual(r.rows[0], { external_order_item_id: "00001", gross_line_krw: null, discount_line_krw: null });
  });
  await test("V01 음수 금액과 bigint 범위 초과 거부", async () => {
    await rejects("23514", () => client.query("UPDATE order_items SET gross_line_krw=-1 WHERE id=$1", [item1]));
    await rejects("22003", () => client.query("UPDATE order_items SET gross_line_krw=9223372036854775808 WHERE id=$1", [item1]));
  });
  await test("V02 source 업무키 중복 거부·다른 source/tenant는 독립", async () => {
    await rejects("23505", () => insert("orders", { seller_id: a.seller, sales_source_id: source, external_order_id: "000001", origin: "toss", ordered_at: now }));
    await insert("orders", { seller_id: a.seller, sales_source_id: otherSource, external_order_id: "000001", origin: "toss", ordered_at: now });
    await insert("orders", { seller_id: b.seller, sales_source_id: sourceB, external_order_id: "000001", origin: "toss", ordered_at: now });
  });
  await test("V02 상품주문 활성 이행 하나", () => rejects("23505", () => insert("fulfillment_runs", { seller_id: a.seller, order_item_id: item1, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] })));
  const shipment = await insert("shipments", { seller_id: a.seller, fulfillment_id: fulfillment, revision: "1", carrier_code: "A", tracking_number_raw: "000123", tracking_number_key: "000123", validation_result: {}, submitted_by: a.user, source: "manual", observed_at: now });
  await insert("tracking_reservations", { seller_id: a.seller, order_item_id: item1, shipment_id: shipment, tracking_number_key: "000123" });
  await flush();
  await test("V03 같은 송장 번호의 다른 상품주문 예약 거부", () => rejects("23505", () => insert("tracking_reservations", { seller_id: a.seller, order_item_id: item2, shipment_id: shipment, tracking_number_key: "000123" })));
  await test("V03 원 입력 이력은 택배사가 달라도 보관 가능", async () => {
    await insert("shipments", { seller_id: a.seller, fulfillment_id: fulfillment, revision: "2", carrier_code: "B", tracking_number_raw: "000123", tracking_number_key: "000123", validation_result: { duplicate: true }, submitted_by: a.user, source: "manual", observed_at: now });
  });
  const unrelatedShipment = await insert("shipments", { seller_id: a.seller, fulfillment_id: fulfillment, revision: "3", carrier_code: "A", tracking_number_raw: "000456", tracking_number_key: "000456", validation_result: {}, submitted_by: a.user, source: "manual", observed_at: now });
  await test("V03 송장과 다른 상품주문 소속 연결 거부", () => rejects("23514", () => insert("tracking_reservations", { seller_id: a.seller, order_item_id: item2, shipment_id: unrelatedShipment, tracking_number_key: "000456" })));

  await test("RLS context 없음은 0행, 타 tenant 읽기/쓰기 거부", async () => {
    await asRole("sellerorder_app", "", async () => assert.equal((await client.query("SELECT * FROM products")).rowCount, 0));
    await asRole("sellerorder_app", b.seller, async () => {
      assert.equal((await client.query("SELECT * FROM products WHERE id=$1", [product])).rowCount, 0);
      await rejects("42501", () => insert("products", { seller_id: a.seller, name: "권한위반" }));
    });
    await asRole("sellerorder_app", a.seller, async () => assert.equal((await client.query("SELECT * FROM products WHERE id=$1", [product])).rowCount, 1));
  });
  await test("RLS 소유자/앱 역할 분리와 민감 credential·Push SELECT 거부", async () => {
    const r = await client.query("SELECT bool_or(rolsuper OR rolbypassrls) bad FROM pg_roles WHERE rolname IN ('sellerorder_app','sellerorder_auth','sellerorder_connector','sellerorder_delivery')");
    assert.equal(r.rows[0].bad, false);
    await asRole("sellerorder_app", a.seller, async () => {
      await rejects("42501", () => client.query("SELECT ciphertext FROM credential_secrets"));
      await rejects("42501", () => client.query("SELECT encrypted_endpoint FROM desktop_push_subscriptions"));
      await rejects("42501", () => client.query("SELECT * FROM platform_control"));
    });
  });
  let receipt = "";
  const receiptKey = id();
  await test("V05 receipt 직접 삽입 거부·typed owner 삽입 허용", async () => {
    await asRole("sellerorder_app", a.seller, async () => {
      await rejects("42501", () => insert("command_receipts", { seller_id: a.seller, actor_type: "owner", actor_id: a.user, operation_kind: "시험", idempotency_key: receiptKey, request_digest: "digest", status: "processing", received_at: now }));
      receipt = (await client.query("SELECT so_insert_command_receipt('owner',$1,'시험',$2,'digest') id", [a.user, receiptKey])).rows[0].id;
    });
  });
  await test("V05 타 판매자 owner actor 거부", async () => asRole("sellerorder_app", a.seller, () => rejects("23514", () => client.query("SELECT so_insert_command_receipt('owner',$1,'시험',$2,'digest')", [b.user, id()]))));
  await test("RLS SECURITY DEFINER의 임시 테이블 이름 가리기 우회 거부", async () => asRole("sellerorder_app", a.seller, async () => {
    await client.query("CREATE TEMP TABLE sellers(id uuid,owner_user_id uuid)");
    await client.query("INSERT INTO pg_temp.sellers VALUES($1,$2)", [a.seller, b.user]);
    await rejects("23514", () => client.query("SELECT so_insert_command_receipt('owner',$1,'shadow-test',$2,'digest')", [b.user, id()]));
    await client.query("DROP TABLE pg_temp.sellers");
  }));
  await test("V05 receipt scope UNIQUE와 operation 분리", async () => asRole("sellerorder_app", a.seller, async () => {
    await rejects("23505", () => client.query("SELECT so_insert_command_receipt('owner',$1,'시험',$2,'다른 digest')", [a.user, receiptKey]));
    await client.query("SELECT so_insert_command_receipt('owner',$1,'다른 operation',$2,'digest')", [a.user, receiptKey]);
  }));
  await test("V08 허용되지 않은 전이와 version 없는 상태 변경 거부", async () => {
    await rejects("23514", () => client.query("UPDATE channel_connections SET state='해제됨',version=1 WHERE id=$1", [connection]));
    await rejects("23514", () => client.query("UPDATE channel_connections SET state='확인중' WHERE id=$1", [connection]));
  });
  await test("V08 사건 없는 허용 전이도 commit 시 거부", () => rejects("23514", () => client.query("UPDATE channel_connections SET state='확인중',version=1 WHERE id=$1", [connection])));
  let event = "";
  await test("V08 허용 전이·CAS 버전·같은 transaction 사건 원자 반영", async () => {
    await client.query("UPDATE channel_connections SET state='확인중',version=1 WHERE id=$1 AND version=0", [connection]);
    event = await insert("state_events", { seller_id: a.seller, domain: "connection", connection_id: connection, transition_id: "TRN-CON-01", from_state: "미연결", to_state: "확인중", actor_type: "owner", actor_id: a.user, occurred_at: now, policy_revision: "r7-draft-2026-12-12", correlation_id: id(), aggregate_version: "1" });
    await flush();
    assert.equal((await client.query("UPDATE channel_connections SET state='연결됨',version=2 WHERE id=$1 AND version=0", [connection])).rowCount, 0);
  });
  await test("V08 상태 사건·동의·공급가 판은 UPDATE/DELETE 불가", async () => {
    await rejects("23514", () => client.query("DELETE FROM state_events WHERE id=$1", [event]));
    await rejects("23514", () => client.query("UPDATE state_events SET reason_code='rewrite' WHERE id=$1", [event]));
  });
  await test("V05 outbox 동일 event/topic 중복 거부·중간 실패 rollback", async () => {
    const outbox = await insert("outbox_events", { seller_id: a.seller, event_id: event, topic: "시험", payload_version: "1", payload_redacted: {} });
    await rejects("23505", () => insert("outbox_events", { seller_id: a.seller, event_id: event, topic: "시험", payload_version: "1", payload_redacted: {} }));
    await client.query("SAVEPOINT atomicity");
    const temporary = await insert("products", { seller_id: a.seller, name: "rollback 대상" });
    await client.query("ROLLBACK TO SAVEPOINT atomicity");
    assert.equal((await client.query("SELECT 1 FROM products WHERE id=$1", [temporary])).rowCount, 0);
    assert.equal((await client.query("SELECT 1 FROM outbox_events WHERE id=$1", [outbox])).rowCount, 1);
  });
  const cost = await insert("option_cost_versions", { seller_id: a.seller, sale_option_id: option, amount_krw: "0", recorded_at: now, initial_backfill: true, approved_by: a.user });
  await test("V08 실제 0원 허용·NULL clear/음수·최초 판 중복 거부", async () => {
    await rejects("23502", () => insert("option_cost_versions", { seller_id: a.seller, sale_option_id: option, amount_krw: null, recorded_at: now, initial_backfill: false, effective_from: later, approved_by: a.user }));
    await rejects("23514", () => insert("option_cost_versions", { seller_id: a.seller, sale_option_id: option, amount_krw: "-1", recorded_at: now, initial_backfill: false, effective_from: later, approved_by: a.user }));
    await rejects("23505", () => insert("option_cost_versions", { seller_id: a.seller, sale_option_id: option, amount_krw: "1", recorded_at: now, initial_backfill: true, approved_by: a.user }));
    await rejects("23514", () => client.query("UPDATE option_cost_versions SET amount_krw=1 WHERE id=$1", [cost]));
  });
  await test("V14 시작=끝/잘못된 익일 플래그 거부·자정 넘김 허용", async () => {
    const fields = { seller_id: a.seller, scope_id: scope, timezone: "Asia/Seoul", revision: "1", effective_from: now };
    await rejects("23514", () => insert("execution_windows", { ...fields, start_local: "09:00", end_local: "09:00", ends_next_day: false }));
    await rejects("23514", () => insert("execution_windows", { ...fields, start_local: "22:00", end_local: "06:00", ends_next_day: false }));
    await insert("execution_windows", { ...fields, start_local: "22:00", end_local: "06:00", ends_next_day: true });
  });
  await test("V14 좁힌 다음 창 허용·진행 창 경계 snapshot 변경 거부", async () => {
    await insert("execution_windows", { seller_id: a.seller, scope_id: scope, timezone: "Asia/Seoul", revision: "2", effective_from: later, start_local: "23:00", end_local: "05:00", ends_next_day: true });
    const budget = await insert("browser_budget_windows", { seller_id: a.seller, scope_id: scope, window_started_at: now, window_ends_at: far, page_count: "5", minute_count: "1", hour_count: "5", signal_count: "0" });
    await rejects("23514", () => client.query("UPDATE browser_budget_windows SET window_started_at=clock_timestamp() WHERE id=$1", [budget]));
  });
  await test("V16 2^53 인접·최대 bigint를 문자열로 정확 왕복·0/초과 거부", async () => {
    for (const epoch of ["1", "9007199254740991", "9007199254740992", "9007199254740993", "9223372036854775807"]) {
      await client.query("UPDATE platform_control SET recovery_epoch=$1 WHERE singleton_key='platform'", [epoch]);
      assert.equal((await client.query("SELECT recovery_epoch FROM platform_control")).rows[0].recovery_epoch, epoch);
    }
    await rejects("23514", () => client.query("UPDATE platform_control SET recovery_epoch=0"));
    await rejects("22003", () => client.query("UPDATE platform_control SET recovery_epoch=9223372036854775808"));
    await rejects("23514", () => client.query("UPDATE platform_control SET recovery_epoch=9007199254740993"));
  });
  const device = await insert("runner_devices", { seller_id: a.seller, state: "연결됨", public_key: "격리-공개키", key_generation: "1", device_name: "시험", os: "macOS", app_version: "1", min_version_seen: "1" });
  await test("V04 판매자당 미회수 기기 하나", () => rejects("23505", () => insert("runner_devices", { seller_id: a.seller, state: "연결됨", public_key: "두번째", key_generation: "1", device_name: "시험2", os: "macOS", app_version: "1", min_version_seen: "1" })));
  const commandData = { seller_id: a.seller, runner_device_id: device, device_key_generation: "1", recovery_epoch: epoch, kind: "session_check", scope_id: scope, issuance_key: "session-check-1", state: "pending", issued_at: now, not_after: far, effect_uncertain: false };
  await test("보안 snapshot: 앱의 정상 명령 허용·교차 판매자는 RLS 오류와 구별해 거부", async () => {
    await asRole("sellerorder_app", b.seller, () => rejects("42501", () => insert("runner_commands", { ...commandData, issuance_key: "cross-seller" }), contextError));
    await asRole("sellerorder_app", a.seller, async () => {
      await insert("runner_commands", { ...commandData, issuance_key: "app-matching-context" });
    });
  });
  const command = await insert("runner_commands", commandData);
  await test("V11 stable issuance 중복·잘못된 복구/기기 세대 거부", async () => {
    await rejects("23505", () => insert("runner_commands", commandData));
    await rejects("23514", () => insert("runner_commands", { ...commandData, issuance_key: "bad-epoch", recovery_epoch: "1" }));
    await rejects("23514", () => insert("runner_commands", { ...commandData, issuance_key: "bad-key", device_key_generation: "2" }));
  });
  await test("V11 terminal 결과 되돌림·발급 상한 변경 거부", async () => {
    await client.query("UPDATE runner_commands SET state='completed',result_code='ok',completed_at=clock_timestamp(),session_check_state='로그인됨' WHERE id=$1", [command]);
    await rejects("23514", () => client.query("UPDATE runner_commands SET state='received' WHERE id=$1", [command]));
    await rejects("23514", () => client.query("UPDATE runner_commands SET not_after=not_after+interval '1 minute' WHERE id=$1", [command]));
    await client.query("UPDATE runner_devices SET key_generation=2 WHERE id=$1", [device]);
    assert.equal((await client.query("SELECT device_key_generation FROM runner_commands WHERE id=$1", [command])).rows[0].device_key_generation, "1");
  });
  const job = await insert("jobs", { seller_id: a.seller, kind: "tracking.write", read_write: "write", method: "api", execution_location: "server", connection_id: connection, state: "예약됨", scheduled_at: now, available_at: now, deadline_at: far, idempotency_key: "isolated-job", policy_revision: "r7" });
  const lease = await insert("account_leases", { seller_id: a.seller, connection_id: connection, job_id: job, generation: "1", recovery_epoch: epoch, expires_at: far, external_write_uncertain: false });
  const beforeClaimNotAfter = (await client.query("SELECT not_after FROM jobs WHERE id=$1", [job])).rows[0].not_after;
  await client.query("UPDATE jobs SET state='실행중',version=1,not_after=$1,recovery_epoch=$2 WHERE id=$3", [far, epoch, job]);
  await insert("state_events", { seller_id: a.seller, domain: "job", job_id: job, transition_id: "TRN-JOB-01", from_state: "예약됨", to_state: "실행중", actor_type: "system", occurred_at: now, policy_revision: "r7", correlation_id: id(), aggregate_version: "1" });
  const attempt = await insert("job_attempts", { seller_id: a.seller, job_id: job, sequence: "1", lease_id: lease, lease_generation: "1", recovery_epoch: epoch, not_after: far, started_at: now });
  await test("보안 snapshot: 같은 판매자의 사람 확인 발급 정상 경로", async () => {
    await client.query("SAVEPOINT human_check_case");
    await asRole("sellerorder_app", a.seller, async () => {
      const runnerAttempt = await insert("job_attempts", { seller_id: a.seller, job_id: job, sequence: "2", lease_id: lease, lease_generation: "1", runner_device_id: device, device_key_generation: "2", recovery_epoch: epoch, not_after: far, started_at: now });
      await insert("human_checks", { seller_id: a.seller, job_id: job, attempt_id: runnerAttempt, lease_id: lease, runner_device_id: device, scope_id: scope, lease_generation: "1", device_key_generation: "2", recovery_epoch: epoch, gate: "login", state: "waiting", expires_at: later, requested_at: now });
      await flush();
    });
    await client.query("ROLLBACK TO SAVEPOINT human_check_case");
  });
  const permitData = { seller_id: a.seller, job_id: job, attempt_id: attempt, lease_id: lease, lease_generation: "1", recovery_epoch: epoch, receipt_id: receipt, guard_revision: "0", pre_observation_refs: [], write_started_at: now, expires_at: later, not_after: far, confirmation_until: new Date(far.getTime() + 300_000) };
  await test("V17 허가 한 행 CHECK와 시도 snapshot 상한 검증", async () => {
    await rejects("23514", () => insert("job_write_permits", { ...permitData, expires_at: now }));
    await rejects("23514", () => insert("job_write_permits", { ...permitData, confirmation_until: far }));
    await rejects("23514", () => insert("job_write_permits", { ...permitData, not_after: later, confirmation_until: new Date(later.getTime() + 300_000) }));
    await insert("job_write_permits", permitData);
    await rejects("23505", () => insert("job_write_permits", permitData));
  });
  await test("V17 인수 전 조회 Job 상한 NULL·attempt 비NULL, 옛 attempt 보존", async () => {
    assert.equal(beforeClaimNotAfter, null);
    await rejects("23514", () => insert("job_attempts", { seller_id: a.seller, job_id: job, sequence: "2", lease_id: lease, lease_generation: "1", recovery_epoch: epoch, not_after: null, started_at: now }));
    await client.query("UPDATE account_leases SET generation=2 WHERE id=$1", [lease]);
    assert.equal((await client.query("SELECT lease_generation FROM job_attempts WHERE id=$1", [attempt])).rows[0].lease_generation, "1");
  });
  await test("V12 동의 시간 역전·종류 밖 값 거부·선택 decline 허용", async () => {
    await rejects("23514", () => insert("user_consent_events", { user_id: a.user, sequence: "4", consent_kind: "terms", policy_version: "r1", action: "agree", occurred_at: far, recorded_at: now }));
    await insert("user_consent_events", { user_id: a.user, sequence: "4", consent_kind: "feature_news", policy_version: "r1", action: "decline", occurred_at: now });
  });
  await test("V12 필수 동의 없는 가입 완료 거부", async () => {
    const u = await insert("users", { auth_subject: "격리-미동의", display_name: "미동의" });
    await rejects("23514", () => client.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [u]));
  });
  await test("V12 OIDC 거래 중복 소비/만료 재사용 거부", async () => {
    const tx = await insert("oidc_login_transactions", { provider_app_ref: "격리앱", state_hash: "state-hash", nonce_hash: "nonce-hash", login_cookie_hash: "cookie-hash", issued_at: now, expires_at: far, state: "pending" });
    await client.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp() WHERE id=$1", [tx]);
    await rejects("23514", () => client.query("UPDATE oidc_login_transactions SET state='pending',consumed_at=NULL WHERE id=$1", [tx]));
  });
  await test("V12 세 동의·seller·signup→owner 교체·user receipt 원자 결합", async () => {
    const u = await insert("users", { auth_subject: "격리-가입성공", display_name: "가입성공" });
    const k = await insert("kakao_connections", { user_id: u, provider_app_ref: "격리앱", generation: "1", state: "linked", linked_at: now });
    await client.query("UPDATE users SET current_kakao_connection_id=$1 WHERE id=$2", [k, u]);
    const tx = await insert("oidc_login_transactions", { provider_app_ref: "격리앱", state_hash: "가입-state", nonce_hash: "가입-nonce", login_cookie_hash: "가입-cookie", issued_at: now, expires_at: far, state: "pending" });
    const signupSession = await insert("seller_sessions", { user_id: u, session_kind: "signup", token_hash: "가입-token-hash", csrf_secret_hash: "가입-csrf-hash", issued_at: now, expires_at: far, login_transaction_id: tx });
    const request = { user_id: u, operation_kind: "submitSignupConsents", idempotency_key: id(), request_digest: "세 판/값 digest", source_signup_session_id: signupSession, terms_version: "terms-r1", terms_accepted: true, privacy_policy_version: "privacy-r2", privacy_policy_accepted: true, product_updates_notice_version: "news-r3", product_updates_accepted: false, state: "processing", received_at: now };
    const r = await insert("signup_command_receipts", request);
    for (const [i, [kind, version, action]] of [["terms", "terms-r1", "agree"], ["privacy_processing", "privacy-r2", "agree"], ["feature_news", "news-r3", "decline"]].entries()) {
      await insert("user_consent_events", { user_id: u, sequence: String(i + 1), source_signup_receipt_id: r, consent_kind: kind, policy_version: version, action, occurred_at: now });
    }
    const s = await insert("sellers", { owner_user_id: u, name: "가입 판매자", registered_at: now });
    const ownerSession = await insert("seller_sessions", { user_id: u, seller_id: s, session_kind: "owner", token_hash: "owner-token-hash", csrf_secret_hash: "owner-csrf-hash", issued_at: now, expires_at: far, signup_receipt_id: r });
    await client.query("UPDATE seller_sessions SET replaced_at=$1,replaced_by_session_id=$2 WHERE id=$3", [now, ownerSession, signupSession]);
    await client.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [now, u]);
    await client.query("UPDATE signup_command_receipts SET state='succeeded',result_seller_id=$1,result_session_id=$2,completed_at=$3,http_status=200 WHERE id=$4", [s, ownerSession, now, r]);
    await client.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=$1 WHERE id=$2", [now, tx]);
    await client.query("UPDATE oidc_login_transactions SET state='completed',verified_user_id=$1,result_session_id=$2 WHERE id=$3", [u, signupSession, tx]);
    await flush();
    await rejects("23505", () => insert("signup_command_receipts", request));
    await client.query("SET LOCAL ROLE sellerorder_auth");
    await client.query("SELECT set_config('app.user_id',$1,true)", [u]);
    assert.equal((await client.query("SELECT * FROM users")).rowCount, 1);
    assert.equal((await client.query("SELECT * FROM signup_command_receipts WHERE user_id=$1", [a.user])).rowCount, 0);
    await client.query("RESET ROLE");
  });
  await test("V13 공개 form에는 구매 수량/금액 열이 없음", async () => {
    const columns = await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='order_form_lines'");
    assert.equal(columns.rows.some((r) => ["quantity", "sale_amount", "sale_amount_krw"].includes(r.column_name)), false);
  });
  const batch = await insert("purchase_orders", { seller_id: a.seller, supplier_id: supplier, scheduled_at: now, state: "차수열림", channel_snapshot: "portal_notification", mode_snapshot: "review", template_revision: "1", send_idempotency_key: "batch-1" });
  const run2 = await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: item2, kind: "primary", state: "신규", supplier_id: supplier, option_snapshot: {}, components_snapshot: [] });
  async function line(item: string, run: string) { return insert("po_lines", { seller_id: a.seller, batch_id: batch, fulfillment_id: run, order_item_id: item, product_snapshot: "감귤", option_snapshot: "3kg", sku_snapshot: [], quantity: 1, supplier_id: supplier }); }
  const line1 = await line(item1, fulfillment), line2 = await line(item2, run2);
  const grant = await insert("portal_grants", { seller_id: a.seller, supplier_id: supplier, batch_id: batch, purpose: "order", token_hash: "격리-hash", verified_phone_ref: "격리참조", verified_at: now });
  const portalKey = id();
  let portalReceipt = "";
  await asRole("sellerorder_app", a.seller, async () => { portalReceipt = (await client.query("SELECT so_insert_command_receipt('portal_grant',$1,'submitPortalReply',$2,'portal-digest') id", [grant, portalKey])).rows[0].id; });
  const reply = { seller_id: a.seller, batch_id: batch, grant_id: grant, receipt_id: portalReceipt, reply_kind: "confirm", reply_source: "portal", client_request_uuid: portalKey, request_digest: "portal-digest", occurred_at: now, result: "confirmed" };
  await test("V06 포털 요청 UUID 하나에 서로 다른 두 행 fact 허용·같은 행 재삽입 거부", async () => {
    await insert("supplier_replies", { ...reply, order_item_id: item1, line_id: line1 });
    await insert("supplier_replies", { ...reply, order_item_id: item2, line_id: line2 });
    await flush();
    await rejects("23505", () => insert("supplier_replies", { ...reply, order_item_id: item1, line_id: line1 }));
  });
  await test("V06 회신 line/item과 receipt UUID 불일치 거부", async () => {
    await rejects("23503", () => insert("supplier_replies", { ...reply, order_item_id: item2, line_id: line1, reply_kind: "other" }));
    await rejects("23514", () => insert("supplier_replies", { ...reply, order_item_id: item1, line_id: line1, client_request_uuid: id(), reply_kind: "other" }));
  });
  await test("V06 한 상품주문의 포털 잠금은 다른 미완료 행을 잠그지 않음", async () => {
    await client.query("UPDATE fulfillment_runs SET portal_locked_at=$1 WHERE id=$2", [now, fulfillment]);
    await rejects("23514", () => insert("supplier_replies", { ...reply, order_item_id: item1, line_id: line1, reply_kind: "잠긴 행 시험" }));
    await insert("supplier_replies", { ...reply, order_item_id: item2, line_id: line2, reply_kind: "미완료 행 시험" });
    await flush();
  });
  await test("V02 활성 assignment 1개·freeze 뒤 포함 행/차수 snapshot 수정 거부", async () => {
    await insert("po_assignments", { seller_id: a.seller, order_item_id: item1, fulfillment_id: fulfillment, batch_id: batch, line_id: line1 });
    await rejects("23505", () => insert("po_assignments", { seller_id: a.seller, order_item_id: item1, fulfillment_id: fulfillment, batch_id: batch, line_id: line1 }));
    await client.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [batch]);
    await rejects("23514", () => client.query("UPDATE po_lines SET quantity=2 WHERE id=$1", [line1]));
    await rejects("23514", () => client.query("UPDATE purchase_orders SET template_revision=2 WHERE id=$1", [batch]));
  });
  const share = await insert("share_attempts", { seller_id: a.seller, batch_id: batch, kind: "kakao_excel", created_by_user_id: a.user, issued_receipt_id: receipt, message_template_version: "1", message_args_redacted: {}, portal_grant_id: grant, expires_at: far });
  const shareCommand = { ...commandData, device_key_generation: "2", kind: "share_kakao_excel", share_attempt_id: share, issuance_key: `share:${share}` };
  await insert("runner_commands", shareCommand);
  await test("V11 대상별 share/활성 명령 UNIQUE는 세대와 독립", async () => {
    await rejects("23505", () => insert("share_attempts", { seller_id: a.seller, batch_id: batch, kind: "kakao_excel", created_by_user_id: a.user, issued_receipt_id: receipt, message_template_version: "1", message_args_redacted: {}, expires_at: far }));
    await rejects("23505", () => insert("runner_commands", { ...shareCommand, issuance_key: "가짜 새 identity" }));
    const pred = (await client.query("SELECT pg_get_expr(indpred,indrelid) p FROM pg_index WHERE indexrelid='command_share_active'::regclass")).rows[0].p as string;
    assert.equal(pred.includes("not_after"), false);
  });
  const intake = await insert("intakes", { seller_id: a.seller, sales_source_id: source, intake_method: "paste", state: "접수됨", received_at: now });
  const task = await insert("ai_tasks", { seller_id: a.seller, intake_id: intake, kind: "intake", kind_version: "1", state: "대기", input_revision: "1", candidate_snapshot: [], output_schema_version: "1", created_at: now, expires_at: new Date(now.getTime() + 7 * 86_400_000) });
  const aiClaimData = { seller_id: a.seller, task_id: task, runner_device_id: device, attempt_id: id(), generation: "1", device_key_generation: "2", recovery_epoch: epoch, local_run_id: id(), trigger: "seller_button", input_revision: "1", claimed_at: now, expires_at: later, lease_token_hash: "격리-hash" };
  const claim = await insert("ai_claims", aiClaimData);
  await client.query("UPDATE ai_tasks SET current_claim_id=$1,claimed_runner_id=$2,claim_attempt_id=$3,claim_generation=1,claim_expires_at=$4,claim_device_key_generation=2,claim_recovery_epoch=$5 WHERE id=$6", [claim, device, aiClaimData.attempt_id, later, epoch, task]);
  await flush();
  await test("V10 현재 유효 AI 인수의 중복/다른 시도 인수 거부·snapshot 일치", async () => {
    await rejects("23514", () => insert("ai_claims", { ...aiClaimData, attempt_id: id(), generation: "2" }));
    await rejects("23514", () => client.query("UPDATE ai_claims SET expires_at=$1 WHERE id=$2", [far, claim]));
    await rejects("23503", () => client.query("UPDATE ai_tasks SET claim_attempt_id=$1 WHERE id=$2", [id(), task]));
  });
  await test("V10 AI 제출 UUID 멱등·task/claim/기기 소속 거부", async () => {
    const submission = { seller_id: a.seller, task_id: task, claim_id: claim, runner_device_id: device, client_submission_id: id(), request_digest: "redacted-digest", validation_result: {}, provider: "local", cli_version: "1", model: "local", template_version: "1" };
    await insert("ai_submissions", submission);
    await rejects("23505", () => insert("ai_submissions", submission));
    await rejects("23503", () => insert("ai_submissions", { ...submission, task_id: id(), client_submission_id: id() }));
  });
  await test("V15 가입 미완료 user의 seller 없는 종료 접수·불완전 완료 거부", async () => {
    const u = await insert("users", { auth_subject: "격리-미가입", display_name: "미가입" });
    const k = await insert("kakao_connections", { user_id: u, provider_app_ref: "격리앱", generation: "1", state: "linked", linked_at: now });
    const closure = await insert("account_closure_requests", { user_id: u, kakao_connection_id: k, connection_generation: "1", source: "webhook", state: "accepted", device_revoke_state: "not_required", provider_unlink_state: "pending", ledger_apply_state: "pending", requested_at: now });
    await flush();
    await rejects("23514", () => client.query("UPDATE account_closure_requests SET state='completed',completed_at=clock_timestamp() WHERE id=$1", [closure]));
    await rejects("23514", () => client.query("UPDATE account_closure_requests SET state='completed',completed_at=clock_timestamp(),provider_unlink_state='confirmed',provider_confirmed_at=clock_timestamp(),ledger_apply_state='applied',ledger_entry_ref='test',applied_ledger_revision='1' WHERE id=$1", [closure]));
  });
  await test("V07 가림 뒤 복호화 가능한 PII 잔존 거부", () => rejects("23514", () => insert("order_recipients", { seller_id: a.seller, order_item_id: item1, privacy_state: "masked", masked_at: now, encrypted_name: Buffer.from("격리데이터") })));
  await test("V01 파일 검사 완료 전 업무 참조 거부·검증된 객체 참조 허용", async () => {
    const file = await insert("file_assets", { seller_id: a.seller, purpose: "supplier_template", contains_pii: false, content_hash: "격리-hash", inspection_state: "검사중" });
    await rejects("23514", () => client.query("UPDATE suppliers SET template_asset_id=$1 WHERE id=$2", [file, supplier]));
    await client.query("UPDATE file_assets SET inspection_state='사용가능',object_key='isolated/template',verified_media_type='application/pdf',verified_byte_size=1,checked_at=clock_timestamp() WHERE id=$1", [file]);
    await client.query("UPDATE suppliers SET template_asset_id=$1 WHERE id=$2", [file, supplier]);
    await flush();
  });
  await test("V01 최종 부모 없는 참조는 FK 거부", () => rejects("23503", () => client.query("DELETE FROM products WHERE id=$1", [product])));
  await flush();
  process.stdout.write(`최종 ${passed}개 통과, 전체 검증 데이터 rollback\n`);
} finally {
  await client.query("ROLLBACK").catch(() => undefined);
  await client.end();
}
