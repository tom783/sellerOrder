import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { catalog, completeFile, hash, registerFile, xlsx, type Registered } from "./file-asset-test.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { fixture, snapshot } from "./supplier-template-test.ts";

// T277-142 파일 최초 검사 결과의 저장과 file_assets 직접 쓰기 회수(DB.md §25). 격리 PG17 전용.
type Row = Record<string, unknown>;
type Refused = (Error & { code: string; constraint?: string; stdout?: string; stderr?: string }) | undefined;
const target = "20261224030000_file_inspection_results.sql";
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
function documented(label: string, names: string[]) {
  const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label);
  const text = found[1]!.split("\n```")[0]!.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(names.includes(key), key); return `$${names.indexOf(key) + 1}`; });
  return (client: pg.Client, ...values: unknown[]) => client.query(text, values);
}
const e = await environment("fileinspection"), empty = await environment("fileempty");
const before = await mkdtemp(join(tmpdir(), "sellerorder-file-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-file-through-"));
const down = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
const more = "INSPECTION_MORE_ERRORS", plain = ["INSPECTION_CONTENT_TYPE_UNSUPPORTED", "INSPECTION_UNREADABLE", "INSPECTION_EXPANDED_LIMIT", "INSPECTION_MACRO", "INSPECTION_FORMULA", "INSPECTION_UNSAFE", "INSPECTION_IMAGE_METADATA"];
const rejected = (codes: (string | null)[], paths: (string | null)[] = codes.map(() => "/file")) => ({ state: "거절됨", media: null, size: null, codes, paths });
const fill = (n: number) => Array.from({ length: n }, (_, i) => plain[i % 7]!);
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) {
    await copyFile(`migrations/${file}`, join(through, file));
    if (file < target) await copyFile(`migrations/${file}`, join(before, file));
  }
  await Promise.all([e.migrate(before), empty.migrate(through)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), rival = await e.client("sellerorder_app");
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
  // 한 시도를 되돌리며 결과만 본다. 지연 검사까지 실행한다.
  async function attempt(client: pg.Client, run: () => Promise<unknown>) {
    await client.query("SAVEPOINT attempt"); const error = (await outcome((async () => { await run(); await flush(client); })())).error as Refused;
    await client.query("ROLLBACK TO SAVEPOINT attempt"); return error;
  }
  function refused(error: Refused, code: string, message: string, label: string) {
    assert(error, `${label}: 거부되지 않음`); assert.equal(error.code, code, `${label}: ${error.message}`);
    assert(error.constraint === message || error.message.includes(message), `${label}: ${error.message}`);
  }
  // 설치된 함수에서 한 곳을 바꾼다. 되돌리는 것은 부르는 쪽의 ROLLBACK이다.
  async function without(name: string, from: string, to: string) {
    const f = (await db.query("SELECT pg_get_functiondef(oid) def,prosrc FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [name])).rows[0];
    assert.equal(f.prosrc.split(from).length, 2, `변이 위치 하나 필요: ${from}`); await db.query(f.def.replace(f.prosrc, () => f.prosrc.replace(from, () => to)));
  }
  const row = async (client: pg.Client, key: string) => (await client.query("SELECT inspection_state,inspection_error_catalog_ref,verified_media_type,verified_byte_size,checked_at::text,object_key,deleted_at,xmin::text FROM file_assets WHERE id=$1", [key])).rows[0] as Row;
  const errors = async (client: pg.Client, key: string) => (await client.query("SELECT position,code,path FROM file_inspection_errors WHERE asset_id=$1 ORDER BY position", [key])).rows as Row[];
  const structure = async (client: pg.Client) => {
    const found: Record<string, unknown[]> = {};
    for (const [key, sql] of Object.entries({
      columns: "SELECT c.relname,a.attname,format_type(a.atttypid,a.atttypmod) type,a.attnotnull,pg_get_expr(d.adbin,d.adrelid) dflt,a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum",
      constraints: "SELECT conrelid::regclass::text t,conname,pg_get_constraintdef(oid) def,convalidated FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype<>'n' ORDER BY 1,2",
      indexes: "SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1",
      functions: "SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1",
      triggers: "SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2",
      policies: "SELECT * FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
      tables: "SELECT relname,pg_get_userbyid(relowner) owner,relacl::text,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY 1",
    })) { found[key] = (await client.query(sql)).rows; assert(found[key].length > 0, key); }
    return found;
  };

  // FI01: 직전 판의 자료. 이 판 전에는 앱이 직접 넣을 수 있었다.
  const old = (inspection_state: string, more: Row = {}) => ({ seller_id: a.seller, purpose: "intake", object_key: id(), contains_pii: false, content_hash: "예전 형식", inspection_state, ...more });
  const done = { verified_media_type: "text/plain", verified_byte_size: 1, checked_at: new Date("2026-12-01T00:00Z") };
  const legacy = await commit(async c => ({ usable: await insert(c, "file_assets", old("사용가능", done)), rejected: await insert(c, "file_assets", old("거절됨", done)), waiting: await insert(c, "file_assets", old("검사대기")), checking: await insert(c, "file_assets", old("검사중")) }));
  const everything = async () => (await db.query("SELECT to_jsonb(f)-'inspection_error_catalog_ref' r FROM file_assets f ORDER BY id")).rows;
  const oldRows = await everything(), original = await structure(db);
  await e.migrate(through); await e.migrate(through);
  const upgraded = await structure(db);
  assert.deepEqual(await everything(), oldRows, "과거 행 보존"); assert.equal((await db.query("SELECT count(*)::int n FROM file_assets WHERE inspection_error_catalog_ref IS NOT NULL")).rows[0].n, 0);
  assert.deepEqual(await structure(await empty.client()), upgraded, "빈 DB와 직전 판 upgrade의 구조");
  const text = (x: unknown) => JSON.stringify(x), added = (key: string) => { const was = new Set(original[key]!.map(text)); return upgraded[key]!.filter(x => !was.has(text(x))) as Row[]; };
  const removed = (key: string) => { const now = new Set(upgraded[key]!.map(text)); return original[key]!.filter(x => !now.has(text(x))) as Row[]; };
  assert.deepEqual(removed("functions").map(x => x.f), ["so_finish_asset_purge(uuid,text)"]); assert.deepEqual(removed("tables").map(x => x.relname), ["file_assets"]);
  for (const key of ["columns", "constraints", "indexes", "triggers", "policies"]) assert.deepEqual(removed(key), [], key);
  assert.equal(added("functions").length, 6); assert.deepEqual(added("tables").map(x => x.relname), ["file_assets", "file_inspection_errors"]);
  await down(); assert.deepEqual(await structure(db), original, "down 구조"); assert.deepEqual(await everything(), oldRows); await e.migrate(through); assert.deepEqual(await structure(db), upgraded);
  process.stdout.write("통과 FI01 직전 판 자료 네 가지 보존(상세 미상 NULL), 빈 DB와 upgrade 구조 일치, 바뀐 기존 함수·권한 하나씩, down/up 복원\n");

  // FI02: 실제 app 로그인의 직접 쓰기. 권한을 되돌린 변이에서는 등록과 지우기가 통과한다.
  const fresh = await commit(registerFile);
  const direct: [string, () => Promise<unknown>][] = [
    ["부모 INSERT", () => insert(app, "file_assets", old("사용가능", done))], ["부모 INSERT 검사중", () => insert(app, "file_assets", old("검사중"))],
    ["부모 상태 UPDATE", () => app.query("UPDATE file_assets SET inspection_state='사용가능' WHERE id=$1", [fresh.id])], ["부모 기한 UPDATE", () => app.query("UPDATE file_assets SET delete_due_at=NULL WHERE id=$1", [fresh.id])],
    ["부모 DELETE", () => app.query("DELETE FROM file_assets WHERE id=$1", [fresh.id])], ["부모 잠금", () => app.query("SELECT 1 FROM file_assets WHERE id=$1 FOR UPDATE", [fresh.id])],
    ["자식 INSERT", () => insert(app, "file_inspection_errors", { seller_id: a.seller, asset_id: fresh.id, position: 1, code: plain[0], path: "/file" })],
    ["자식 UPDATE", () => app.query("UPDATE file_inspection_errors SET path='/file'")], ["자식 DELETE", () => app.query("DELETE FROM file_inspection_errors")],
  ];
  await begin(); for (const [label, run] of direct) refused(await attempt(app, run), "42501", "permission denied", label); await app.query("ROLLBACK");
  await db.query("GRANT INSERT,UPDATE ON file_assets TO sellerorder_app"); await begin();
  for (const label of ["부모 INSERT", "부모 INSERT 검사중", "부모 기한 UPDATE", "부모 잠금"]) assert.equal(await attempt(app, direct.find(x => x[0] === label)![1]), undefined, `권한 변이 ${label}`);
  // 권한이 잘못 돌아와도 검사 결과는 guard가 막는다.
  refused(await attempt(app, direct[2]![1]), "23514", "파일 검사 결과 변경 금지", "권한 변이 상태"); await app.query("ROLLBACK");
  await db.query("REVOKE INSERT,UPDATE ON file_assets FROM sellerorder_app");
  const acl = (await db.query(`SELECT p.proname,array_agg(r.rolname::text ORDER BY r.rolname) who FROM pg_proc p CROSS JOIN pg_roles r WHERE p.pronamespace='public'::regnamespace AND p.proname IN ('so_register_quarantined_file','so_complete_file_inspection','so_file_inspection_guard','so_file_inspection_error_guard','so_file_inspection_consistent')
    AND r.rolname IN ('sellerorder_owner','sellerorder_app','sellerorder_auth','sellerorder_connector','sellerorder_delivery','sellerorder_cleanup') AND has_function_privilege(r.oid,p.oid,'EXECUTE') GROUP BY 1 ORDER BY 1`)).rows;
  assert.deepEqual(acl, ["so_complete_file_inspection", "so_file_inspection_consistent", "so_file_inspection_error_guard", "so_file_inspection_guard", "so_register_quarantined_file"].map(proname => ({ proname, who: proname.startsWith("so_file") ? ["sellerorder_owner"] : ["sellerorder_app", "sellerorder_owner"] })));
  assert.deepEqual((await db.query("SELECT r.rolname,t.t FROM pg_roles r CROSS JOIN unnest(ARRAY['file_assets','file_inspection_errors']) t(t) WHERE r.rolname LIKE 'sellerorder_%' AND r.rolname<>'sellerorder_owner' AND (has_table_privilege(r.oid,t.t,'INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(r.oid,t.t,'INSERT,UPDATE'))")).rows, [], "일반 역할의 쓰기 권한");
  assert.deepEqual((await db.query("SELECT rolname FROM pg_roles WHERE rolname LIKE 'sellerorder_%' AND has_table_privilege(oid,'file_inspection_errors','SELECT') ORDER BY 1")).rows.map(x => x.rolname), ["sellerorder_app", "sellerorder_owner"]);
  process.stdout.write(`통과 FI02 실제 app 로그인의 직접 쓰기·잠금 ${direct.length}종 거부와 권한 변이, 두 entry의 EXECUTE는 app·owner만\n`);

  // FI03: 등록
  const begun = (await db.query("SELECT clock_timestamp() t")).rows[0].t as Date;
  for (const purpose of ["order_import", "product_import", "tracking_import", "inspection_photo", "redacted_evidence", "batch_export"]) {
    const file = await commit(c => registerFile(c, { purpose, object_key: null, local_temp_ref: id(), delete_due_at: new Date(Date.now() + 86400000) }));
    const r = (await db.query("SELECT seller_id,purpose,inspection_state,inspection_error_catalog_ref,verified_media_type,verified_byte_size,checked_at,content_hash,created_at FROM file_assets WHERE id=$1", [file.id])).rows[0]; assert(r.created_at >= begun);
    assert.deepEqual({ ...r, created_at: null }, { seller_id: a.seller, purpose, inspection_state: "검사중", inspection_error_catalog_ref: null, verified_media_type: null, verified_byte_size: null, checked_at: null, content_hash: file.content_hash, created_at: null });
  }
  // [이름, 입력, 코드, 문구, 그 규칙을 빼는 변이]
  const bad: [string, Parameters<typeof registerFile>[1], [string, string]][] = [
    ["공급처 양식", { purpose: "supplier_template" }, ["'batch_export')", "'batch_export','supplier_template')"]], ["모르는 용도", { purpose: "intake" }, ["p_purpose NOT IN (", "p_purpose='' AND p_purpose NOT IN ("]],
    ["참조 없음", { object_key: null }, ["num_nonnulls(p_object_key,p_local_temp_ref)=0 OR ", ""]], ["빈 객체 참조", { object_key: " " }, ["btrim(p_object_key)='' OR ", ""]], ["빈 임시 참조", { local_temp_ref: "" }, ["btrim(p_local_temp_ref)='' OR ", ""]],
    ["대문자 hash", { content_hash: hash().toUpperCase().replace(/^./, "A") }, ["p_content_hash !~ '^[a-f0-9]{64}$'", "false"]], ["짧은 hash", { content_hash: "abc" }, ["p_content_hash !~ '^[a-f0-9]{64}$'", "false"]], ["줄바꿈이 붙은 hash", { content_hash: hash() + "\n" }, ["p_content_hash !~ '^[a-f0-9]{64}$'", "false"]],
    ["지난 기한", { delete_due_at: new Date(Date.now() - 1000) }, ["p_delete_due_at<=at", "false"]],
  ];
  const nulls: [string, Row][] = [["용도 NULL", { purpose: null }], ["hash NULL", { content_hash: null }], ["개인정보 여부 NULL", { contains_pii: null }]];
  await begin(); for (const [label, input] of [...bad, ...nulls]) refused(await attempt(app, () => registerFile(app, input as Row)), "23514", "file_inspection_input", label); await app.query("ROLLBACK");
  for (const [label, input, change] of bad) { await begin(db, "sellerorder_owner"); await without("so_register_quarantined_file", ...change); assert.equal(await attempt(db, () => registerFile(db, input)), undefined, `변이 ${label}`); await db.query("ROLLBACK"); }
  await app.query("BEGIN; SET LOCAL ROLE sellerorder_app"); await app.query("SELECT set_config('app.seller_id','',true)"); refused(await attempt(app, () => registerFile(app)), "42501", "판매자 문맥 필요", "문맥 없음"); await app.query("ROLLBACK");
  process.stdout.write(`통과 FI03 용도 여섯 가지 등록(판매자·시각은 DB가 정함), 거부 ${bad.length + nulls.length + 1}종과 변이 ${bad.length}종\n`);

  // FI04: 최초 완료
  const usable = await commit(registerFile), usableAt = await commit(c => completeFile(c, usable, { size: 0 }));
  assert.deepEqual({ ...(await row(db, usable.id)), xmin: null }, { inspection_state: "사용가능", inspection_error_catalog_ref: catalog, verified_media_type: xlsx, verified_byte_size: "0", checked_at: usableAt, object_key: usable.object_key, deleted_at: null, xmin: null }); assert.deepEqual(await errors(db, usable.id), []);
  const long = "1".repeat(56), places = ["/file", "/file/sheets/1/rows/1", "/file/sheets/2/rows/10/columns/3", `/file/sheets/${long}/rows/${long}/columns/${long}`];
  for (const [label, codes, paths] of [["오류 하나", [plain[1]!], ["/file"]], ["위치 네 가지와 중복", [plain[3]!, plain[4]!, plain[4]!, plain[4]!, plain[5]!], [...places, places[1]!]], ["일반 오류 100개", fill(100), fill(100).map(() => "/file")], ["100개를 넘음", [...fill(99), more], fill(100).map(() => "/file")]] as const) {
    const file = await commit(registerFile); await commit(c => completeFile(c, file, rejected([...codes], [...paths])));
    assert.deepEqual(await errors(db, file.id), codes.map((code, i) => ({ position: i + 1, code, path: paths[i] })), label); assert.equal((await row(db, file.id)).inspection_state, "거절됨");
  }
  const known = await commit(registerFile); await commit(c => completeFile(c, known, { ...rejected([plain[3]!]), media: xlsx, size: 7 })); assert.equal((await row(db, known.id)).verified_byte_size, "7", "거절이어도 확인한 크기는 남음");
  const inputs: [string, Row, [string, string]?][] = [
    ["판 NULL", { ref: null }, ["p_catalog_ref IS NULL OR ", ""]], ["코드 배열 NULL", { ...rejected([]), codes: null }], ["위치 배열 NULL", { ...rejected([plain[0]!]), paths: null }], ["코드 원소 NULL", rejected([null])], ["위치 원소 NULL", rejected([plain[0]!], [null])],
    ["길이 다름", rejected([plain[0]!, plain[1]!], ["/file"])], ["2차원 배열", { ...rejected([]), codes: [[plain[0], plain[1]]], paths: [["/file", "/file"]] }, ["array_ndims(p_codes)>1 OR array_ndims(p_paths)>1 OR ", ""]], ["빈 형식", { media: " " }, ["btrim(p_media_type)=''", "false"]], ["100자를 넘는 형식", { media: "x".repeat(101) }, ["char_length(p_media_type)>100", "false"]],
    ["사용가능인데 오류", { codes: [plain[0]], paths: ["/file"] }], ["거절인데 오류 없음", rejected([])], ["오류 101개", rejected(fill(101))], ["사용가능인데 형식 없음", { media: null }], ["사용가능인데 크기 없음", { size: null }], ["모르는 상태", { state: "만료됨" }], ["상태 NULL", { state: null }],
  ];
  const spelled = (path: string) => rejected([plain[4]!], [path]);
  const table: [string, string, Row][] = [
    ["모르는 판", "file_inspection_catalog", { ref: "file-inspection-v2" }], ["모르는 코드", "file_inspection_error_code", rejected(["INSPECTION_TIMEOUT"])],
    ...["", "file", "/file/", " /file", "/file\n", "/file/sheets/1", "/file/sheets/0/rows/1", "/file/sheets/01/rows/1", "/file/sheets/+1/rows/1", "/file/sheets/-1/rows/1", "/file/sheets/1.0/rows/1", "/file/sheets/1e2/rows/1", "/file/sheets/1/rows/1/columns/0", "/file/sheets/1/rows/1/columns/A", "/file/sheets/주문/rows/1", "/file/sheets/1/rows/1/columns/1/x", `/file/sheets/1/rows/${"1".repeat(200)}`].map((p): [string, string, Row] => [`위치 ${JSON.stringify(p).slice(0, 40)}`, "file_inspection_error_path", spelled(p)]),
    ["나머지 표시만 하나", "file_inspection_more_errors", rejected([more])], ["나머지 표시가 앞에", "file_inspection_more_errors", rejected([more, ...fill(99)])], ["나머지 표시가 둘", "file_inspection_more_errors", rejected([...fill(98), more, more])], ["나머지 표시의 다른 위치", "file_inspection_more_errors", rejected([...fill(99), more], [...fill(99).map(() => "/file"), "/file/sheets/1/rows/1"])],
    ["음수 크기", "file_assets_verified_byte_size_check", { size: -1 }],
  ];
  await begin(); const open = await registerFile(app);
  for (const [label, input] of inputs) refused(await attempt(app, () => completeFile(app, open, input)), "23514", "file_inspection_input", label);
  for (const [label, name, input] of table) refused(await attempt(app, () => completeFile(app, open, input)), "23514", name, label);
  await app.query("ROLLBACK");
  // CHECK를 하나씩 빼면 그 CHECK에 기대던 입력이 저장된다.
  for (const name of new Set(table.map(x => x[1]))) {
    await begin(db, "sellerorder_owner"); const file = await registerFile(db); await flush(db); await db.query(`ALTER TABLE ${name.startsWith("file_inspection_error") || name.endsWith("more_errors") ? "file_inspection_errors" : "file_assets"} DROP CONSTRAINT ${name}`);
    for (const [label, , input] of table.filter(x => x[1] === name)) assert.equal(await attempt(db, () => completeFile(db, file, input)), undefined, `변이 ${name}: ${label}`); await db.query("ROLLBACK");
  }
  // 함수 앞 검사를 빼도 뒤의 규칙이 막는지, 아니면 저장되는지 본다. 어느 쪽이든 이름이 달라진다.
  for (const [label, input, change] of inputs) if (change) {
    await begin(db, "sellerorder_owner"); const file = await registerFile(db); await without("so_complete_file_inspection", ...change); const error = await attempt(db, () => completeFile(db, file, input)); assert.notEqual(error?.constraint, "file_inspection_input", `변이 ${label}`); await db.query("ROLLBACK");
  }
  // 상태와 오류 수의 검사를 빼면 표의 CHECK와 지연 검사가 대신 거부한다.
  await begin(db, "sellerorder_owner"); const loose = await registerFile(db); await without("so_complete_file_inspection", "OR p_state='거절됨' AND cardinality(p_codes) BETWEEN 1 AND 100) IS NOT TRUE", "OR true) IS NOT TRUE");
  for (const [label, input] of inputs.slice(9)) { const error = await attempt(db, () => completeFile(db, loose, input)); assert(error, `변이 ${label}: 뒤의 규칙도 거부해야 함`); assert.notEqual(error.constraint, "file_inspection_input", label); } await db.query("ROLLBACK");
  process.stdout.write(`통과 FI04 사용가능·거절 1·5·100개·나머지 표시, 입력 거부 ${inputs.length}종, 저장 형식 거부 ${table.length}종과 CHECK별 변이\n`);

  // FI05: 같은 완료의 재요청, 다른 결과, 다른 파일
  const detail = { ...rejected([plain[4]!, plain[5]!], [places[1]!, places[2]!]), media: xlsx, size: 9 }, first = await commit(registerFile), firstAt = await commit(c => completeFile(c, first, detail));
  const kept = async () => ({ file: await row(db, first.id), errors: (await db.query("SELECT id,position,code,path,xmin::text FROM file_inspection_errors WHERE asset_id=$1 ORDER BY position", [first.id])).rows }), was = await kept();
  assert.equal(await commit(c => completeFile(c, first, detail)), firstAt); assert.equal(await commit(c => completeFile(c, usable, { size: 0 })), usableAt); assert.deepEqual(await kept(), was, "재요청은 아무것도 쓰지 않음");
  const different: [string, Row, string, string][] = [
    ["사용가능으로", { state: "사용가능", codes: [], paths: [] }, "(f.inspection_state,", "(p_state,"], ["다른 형식", { ...detail, media: "application/pdf" }, "f.verified_media_type,f.verified_byte_size,f.inspection_error", "p_media_type,f.verified_byte_size,f.inspection_error"], ["다른 크기", { ...detail, size: 8 }, "f.verified_media_type,f.verified_byte_size,f.inspection_error", "f.verified_media_type,p_byte_size,f.inspection_error"],
    ["다른 코드", { ...detail, codes: [plain[4]!, plain[6]!] }, "catalog_ref,codes,paths) IS", "catalog_ref,ARRAY(SELECT unnest(p_codes)),paths) IS"], ["다른 위치", { ...detail, paths: [places[1]!, "/file"] }, "catalog_ref,codes,paths) IS", "catalog_ref,codes,ARRAY(SELECT unnest(p_paths))) IS"], ["다른 순서", { ...detail, codes: [plain[5]!, plain[4]!], paths: [places[2]!, places[1]!] }, "", ""],
    ["오류 추가", { ...detail, codes: [...detail.codes, plain[0]!], paths: [...detail.paths, "/file"] }, "", ""], ["다른 판", { ...detail, ref: "file-inspection-v2" }, "p_state,p_media_type,p_byte_size,p_catalog_ref,ARRAY", "p_state,p_media_type,p_byte_size,f.inspection_error_catalog_ref,ARRAY"],
  ];
  await begin(); for (const [label, input] of different) refused(await attempt(app, () => completeFile(app, first, input)), "23514", "file_inspection_conflict", label);
  const identities: [string, Row, [string, string]][] = [["다른 객체", { object_key: id() }, ["(f.object_key,", "(p_object_key,"]], ["다른 임시 참조", { local_temp_ref: id() }, ["(f.object_key,f.local_temp_ref,", "(f.object_key,p_local_temp_ref,"]], ["다른 내용", { content_hash: hash() }, ["f.local_temp_ref,f.content_hash) IS", "f.local_temp_ref,p_content_hash) IS"]]];
  const another = await registerFile(app);
  for (const [label, input] of identities) { refused(await attempt(app, () => completeFile(app, another, input)), "23514", "file_inspection_identity", label); refused(await attempt(app, () => completeFile(app, first, { ...detail, ...input })), "23514", "file_inspection_identity", `${label}(재요청)`); }
  await app.query("ROLLBACK");
  for (const [label, input, from, to] of different) if (from) { await begin(db, "sellerorder_owner"); await without("so_complete_file_inspection", from, to); if (label === "사용가능으로") input.codes = detail.codes; const run = label === "사용가능으로" ? { ...detail, state: "거절됨" } : input; assert.equal(await attempt(db, () => completeFile(db, first, run)), undefined, `변이 ${label}`); await db.query("ROLLBACK"); }
  for (const [label, input, change] of identities) { await begin(db, "sellerorder_owner"); const file = await registerFile(db); await without("so_complete_file_inspection", ...change); assert.equal(await attempt(db, () => completeFile(db, file, input)), undefined, `변이 ${label}`); await db.query("ROLLBACK"); }
  process.stdout.write(`통과 FI05 같은 완료는 처음 시각과 같은 행을 돌려줌, 다른 결과 ${different.length}종·다른 파일 ${identities.length}종 거부와 변이\n`);

  // FI06: 이 판 전의 행과 다른 판매자
  await begin();
  for (const [label, key] of Object.entries(legacy)) {
    const r = (await db.query("SELECT object_key,local_temp_ref,content_hash FROM file_assets WHERE id=$1", [key])).rows[0], run = () => completeFile(app, { id: key, ...r });
    if (label === "checking") assert.equal(await attempt(app, run), undefined, "검사중인 옛 행은 끝낼 수 있음"); else refused(await attempt(app, run), "55000", "file_inspection_closed", `옛 행 ${label}`);
    assert.equal((await row(app, key)).inspection_error_catalog_ref, null, "옛 행은 그대로 읽힘");
  }
  refused(await attempt(app, () => completeFile(app, { ...usable, id: id() })), "42501", "판매자 파일 없음", "없는 파일"); await app.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await without("so_complete_file_inspection", "f.inspection_state<>'검사중' OR f.checked_at IS NOT NULL", "false");
  const oldUsable = (await db.query("SELECT id,object_key,local_temp_ref,content_hash FROM file_assets WHERE id=$1", [legacy.usable])).rows[0] as Registered; refused(await attempt(db, () => completeFile(db, oldUsable)), "23514", "파일 검사 결과 변경 금지", "변이: guard도 옛 결과를 지킴"); await db.query("ROLLBACK");
  await begin(rival, "sellerorder_app", b);
  assert.deepEqual([await row(rival, first.id), await errors(rival, first.id)], [undefined, []]); refused(await attempt(rival, () => completeFile(rival, fresh)), "42501", "판매자 파일 없음", "다른 판매자의 완료"); refused(await attempt(rival, () => completeFile(rival, first, detail)), "42501", "판매자 파일 없음", "다른 판매자의 재요청"); await rival.query("ROLLBACK");
  await begin(db, "sellerorder_owner", b); await without("so_complete_file_inspection", "WHERE seller_id=s AND id=p_file", "WHERE id=p_file"); assert.equal((await attempt(db, () => completeFile(db, first, { ...detail, codes: [], paths: [], state: "사용가능" })))?.constraint, "file_inspection_conflict", "변이: 다른 판매자의 파일에 닿음"); await db.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); refused(await attempt(db, async () => { await db.query("ALTER TABLE file_inspection_errors DISABLE TRIGGER z_file_inspection"); await insert(db, "file_inspection_errors", { seller_id: b.seller, asset_id: first.id, position: 3, code: plain[0], path: "/file" }); }), "23503", "file_inspection_errors", "다른 판매자의 부모를 가리키는 자식"); await db.query("ROLLBACK");
  process.stdout.write("통과 FI06 옛 행은 읽히고 상세를 붙이지 않음(검사중만 완료 가능), 다른 판매자의 조회 0행·완료·재요청·FK 거부\n");

  // FI07: 잠금을 기다리는 두 완료자
  async function race(label: string, own: Row, other: Row, end: "COMMIT" | "ROLLBACK", check: (r: Awaited<ReturnType<typeof outcome<string>>>, at: string) => void) {
    const file = await commit(registerFile); await begin(app); await begin(rival); const at = await completeFile(app, file, own);
    const pid = async (c: pg.Client) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number, waiter = await pid(rival), holder = await pid(app);
    const waiting = outcome(completeFile(rival, file, other)); await blocked(db, waiter, holder); await app.query(end); const result = await waiting; await rival.query(result.error ? "ROLLBACK" : "COMMIT"); check(result, at);
    const n = (await errors(db, file.id)).length, r = await row(db, file.id); assert.equal(n, r.inspection_state === "거절됨" ? 1 : 0, label); return r;
  }
  await race("같은 결과", rejected([plain[0]!]), rejected([plain[0]!]), "COMMIT", (r, at) => assert.equal(r.value, at));
  assert.equal((await race("다른 결과", {}, rejected([plain[0]!]), "COMMIT", r => refused(r.error as Refused, "23514", "file_inspection_conflict", "늦은 다른 결과"))).inspection_state, "사용가능");
  assert.equal((await race("앞선 완료가 되돌려짐", {}, rejected([plain[0]!]), "ROLLBACK", r => assert(r.value))).inspection_state, "거절됨");
  // 잠금을 기다리는 사이 기한이 지난다.
  const brief = await commit(c => registerFile(c, { delete_due_at: new Date(Date.now() + 700) })); await begin(db, "sellerorder_owner"); await db.query("SELECT 1 FROM file_assets WHERE id=$1 FOR UPDATE", [brief.id]); await begin(app);
  const control = await e.client(), pids = await Promise.all([app, db].map(async c => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number)), late = outcome(completeFile(app, brief)); await blocked(control, pids[0]!, pids[1]!);
  await control.query("SELECT pg_sleep(0.8)"); await db.query("COMMIT"); refused((await late).error as Refused, "55000", "file_inspection_closed", "기다리는 사이 만료"); await app.query("ROLLBACK");
  process.stdout.write("통과 FI07 기다린 완료자: 같은 결과는 처음 시각, 다른 결과는 거부, 앞선 완료가 되돌려지면 완료, 그사이 만료면 거부\n");

  // FI08: owner와 관리 신원에게도 적용되는 불변
  const fixed: [string, string, string, string][] = [["판매자", first.id, `seller_id='${b.seller}'`, "seller_id"], ["용도", first.id, "purpose='order_import'", "purpose"], ["등록 시각", first.id, "created_at=created_at-interval '1 day'", "created_at"], ["ID", fresh.id, "id=gen_random_uuid()", "id"]];
  const guard = "so_file_inspection_guard", source: [string, string, string][] = [["객체 참조", first.id, "object_key='다른 객체'"], ["임시 참조", first.id, "local_temp_ref='다른 임시'"], ["내용", first.id, `content_hash='${hash()}'`], ["검사 중인 객체 참조", fresh.id, "object_key='다른 객체'"], ["참조 비우기", first.id, "object_key=NULL"]];
  const result: [string, string, string][] = [["상태", first.id, "inspection_state='사용가능'"], ["결과 판", first.id, "inspection_error_catalog_ref=NULL"], ["형식", first.id, "verified_media_type='application/pdf'"], ["크기", first.id, "verified_byte_size=1"], ["검사 시각", first.id, "checked_at=clock_timestamp()"], ["다시 검사중", first.id, "inspection_state='검사중',inspection_error_catalog_ref=NULL,checked_at=NULL"],
    ["옛 결과에 판 붙이기", legacy.usable, `inspection_error_catalog_ref='${catalog}'`], ["판 없는 완료", fresh.id, `inspection_state='사용가능',verified_media_type='${xlsx}',verified_byte_size=1,checked_at=clock_timestamp()`], ["단계 없는 파기", first.id, "inspection_state='파기됨',inspection_error_catalog_ref=NULL,object_key=NULL,deleted_at=clock_timestamp()"]];
  const change = (key: string, set: string) => () => db.query(`UPDATE file_assets SET ${set} WHERE id=$1`, [key]);
  await begin(db, "sellerorder_owner");
  for (const [label, key, set] of fixed) refused(await attempt(db, change(key, set)), "23514", label === "등록 시각" ? "생성 시각 변경 금지" : "판매자·용도·등록 시각 변경 금지", label);
  for (const [label, key, set] of source) refused(await attempt(db, change(key, set)), "23514", "등록한 파일 원본 교체 금지", label);
  for (const [label, key, set] of result) refused(await attempt(db, change(key, set)), "23514", label === "단계 없는 파기" ? "등록한 파일 원본 교체 금지" : "파일 검사 결과 변경 금지", label);
  refused(await attempt(db, () => insert(db, "file_assets", old("사용가능", { ...done, inspection_error_catalog_ref: catalog }))), "23514", "검사 결과를 갖춘 파일 등록 금지", "결과를 갖춘 등록");
  const child: [string, string, () => Promise<unknown>][] = [["끝난 파일에 추가", "검사 중인 파일에만 오류 기록", () => insert(db, "file_inspection_errors", { seller_id: a.seller, asset_id: first.id, position: 3, code: plain[0], path: "/file" })], ["오류 수정", "파일 검사 오류 변경 금지", () => db.query("UPDATE file_inspection_errors SET path='/file' WHERE asset_id=$1", [first.id])], ["오류 삭제", "파일 검사 오류 변경 금지", () => db.query("DELETE FROM file_inspection_errors WHERE asset_id=$1 AND position=2", [first.id])]];
  for (const [label, message, run] of child) refused(await attempt(db, run), "23514", message, label);
  // 보관 함수가 쓰는 열은 막지 않는다.
  assert.equal(await attempt(db, change(first.id, "delete_due_at=clock_timestamp()+interval '1 day',contains_pii=false")), undefined);
  await db.query("ROLLBACK");
  const cut = async (from: string, to: string, runs: [string, () => Promise<unknown>][], name = guard) => { await begin(db, "sellerorder_owner"); await without(name, from, to); for (const [label, run] of runs) assert.equal(await attempt(db, run), undefined, `변이 ${label}`); await db.query("ROLLBACK"); };
  await cut("(NEW.id,NEW.seller_id,NEW.purpose,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.purpose,OLD.created_at)", "false", [["용도", change(first.id, fixed[1]![2])], ["ID", change(fresh.id, fixed[3]![2])]]);
  await cut("(NEW.object_key,NEW.local_temp_ref,NEW.content_hash) IS DISTINCT FROM (OLD.object_key,OLD.local_temp_ref,OLD.content_hash) THEN\n  RAISE EXCEPTION '등록한", "true THEN RETURN NEW; END IF; IF false THEN\n  RAISE EXCEPTION '등록한", source.filter(x => x[0] !== "참조 비우기").map(([label, key, set]) => [label, change(key, set)]));
  await cut("OLD.inspection_state<>'검사중' OR OLD.checked_at IS NOT NULL OR OLD.deleted_at IS NOT NULL OR NEW.inspection_error_catalog_ref IS NULL", "false", result.filter(x => ["형식", "크기", "검사 시각", "옛 결과에 판 붙이기", "판 없는 완료"].includes(x[0])).map(([label, key, set]) => [label, change(key, set)]));
  await cut("NEW.inspection_error_catalog_ref IS NOT NULL THEN RAISE", "false THEN RAISE", [["결과를 갖춘 등록", () => insert(db, "file_assets", old("사용가능", { ...done, inspection_error_catalog_ref: catalog }))]]);
  await cut("NOT EXISTS(", "false AND NOT EXISTS(", [child[0]![2]].map(run => ["끝난 파일에 추가", run]), "so_file_inspection_error_guard");
  await cut("RAISE EXCEPTION '파일 검사 오류 변경 금지' USING ERRCODE='23514';", "RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;", [["오류 수정", child[1]![2]], ["오류 삭제", child[2]![2]]], "so_file_inspection_error_guard");
  process.stdout.write(`통과 FI08 owner의 불변 위반 ${fixed.length + source.length + result.length + child.length + 1}종 거부와 규칙별 변이 6종, 기한 열 변경은 통과\n`);

  // FI09: 일부만 쓴 완료는 commit 때 거부한다. 앞의 guard를 통과하는 모양만 모았다.
  const part = async (rows: [number, string][], state: string | null) => { const file = await registerFile(db); for (const [position, code] of rows) await insert(db, "file_inspection_errors", { seller_id: a.seller, asset_id: file.id, position, code, path: "/file" }); if (state) await db.query("UPDATE file_assets SET inspection_state=$2,inspection_error_catalog_ref=$3,verified_media_type='x',verified_byte_size=1,checked_at=clock_timestamp() WHERE id=$1", [file.id, state, catalog]); };
  const partial: [string, string, () => Promise<unknown>][] = [["오류만 있고 검사중", "상태와 오류 불일치", () => part([[1, plain[0]!]], null)], ["사용가능인데 오류", "상태와 오류 불일치", () => part([[1, plain[0]!]], "사용가능")], ["거절인데 오류 없음", "상태와 오류 불일치", () => part([], "거절됨")], ["중간이 빔", "1부터 이어지지 않음", () => part([[1, plain[0]!], [3, plain[0]!]], "거절됨")], ["2부터 시작", "1부터 이어지지 않음", () => part([[2, plain[0]!]], "거절됨")], ["나머지 표시만 100번째", "1부터 이어지지 않음", () => part([[100, more]], "거절됨")]];
  await begin(db, "sellerorder_owner"); for (const [label, message, run] of partial) refused(await attempt(db, run), "23514", message, label);
  refused(await attempt(db, () => part([], "보류")), "23514", "file_inspection_completed", "모르는 최종 상태"); await db.query("ROLLBACK");
  await cut("n<>last", "false", partial.slice(3).map(([label, , run]) => [label, run]), "so_file_inspection_consistent"); await cut("(n>0) IS DISTINCT FROM (f.inspection_error_catalog_ref IS NOT NULL AND f.inspection_state='거절됨')", "false", partial.slice(0, 3).map(([label, , run]) => [label, run]), "so_file_inspection_consistent");
  // 자식 하나를 못 쓰면 부모도 검사중으로 남는다.
  const whole = await commit(registerFile); refused((await outcome(commit(c => completeFile(c, whole, rejected([plain[0]!, "없는 코드"]))))).error as Refused, "23514", "file_inspection_error_code", "두 번째 오류가 틀림"); assert.deepEqual([(await row(db, whole.id)).inspection_state, await errors(db, whole.id)], ["검사중", []]);
  process.stdout.write(`통과 FI09 일부만 쓴 완료 ${partial.length + 1}종을 commit에서 거부, 규칙별 변이 2종, 실패한 완료는 전부 되돌림\n`);

  // FI10: 오류는 부모가 보일 때만 보인다.
  const due = await commit(c => registerFile(c, { delete_due_at: new Date(Date.now() + 1000) })); await commit(c => completeFile(c, due, rejected([plain[0]!]))); await begin(); assert.equal((await errors(app, due.id)).length, 1); await app.query("COMMIT");
  await db.query("SELECT pg_sleep(1)"); await begin(); assert.deepEqual([await row(app, due.id), await errors(app, due.id)], [undefined, []], "만료 뒤"); refused(await attempt(app, () => completeFile(app, due, rejected([plain[0]!]))), "55000", "file_inspection_closed", "만료 뒤 재요청"); await app.query("ROLLBACK");
  await db.query("ALTER POLICY tenant_scope ON file_inspection_errors USING(seller_id=so_seller_id())"); await begin(); assert.equal((await errors(app, due.id)).length, 1, "변이: 부모를 보지 않으면 만료 뒤에도 보임"); await app.query("ROLLBACK");
  await db.query("ALTER POLICY tenant_scope ON file_inspection_errors USING(seller_id=so_seller_id() AND EXISTS(SELECT 1 FROM file_assets f WHERE f.seller_id=file_inspection_errors.seller_id AND f.id=file_inspection_errors.asset_id))"); assert.deepEqual((await structure(db)).policies, upgraded.policies);
  await cut("OR due<=at", "", [["만료", () => completeFile(db, due, rejected([plain[0]!]))]], "so_complete_file_inspection");
  process.stdout.write("통과 FI10 부모가 만료되면 오류 조회 0행·재요청 거부, 정책과 기한 검사의 변이\n");

  // FI11: 정리. 이행이 끝난 지 오래된 주문에 파일을 이어 실제 보관 함수로 지운다.
  const root = await e.client();
  async function order(at: string) {
    const instant = new Date(at), s = { seller_id: b.seller };
    const parent = await insert(root, "orders", { ...s, sales_source_id: b.source, external_order_id: id(), origin: "manual", ordered_at: instant });
    const item = await insert(root, "order_items", { ...s, order_id: parent, sales_source_id: b.source, external_order_item_id: id(), quantity: 1, name_snapshot: "감귤", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: instant });
    const run = await insert(root, "fulfillment_runs", { ...s, order_item_id: item, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
    await insert(root, "order_recipients", { ...s, order_item_id: item, encrypted_name: Buffer.from("합성"), privacy_state: "보관" });
    return { item, run, instant };
  }
  async function finish(x: { run: string; instant: Date }) {
    for (const [n, transition_id, from_state, to_state] of [[1, "TRN-ORD-04", "신규", "발주보류"], [2, "TRN-ORD-07", "발주보류", "이행중단"]] as const) {
      await root.query("UPDATE fulfillment_runs SET state=$2,version=$3 WHERE id=$1", [x.run, to_state, n]);
      await insert(root, "state_events", { seller_id: b.seller, domain: "fulfillment", fulfillment_id: x.run, transition_id, from_state, to_state, actor_type: "system", occurred_at: x.instant, ...(n === 2 ? { terminal_time_source: "channel" } : {}), policy_revision: "합성", correlation_id: id(), aggregate_version: n });
    }
    await root.query("UPDATE fulfillment_runs SET stopped_at=$2 WHERE id=$1", [x.run, x.instant]);
  }
  await begin(root, "sellerorder_owner", b); const past = await order("2018-12-01T01:00Z"); await root.query("COMMIT");
  const attach = async (c: pg.Client, file: Registered) => { await insert(c, "asset_order_items", { seller_id: b.seller, asset_id: file.id, order_item_id: past.item }); return file; };
  const files = await commit(async c => ({ rejected: await attach(c, await registerFile(c, { purpose: "inspection_photo" })), usable: await attach(c, await registerFile(c, { purpose: "inspection_photo" })), checking: await attach(c, await registerFile(c, { purpose: "inspection_photo" })) }), app, "sellerorder_app", b);
  await commit(async c => { await completeFile(c, files.rejected, rejected([plain[6]!, plain[6]!])); await completeFile(c, files.usable, { media: "image/jpeg" }); }, app, "sellerorder_app", b);
  await begin(root, "sellerorder_owner", b); await finish(past); await root.query("COMMIT");
  await begin(app, "sellerorder_app", b); assert.equal((await errors(app, files.rejected.id)).length, 0, "기한이 지난 주문의 파일"); refused(await attempt(app, () => completeFile(app, files.checking)), "55000", "file_inspection_closed", "검사 중에 기한이 지난 파일"); await app.query("ROLLBACK");
  const cleanup = await e.client("sellerorder_cleanup"), asCleanup = <T>(run: (c: pg.Client) => Promise<T>) => commit(run, cleanup, "sellerorder_cleanup", b);
  const steps = await asCleanup(async c => { await c.query("SELECT so_purge_pii('order_item',$1)", [past.item]); const s: Record<string, string> = {}; for (const [k, f] of Object.entries(files)) s[k] = (await c.query("SELECT so_prepare_asset_purge($1) s", [f.id])).rows[0].s; return s; });
  const settled = async (key: string) => ({ file: await row(db, key), n: (await errors(db, key)).length }), untouched = await settled(files.rejected.id), end = (step: string, error: string | null) => (c: pg.Client) => c.query("SELECT so_finish_asset_purge($1,$2)", [step, error]);
  assert.equal(untouched.n, 2); await asCleanup(end(steps.rejected!, "OBJECT_TIMEOUT")); assert.deepEqual(await settled(files.rejected.id), untouched, "실패한 정리는 결과를 건드리지 않음");
  // 정리 함수가 오류를 남기면 부모·단계까지 되돌아간다.
  await begin(db, "sellerorder_owner", b); await without("so_finish_asset_purge", "DELETE FROM file_inspection_errors WHERE seller_id=s AND asset_id=r.target_id;", ""); refused(await attempt(db, () => end(steps.rejected!, null)(db)), "23514", "상태와 오류 불일치", "변이: 오류를 안 지움"); assert.deepEqual((await db.query("SELECT state FROM retention_steps WHERE id=$1", [steps.rejected])).rows, [{ state: "failed" }]); await db.query("ROLLBACK");
  await begin(db, "sellerorder_owner", b); await without("so_finish_asset_purge", ",inspection_error_catalog_ref=NULL", ""); refused(await attempt(db, () => end(steps.usable!, null)(db)), "23514", "등록한 파일 원본 교체 금지", "변이: 판을 안 비움"); await db.query("ROLLBACK");
  await begin(db, "sellerorder_owner", b); await db.query("UPDATE retention_steps SET state='completed',completed_at=clock_timestamp() WHERE id=$1", [steps.usable]); refused(await attempt(db, change(files.usable.id, "inspection_state='파기됨',inspection_error_catalog_ref=NULL,object_key=NULL,deleted_at=clock_timestamp()")), "23514", "등록한 파일 원본 교체 금지", "끝난 단계로 정리");
  await without(guard, " AND s.state<>'completed'", ""); assert.equal(await attempt(db, async () => { await change(files.usable.id, "inspection_state='파기됨',inspection_error_catalog_ref=NULL,object_key=NULL,deleted_at=clock_timestamp()")(); }), undefined, "변이: 끝난 단계로도 정리"); await db.query("ROLLBACK");
  for (const [k, f] of Object.entries(files)) {
    await asCleanup(end(steps[k]!, null)); await asCleanup(end(steps[k]!, null)); const { file, n } = await settled(f.id);
    assert.deepEqual([file.inspection_state, file.inspection_error_catalog_ref, file.object_key, n], ["파기됨", null, null, 0], k); assert(file.deleted_at); assert.equal(file.checked_at === null, k === "checking");
  }
  await begin(app, "sellerorder_app", b); refused(await attempt(app, () => completeFile(app, files.rejected, rejected([plain[6]!, plain[6]!]))), "55000", "file_inspection_closed", "지운 파일의 재요청"); await app.query("ROLLBACK");
  process.stdout.write("통과 FI11 검사중·사용가능·거절 파일의 정리, 실패 뒤 재시도, 다시 부름, 변이에서 부모·단계까지 되돌림\n");

  // FI12: 5년 기록 파기. 자식 표에 id가 없으면(승인 모델 원안) 파기 함수가 멈춘다.
  await begin(db, "sellerorder_owner", b); const purge = () => db.query("SELECT so_purge_record_primitive('order_item',$1) n", [past.item]);
  await db.query("SAVEPOINT original_model"); await db.query("ALTER TABLE file_inspection_errors DROP COLUMN id"); refused(await attempt(db, purge), "42703", "c.id does not exist", "승인 모델 원안"); await db.query("ROLLBACK TO SAVEPOINT original_model");
  // 대상에 잇지 않은 개인정보 파일은 정리할 근거가 없고 그 판매자의 기록 파기까지 막는다. 이 판 전부터 그렇다.
  await db.query("SAVEPOINT unowned"); const unowned = await registerFile(db, { purpose: "tracking_import" }); await completeFile(db, unowned, rejected([plain[1]!])); await flush(db);
  refused(await attempt(db, purge), "55000", "PII 자산 대상 귀속 누락", "잇지 않은 파일"); refused(await attempt(db, () => db.query("SELECT so_prepare_asset_purge($1)", [unowned.id])), "55000", "", "잇지 않은 파일의 정리"); await db.query("ROLLBACK TO SAVEPOINT unowned");
  assert((await purge()).rows[0].n > 0); await flush(db); assert.equal((await db.query("SELECT count(*)::int n FROM file_assets WHERE id=ANY($1)", [Object.values(files).map(f => f.id)])).rows[0].n, 0); await db.query("ROLLBACK");
  // T277-158: 미리보기로 이은 파일의 원본 정리는 이 판 전과 같은 자리에서 같은 이유로 막힌다.
  const linked = await commit(async c => { const file = await registerFile(c); await completeFile(c, file); await insert(c, "asset_order_items", { seller_id: a.seller, asset_id: file.id, order_item_id: a.item }); const snap = await snapshot(c, a); await insert(c, "batch_preview_assets", { seller_id: a.seller, batch_id: a.batch, batch_revision: (await c.query("SELECT batch_revision FROM batch_template_snapshots WHERE id=$1", [snap])).rows[0].batch_revision, asset_id: file.id, template_snapshot_id: snap }); return file; });
  await begin(db, "sellerorder_owner"); const clear = "object_key=NULL,deleted_at=clock_timestamp(),inspection_state='파기됨',inspection_error_catalog_ref=NULL"; refused(await attempt(db, change(linked.id, clear)), "23514", "고정 입력/미리보기 파일 내용 identity 불변", "T277-158 그대로");
  await db.query("DROP TRIGGER z_file_inspection ON file_assets"); refused(await attempt(db, change(linked.id, clear)), "23514", "고정 입력/미리보기 파일 내용 identity 불변", "이 판의 guard가 없어도 같음"); await db.query("ROLLBACK");
  process.stdout.write("통과 FI12 5년 기록 파기가 파일 행까지 지움, 자식 id가 없는 원안은 42703으로 멈춤, 미리보기 파일의 정리 거부는 이 판 전과 같음\n");

  // FI13: DB.md의 호출 예를 app 로그인으로 그대로 실행한다.
  const register = documented("file-register", ["purpose", "object_key", "content_hash", "contains_pii", "delete_due_at"]), complete = documented("file-complete", ["file_id", "object_key", "content_hash", "state", "media_type", "byte_size", "codes", "paths"]), read = documented("file-read", ["file_id"]), link = documented("file-preview-link", ["batch_id", "batch_revision", "file_id", "template_snapshot_id"]);
  await begin(); const key = `synthetic/${hash()}`, digest = hash(), made = (await register(app, "batch_export", key, digest, true, null)).rows[0].file_id as string;
  assert.deepEqual((await read(app, made)).rows, [{ state: "검사중", purpose: "batch_export", media_type: null, byte_size: null, content_hash: digest, checked_at: null, errors: null }]);
  const snap = await snapshot(app, a), rev = (await app.query("SELECT batch_revision FROM batch_template_snapshots WHERE id=$1", [snap])).rows[0].batch_revision;
  refused(await attempt(app, () => link(app, a.batch, rev, made, snap)), "23514", "미리보기 파일/생성판 불일치", "검사 전 연결"); await complete(app, made, key, digest, "사용가능", xlsx, 12, [], []); await link(app, a.batch, rev, made, snap); assert.deepEqual((await read(app, made)).rows[0].errors, []); await app.query("COMMIT");
  await begin(); assert.deepEqual((await read(app, first.id)).rows[0].errors, [{ code: plain[4], path: places[1] }, { code: plain[5], path: places[2] }]); assert.equal((await read(app, legacy.rejected)).rows[0].errors, null, "상세를 모르는 옛 거절은 빈 배열이 아님"); assert.equal((await read(app, due.id)).rowCount, 0); await app.query("ROLLBACK");
  process.stdout.write("통과 FI13 문서의 등록→완료→조회→미리보기 연결 SQL, 검사 전 연결 거부, 옛 거절은 NULL\n");

  // FI14: 결과를 기록한 뒤에는 되돌리지 않는다.
  const stuck = (await outcome(down())).error as Refused; assert(`${stuck?.stdout}${stuck?.stderr}`.includes("파일 검사 down 금지"), String(stuck)); assert.deepEqual(await structure(db), upgraded);
  process.stdout.write("통과 FI14 검사 결과가 남은 DB의 down 거부, 구조 그대로\n");
} finally { await e.close(); await empty.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
