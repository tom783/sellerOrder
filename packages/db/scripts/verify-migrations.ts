import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";

// 사전 준비를 마친 빈 격리 DB에만 실행한다. 공유/운영 DB의 실행 도구가 아니다.
const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1", "격리 DB URL/명시가 필요합니다.");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/"), "/tmp Unix socket만 허용합니다.");
const env = { ...process.env, DATABASE_URL: url };
const client = new pg.Client({ connectionString: url });
const execute = promisify(execFile);
const base = ["--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock"];
const initial = "20261213133000_initial.sql";
const initialHash = "1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939";
const securityHash = "4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da";
const retentionHash = "c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a";
const fromInitial = process.argv.includes("--from-initial");
let baselineDirectory: string | undefined;
async function run(command: string, args: string[]) {
  const result = await execute(command, args, { env, maxBuffer: 4 * 1024 * 1024 });
  process.stdout.write(result.stdout);
  return result;
}
async function blocked(label: string, command: string, args: string[], expected: string | string[]) {
  try { await execute(command, args, { env, maxBuffer: 4 * 1024 * 1024 }); }
  catch (error) {
    const failed = error as Error & { stdout?: string; stderr?: string; code?: number };
    assert.notEqual(failed.code, 0);
    const output = failed.stdout + "\n" + failed.stderr;
    for (const text of Array.isArray(expected) ? expected : [expected]) assert(output.includes(text), output);
    process.stdout.write(`차단 확인: ${label}\n`);
    return;
  }
  throw new Error(`차단되지 않음: ${label}`);
}
async function tableCount() { return Number((await client.query("SELECT count(*) n FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations'")).rows[0].n); }
async function functionMetadata() {
  return (await client.query(`SELECT proname,pg_get_userbyid(proowner) owner,proacl,proconfig,prosecdef
    FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY proname`)).rows;
}
async function historyCount() { return (await client.query("SELECT count(*)::integer n FROM schema_migrations")).rows[0].n; }
try {
  await client.connect();
  const settings = (await client.query("SELECT current_database() name,current_setting('server_version') version,current_setting('listen_addresses') listener")).rows[0];
  assert.match(settings.version, /^17\./);
  assert.equal(settings.listener, "");
  assert.equal(await tableCount(), 0, "빈 DB만 허용합니다.");
  process.stdout.write(`M05 대상 ${settings.name}, PostgreSQL ${settings.version}, TCP 수신 없음\n`);
  assert.equal(createHash("sha256").update(await readFile(`./migrations/${initial}`)).digest("hex"), initialHash, "병합한 initial 바이트 변경 금지");
  assert.equal(createHash("sha256").update(await readFile("./migrations/20261213140000_snapshot_context_and_function_defaults.sql")).digest("hex"), securityHash, "병합한 보안 revision 바이트 변경 금지");
  assert.equal(createHash("sha256").update(await readFile("./migrations/20261213143000_order_retention.sql")).digest("hex"), retentionHash, "병합 보관 revision 바이트 변경 금지");
  process.stdout.write(`initial SHA-256 불변: ${initialHash}\n`);
  let beforeUpgrade;
  if (fromInitial) {
    baselineDirectory = await mkdtemp(join(tmpdir(), "sellerorder-initial-"));
    await copyFile(`./migrations/${initial}`, join(baselineDirectory, initial));
    const baseline = ["--migrations-dir", baselineDirectory, "--no-dump-schema", "--migration-lock"];
    await run("dbmate", [...baseline, "migrate", "--strict"]);
    assert.equal(await historyCount(), 1);
    await client.query("INSERT INTO users(auth_subject,display_name) VALUES('격리-initial-down','격리 시험')");
    await blocked("첫 revision의 데이터 있는 down", "dbmate", [...baseline, "rollback", "--strict"], "데이터 있는 DB의 down 금지");
    await client.query("DELETE FROM users WHERE auth_subject='격리-initial-down'");
    await run("dbmate", [...baseline, "rollback", "--strict"]);
    assert.equal(await tableCount(), 0);
    assert.equal(await historyCount(), 0);
    await run("dbmate", [...baseline, "migrate", "--strict"]);
    beforeUpgrade = await functionMetadata();
    // 기존 public 스키마별 PUBLIC 가산 grant도 후속 up이 제거하는지 확인한다.
    await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE sellerorder_owner IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO PUBLIC");
    await client.query("INSERT INTO users(auth_subject,display_name) VALUES('격리-upgrade-보존','격리 시험')");
    process.stdout.write("첫 revision up/down/up 완료, 기존 데이터/함수 ACL을 보존하는 upgrade 시작\n");
  }
  await run("dbmate", [...base, "migrate", "--strict"]);
  if (fromInitial) {
    const upgraded = await functionMetadata();
    assert.deepEqual(upgraded.filter((row) => beforeUpgrade!.some((before) => before.proname === row.proname)), beforeUpgrade, "기존 함수 owner/ACL/search_path/보안 정의자 속성 변경");
    assert.equal((await client.query("SELECT count(*)::integer n FROM users WHERE auth_subject='격리-upgrade-보존'")).rows[0].n, 1);
    await client.query("DELETE FROM users WHERE auth_subject='격리-upgrade-보존'");
    process.stdout.write("첫 revision upgrade: 기존 데이터·모든 함수 ACL/owner/search_path 보존\n");
  }
  assert.equal(await tableCount(), 117);
  assert.equal(Number((await client.query("SELECT count(*) n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname<>'schema_migrations' AND c.relrowsecurity AND c.relforcerowsecurity")).rows[0].n), 117);
  await run("dbmate", ["--migrations-dir", "./migrations", "status", "--strict", "--exit-code"]);
  await run(process.execPath, ["scripts/schema-snapshot.ts"]);
  await run(process.execPath, ["scripts/generate-types.ts", "--check"]);
  await run(process.execPath, ["scripts/verify-constraints.ts"]);
  await run("dbmate", [...base, "migrate", "--strict"]);
  const migrations = (await readdir("./migrations")).filter((file) => file.endsWith(".sql")).sort();
  const expectedHistory = migrations.length;
  assert.equal(await historyCount(), expectedHistory);
  process.stdout.write(`migration 재실행: 적용 이력 ${expectedHistory}개 유지\n`);
  await client.query("ALTER TABLE products ADD COLUMN drift_probe integer");
  await blocked("DDL drift", process.execPath, ["scripts/schema-snapshot.ts"], "schema dump drift 발견");
  await client.query("ALTER TABLE products DROP COLUMN drift_probe");
  await client.query("GRANT SELECT ON credential_secrets TO sellerorder_app");
  await blocked("민감 테이블 ACL drift", process.execPath, ["scripts/schema-snapshot.ts"], "역할/ACL/소유자/checksum drift 발견");
  await client.query("REVOKE SELECT ON credential_secrets FROM sellerorder_app");
  for (const scope of ["", "IN SCHEMA public "]) {
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE sellerorder_owner ${scope}GRANT EXECUTE ON FUNCTIONS TO PUBLIC`);
    await blocked(`함수 기본 ACL drift (${scope || "전역"})`, process.execPath, ["scripts/schema-snapshot.ts"], "역할/ACL/소유자/checksum drift 발견");
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE sellerorder_owner ${scope}REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`);
  }
  await run(process.execPath, ["scripts/schema-snapshot.ts"]);
  // 받았는지 모르는 실패가 있던 차수의 주문을 전 공급처에 두는 판(T277-401)은 언제나(함수 본문만 바꾼다), 발주 줄에 우리 번호를 적는 판(T277-365)은 언제나(적힌 번호는 지워진다), 홈 할 일에 끝나지 않은 주문 수를 적는 판(T277-393)은 언제나(적힌 수는 지워지고 홈은 남는다), 보내기 전에 빠진 줄의 근거를 적는 판(T277-295)은 언제나(적힌 근거는 지워진다), 연결을 풀며 쓴 제외를 번호로 가르는 판(T277-358)은 언제나, 제외 사유를 표의 값만 받는 판(T277-358, 파일 둘)은 언제나, 연결을 풀며 다시 쓴 제외의 사유를 보는 판과 되살린 줄을 다시 빼는 판(T277-359, 파일 둘)은 언제나, 읽기의 확인을 나눈 판(T277-381)은 언제나, 홈이 지난 이력을 훑지 않게 하는 색인 판(T277-385)은 언제나, 판매처에서 이미 발송된 주문을 끝내는 판(T277-242)은 TRN-ORD-49~62의 사건, 판매처 송장, 판매처 발송 시각, 발송 전 확인 시각이 하나도 없을 때만, 홈이 직접 출고 재발송의 두 값을 받는 판(T277-375)은 언제나(그 값이 든 홈 스냅샷은 지운다), 홈이 수량을 확인하지 못한 주문을 받는 판(T277-355)은 언제나(그 까닭이 든 홈 스냅샷은 지운다), 인증과 가입 검사가 users를 잠그는 세기를 낮춘 판(T277-317)은 언제나, 상품 연결을 바꾸고 해제하는 판(T277-174)은 TRN-MAP-08·09, TRN-ORD-48, TRN-RET-27의 사건이 없을 때만, 홈 다음 발주 저장 판(T277-332)은 언제나, 연결 배수를 곱하는 판(T277-321)은 언제나, 준비됨을 고정하는 판(T277-301)은 언제나, 회수와 교환이 끝나는 판(T277-253)은 새 회수·교환 전이의 사건이나 교환 결과의 이력이 없을 때만, 늦은 전달함과 클레임이 끝난 뒤의 할 일 판(T277-286, 파일 셋)은 TRN-CAN-47의 사건이 없을 때만, 보내는 중에 온 취소의 판(T277-256, 파일 둘)은 언제나, 새 홈 조회 값 판(T277-259, 파일 셋)은 언제나, 취소가 온 주문을 끝내는 판(T277-171)은 새 취소 전이의 사건이나 같은 번호의 둘째 취소가 없을 때만, 사건 검사가 색인을 타는 판(T277-245)은 언제나, 공급처를 바꿀 때의 저장(T277-206, 파일 둘)은 TRN-ORD-35·36·46·47과 TRN-PO-42의 사건이 없을 때만, 문장마다 판을 올리는 판(T277-226)은 언제나, 발주 달력 판(파일 여섯)은 새 구조로만 담을 수 있는 자료(DB.md §27.10)가 없을 때만, 남은 주문 판은 언제나, 양식 공급처 판은 같은 주문의 열린 양식 예외나 같은 차수의 제외, 같은 옵션의 할 일이 둘이거나 제외한 줄 뒤에 돌아온 줄이 없을 때만, 발송 확정 빈틈 판은 언제나, 직접 전달 판은 파일 판·받은 기록·새 전이의 사건·다음 발주 시각이 없을 때만, 홈 스냅샷 발송 기한 판(파일 둘)은 언제나, 검사 목록 v2 판은 v2 결과나 지우지 않은 미리보기 참조가 없을 때만, 홈 방문 판과 자체 출고 빈틈 판은 언제나, 취소 중단 판은 새로 허용한 기록이, 파일 검사 판은 기록한 검사 결과가, 자체 출고 판은 새 전이의 사건과 보낼 발주 할 일이, 홈 할 일 대상 판은 새 대상 행이, 사업자명 판은 입력값이 없을 때만 되돌릴 수 있다. 그 앞의 읽기 snapshot 판은 언제나 거부한다.
  const snapshotBoundary = migrations.indexOf("20261219050000_product_list_snapshots.sql");
  assert(snapshotBoundary >= 0, "읽기 snapshot의 roll-forward 경계 필요");
  const historyAtBoundary = snapshotBoundary + 1;
  for (let undone = 1; undone <= expectedHistory - historyAtBoundary; undone++) {
    await run("dbmate", [...base, "rollback", "--strict"]);
    assert.equal(await historyCount(), expectedHistory - undone);
  }
  await client.query("INSERT INTO users(auth_subject,display_name) VALUES('격리-down-차단','격리 시험')");
  await blocked("데이터가 있는 읽기 snapshot revision의 down", "dbmate", [...base, "rollback", "--strict"], ["(55000)", "읽기 snapshot은 roll-forward만 허용"]);
  assert.equal(await tableCount(), 108);
  await client.query("DELETE FROM users WHERE auth_subject='격리-down-차단'");
  await blocked("빈 DB도 읽기 snapshot revision의 down", "dbmate", [...base, "rollback", "--strict"], ["(55000)", "읽기 snapshot은 roll-forward만 허용"]);
  assert.equal(await tableCount(), 108);
  assert.equal(await historyCount(), historyAtBoundary);
  await run("dbmate", [...base, "migrate", "--strict"]);
  assert.equal(await historyCount(), expectedHistory);
  await run(process.execPath, ["scripts/schema-snapshot.ts"]);
  await run(process.execPath, ["scripts/generate-types.ts", "--check"]);
  await run(process.execPath, ["scripts/verify-constraints.ts"]);
  process.stdout.write(`M05 ${fromInitial ? "첫 revision up/down/up·upgrade" : "clean install"}·history·재실행·DDL/ACL/기본 ACL drift·보안 down 거부 후 정상/거부 경로 확인, schema 차이 0\n`);
} finally {
  await client.end();
  if (baselineDirectory) await rm(baselineDirectory, { recursive: true });
}
