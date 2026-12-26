import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { flush } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { move } from "./manual-handoff-fixture.ts";
import * as h from "./quantity-multiplier-fixture.ts";

// T277-321 옛 주문이 있는 앞 판에서 올리기, 엑셀 주문이 있을 때 멈추기, 되돌리기와 다시 적용(DB.md §16.5). 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261228050000_quantity_multiplier.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-multiplier-")), ok = (text: string) => process.stdout.write(`통과 ${text}\n`);
const upto = async (last: (file: string) => boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && last(f))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
type Refused = (Error & { stdout?: string; stderr?: string }) | undefined;
const said = (error: unknown) => { const r = error as Refused; return r ? `${r.stdout ?? ""}${r.stderr ?? ""}` : "됨"; };
const before = await upto(f => f < MINE), after = await upto(f => f <= MINE), e = await environment("multiplierup"), empty = await environment("multiplierempty");
try {
  await e.migrate(before); const db = await e.client(), slow = await e.client();
  const rollback = async () => said((await outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env }))).error);
  const upgrade = async () => said((await outcome(e.migrate(after))).error);

  // 앞 판의 자료: 네 길과 수집의 주문. 저장만 한 양식 둘(배수 1, 배수 2)과 확정한 차수 하나.
  await db.query("BEGIN"); const a = await h.ground(db), one = await h.rule(db, a, 1), two = await h.rule(db, a, 2); await db.query("COMMIT");
  const as = async <T>(run: () => Promise<T>) => { await db.query("BEGIN"); await h.as(db, a, "sellerorder_owner"); const r = await run(); await db.query("COMMIT"); return r; };
  const bought = await as(() => h.bought(db, a, [{ rule: two, quantity: 1 }])), kept: Record<string, string> = {};
  const put = async (name: string, from: () => Promise<string | null>, rule: h.Rule | null = null) => { kept[name] = await as(async () => (await h.register(db, a, await from(), [{ quantity: 2, rule }])).items[0]!); };
  await put("수집", async () => null, two); await put("수집, 연결 없음", async () => null); await put("주문서", async () => bought, two);
  for (const [name, method, rule] of [["직접", "direct", null], ["직접, 연결 있음", "direct", two], ["문구", "paste", null], ["엑셀 1", "excel", two], ["엑셀 2", "excel", null]] as const) await put(name, () => h.intake(db, a, method), rule);
  const formed = async (rule: h.Rule) => as(async () => { const { items } = await h.register(db, a, null, [{ quantity: 1, rule }]), x = await h.load(db, a, items); await flush(db); await move(db, a.seller, "PO-01", x.batch); return { ...x, snap: await h.form(db, x.batch) }; });
  const same = await formed(one), twice = await formed(two), gone = await formed(two); await as(() => h.freeze(db, a, gone.batch, gone.snap));

  const TABLES = ["order_items", "orders", "intakes", "purchase_orders", "po_lines", "batch_template_snapshots", "batch_template_line_snapshots", "mapping_rules", "sale_options"];
  const rows = async () => { const all: Record<string, unknown[]> = {}; for (const t of TABLES) all[t] = (await db.query(`SELECT to_jsonb(t)-'quantity_unit'-'mapping_multiplier' r FROM ${t} t ORDER BY id`)).rows; return all; };
  const units = async () => Object.fromEntries(await Promise.all(Object.entries(kept).map(async ([name, item]) => [name, (await h.one(db, "SELECT quantity_unit u FROM order_items WHERE id=$1", [item])).u as string])));
  const schema = await dump(e.target), facts = await rows();

  // MU01 엑셀 주문이 있으면 건수를 적고 멈추며 아무것도 바뀌지 않는다. 멈춤을 뺀 변이는 엑셀 주문을 listing으로 단정한다.
  const stopped = await upgrade(); assert(stopped.includes("엑셀로 등록한 주문 2건의 수량 단위를 알 수 없어 멈춤") && stopped.includes("(55000)"), stopped);
  assert.equal(await dump(e.target), schema); assert.deepEqual(await rows(), facts); assert.equal((await h.one(db, "SELECT count(*)::int n FROM schema_migrations WHERE version=$1", [MINE.slice(0, 14)])).n, 0);
  const up = (await readFile(new URL(MINE, source), "utf8")).split("-- migrate:down")[0]!, guess = async (from: string, to: string) => { assert.equal(up.split(from).length, 2, `변이 위치 하나 필요: ${from}`); await db.query("BEGIN"); await db.query(up.replace(from, () => to)); const seen = await units(); await db.query("ROLLBACK"); return seen; };
  const NO_STOP = ["IF n>0 THEN", "IF false THEN"] as const, loose = await guess(...NO_STOP); assert.deepEqual([loose["엑셀 1"], loose["엑셀 2"]], ["listing", "listing"]);
  ok("MU01 엑셀 주문 2건이 있으면 건수를 적은 55000으로 멈추고 구조와 행이 그대로. 멈춤을 뺀 변이는 두 주문을 listing으로 적음");
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE intakes SET intake_method='paste' WHERE intake_method='excel'"); await db.query("COMMIT");
  // 연결만 차 있고 판매 목록이 빈 옛 주문도 적용 전 조회에 나오고 전체를 멈춘다.
  const place = async (sql: string, args: unknown[]) => { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query(sql, args); await db.query("COMMIT"); };
  const partial = async () => (await h.one(db, "SELECT count(*)::int n FROM order_items WHERE mapping_rule_id IS NOT NULL AND (listing_id IS NULL OR sale_option_id IS NULL)")).n as number;
  await place("UPDATE order_items SET listing_id=NULL WHERE id=$1", [kept["수집"]]); assert.equal(await partial(), 1); const torn = await rows(), halted = await upgrade();
  assert(halted.includes("order_items_mapping_complete"), halted); assert.equal(await dump(e.target), schema); assert.deepEqual(await rows(), torn);
  await place("UPDATE order_items SET listing_id=$2 WHERE id=$1", [kept["수집"], two.listing_id]); assert.equal(await partial(), 0); const clean = await rows();
  ok("MU01b 연결만 차고 판매 목록이 빈 주문이 있으면 order_items_mapping_complete로 멈추고 구조와 행이 그대로");

  // MU02 주문을 넣는 중이면 5초 뒤 실패하고 남는 것이 없다. 끝난 뒤에 올리면 그 주문까지 채워진다.
  await slow.query("BEGIN"); await h.as(slow, a, "sellerorder_owner"); const late = await h.register(slow, a, await h.intake(slow, a, "direct"), [{ quantity: 2, rule: null }]);
  const busy = await upgrade(); assert(busy.includes("lock timeout"), busy); assert.equal(await dump(e.target), schema); await slow.query("ROLLBACK"); assert.deepEqual(await rows(), clean); void late;
  const expected = { "수집": "listing", "수집, 연결 없음": "listing", "주문서": "listing", "직접": "sale_option", "직접, 연결 있음": "sale_option", "문구": "sale_option", "엑셀 1": "sale_option", "엑셀 2": "sale_option" };
  const unfilled = await guess("AND i.intake_method IN ('direct','paste')", "AND false"); assert.deepEqual(unfilled, Object.fromEntries(Object.keys(expected).map(k => [k, "listing"])));
  const version = async () => (await db.query("SELECT id,xmin::text x FROM order_items WHERE quantity IS NOT NULL ORDER BY id")).rows as { id: string; x: string }[], was = await version();
  assert.equal(await upgrade(), "됨"); assert.deepEqual(await units(), expected); assert.deepEqual(await rows(), clean, "판, 고친 시각, 양식이 그대로");
  const rewritten = (await version()).filter((r, i) => r.x !== was[i]!.x).map(r => r.id).sort(); assert.deepEqual(rewritten, Object.entries(kept).filter(([k]) => expected[k as keyof typeof expected] === "sale_option").map(([, v]) => v).sort());
  const shape = (await h.one(db, "SELECT attnotnull n,atthasdef d FROM pg_attribute WHERE attrelid='order_items'::regclass AND attname='quantity_unit'")); assert.deepEqual(shape, { n: true, d: false });
  assert.equal((await h.one(db, "SELECT count(*)::int n FROM pg_trigger WHERE tgrelid='order_items'::regclass AND tgenabled<>'O'")).n, 0);
  ok("MU02 넣는 중이면 lock_timeout으로 실패, 뒤에 올리면 수집·주문서는 listing, 직접·문구는 sale_option. 판과 updated_at과 양식이 그대로이고 listing 행은 다시 쓰지 않음");

  // MU03 확정한 줄의 배수는 모름이다. 앞 판이 만든 양식은 배수가 1이면 그대로 확정되고, 2이면 다시 만들어야 확정된다. 옛 주문은 배수를 따른다.
  assert.equal(await h.read(db, gone.placed, gone.batch), "1/3/-");
  await as(() => h.freeze(db, a, same.batch, same.snap)); assert.equal(await h.read(db, same.placed, same.batch), "1/3/1");
  await db.query("BEGIN"); await h.as(db, a); const refused = (await outcome(h.freeze(db, a, twice.batch, twice.snap))).error as (Error & { code?: string; constraint?: string }) | undefined; await db.query("ROLLBACK"); assert.deepEqual([refused?.code, refused?.constraint], ["40001", "order_item_multiplier_form"]);
  await as(async () => h.freeze(db, a, twice.batch, await h.form(db, twice.batch))); assert.equal(await h.read(db, twice.placed, twice.batch), "2/6/2");
  const old = await as(() => h.send(db, a, ["수집", "주문서", "직접", "직접, 연결 있음", "문구"].map(k => kept[k]!))); assert.equal(old.seen, "4/12/2 4/12/2 2/6/1 2/6/1 2/6/1");
  ok("MU03 확정한 옛 줄은 NULL, 배수 1인 옛 양식은 그대로 확정, 배수 2인 옛 양식은 40001 뒤 다시 만들면 2/6/2, 옛 주문은 단위대로 발주");

  // MU04 빈 DB와 구조가 같다. 되돌리면 앞 판과 글자까지 같고 행이 남는다. 다시 올리면 처음과 같다.
  await empty.migrate(after); const upgraded = await dump(e.target); assert.equal(upgraded, await dump(empty.target), "빈 DB와 upgrade의 구조");
  const held = await rows(); assert.equal(await rollback(), "됨"); assert.equal(await dump(e.target), schema); assert.deepEqual(await rows(), held);
  await db.query("BEGIN"); await h.as(db, a, "sellerorder_owner"); const plain = await h.register(db, a, null, [{ quantity: 1, rule: two }]), again = await h.load(db, a, plain.items); await flush(db); await move(db, a.seller, "PO-01", again.batch); await h.form(db, again.batch);
  assert.equal((await h.one(db, "SELECT order_quantity_text t FROM batch_template_line_snapshots WHERE batch_id=$1", [again.batch])).t, "1", "되돌린 함수는 곱하지 않음"); await db.query("ROLLBACK");
  assert.equal(await upgrade(), "됨"); assert.equal(await dump(e.target), upgraded); assert.deepEqual(await units(), expected); assert.deepEqual(await rows(), held); assert.equal(await h.read(db, twice.placed, twice.batch), "2/6/-");
  assert.equal(await rollback(), "됨"); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE intakes SET intake_method='excel' WHERE id=(SELECT o.intake_id FROM orders o JOIN order_items i ON i.order_id=o.id WHERE i.id=$1)", [kept["엑셀 1"]]); await db.query("COMMIT");
  const blocked = await upgrade(); assert(blocked.includes("엑셀로 등록한 주문 1건"), blocked);
  ok("MU04 빈 DB와 구조가 같고, 되돌리면 앞 판과 글자까지 같으며 배수를 곱하지 않음. 다시 올리면 단위는 다시 채워지고 확정한 줄의 배수는 모름. 그 사이 엑셀 주문이 생기면 다시 멈춤");
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true }); }
