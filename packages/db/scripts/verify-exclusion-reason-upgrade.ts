import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { flush } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./revived-exclusion-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-358 제외의 저장 사유를 닫는 두 판의 올리기와 되돌리기(DB.md §16.3.1). 표에 없는 사유의 옛 행이 있을 때 무엇이 되고 안 되는지도 본다. 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const ADD = "20261231030000_exclusion_reason_check.sql", VALIDATE = "20261231030100_exclusion_reason_validate.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-reason-")), dir = { before: join(work, "before"), added: join(work, "added"), all: join(work, "all") };
for (const x of Object.values(dir)) await mkdir(x);
for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= VALIDATE)) for (const [name, upto] of [["before", ""], ["added", ADD], ["all", VALIDATE]] as const) if (file < ADD || (upto && file <= upto)) await copyFile(join("migrations", file), join(dir[name], file));
const e = await environment("reasonup"), empty = await environment("reasonempty"), dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const RULE: h.Rule = { constraint: "po_exclusions_reason" }, TABLE = ["재조회 실패", "클레임 보류", "ORDER_CANCELED", "매칭 필요", "quantity_unknown", t.required, "발송 확인", "받는 사람 없음", "판매처에서 이미 발송됨", "거래처 상품 연결 끊김", "거래처 상품 바뀜", "거래처 품절", "교환 중복 의심"];
try {
  const back = (env: NodeJS.ProcessEnv, from: string) => execute("dbmate", ["--migrations-dir", from, "--no-dump-schema", "rollback"], { env });
  // RV01 빈 DB: 한 판씩 올리고 되돌린 구조가 그때의 구조와 글자까지 같다.
  await empty.migrate(dir.before); const none = await dump(empty.target); await empty.migrate(dir.added); const added = await dump(empty.target); await empty.migrate(dir.all); const fresh = await dump(empty.target);
  assert(!none.includes("po_exclusions_reason") && added.includes("NOT VALID") && !fresh.includes("NOT VALID"), "제약이 있는 판과 확인한 판"); await back(empty.env, dir.all); assert.equal(await dump(empty.target), added, "둘째를 되돌린 구조"); await back(empty.env, dir.added); assert.equal(await dump(empty.target), none, "둘 다 되돌린 구조"); await empty.migrate(dir.all); assert.equal(await dump(empty.target), fresh, "다시 올린 구조");
  process.stdout.write("통과 RV01 두 판을 하나씩 되돌린 구조가 직전 판과 글자까지 같고 다시 올릴 수 있음\n");

  // 앞 판에서 만든 옛 행. 넷은 표에 없는 사유이고 하나는 그것을 되살려 둔 것이다. 나머지는 표의 값이다.
  await e.migrate(dir.before); const root = await e.client(), app = await e.client("sellerorder_app"), contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), run = <R>(a: h.Batch, act: (db: pg.Client) => Promise<R>) => h.tx(app, a, () => act(app));
  const a = await h.batch(root, 4, { upto: "차수열림" }), good = await h.batch(root, 13, { upto: "차수열림" }), OLD = ["합성", "CLAIM_OPEN", "합성", "재조회  실패"], keys: string[] = []; for (const [n, x] of OLD.entries()) keys.push(await run(a, db => t.exclude(db, a, a.items[n]!, a.batch, { reason: x })));
  const at = (n: number): r.Revived => ({ a, i: a.items[n]!, exclusion: keys[n]!, version: "" }); await run(a, db => r.revive(db, at(2)));
  const version = await run(good, db => t.template(db, good.supplier)); for (const [n, x] of TABLE.entries()) await run<unknown>(good, db => x === t.required ? t.missing(db, good, good.items[n]!, good.batch, good.supplier, version) : t.exclude(db, good, good.items[n]!, good.batch, { reason: x }));
  /** DB.md에 적은 조회를 그대로 돌린다. 앱 역할로는 판매자를 정하지 않으면 한 행도 보이지 않는다. */
  const count = async (role = "sellerorder_owner") => { const found = contract.split("<!-- sql:exclusion-reason-before-up -->\n```sql\n"); assert.equal(found.length, 2); await root.query(`BEGIN READ ONLY; SET LOCAL ROLE ${role}`); try { return (await root.query(found[1]!.split("\n```")[0]!)).rows; } finally { await root.query("ROLLBACK"); } };
  const bad = [{ reason: "CLAIM_OPEN", rows: "1", sellers: "1" }, { reason: "재조회  실패", rows: "1", sellers: "1" }, { reason: "합성", rows: "2", sellers: "1" }];
  const byReason = (v: Record<string, unknown>[]) => [...v].sort((p, q) => String(p.reason) < String(q.reason) ? -1 : 1);
  assert.deepEqual(byReason(await count()), byReason(bad), "표에 없는 값만 셈"); assert.deepEqual(await count("sellerorder_app"), [], "앱 역할은 0행으로 보임");
  const rows = async () => (await root.query("SELECT to_jsonb(x) j,xmin::text x FROM po_exclusions x ORDER BY id")).rows, valid = async () => (await root.query("SELECT convalidated v FROM pg_constraint WHERE conname='po_exclusions_reason'")).rows.map(x => x.v as boolean), last = async () => (await h.one(root, "SELECT max(version) v FROM schema_migrations")).v as string, was = await rows();
  process.stdout.write("통과 RV02 문서의 세는 조회가 표에 없는 값만 셈. 앱 역할로 돌리면 0행으로 보이므로 소유자 역할로 돌려야 함\n");

  // RV03 NOT VALID까지. 옛 행은 그대로 있고 고치는 순간 검사한다.
  await e.migrate(dir.added); assert.deepEqual([await rows(), await valid(), await last()], [was, [false], ADD.split("_")[0]]); assert.equal(await dump(e.target), added, "올린 구조");
  const tried = async (label: string, act: (db: pg.Client) => Promise<unknown>, rule?: h.Rule) => { await app.query("BEGIN"); await templateContext(app, a); const o = await outcome((async () => { await act(app); await flush(app); })()); await app.query("ROLLBACK"); if (rule) h.rejected(o.error, label, rule); else assert.equal(o.error, undefined, `${label}: ${o.error?.message}`); process.stdout.write(`${rule ? "거부" : "저장"} 옛 행: ${label}\n`); };
  const set = (n: number, sql: string) => (db: pg.Client) => db.query(`UPDATE po_exclusions SET ${sql} WHERE id=$1`, [keys[n]]);
  await tried("되살리기", db => r.revive(db, at(0)), RULE); await tried("되살린 것을 비우기", set(2, "override_by=NULL,override_at=NULL"), RULE); await tried("checked_at만 고치기", set(0, "checked_at=clock_timestamp()"), RULE); await tried("같은 값으로 다시 쓰기", set(0, "reason=reason"), RULE); await tried("표에 없는 다른 값으로", set(0, "reason='CLAIM_OPEN'"), RULE);
  await tried("표의 값으로 사유 바꾸기", set(0, "reason='클레임 보류'")); await tried("표의 값으로 바꾸며 되살리기", set(0, `reason='재조회 실패',override_by='${a.user}',override_at=clock_timestamp()`)); await tried("되살린 줄을 표의 값으로 다시 빼기", db => r.rewrite(db, at(2), "클레임 보류"));
  await tried("필수 칸으로 바꾸기(되살리지 않은 줄)", set(0, `reason='${t.required}'`), { by: "so_template_exclusion_identity", message: "양식 제외 최초 transaction/종류 변경 금지" }); await tried("줄 끝내기", db => t.leave(db, a.items[0]!, a.batch)); await tried("차수 확정하기", async db => { await h.move(db, a.seller, "PO-01", a.batch); await h.move(db, a.seller, "PO-03", a.batch, { set: { frozen_at: await h.now(db) } }); });
  await tried("되살린 줄을 UPSERT로 다시 빼기", db => db.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at) VALUES($1,$2,$3,$4,'quantity_unknown',now()) ON CONFLICT ON CONSTRAINT po_exclusions_line_once DO UPDATE SET reason=excluded.reason,checked_at=excluded.checked_at,override_by=NULL,override_at=NULL", [a.seller, a.batch, a.items[2]!.item, a.items[2]!.line])); await tried("새 행에 표에 없는 값", db => t.exclude(db, a, a.items[3]!, a.batch, { reason: "합성" }), RULE);
  // 5년 기록 파기는 행을 고치지 않고 지우므로 막히지 않는다.
  await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [a.items[3]!.item]); await root.query("COMMIT");
  await t.owner(root, a, async () => { await root.query("SELECT so_purge_record_primitive('order_item',$1)", [a.items[3]!.item]); await flush(root); }); assert.equal((await h.one(root, "SELECT count(*)::int n FROM po_exclusions WHERE id=$1", [keys[3]])).n, 0); process.stdout.write("저장 옛 행: 5년 기록 파기가 행을 지움\n");
  process.stdout.write("통과 RV03 NOT VALID까지 올리면 옛 행은 그대로 있음. 사유를 표의 값으로 바꾸지 않는 모든 고치기가 거부되고, 바꾸거나 지우는 것은 됨\n");

  // RV04 옛 행이 남은 채 VALIDATE하면 둘째 판만 실패하고 첫째 판은 남는다. 값을 고친 뒤 이어 올린다.
  const left = await rows(), failed = (await outcome(e.migrate(dir.all))).error as (Error & { stderr?: string }) | undefined; assert(failed, "VALIDATE가 실패하지 않음"); assert.match(`${failed.stderr}${failed.message}`, /po_exclusions_reason.*\(23514\)/); assert.deepEqual([await rows(), await valid(), await last()], [left, [false], ADD.split("_")[0]], "첫째 판까지 남음"); await tried("VALIDATE가 실패한 뒤 되살리기", db => r.revive(db, at(0)), RULE);
  await back(e.env, dir.added); assert.deepEqual([await valid(), await last() < ADD], [[], true]); await tried("되돌린 판에서 되살리기", db => r.revive(db, at(0))); assert.deepEqual(await rows(), left, "되돌리기는 행을 고치지 않음");
  // 조회를 거르고 한 번에 올려도 같은 자리에서 멈춘다.
  assert((await outcome(e.migrate(dir.all))).error, "한 번에 올리기가 멈추지 않음"); assert.deepEqual([await valid(), await last()], [[false], ADD.split("_")[0]]);
  for (const n of [0, 1, 2]) await run(a, set(n, "reason='클레임 보류'")); assert.deepEqual(await count(), []); const fixed = await rows(); await e.migrate(dir.all); assert.deepEqual([await rows(), await valid(), await last()], [fixed, [true], VALIDATE.split("_")[0]]); assert.equal(await dump(e.target), fresh, "빈 DB와 올린 DB의 구조");
  await back(e.env, dir.all); assert.deepEqual([await rows(), await valid()], [fixed, [false]]); await back(e.env, dir.added); assert.deepEqual([await rows(), await valid()], [fixed, []]); assert.equal(await dump(e.target), none);
  process.stdout.write("통과 RV04 VALIDATE가 실패하면 첫째 판과 NOT VALID 제약이 남아 새 저장을 계속 막음. 표의 값으로 고치고 이어 올릴 수 있고, 되돌리기는 제약만 지움\n");

  // RV05 확정한 자체 출고 차수의 옛 행. 위의 차례로는 고쳐지지 않아 DB.md의 문장을 글 그대로 돌린다. 앞 판에서 만든 자료다.
  const self = await h.batch(root, 2, { upto: "차수열림", channel: "self" }), key = await run(self, db => t.exclude(db, self, self.items[0]!, self.batch, { reason: "합성" })); await run(self, async db => { await h.move(db, self.seller, "PO-01", self.batch); await h.move(db, self.seller, "PO-30", self.batch, { set: { frozen_at: await h.now(db) } }); });
  const GUARD: h.Rule = { by: "so_self_list_guard", message: "확정한 자체 출고 차수의 제외 기록 변경 금지" }, fix = (db: pg.Client) => db.query("UPDATE po_exclusions SET reason='클레임 보류' WHERE id=$1", [key]), byOwner = async () => (await outcome(t.owner(root, self, async () => { await fix(root); await flush(root); }))).error;
  h.rejected(await byOwner(), "올리기 전에 소유자가 고침", GUARD); assert((await outcome(e.migrate(dir.all))).error, "자체 출고의 옛 행이 남은 채 올림"); assert.deepEqual([await valid(), await last()], [[false], ADD.split("_")[0]]); h.rejected(await byOwner(), "올린 뒤에 소유자가 고침", GUARD); h.rejected((await outcome(run(self, fix))).error, "앱이 고침", GUARD);
  const found = contract.split("<!-- sql:exclusion-reason-self-row -->\n```sql\n"); assert.equal(found.length, 2); const text = found[1]!.split("\n```")[0]!, filled = text.replace("<표의 값>", "클레임 보류").replace("<그 행의 id>", key); assert(!/[<>]/.test(filled), "채우지 않은 자리");
  const state = async () => (await h.one(root, "SELECT tgenabled s FROM pg_trigger WHERE tgrelid='po_exclusions'::regclass AND tgname='z_self_dispatch'")).s as string, whole = async () => (await h.one(root, "SELECT to_jsonb(x)-'reason' j FROM po_exclusions x WHERE id=$1", [key])).j, kept = await whole();
  /** 여러 문장을 글 그대로 돌리고, 실패하면 되돌린다. */
  const script = async (c: pg.Client, sql: string) => { const o = await outcome(c.query(sql)); if (o.error) await c.query("ROLLBACK"); return o.error as h.Failure | undefined; };
  const cut = (line: string) => { assert.equal(filled.split(line).length, 2, line); return filled.replace(line, ""); };
  assert.equal((await script(app, filled))?.code, "42501", "소유자로 바꿀 수 없는 연결"); assert.equal((await script(root, cut("SET LOCAL ROLE sellerorder_owner;\n").replace("BEGIN;", "BEGIN; SET LOCAL ROLE sellerorder_app;")))?.code, "42501", "앱 역할은 trigger를 끌 수 없음"); assert.equal((await script(root, cut("SET CONSTRAINTS ALL IMMEDIATE;\n")))?.code, "55006", "미뤄 둔 검사가 남음"); assert.deepEqual([await state(), await count()], ["O", [{ reason: "합성", rows: "1", sellers: "1" }]], "실패하면 그대로");
  // commit하기 전까지의 잠금. 읽기는 되고 제외 쓰기는 기다린다.
  await root.query(cut("COMMIT;")); assert.deepEqual((await root.query("SELECT mode m FROM pg_locks WHERE pid=pg_backend_pid() AND relation='po_exclusions'::regclass AND mode<>'AccessShareLock' ORDER BY 1")).rows.map(x => x.m), ["RowExclusiveLock", "ShareRowExclusiveLock"]);
  await app.query("BEGIN; SET LOCAL lock_timeout='200ms'"); await templateContext(app, a); assert.equal((await outcome(app.query("SELECT count(*) FROM po_exclusions"))).error, undefined, "읽기"); assert.equal(((await outcome(r.revive(app, at(0)))).error as h.Failure | undefined)?.code, "55P03", "다른 판매자의 제외 쓰기"); await app.query("ROLLBACK"); await root.query("ROLLBACK");
  assert.equal(await script(root, filled), undefined, "문서의 문장"); assert.deepEqual([(await h.one(root, "SELECT reason r FROM po_exclusions WHERE id=$1", [key])).r, await whole(), await state(), await count()], ["클레임 보류", kept, "O", []]); h.rejected(await byOwner(), "고친 뒤에 다시 고침", GUARD);
  await e.migrate(dir.all); assert.deepEqual([await valid(), await last()], [[true], VALIDATE.split("_")[0]]);
  process.stdout.write("통과 RV05 확정한 자체 출고 차수의 옛 행은 소유자도 고칠 수 없고, 문서의 문장을 그대로 돌리면 사유만 바뀌고 trigger가 다시 켜지며 이어 올릴 수 있음\n");
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
