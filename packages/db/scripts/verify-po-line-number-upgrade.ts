import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { one } from "./dispatch-calendar-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { ASSIGN, CHARS, LETTERS, numberGround, ONCE } from "./po-line-number-fixture.ts";
import { written } from "./schedule-count-fixture.ts";

// T277-365 발주 줄의 번호를 더하는 판의 올리기, 되돌리기, 백업 복원(DB.md §16.6). 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20270102040000_po_line_number.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-po-line-number-")), dirs = { before: join(work, "before"), through: join(work, "through"), clash: join(work, "clash") };
for (const d of Object.values(dirs)) await mkdir(d); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) for (const [name, d] of Object.entries(dirs)) if (name !== "before" || file < MINE) await copyFile(join("migrations", file), join(d, file));
// 채우는 동안 겹치게 만든 판: 뽑는 함수의 글자를 하나로 줄인다. 나머지는 글자까지 같다.
{ const sql = await readFile(join("migrations", MINE), "utf8"), from = "k CONSTANT text:='CDFGHJKMNPQRTVWXY23456789'"; assert.equal(sql.split(from).length, 2); await writeFile(join(dirs.clash, MINE), sql.replace(from, `k CONSTANT text:='${"C".repeat(25)}'`)); }
const t = await numberGround("numberup", dirs.before), empty = await environment("numberempty"), restored = await environment("numberrestored"), { db, e, make, step } = t, FULL = new RegExp(`^[${LETTERS}][${CHARS}]{7}$`);
const dump = async (url: URL, ...more: string[]) => (await execute("pg_dump", ["--schema-only", ...more, "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, ""), back = (env: NodeJS.ProcessEnv, dir = dirs.through) => execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", "rollback"], { env });
const rows = async () => (await db.query("SELECT id,to_jsonb(l)-'line_number' j FROM po_lines l ORDER BY id")).rows, numbers = async (c: pg.Client = db) => new Map((await c.query("SELECT id,line_number n FROM po_lines ORDER BY id")).rows.map(r => [r.id as string, r.n as string]));
try {
  // 구조는 빈 DB끼리 견준다. 함수 본문도 글자까지 든다.
  await empty.migrate(dirs.before); const old = await dump(empty.target); await empty.migrate(dirs.through); const fresh = await dump(empty.target); assert(!old.includes("line_number") && fresh.includes("line_number"), "새 판에만 번호가 있음"); await back(empty.env); assert.equal(await dump(empty.target), old, "되돌린 구조"); await empty.migrate(dirs.through); assert.equal(await dump(empty.target), fresh, "다시 올린 구조");
  process.stdout.write("통과 NU01 되돌린 구조와 함수 본문은 직전 판과 글자까지 같고 다시 올린 구조도 같음\n");
  // 직전 판의 자료: 아직 열린 줄, 확정한 줄, 보낸 줄, 끝난 줄, 나가고 끝난 줄, 직접 출고 줄, 취소된 줄
  await t.begin(); const open = await make({ upto: "차수열림" }), frozen = await make(), sent = await t.sent(await make()), ended = await t.ended(await make()), gone = await t.sent(await t.ended(await make())), self = await make({ channel: "self", upto: "차수열림" }); await step(); await db.query("COMMIT");
  const all = { open, frozen, sent, ended, gone, self }, was = await rows(), shape = await one(db, "SELECT count(*)::int FROM po_lines l JOIN purchase_orders p ON p.id=l.batch_id WHERE p.frozen_at IS NOT NULL") as number; assert(shape >= 4 && was.some(r => r.j.ended_at));
  // 겹치면 UNIQUE를 만들 때 실패하고 바뀐 것이 없다.
  const before = await dump(e.target), r = await outcome(e.migrate(dirs.clash)); assert.match(String((r.error as unknown as { stderr?: string })?.stderr ?? r.error), new RegExp(`could not create unique index "${ONCE}"`)); assert.equal(await dump(e.target), before, "실패한 뒤의 구조"); assert.deepEqual(await rows(), was, "실패한 뒤의 행");
  await e.migrate(dirs.through); const first = await numbers(); assert.deepEqual(await rows(), was, "번호 말고는 그대로"); assert.equal(new Set(first.values()).size, was.length); assert([...first.values()].every(n => FULL.test(n))); for (const [name, v] of Object.entries(all)) assert.match(first.get(v.line)!, FULL, name);
  process.stdout.write(`통과 NU02 채우는 동안 겹치면 이행이 실패하고 구조와 행이 그대로, 다시 돌리면 줄 ${was.length}개(확정 ${shape}개, 끝난 줄과 직접 출고 줄 포함)에 모두 다른 번호\n`);
  assert.equal(await one(db, "SELECT count(*)::int FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid='po_lines'::regclass AND a.attname='line_number'"), 0, "기본값이 남지 않음");
  // 올린 뒤에도 옛 줄은 번호를 바꾸지 않고 이어 쓰인다.
  await t.begin(); await t.start(frozen); await step(); await t.arrive(frozen); await t.ended(open); await db.query("COMMIT"); for (const v of [frozen, open]) assert.equal(await t.numberOf(v.line), first.get(v.line)); await t.begin(); const later = await make({ upto: "차수열림" }); await step(); await db.query("COMMIT"); assert.match(await t.numberOf(later.line), FULL);
  process.stdout.write("통과 NU03 올린 뒤에도 옛 줄을 보내고 끝낼 수 있고 번호는 그대로, 새 줄에는 새 번호\n");
  // 논리 백업을 새 DB에 복원한다.
  const whole = await numbers(), file = join(work, "backup"); await execute("pg_dump", ["--format=custom", "--file", file, "-d", e.target.toString()]); await execute("pg_restore", ["--exit-on-error", "-d", restored.target.toString(), file]); const copy = new pg.Client({ connectionString: restored.target.toString() }); await copy.connect();
  try { assert.deepEqual(await numbers(copy), whole, "복원한 번호"); assert.equal(await one(copy, "SELECT string_agg(tgname||tgenabled::text,' ' ORDER BY tgname) FROM pg_trigger WHERE tgrelid='po_lines'::regclass AND tgname LIKE 'po\\_line\\_number%'"), "po_line_numberA po_line_number_fixedO", "복원한 trigger"); } finally { await copy.end(); }
  // 자료만 되살린다. 그 자리는 trigger를 끄므로(replica) 적힌 번호는 그대로 두고, 번호가 없으면 오류 없이 새로 붙는다. DB.md §16.6의 견주는 문장이 둘을 가르는지 본다.
  const data = new pg.Client({ connectionString: empty.target.toString() }), app = await empty.client("sellerorder_app"), n = String(whole.size), counted = (only_kept: number, only_restored: number, changed: number) => ({ only_kept: `${only_kept}`, only_restored: `${only_restored}`, changed: `${changed}`, same: `${whole.size - only_kept - only_restored - changed}` }), compare = async (c = data) => (await c.query(written("line-number-compare")) as unknown as pg.QueryResult[])[2]!.rows[0]; await data.connect();
  try {
    await data.query("DELETE FROM schema_migrations"); await execute("pg_restore", ["--data-only", "--exit-on-error", "-d", `${empty.target}&options=-c%20session_replication_role%3Dreplica`, file]);
    const kept = join(work, "kept"); await db.query(written("line-number-keep")); await execute("pg_dump", ["--format=custom", "--table=po_line_numbers_kept", "--file", kept, "-d", e.target.toString()]); await execute("pg_restore", ["--exit-on-error", "-d", empty.target.toString(), kept]); await db.query("DROP TABLE po_line_numbers_kept");
    assert.deepEqual(await compare(), counted(0, 0, 0), "자료만 되살린 번호"); assert.deepEqual(await numbers(data), whole);
    // 앱 역할은 이 문장을 돌리지 못하고, 줄만 읽으면 하나도 보이지 않는다.
    assert.equal((await outcome(compare(app))).error?.code, "42501", "앱 역할로 견주기"); await app.query("ROLLBACK; BEGIN; SET LOCAL ROLE sellerorder_app"); assert.equal(await one(app, "SELECT count(*)::int FROM po_lines"), 0, "앱 역할에 보이는 줄"); await app.query("ROLLBACK");
    // 같은 줄을 모두 지우고 다시 넣는다. 적는 열만 다르다.
    await data.query("CREATE TEMP TABLE source AS SELECT * FROM po_lines"); const cols = (await data.query("SELECT quote_ident(attname) c FROM pg_attribute WHERE attrelid='po_lines'::regclass AND attnum>0 AND NOT attisdropped AND attgenerated=''")).rows.map(x => x.c as string), again = async (list: string[], rest = "") => { await data.query(`BEGIN; SET LOCAL session_replication_role=replica; DELETE FROM po_lines; ${list.length ? `INSERT INTO po_lines(${list}) SELECT ${list} FROM source ${rest};` : ""} COMMIT`); return compare(); };
    assert.deepEqual(await again([]), counted(whole.size, 0, 0), "되살아난 줄이 없음"); assert.deepEqual(await again(cols), counted(0, 0, 0), "번호를 적어 넣음"); const changed = counted(0, 0, whole.size);
    // 양쪽의 줄을 모두 센다. 한쪽에만 있는 줄은 번호가 바뀐 줄과 다른 칸에 들고, 양쪽에 하나씩 있어도 서로 가리지 않는다.
    const ids = [...whole.keys()], first = ids[0]!, last = ids.at(-1)!; assert(ids.length > 2);
    assert.deepEqual(await again(cols, `WHERE id<>'${last}'`), counted(1, 0, 0), "남긴 표에만 있는 줄"); await data.query("DELETE FROM po_line_numbers_kept WHERE id=$1", [first]); assert.deepEqual(await compare(), counted(1, 1, 0), "양쪽에 하나씩"); assert.deepEqual(await again(cols), counted(0, 1, 0), "되살린 DB에만 있는 줄");
    await data.query("INSERT INTO po_line_numbers_kept VALUES($1,$2)", [first, whole.get(last)]); assert.deepEqual(await compare(), counted(0, 0, 1), "번호가 다른 줄 하나"); await data.query("TRUNCATE po_line_numbers_kept"); assert.deepEqual(await compare(), counted(0, whole.size, 0), "남긴 줄이 없음"); assert.deepEqual(await again([]), { only_kept: "0", only_restored: "0", changed: "0", same: "0" }, "양쪽 다 줄이 없음");
    await data.query("INSERT INTO po_line_numbers_kept SELECT id,line_number FROM source"); assert.deepEqual(await again(cols), counted(0, 0, 0), "다시 같음");
    const def = await one(data, "SELECT pg_get_functiondef($1::regproc)", [ASSIGN]) as string, from = "IF NEW.line_number IS NOT NULL THEN"; assert.equal(def.split(from).length, 2); await data.query(def.replace(from, "IF NEW.line_number IS NOT NULL AND current_setting('session_replication_role')<>'replica' THEN")); assert.deepEqual(await again(cols), changed, "적힌 번호를 버리는 변이"); await data.query(def); process.stdout.write("변이 replica에서 적힌 번호를 버리고 새로 붙임: 견주는 문장이 찾아냄\n");
    assert.deepEqual(await again(cols.filter(c => c !== "line_number")), changed, "번호 열을 빼고 넣음"); await data.query(written("line-number-restore")); assert.deepEqual(await numbers(data), whole, "남긴 번호로 되돌림");
  } finally { await data.end(); }
  process.stdout.write(`통과 NU04 백업 전체를 복원해도, 자료만 replica로 되살려도 줄 ${n}개의 번호가 모두 같음. 번호 열을 빼고 넣으면 오류 없이 새 번호가 붙고, 견주는 문장이 찾아내며, 남긴 번호로 되돌릴 수 있음. 견주는 문장은 한쪽에만 있는 줄도 양쪽 각각 셈\n`);
  // 되돌리면 지워지고, 다시 올리면 다른 번호다. 따로 남긴 번호는 DB.md §16.6의 문장으로 되살린다.
  await db.query(written("line-number-keep")); await back(e.env); assert.deepEqual(await rows().then(x => x.length), whole.size); assert.equal(await one(db, "SELECT count(*)::int FROM pg_attribute WHERE attrelid='po_lines'::regclass AND attname='line_number' AND NOT attisdropped"), 0);
  // 되돌린 사이에도 줄이 생긴다. 번호가 없던 그 줄은 다시 올릴 때 새로 받은 번호를 그대로 쓴다.
  await t.begin(); const between = await make({ upto: "차수열림" }); await step(); await db.query("COMMIT"); await e.migrate(dirs.through); const second = await numbers(); assert([...whole].every(([id, n]) => second.get(id) !== n), "다시 올리면 같은 줄이 다른 번호"); assert.match(second.get(between.line)!, FULL);
  await db.query(written("line-number-restore")); const third = await numbers(); assert([...whole].every(([id, n]) => third.get(id) === n), "되살린 번호"); assert.equal(third.get(between.line), second.get(between.line)); assert.equal(await one(db, "SELECT to_regclass('po_line_numbers_kept')::text"), null, "남긴 표를 지움");
  assert.equal(await one(db, "SELECT string_agg(tgname||tgenabled::text,' ' ORDER BY tgname) FROM pg_trigger WHERE tgrelid='po_lines'::regclass AND NOT tgisinternal AND tgenabled<>'O'"), "po_line_numberA", "켜 둔 trigger"); await t.begin(); const x = await make({ upto: "차수열림" }); await step(); await db.query("COMMIT"); assert.match(await t.numberOf(x.line), FULL);
  process.stdout.write("통과 NU05 되돌리면 번호가 지워지고 다시 올리면 모두 다른 번호, 따로 남긴 번호는 DB.md의 문장으로 되살아남. 그 사이의 줄과 그 뒤의 줄도 번호가 있음\n");
} finally {
  await e.close(); await empty.close(); await restored.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty, restored]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
