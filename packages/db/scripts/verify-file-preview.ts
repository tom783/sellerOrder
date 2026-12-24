import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { completeFile, hash, registerFile } from "./file-asset-test.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-200 검사 목록 v2와 검수 사진의 JPEG 미리보기 참조·파기(DB.md §25.9·§25.10). 격리 PG17 전용.
type Row = Record<string, unknown>;
type Refused = (Error & { code: string; constraint?: string; stdout?: string; stderr?: string }) | undefined;
const target = "20261224070000_file_inspection_v2_preview.sql", v1 = "file-inspection-v1", v2 = "file-inspection-v2", large = "INSPECTION_IMAGE_TOO_LARGE", more = "INSPECTION_MORE_ERRORS";
const old = ["INSPECTION_CONTENT_TYPE_UNSUPPORTED", "INSPECTION_UNREADABLE", "INSPECTION_EXPANDED_LIMIT", "INSPECTION_MACRO", "INSPECTION_FORMULA", "INSPECTION_UNSAFE", "INSPECTION_IMAGE_METADATA"];
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
// 문서의 SQL을 그대로 실행한다.
function documented(label: string, names: string[]) {
  const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label);
  const text = found[1]!.split("\n```")[0]!.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(names.includes(key), key); return `$${names.indexOf(key) + 1}`; });
  return async (client: pg.Client, ...values: unknown[]) => (await client.query(text, values)).rows as Row[];
}
const reserveSql = documented("file-preview-reserve", ["file_id", "preview_object_key"]), readSql = documented("file-preview-read", ["file_id"]);
const objectsSql = documented("file-purge-objects", ["file_id"]), previewDone = documented("file-purge-preview-done", ["step_id", "preview_object_key"]), originalDone = documented("file-purge-original-done", ["step_id", "error_code"]);
const e = await environment("filepreview"), empty = await environment("filepreviewempty");
const before = await mkdtemp(join(tmpdir(), "sellerorder-preview-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-preview-through-"));
const down = (env = e.env) => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env });
const rejected = (codes: string[], ref: string, paths = codes.map(() => "/file")) => ({ state: "거절됨", media: null, size: null, codes, paths, ref });
const photo = { purpose: "inspection_photo" }, jpeg = { media: "image/jpeg", ref: v2 };
const keyOf = (file: { id: string }) => `preview/${file.id}.jpg`;
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) {
    await copyFile(`migrations/${file}`, join(through, file));
    if (file < target) await copyFile(`migrations/${file}`, join(before, file));
  }
  await Promise.all([e.migrate(before), empty.migrate(through)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), rival = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup"), clean = await empty.client();
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  type Who = typeof a;
  async function begin(client: pg.Client = app, role = "sellerorder_app", who: Who = a) {
    await client.query(`BEGIN; SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  async function commit<T>(run: (client: pg.Client) => Promise<T>, client: pg.Client = app, role = "sellerorder_app", who: Who = a) {
    await begin(client, role, who); const value = await outcome(run(client));
    if (value.error) { await client.query("ROLLBACK"); throw value.error; }
    await client.query("COMMIT"); return value.value as T;
  }
  const asCleanup = <T>(run: (c: pg.Client) => Promise<T>) => commit(run, cleanup, "sellerorder_cleanup");
  // 한 시도를 되돌리며 결과만 본다. 지연 검사까지 실행한다.
  async function attempt(client: pg.Client, run: () => Promise<unknown>) {
    await client.query("SAVEPOINT attempt"); const error = (await outcome((async () => { await run(); await flush(client); })())).error as Refused;
    await client.query("ROLLBACK TO SAVEPOINT attempt"); return error;
  }
  function refused(error: Refused, code: string, message: string, label: string) {
    assert(error, `${label}: 거부되지 않음`); assert.equal(error.code, code, `${label}: ${error.message}`);
    assert(error.constraint === message || error.message.includes(message), `${label}: ${error.constraint} ${error.message}`);
  }
  const failed = async (run: Promise<unknown>) => (await outcome(run)).error as Refused;
  // owner로 규칙 하나를 푼 뒤 시도한다. 끝나면 되돌린다.
  async function mutated(loosen: () => Promise<unknown>, run: () => Promise<unknown>) { await begin(db, "sellerorder_owner"); await loosen(); const error = await attempt(db, run); await db.query("ROLLBACK"); return error; }
  async function without(name: string, from: string, to: string) {
    const f = (await db.query("SELECT pg_get_functiondef(oid) def,prosrc FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [name])).rows[0];
    assert.equal(f.prosrc.split(from).length, 2, `변이 위치 하나 필요: ${from}`); await db.query(f.def.replace(f.prosrc, () => f.prosrc.replace(from, () => to)));
  }
  const row = async (key: string) => (await db.query("SELECT inspection_state,inspection_error_catalog_ref,object_key,preview_object_key,checked_at::text,deleted_at,xmin::text FROM file_assets WHERE id=$1", [key])).rows[0] as Row;
  const errors = async (key: string) => (await db.query("SELECT code,path FROM file_inspection_errors WHERE asset_id=$1 ORDER BY position", [key])).rows as Row[];
  const step = async (key: string) => (await db.query("SELECT state FROM retention_steps WHERE id=$1", [key])).rows[0].state as string;
  const structure = async (client: pg.Client) => {
    const found: Record<string, Row[]> = {};
    for (const [key, sql] of Object.entries({
      columns: "SELECT c.relname,a.attname,format_type(a.atttypid,a.atttypmod) type,a.attnotnull,a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum",
      constraints: "SELECT conrelid::regclass::text t,conname,pg_get_constraintdef(oid) def,convalidated FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype<>'n' ORDER BY 1,2",
      functions: "SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1",
      triggers: "SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2",
      policies: "SELECT * FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
      tables: "SELECT relname,pg_get_userbyid(relowner) owner,relacl::text,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY 1",
    })) { found[key] = (await client.query(sql)).rows; assert(found[key].length > 0, key); }
    return found;
  };
  // 이행이 끝난 지 오래된 주문. 실제 보관 함수로 기한을 만든다.
  async function order(at: string, end = true) {
    const instant = new Date(at), s = { seller_id: a.seller }; await begin(db, "sellerorder_owner");
    const parent = await insert(db, "orders", { ...s, sales_source_id: a.source, external_order_id: id(), origin: "manual", ordered_at: instant });
    const item = await insert(db, "order_items", { ...s, order_id: parent, sales_source_id: a.source, external_order_item_id: id(), quantity: 1, name_snapshot: "감귤", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: instant });
    const run = await insert(db, "fulfillment_runs", { ...s, order_item_id: item, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
    await insert(db, "order_recipients", { ...s, order_item_id: item, encrypted_name: Buffer.from("합성"), privacy_state: "보관" }); await db.query("COMMIT");
    return { item, finish: async () => {
      assert(end); await begin(db, "sellerorder_owner");
      for (const [n, transition_id, from_state, to_state] of [[1, "TRN-ORD-04", "신규", "발주보류"], [2, "TRN-ORD-07", "발주보류", "이행중단"]] as const) {
        await db.query("UPDATE fulfillment_runs SET state=$2,version=$3 WHERE id=$1", [run, to_state, n]);
        await insert(db, "state_events", { ...s, domain: "fulfillment", fulfillment_id: run, transition_id, from_state, to_state, actor_type: "system", occurred_at: instant, ...(n === 2 ? { terminal_time_source: "channel" } : {}), policy_revision: "합성", correlation_id: id(), aggregate_version: n });
      }
      await db.query("UPDATE fulfillment_runs SET stopped_at=$2 WHERE id=$1", [run, instant]); await db.query("COMMIT");
    } };
  }
  const photoFor = (item: string) => commit(async c => { const file = await registerFile(c, photo); await insert(c, "asset_order_items", { seller_id: a.seller, asset_id: file.id, order_item_id: item }); return file; });
  const purgeRecord = (item: string) => db.query("SELECT so_purge_record_primitive('order_item',$1)::int n", [item]);

  // FP01: 직전 판의 자료를 둔 채 올린다. v1 완료, 오류 상세, 검사중, 이미 지운 파일, 미리보기 없는 사진.
  const past = await order("2018-12-01T01:00Z"), gone = await order("2018-11-01T01:00Z");
  const legacy = { usable: await photoFor(past.item), rejected: await photoFor(past.item), checking: await photoFor(past.item), purged: await photoFor(gone.item) };
  const usableAt = await commit(c => completeFile(c, legacy.usable, { media: "image/jpeg" })), detail = rejected([old[1]!, old[6]!], v1), rejectedAt = await commit(c => completeFile(c, legacy.rejected, detail));
  await gone.finish(); const legacyStep = await asCleanup(async c => { await c.query("SELECT so_purge_pii('order_item',$1)", [gone.item]); const s = (await c.query("SELECT so_prepare_asset_purge($1) s", [legacy.purged.id])).rows[0].s as string; await c.query("SELECT so_finish_asset_purge($1,NULL)", [s]); return s; });
  const everything = async () => ({ files: (await db.query("SELECT to_jsonb(f)-'preview_object_key' r,xmin::text FROM file_assets f ORDER BY id")).rows, errors: (await db.query("SELECT to_jsonb(x) r,xmin::text FROM file_inspection_errors x ORDER BY id")).rows });
  const rows = await everything(), original = await structure(db); assert.equal(rows.files.length, 4); assert.equal(rows.errors.length, 2);
  await e.migrate(through); await e.migrate(through); const upgraded = await structure(db);
  assert.deepEqual(await everything(), rows, "기존 행은 다시 쓰지 않음"); assert.deepEqual(await structure(clean), upgraded, "빈 DB와 직전 판 upgrade의 구조");
  const text = (x: unknown) => JSON.stringify(x), only = (from: typeof original, other: typeof original, key: string) => { const has = new Set(other[key]!.map(text)); return from[key]!.filter(x => !has.has(text(x))); };
  assert.deepEqual(only(original, upgraded, "functions").map(x => x.f), ["so_file_inspection_consistent()", "so_file_inspection_guard()"], "기존 파기 함수의 본문·권한은 그대로");
  assert.deepEqual(only(upgraded, original, "functions").map(x => x.f), ["so_file_inspection_consistent()", "so_file_inspection_guard()", "so_file_preview_delete_guard()", "so_finish_asset_preview_purge(uuid,text)", "so_reserve_file_preview(uuid,text)"]);
  assert.deepEqual(only(original, upgraded, "constraints").map(x => x.conname), ["file_inspection_catalog", "file_inspection_error_code"]);
  assert.deepEqual(only(upgraded, original, "constraints").map(x => x.conname).sort(), ["file_inspection_catalog", "file_inspection_error_code", "file_inspection_image_too_large", "file_preview_key", "file_preview_purpose", "file_preview_undeleted"]);
  assert.deepEqual(only(upgraded, original, "columns").map(x => x.attname), ["preview_object_key"]); assert.deepEqual(only(upgraded, original, "triggers").map(x => x.tgname), ["z_file_preview_delete"]);
  for (const key of ["columns", "triggers", "policies", "tables"]) assert.deepEqual(only(original, upgraded, key), [], key); for (const key of ["policies", "tables"]) assert.deepEqual(only(upgraded, original, key), [], key);
  assert.equal(await commit(c => completeFile(c, legacy.usable, { media: "image/jpeg" })), usableAt, "v1 완료의 재요청"); assert.equal(await commit(c => completeFile(c, legacy.rejected, detail)), rejectedAt); assert.deepEqual(await errors(legacy.rejected.id), detail.codes.map(code => ({ code, path: "/file" })));
  await down(); assert.deepEqual(await structure(db), original, "down 구조"); await e.migrate(through); assert.deepEqual(await structure(db), upgraded); assert.deepEqual(await everything(), rows);
  process.stdout.write("통과 FP01 직전 판의 v1 완료·검사중·지운 파일을 다시 쓰지 않고 upgrade, 빈 DB와 구조 일치, 기존 파기 함수 불변, down/up 복원\n");

  // FP02: 목록 v2
  const nine = [...old, large], ok = await commit(c => registerFile(c, photo)), tooLarge = await commit(c => registerFile(c, photo));
  await commit(c => completeFile(c, ok, rejected(nine, v2))); assert.deepEqual((await errors(ok.id)).map(x => x.code), nine);
  const largeAt = await commit(c => completeFile(c, tooLarge, rejected([large], v2))); assert.equal(await commit(c => completeFile(c, tooLarge, rejected([large], v2))), largeAt); assert.deepEqual([(await row(tooLarge.id)).inspection_error_catalog_ref, await errors(tooLarge.id)], [v2, [{ code: large, path: "/file" }]]);
  const full = await commit(c => registerFile(c, photo)); await commit(c => completeFile(c, full, rejected([...Array.from({ length: 99 }, () => large), more], v2))); assert.equal((await errors(full.id)).length, 100);
  const plain = await commit(c => registerFile(c)); await commit(c => completeFile(c, plain)); assert.equal((await row(plain.id)).inspection_error_catalog_ref, v1, "worker의 쓰기 기본값은 v1");
  // 여러 표에 걸친 규칙이라 실제 COMMIT에서 거부되고 부모도 검사중으로 남는다.
  const open = await commit(c => registerFile(c, photo)); await begin(); await completeFile(app, open, rejected([old[0]!, large], v1)); refused(await failed(app.query("COMMIT")), "23514", "file_inspection_catalog_code", "v1에 새 코드"); await app.query("ROLLBACK");
  assert.deepEqual([(await row(open.id)).inspection_state, await errors(open.id)], ["검사중", []]);
  const wrong: [string, string, () => Promise<unknown>, () => Promise<unknown>][] = [
    ["v1에 새 코드", "file_inspection_catalog_code", () => completeFile(db, open, rejected([large], v1)), () => without("so_file_inspection_consistent", "f.inspection_error_catalog_ref='file-inspection-v1' AND EXISTS", "false AND EXISTS")],
    ...["/file/sheets/1/rows/1", "/file/sheets/1/rows/1/columns/1"].map((path): [string, string, () => Promise<unknown>, () => Promise<unknown>] => [`새 코드의 위치 ${path}`, "file_inspection_image_too_large", () => completeFile(db, open, rejected([large], v2, [path])), () => db.query("ALTER TABLE file_inspection_errors DROP CONSTRAINT file_inspection_image_too_large")]),
    ...["file-inspection-v3", "file-inspection", "FILE-INSPECTION-V2", " file-inspection-v2", ""].map((ref): [string, string, () => Promise<unknown>, () => Promise<unknown>] => [`모르는 목록 "${ref}"`, "file_inspection_catalog", () => completeFile(db, open, { media: "image/jpeg", ref }), () => db.query("ALTER TABLE file_assets DROP CONSTRAINT file_inspection_catalog")]),
    ["모르는 코드", "file_inspection_error_code", () => completeFile(db, open, rejected(["INSPECTION_PIXEL"], v2)), () => db.query("ALTER TABLE file_inspection_errors DROP CONSTRAINT file_inspection_error_code")],
  ];
  for (const [label, name, run, loosen] of wrong) { refused(await mutated(async () => {}, run), "23514", name, label); assert.equal(await mutated(loosen, run), undefined, `변이 ${label}`); }
  await begin(); refused(await attempt(app, () => completeFile(app, legacy.rejected, { ...detail, ref: v2 })), "23514", "file_inspection_conflict", "끝난 v1을 v2로 다시 완료"); await app.query("ROLLBACK");
  process.stdout.write(`통과 FP02 v2의 코드 9개 저장, v1에 새 코드는 COMMIT에서 거부, 위반 ${wrong.length}종 거부와 규칙별 변이, 끝난 v1을 v2로 바꾸지 않음\n`);

  // FP03: 미리보기 참조는 검사 중에 한 번 적는다.
  const pic = await commit(c => registerFile(c, photo)); await commit(c => reserveSql(c, pic.id, keyOf(pic))); const reserved = await row(pic.id); assert.equal(reserved.preview_object_key, keyOf(pic)); assert.equal(reserved.inspection_state, "검사중");
  await commit(c => reserveSql(c, pic.id, keyOf(pic))); assert.deepEqual(await row(pic.id), reserved, "같은 값은 아무것도 쓰지 않음");
  const checkedAt = await commit(c => completeFile(c, pic, jpeg)); assert(checkedAt); await commit(c => reserveSql(c, pic.id, keyOf(pic))); assert.equal((await row(pic.id)).preview_object_key, keyOf(pic));
  const vacant = await commit(c => registerFile(c, photo)), other = `preview/${pic.id}/2.jpg`, brief = await commit(c => registerFile(c, { ...photo, delete_due_at: new Date(Date.now() + 60000) }));
  await db.query("ALTER TABLE file_assets DISABLE TRIGGER z_file_inspection"); await db.query("UPDATE file_assets SET delete_due_at=clock_timestamp()-interval '1 second' WHERE id=$1", [brief.id]); await db.query("ALTER TABLE file_assets ENABLE TRIGGER z_file_inspection");
  const reserveNo: [string, string, string, string, string | null][] = [
    ["다른 값", "23514", "file_preview_conflict", pic.id, other], ["빈 참조", "23514", "file_preview_key", vacant.id, null], ["파일 ID가 없는 key", "23514", "file_preview_key", vacant.id, "preview/a.jpg"], ["다른 파일의 key", "23514", "file_preview_key", vacant.id, keyOf(pic)],
    ["앞뒤 공백", "23514", "file_preview_key", vacant.id, ` ${keyOf(vacant)}`], ["너무 긴 key", "23514", "file_preview_key", vacant.id, keyOf(vacant) + "x".repeat(1024)], ["없는 파일", "42501", "판매자 파일 없음", id(), "x"],
    ["끝난 파일", "55000", "file_inspection_closed", tooLarge.id, keyOf(tooLarge)], ["기한이 지난 파일", "55000", "file_inspection_closed", brief.id, keyOf(brief)], ["지운 파일", "55000", "file_inspection_closed", legacy.purged.id, keyOf(legacy.purged)],
  ];
  await begin(); for (const [label, code, name, file, key] of reserveNo) refused(await attempt(app, () => reserveSql(app, file, key)), code, name, label);
  for (const purpose of ["order_import", "product_import", "tracking_import", "redacted_evidence", "batch_export"]) { const file = await registerFile(app, { purpose }); refused(await attempt(app, () => reserveSql(app, file.id, keyOf(file))), "23514", "file_preview_purpose", purpose); } await app.query("ROLLBACK");
  await begin(rival, "sellerorder_app", b); refused(await attempt(rival, () => reserveSql(rival, vacant.id, keyOf(vacant))), "42501", "판매자 파일 없음", "다른 판매자"); await rival.query("ROLLBACK");
  const set = (key: string, change: string) => () => db.query(`UPDATE file_assets SET ${change} WHERE id=$1`, [key]), withKey = id();
  const fixed: [string, () => Promise<unknown>, string][] = [["owner의 값 바꾸기", set(pic.id, `preview_object_key='${other}'`), "미리보기 참조 변경 금지"], ["owner의 비우기", set(pic.id, "preview_object_key=NULL"), "미리보기 참조 변경 금지"], ["끝난 파일에 적기", set(tooLarge.id, `preview_object_key='${keyOf(tooLarge)}'`), "미리보기 참조 변경 금지"], ["다른 변경과 섞기", set(vacant.id, `preview_object_key='${keyOf(vacant)}',delete_due_at=clock_timestamp()`), "미리보기 참조 변경 금지"],
    ["미리보기를 갖춘 등록", () => insert(db, "file_assets", { id: withKey, seller_id: a.seller, ...photo, object_key: "x", contains_pii: true, content_hash: hash(), inspection_state: "검사중", preview_object_key: `p/${withKey}` }), "미리보기를 갖춘 파일 등록 금지"]];
  for (const [label, run, message] of fixed) refused(await mutated(async () => {}, run), "23514", message, label);
  refused(await mutated(async () => { await insert(db, "file_assets", { id: withKey, seller_id: a.seller, ...photo, object_key: `p/${withKey}`, contains_pii: true, content_hash: hash(), inspection_state: "검사중" }); }, () => db.query("SELECT so_reserve_file_preview($1,$2)", [withKey, `p/${withKey}`])), "23514", "file_preview_key", "원본과 같은 객체");
  // 규칙을 하나씩 풀면 그 규칙에 기대던 입력이 저장된다.
  const asOwner = (file: string, key: string) => () => db.query("SELECT so_reserve_file_preview($1,$2)", [file, key]), sheet = await commit(c => registerFile(c));
  assert.equal(await mutated(() => db.query("ALTER TABLE file_assets DROP CONSTRAINT file_preview_purpose"), asOwner(sheet.id, keyOf(sheet))), undefined, "변이 용도");
  for (const key of ["preview/a.jpg", keyOf(pic), ` ${keyOf(vacant)}`, keyOf(vacant) + "x".repeat(1024)]) assert.equal(await mutated(() => db.query("ALTER TABLE file_assets DROP CONSTRAINT file_preview_key"), asOwner(vacant.id, key)), undefined, "변이 key");
  assert.equal(await mutated(() => without("so_file_inspection_guard", "RAISE EXCEPTION '미리보기 참조 변경 금지' USING ERRCODE='23514';", "RETURN NEW;"), fixed[0]![1]), undefined, "변이 값 바꾸기"); assert.equal(await mutated(() => without("so_reserve_file_preview", "OR due<=clock_timestamp()", ""), asOwner(brief.id, keyOf(brief))), undefined, "변이 기한");
  refused(await mutated(() => without("so_reserve_file_preview", "f.preview_object_key IS NOT NULL THEN", "false THEN"), asOwner(pic.id, other)), "55000", "file_inspection_closed", "변이: 함수가 놓쳐도 뒤의 규칙이 막음");
  // 두 worker가 서로 다른 key를 적으면 나중 것이 거부된다.
  const pidOf = async (c: pg.Client) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number;
  await begin(app); await begin(rival); await reserveSql(app, vacant.id, keyOf(vacant)); const pids = [await pidOf(rival), await pidOf(app)], waiting = outcome(reserveSql(rival, vacant.id, `preview/${vacant.id}/2.jpg`)); await blocked(db, pids[0]!, pids[1]!); await app.query("COMMIT");
  refused((await waiting).error as Refused, "23514", "file_preview_conflict", "늦은 다른 key"); await rival.query("ROLLBACK"); assert.equal((await row(vacant.id)).preview_object_key, keyOf(vacant));
  process.stdout.write(`통과 FP03 참조는 검사 중에 한 번, 같은 값의 재시도 허용, 거부 ${reserveNo.length + 5 + 1 + fixed.length + 1}종과 변이, 두 worker의 다른 key는 하나만 남음\n`);

  // FP04: 밖으로 새지 않는다.
  const readers = (await db.query("SELECT rolname::text r FROM pg_roles WHERE rolname LIKE 'sellerorder_%' AND has_column_privilege(oid,'file_assets','preview_object_key','SELECT') ORDER BY 1")).rows.map(x => x.r); assert.deepEqual(readers, ["sellerorder_app", "sellerorder_cleanup", "sellerorder_owner"]);
  assert.deepEqual((await db.query("SELECT rolname FROM pg_roles WHERE rolname LIKE 'sellerorder_%' AND rolname<>'sellerorder_owner' AND has_column_privilege(oid,'file_assets','preview_object_key','INSERT,UPDATE')")).rows, []);
  assert.deepEqual((await db.query("SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('v','m')")).rows, [], "조회 view 없음");
  assert.deepEqual((await db.query("SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosrc LIKE '%preview_object_key%' ORDER BY 1")).rows.map(x => x.proname), ["so_file_inspection_guard", "so_finish_asset_preview_purge", "so_reserve_file_preview"], "참조를 다루는 함수. 돌려주는 함수는 없음");
  const acl = (await db.query("SELECT p.proname,array_agg(r.rolname::text ORDER BY 1) who,p.prorettype::regtype::text ret FROM pg_proc p CROSS JOIN pg_roles r WHERE p.pronamespace='public'::regnamespace AND p.proname IN ('so_reserve_file_preview','so_finish_asset_preview_purge','so_file_preview_delete_guard') AND r.rolname LIKE 'sellerorder_%' AND has_function_privilege(r.oid,p.oid,'EXECUTE') GROUP BY 1,3 ORDER BY 1")).rows;
  assert.deepEqual(acl.map(x => [x.proname, x.who.toSorted(), x.ret]), [["so_file_preview_delete_guard", ["sellerorder_owner"], "trigger"], ["so_finish_asset_preview_purge", ["sellerorder_cleanup", "sellerorder_owner"], "void"], ["so_reserve_file_preview", ["sellerorder_app", "sellerorder_owner"], "void"]]);
  const openapi = await readFile(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"); assert(!/preview_?object_?key/i.test(openapi), "공개 계약에 내부 참조 없음");
  await begin(); assert.deepEqual(await readSql(app, pic.id), [{ preview_object_key: keyOf(pic) }]); assert.deepEqual(await readSql(app, vacant.id), [], "검사가 끝나지 않은 사진"); refused(await attempt(app, () => previewDone(app, id(), "x")), "42501", "permission denied", "앱의 파기 확인"); await app.query("ROLLBACK");
  await begin(rival, "sellerorder_app", b); assert.deepEqual(await readSql(rival, pic.id), [], "다른 판매자"); await rival.query("ROLLBACK");
  await begin(cleanup, "sellerorder_cleanup"); refused(await attempt(cleanup, () => reserveSql(cleanup, vacant.id, keyOf(vacant))), "42501", "permission denied", "정리 역할의 참조 쓰기"); await cleanup.query("ROLLBACK");
  process.stdout.write("통과 FP04 참조를 읽는 역할은 앱·정리·owner뿐, 돌려주는 함수·view·공개 계약 없음, 다른 판매자와 검사 전 사진은 0행\n");

  // FP05: 파기. 통과, 검사 확정 실패(참조만 남음), 거절, 미리보기 없음(v1 옛 파일 셋).
  const made = { passed: await photoFor(past.item), unconfirmed: await photoFor(past.item), denied: await photoFor(past.item) };
  for (const file of Object.values(made)) await commit(c => reserveSql(c, file.id, keyOf(file)));
  await commit(c => completeFile(c, made.passed, jpeg)); await commit(c => completeFile(c, made.denied, rejected([large], v2)));
  await begin(); await completeFile(app, made.unconfirmed, rejected([large], v1)); refused(await failed(app.query("COMMIT")), "23514", "file_inspection_catalog_code", "미리보기 저장 뒤 검사 확정 실패"); await app.query("ROLLBACK"); assert.deepEqual([(await row(made.unconfirmed.id)).inspection_state, (await row(made.unconfirmed.id)).preview_object_key], ["검사중", keyOf(made.unconfirmed)], "참조는 남음");
  await past.finish(); await begin(); assert.deepEqual(await readSql(app, made.passed.id), [], "기한이 지난 미리보기는 원본과 함께 안 보임"); refused(await attempt(app, () => reserveSql(app, made.unconfirmed.id, keyOf(made.unconfirmed))), "55000", "file_inspection_closed", "기한 뒤에는 같은 값도 올리지 못함"); await app.query("ROLLBACK");
  const kept = { ...made, usable: legacy.usable, rejected: legacy.rejected, checking: legacy.checking };
  const steps = await asCleanup(async c => { await c.query("SELECT so_purge_pii('order_item',$1)", [past.item]); const s: Record<string, string> = {}; for (const [k, f] of Object.entries(kept)) s[k] = (await c.query("SELECT so_prepare_asset_purge($1) s", [f.id])).rows[0].s; return s; });
  for (const [k, f] of Object.entries(kept)) assert.deepEqual(await asCleanup(c => objectsSql(c, f.id)), [{ object_key: f.object_key, local_temp_ref: null, preview_object_key: k in made ? keyOf(f) : null }], `지울 객체 ${k}`);
  for (const k of ["usable", "rejected", "checking"]) { await asCleanup(c => originalDone(c, steps[k]!, null)); assert.equal((await row(kept[k as "usable"].id)).inspection_state, "파기됨", `미리보기 없는 파일은 그대로 ${k}`); }
  // 원본만 지운 상태: 옛 방식의 완료는 거부되고 아무것도 바뀌지 않는다.
  const was = await row(made.passed.id), finishOld = () => failed(asCleanup(c => originalDone(c, steps.passed!, null)));
  refused(await finishOld(), "23514", "file_preview_undeleted", "원본만 지움"); assert.deepEqual([await row(made.passed.id), await step(steps.passed!)], [was, "pending"]);
  await asCleanup(c => originalDone(c, steps.passed!, "PREVIEW_TIMEOUT")); assert.deepEqual([await row(made.passed.id), await step(steps.passed!)], [was, "failed"]); refused(await finishOld(), "23514", "file_preview_undeleted", "실패를 적은 뒤에도");
  refused(await failed(asCleanup(c => previewDone(c, steps.passed!, keyOf(made.denied)))), "23514", "file_preview_conflict", "다른 객체를 지움"); refused(await failed(asCleanup(c => previewDone(c, steps.passed!, null))), "23514", "file_preview_conflict", "객체를 말하지 않음");
  refused(await failed(commit(c => previewDone(c, steps.passed!, keyOf(made.passed)), cleanup, "sellerorder_cleanup", b)), "42501", "판매자 객체 단계 없음", "다른 판매자의 단계");
  // 미리보기만 지운 상태: 완료가 아니고, 원본 실패를 적고 다시 시도할 수 있다.
  await asCleanup(c => previewDone(c, steps.passed!, keyOf(made.passed))); await asCleanup(c => previewDone(c, steps.passed!, keyOf(made.passed))); let now = await row(made.passed.id); assert.deepEqual([now.preview_object_key, now.object_key, now.deleted_at, await step(steps.passed!)], [null, made.passed.object_key, null, "failed"]);
  await asCleanup(c => originalDone(c, steps.passed!, "OBJECT_TIMEOUT")); assert.equal(await step(steps.passed!), "failed"); assert.equal((await objectsSql(db, made.passed.id))[0]!.object_key, made.passed.object_key, "남은 객체만 다시 시도");
  await asCleanup(c => originalDone(c, steps.passed!, null)); await asCleanup(c => originalDone(c, steps.passed!, null)); await asCleanup(c => previewDone(c, steps.passed!, keyOf(made.passed))); now = await row(made.passed.id); assert.deepEqual([now.inspection_state, now.object_key, now.preview_object_key, await step(steps.passed!)], ["파기됨", null, null, "completed"]); assert(now.deleted_at);
  // 변이: 막는 CHECK를 풀면 원본만 아는 옛 방식이 조용히 끝난다.
  assert.equal(await mutated(() => db.query("ALTER TABLE file_assets DROP CONSTRAINT file_preview_undeleted"), async () => { await originalDone(db, steps.denied!, null); assert.equal(await step(steps.denied!), "completed"); assert.equal((await row(made.denied.id)).preview_object_key, keyOf(made.denied)); }), undefined, "변이 삭제 완료");
  assert.equal(await mutated(() => without("so_finish_asset_preview_purge", "f.preview_object_key IS DISTINCT FROM p_preview_object_key", "false"), () => previewDone(db, steps.denied!, "틀림")), undefined, "변이 다른 객체");
  refused(await mutated(async () => { await db.query("UPDATE retention_steps SET state='completed',completed_at=clock_timestamp() WHERE id=$1", [steps.denied]); }, set(made.denied.id, "preview_object_key=NULL")), "23514", "미리보기 참조 변경 금지", "끝난 단계로 비우기");
  process.stdout.write("통과 FP05 두 객체를 알려 줌, 한쪽만 지우면 완료 거부·재시도 가능(양쪽 순서), 틀린 key·다른 판매자 거부, 미리보기 없는 v1 파일은 옛 방식 그대로, 변이\n");

  // FP06: 5년 기록 파기. 미리보기가 남은 파일은 참조를 잃지 않는다.
  refused(await mutated(async () => {}, () => purgeRecord(past.item)), "55000", "객체 삭제 확인 전 기록 파기 차단", "미리보기가 남은 5년 파기");
  refused(await mutated(async () => {}, () => db.query("DELETE FROM file_assets WHERE id=$1", [made.unconfirmed.id])), "55000", "file_preview_undeleted", "미리보기가 남은 행 삭제");
  assert.equal(await mutated(() => db.query("ALTER TABLE file_assets DISABLE TRIGGER z_file_preview_delete"), () => db.query("DELETE FROM file_assets WHERE id=$1", [vacant.id])), undefined, "변이 행 삭제"); assert.equal((await row(vacant.id)).preview_object_key, keyOf(vacant));
  for (const k of ["unconfirmed", "denied"] as const) { await asCleanup(c => previewDone(c, steps[k]!, keyOf(made[k]))); await asCleanup(c => originalDone(c, steps[k]!, null)); assert.deepEqual([(await row(made[k].id)).inspection_state, await errors(made[k].id), await step(steps[k]!)], ["파기됨", [], "completed"], k); }
  // 아직 주문에 잇지 않은 개인정보 파일은 이 판 전과 같이 기록 파기를 막는다(T277-169). 여기서는 떼어 두고 본다.
  await begin(db, "sellerorder_owner"); refused(await attempt(db, () => purgeRecord(past.item)), "55000", "PII 자산 대상 귀속 누락", "잇지 않은 파일(T277-169 그대로)");
  await db.query("ALTER TABLE file_assets DISABLE TRIGGER z_file_preview_delete"); await db.query("ALTER TABLE file_inspection_errors DISABLE TRIGGER z_file_inspection"); await db.query("DELETE FROM file_inspection_errors x USING file_assets f WHERE f.id=x.asset_id AND f.deleted_at IS NULL"); await db.query("DELETE FROM file_assets WHERE deleted_at IS NULL AND seller_id=$1", [a.seller]); await flush(db); await db.query("SET CONSTRAINTS ALL DEFERRED; ALTER TABLE file_assets ENABLE TRIGGER z_file_preview_delete; ALTER TABLE file_inspection_errors ENABLE TRIGGER z_file_inspection");
  assert((await purgeRecord(past.item)).rows[0].n > 0); assert((await purgeRecord(gone.item)).rows[0].n > 0); await flush(db); assert.equal((await db.query("SELECT count(*)::int n FROM file_assets WHERE id=ANY($1)", [[...Object.values(kept), legacy.purged].map(f => f.id)])).rows[0].n, 0); await db.query("ROLLBACK"); assert.equal(await step(legacyStep), "completed");
  process.stdout.write("통과 FP06 미리보기가 남으면 5년 파기와 행 삭제 거부, 모두 확인한 파일과 미리보기 없는 옛 파일의 5년 파기는 끝까지 됨, 변이\n");

  // FP07: 회신에 붙지 않은 사진. 주문이 끝나지 않아 기한이 없다. so_trade_photo_fix_retention(§19.29.3, T277-144)이 할 기한 고정을 대신 적는다.
  const live = await order("2026-12-01T01:00Z", false), loose = await photoFor(live.item); await commit(c => reserveSql(c, loose.id, keyOf(loose))); await commit(c => completeFile(c, loose, jpeg));
  refused(await failed(asCleanup(c => c.query("SELECT so_prepare_asset_purge($1)", [loose.id]))), "55000", "파일 기한 고정 전", "기한을 고정하기 전");
  await commit(c => c.query("UPDATE file_assets SET delete_due_at=t.t,retention_fixed_at=t.t FROM (SELECT clock_timestamp() t) t WHERE id=$1", [loose.id]), db, "sellerorder_owner");
  const looseStep = await asCleanup(async c => (await c.query("SELECT so_prepare_asset_purge($1) s", [loose.id])).rows[0].s as string); assert.equal((await asCleanup(c => objectsSql(c, loose.id)))[0]!.preview_object_key, keyOf(loose));
  refused(await failed(asCleanup(c => originalDone(c, looseStep, null))), "23514", "file_preview_undeleted", "붙지 않은 사진의 원본만"); await asCleanup(async c => { await previewDone(c, looseStep, keyOf(loose)); await originalDone(c, looseStep, null); }); assert.equal((await row(loose.id)).inspection_state, "파기됨");
  process.stdout.write("통과 FP07 붙지 않은 사진은 기한을 고정하면 미리보기까지 정리됨(고정 함수는 T277-144라 owner가 대신 적음)\n");

  // FP08: 되돌리기 금지
  const stuck = async (env: typeof e.env, message: string) => { const x = await failed(down(env)); assert(`${x?.stdout}${x?.stderr}`.includes(message), String(x)); };
  await stuck(e.env, "검사 목록 v2 down 금지"); assert.deepEqual(await structure(db), upgraded);
  await clean.query("BEGIN"); const c = await fixture(clean); await clean.query("COMMIT"); await clean.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await clean.query("SELECT set_config('app.seller_id',$1,true)", [c.seller]); const only1 = await registerFile(clean, photo); await reserveSql(clean, only1.id, keyOf(only1)); await completeFile(clean, only1, { media: "image/jpeg", ref: v1 }); await clean.query("COMMIT");
  await stuck(empty.env, "미리보기 down 금지"); assert.deepEqual(await structure(clean), upgraded);
  process.stdout.write("통과 FP08 v2 결과나 지우지 않은 미리보기가 있으면 down 거부, 구조 그대로\n");
} finally { await e.close(); await empty.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
