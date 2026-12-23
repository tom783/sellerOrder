import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { activate, context, flush, id, login, subject, submit, type Subject } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";

// T277-117 사업자명: 직전 판 upgrade·값 제약·권한/tenant·가입 INSERT·경합·down. 격리 PG17 전용.
const target = "20261223010000_seller_business_name.sql";
const constraint = "sellers_business_name_check";
const nickname = "카카오 닉네임";
const e = await environment("businessname");
const before = await mkdtemp(join(tmpdir(), "sellerorder-business-before-"));
const through = await mkdtemp(join(tmpdir(), "sellerorder-business-through-"));
const down = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
async function blockedDown(message: string) {
  const error = (await outcome(down())).error as (Error & { stdout?: string; stderr?: string }) | undefined;
  assert(error, "down이 거부되지 않음");
  const output = `${error.stdout}\n${error.stderr}`; assert(output.includes("55000") && output.includes(message), output);
}
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) {
    await copyFile(`migrations/${file}`, join(through, file));
    if (file < target) await copyFile(`migrations/${file}`, join(before, file));
  }
  await e.migrate(before);
  const db = await e.client();
  const catalog = async () => ({
    functions: (await db.query("SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows,
    policies: (await db.query("SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies ORDER BY tablename,policyname")).rows,
    acl: (await db.query("SELECT relname,relacl,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY relname")).rows,
    triggers: (await db.query("SELECT oid,tgname,tgenabled FROM pg_trigger ORDER BY oid")).rows,
  });
  const sellers = async () => (await db.query("SELECT to_jsonb(s)-'business_name' row FROM sellers s ORDER BY id")).rows;
  await db.query("BEGIN"); const policy = await activate(db, "사업자명-합성");
  const a = await subject(db, policy), b = await subject(db, policy);
  await db.query("UPDATE sellers SET name=$1", [nickname]); await db.query("COMMIT");
  const originalCatalog = await catalog(), originalSellers = await sellers();

  await e.migrate(through); await e.migrate(through);
  assert.deepEqual(await sellers(), originalSellers);
  assert.deepEqual((await db.query("SELECT business_name,name FROM sellers")).rows, [a, b].map(() => ({ business_name: null, name: nickname })));
  assert.deepEqual(await catalog(), originalCatalog);
  process.stdout.write("통과 BN01 닉네임이 든 직전 판 upgrade·재실행: 기존 값 보존, business_name NULL, 함수·정책·권한·trigger 변경 0\n");

  await down();
  assert.deepEqual(await sellers(), originalSellers);
  assert.equal((await db.query("SELECT attnotnull FROM pg_attribute WHERE attrelid='sellers'::regclass AND attname='name'")).rows[0].attnotnull, true);
  await e.migrate(through);
  process.stdout.write("통과 BN02 입력 전 down/up: 기존 행 보존·name NOT NULL 복원\n");

  const auth = await e.client("sellerorder_auth"), peer = await e.client("sellerorder_auth");
  const begin = async (client: pg.Client, who: Subject, role = "sellerorder_auth") => { await client.query("BEGIN"); await context(client, who, policy, role); };
  const save = (client: pg.Client, seller: string | null, value: string | null) => client.query("UPDATE sellers SET business_name=$2,updated_at=clock_timestamp() WHERE id=$1", [seller, value]);
  await begin(auth, a);
  // 이모지의 FE0F·ZWJ나 결합 부호처럼 이름 속에 섞인 문자는 그대로 보존한다.
  const accepted = ["가", "행복상사", "(주)행복 상사", "A&B Co., Ltd.", "가".repeat(100), "😀".repeat(100), "\u2764\ufe0f 꽃집", "\u2764\ufe0f", "\u{1f469}\u200d\u{1f373} 반찬", "\u{1f469}\u200d\u{1f373}", "Cafe\u0301 행복", "か\u3099 상점", "1\ufe0f\u20e3 상회"];
  for (const value of accepted) {
    assert.equal((await save(auth, a.seller, value)).rowCount, 1);
    assert.equal((await auth.query("SELECT business_name FROM sellers WHERE id=$1", [a.seller])).rows[0].business_name, value);
  }
  // DB.md §20.2의 목록 중 공백을 뺀 구간의 양 끝과 검수에서 통과했던 값(FE0F·0301·034F·180E·E0020·FFF9).
  const invisible = [[0xad], [0x300, 0x301, 0x34f, 0x36f], [0x483, 0x489], [0x61c], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180e, 0x180f], [0x1ab0, 0x1aff], [0x1dc0, 0x1dff], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0x20d0, 0x20ff], [0x2800], [0x302a, 0x302f], [0x3099, 0x309a], [0x3164],
    [0xfe00, 0xfe0f], [0xfe20, 0xfe2f], [0xfeff], [0xffa0], [0xfff0, 0xfff8, 0xfff9, 0xfffb], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0xe0020, 0xe0fff]].flat().map(point => String.fromCodePoint(point));
  const refused = [...invisible, "\u034f\ufe0f\u{e0020}", "\u0301\u200d\ufe0f", "\t행복", "행복\t", "\n행복", "", " ", " 행복", "행복 ", "\u3000행복", "행복\u00a0", "\ufeff행복", "행\t복", "행\n복", "행복\n", "행\u0085복", "행\u2028복", "\u3164\u200b\u3164", "가".repeat(101), "😀".repeat(101)];
  for (const value of refused) {
    await auth.query("SAVEPOINT refused");
    const error = (await outcome(save(auth, a.seller, value))).error as (Error & { code: string; constraint?: string }) | undefined;
    assert.equal(error?.code, "23514", JSON.stringify(value)); assert.equal(error.constraint, constraint);
    await auth.query("ROLLBACK TO SAVEPOINT refused");
  }
  process.stdout.write(`통과 BN03 허용 ${accepted.length}종(원문 그대로 저장)·거부 ${refused.length}종(23514 ${constraint})\n`);
  await save(auth, a.seller, "행복상사");
  assert.equal((await save(auth, b.seller, "침범")).rowCount, 0);
  assert.deepEqual((await auth.query("SELECT id FROM sellers")).rows, [{ id: a.seller }]);
  await auth.query("COMMIT");
  await begin(auth, b); await save(auth, b.seller, "행복상사"); await auth.query("COMMIT");
  assert.deepEqual((await db.query("SELECT DISTINCT business_name,name FROM sellers")).rows, [{ business_name: "행복상사", name: nickname }]);
  process.stdout.write("통과 BN04 본인만 수정·다른 판매자 행 0건·같은 상호 허용·name 불변\n");

  const app = await e.client("sellerorder_app");
  await begin(app, a, "sellerorder_app");
  assert.deepEqual((await app.query("SELECT id,business_name FROM sellers")).rows, [{ id: a.seller, business_name: "행복상사" }]);
  for (const run of [() => save(app, a.seller, "앱 직접 쓰기"), () => app.query("SELECT business_name FROM sellers WHERE id=$1 FOR SHARE", [a.seller])]) {
    await app.query("SAVEPOINT refused"); assert.equal((await outcome<unknown>(run())).error?.code, "42501"); await app.query("ROLLBACK TO SAVEPOINT refused");
  }
  await app.query("ROLLBACK");
  process.stdout.write("통과 BN05 app은 자기 행 읽기만·쓰기/행 잠금 42501\n");

  // 이름을 요구하는 동작: 확인한 행을 FOR SHARE로 쥔 동안 값 변경은 기다린다. 반대 순서에서는 바뀐 값을 읽는다.
  const pid = async (client: pg.Client) => (await client.query("SELECT pg_backend_pid() pid")).rows[0].pid as number;
  const check = async (client: pg.Client) => (await client.query("SELECT business_name FROM sellers WHERE id=$1 FOR SHARE", [a.seller])).rows[0].business_name as string | null;
  const authPid = await pid(auth), peerPid = await pid(peer);
  await begin(auth, a); await begin(peer, a);
  assert.equal(await check(auth), "행복상사");
  const change = save(peer, a.seller, "새 상호"); await blocked(db, peerPid, authPid);
  await auth.query("COMMIT"); assert.equal((await change).rowCount, 1); await peer.query("COMMIT");
  await begin(auth, a); await begin(peer, a);
  await save(auth, a.seller, null);
  const reading = check(peer); await blocked(db, peerPid, authPid);
  await auth.query("COMMIT"); assert.equal(await reading, null); await peer.query("COMMIT");
  process.stdout.write("통과 BN06 실제 두 연결: 확인을 쥔 동안 값 변경 대기, 먼저 비운 값은 확인이 NULL로 읽음\n");

  await blockedDown("입력된 사업자명이 있음");
  await db.query("UPDATE sellers SET business_name=NULL");
  await db.query("BEGIN"); const fresh = await subject(db, policy, false); await db.query("COMMIT");
  await auth.query("BEGIN"); const signup = await login(auth, fresh, policy, "signup"); await submit(auth, signup, policy, true, true, policy, id(), null); await flush(auth); await auth.query("COMMIT");
  assert.deepEqual((await db.query("SELECT name,business_name FROM sellers WHERE id=$1", [signup.seller])).rows, [{ name: null, business_name: null }]);
  await blockedDown("name이 NULL인 판매자가 있음");
  assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, (await readdir(through)).length);
  process.stdout.write("통과 BN07 입력값 또는 name NULL이 있으면 down 55000·이력 유지, 가입 흐름은 name 없이 판매자 생성\n");

  await e.migrate();
  // 최신 migration까지 적용하고 옛 이름 열을 읽는 흔한 모양만 잡는 점검이다. 읽는 곳이 없다는 증명이 아니다.
  // 잡음: name 열을 직접 가리키는 view·정책·제약(pg_depend), 함수 본문의 별칭.name·별칭.*, SELECT name/* FROM sellers.
  // 못 잡음: 함수의 SELECT id,name FROM sellers, 행 전체를 넘기는 to_jsonb(s)(view 포함), %ROWTYPE 변수의 .name, 동적 SQL.
  const nameReaders = (await db.query(`SELECT DISTINCT d.classid::regclass::text kind,d.objid FROM pg_depend d
    JOIN pg_attribute x ON x.attrelid=d.refobjid AND x.attnum=d.refobjsubid
    WHERE d.refclassid='pg_class'::regclass AND d.refobjid='sellers'::regclass AND x.attname='name'`)).rows;
  assert.deepEqual(nameReaders, [], "sellers.name 열을 직접 읽는 view·정책·제약이 생김");
  // 함수 본문은 pg_depend에 남지 않으므로 sellers를 읽는 함수의 별칭 참조를 원문으로 본다.
  const bodies = (await db.query<{ proname: string; prosrc: string }>(String.raw`SELECT proname,prosrc FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosrc ~* '\msellers\M'`)).rows;
  assert(bodies.length > 0);
  for (const { proname, prosrc } of bodies) {
    const aliases = [...prosrc.matchAll(/\bsellers\b(?:\s+(?:as\s+)?([a-z_]\w*))?/gi)].map(m => m[1] ?? "sellers").concat("sellers");
    for (const alias of aliases) assert.doesNotMatch(prosrc, new RegExp(`\\b${alias}\\.(name\\b|\\*)`, "i"), `${proname}: sellers.name 읽기`);
    assert.doesNotMatch(prosrc, /select\s+(\*|name)\s+(into\s+[\w,\s]+\s+)?from\s+(public\.)?sellers\b/i, `${proname}: sellers.name 읽기`);
  }
  process.stdout.write(`통과 BN08 최신 판 점검: name 열의 직접 의존 객체와 함수 ${bodies.length}개 본문의 별칭.name·SELECT name/* 모양에 걸린 것 없음(열 목록 중간의 name·행 전체·동적 SQL은 검사 밖)\n`);
} finally { await e.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
