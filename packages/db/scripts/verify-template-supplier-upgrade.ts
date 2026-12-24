import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { environment, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-205 직전 판에서 막히던 일을 SQLSTATE와 거부한 자리까지 적어 두고, 같은 자료를 이 판으로 올려 통과하는지 본다(DB.md §16.2). 되돌리기와 거부도 본다. 격리 PG17 전용.
const mine = "20261224100000_template_supplier.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const e = await environment("templatesupplierupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-template-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < mine || last && f === mine))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const rollback = (dir: string) => outcome(execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", "rollback"], { env: e.env }));
const ok = (name: string) => process.stdout.write(`통과 ${name}\n`);
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before);
  const root = await e.client(), app = await e.client("sellerorder_app");
  const run = <R>(a: h.Batch, act: () => Promise<R>) => h.tx(app, a, act);
  const refused = async (label: string, a: h.Batch, rule: h.Rule, act: () => Promise<unknown>) => { const r = await outcome(run(a, act)); h.rejected(r.error, label, rule); const f = r.error as h.Failure; process.stdout.write(`고치기 전 ${label}: ${f.code} ${f.constraint ?? /function (?:public\.)?(\w+)\(/.exec(f.where ?? "")?.[1]} · ${f.message}\n`); };
  const create = "so_create_batch_template_snapshot";

  // TU01 직전 판의 실패. 자료는 모두 commit해 두고 아래에서 그대로 다시 쓴다.
  const sub = await h.batch(root, 1, { upto: "전달됨" }), subNext = await t.owner(root, sub, () => h.another(root, sub, sub.secondSupplier));
  const subItem = await run(sub, () => t.substitute(app, sub, sub.items[0]!, subNext, sub.secondSupplier));
  await refused("대체 공급처 주문의 양식", sub, { by: create, message: "생성 행의 유효 공급처 불일치" }, () => t.save(app, subNext));

  const kept = await h.batch(root, 1, { upto: "차수열림" });
  await t.owner(root, kept, () => root.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [kept.secondSupplier, kept.product]));
  await refused("상품 공급처를 바꾼 뒤 옛 공급처에 남긴 주문의 양식", kept, { by: create, message: "생성 행의 유효 공급처 불일치" }, () => t.save(app, kept.batch));

  const back = async (excluded: boolean) => { const a = await h.batch(root, 1, { upto: "차수열림" }), other = await t.owner(root, a, () => h.another(root, a, a.secondSupplier)); if (excluded) await run(a, () => t.exclude(app, a, a.items[0]!, a.batch));
    const away = await run(a, () => t.carry(app, a, a.items[0]!, a.batch, other, a.secondSupplier)); return { a, item: await run(a, () => t.carry(app, a, away, other, a.batch, a.supplier)) }; };
  const plain = await back(false), old = await back(true);
  const count = async (x: { a: h.Batch }) => { const s = await run(x.a, () => t.save(app, x.a.batch)); return (await t.saved(root, s)).length; };
  const two = await count(plain), none = await count(old); assert.deepEqual([two, none], [2, 0]);
  process.stdout.write(`고치기 전 A→B→A 양식의 줄: 제외 없음 ${two}줄, 옛 제외 있음 ${none}줄 (1줄이어야 함)\n`);
  await refused("A→B→A로 돌아온 줄의 재제외", old.a, { code: "23505", constraint: "po_exclusions_seller_id_batch_id_order_item_id_key" }, () => t.exclude(app, old.a, old.item, old.a.batch));

  const sku = await h.batch(root, 1, { upto: "차수열림" }), skuNext = await t.owner(root, sku, async () => { await root.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [sku.secondSupplier, sku.product]); return h.another(root, sku, sku.secondSupplier); });
  const skuItem = await run(sku, () => t.carry(app, sku, sku.items[0]!, sku.batch, skuNext, sku.secondSupplier));
  await refused("구성 SKU에 옛 공급처가 남은 새 차수의 양식", sku, { by: create, message: "구성 SKU의 다른 공급처로 분할 발주 불가" }, () => t.save(app, skuNext));

  await refused("대체 공급처의 품목명 저장", sub, { by: "so_set_supplier_item_name", message: "판매 옵션의 현재 유효 공급처 아님" }, () => t.itemName(app, sub.option, sub.secondSupplier, "대체 품목"));

  // 같은 주문이 두 공급처에서 차례로 빠진다. 앞 공급처의 예외가 아직 열려 있다.
  const pair = await h.batch(root, 1, { upto: "차수열림" }), other = await t.owner(root, pair, () => h.another(root, pair, pair.secondSupplier));
  const [v1, v2] = await run(pair, async () => [await t.template(app, pair.supplier), await t.template(app, pair.secondSupplier)] as const);
  const first = await run(pair, () => t.missing(app, pair, pair.items[0]!, pair.batch, pair.supplier, v1)), moved = await run(pair, () => t.carry(app, pair, pair.items[0]!, pair.batch, other, pair.secondSupplier));
  await refused("같은 주문의 두 공급처 예외", pair, { code: "23505", constraint: "exception_open_cause" }, () => t.missing(app, pair, moved, other, pair.secondSupplier, v2));
  // 같은 옵션의 다른 주문이 다른 공급처에서 빠진다. 예외는 둘 다 저장되지만 홈에는 한 줄만 들어간다.
  const mate = await run(pair, () => t.order(app, pair, other, pair.secondSupplier)), second = await run(pair, () => t.missing(app, pair, mate, other, pair.secondSupplier, v2));
  const homeRows = async () => { const s = await t.home(app, pair); await t.nameTask(app, pair, s, 1, [first.exception]); await t.nameTask(app, pair, s, 2, [second.exception]); return s; };
  { const r = await outcome(homeRows()); await app.query("ROLLBACK"); h.rejected(r.error, "홈 할 일", { code: "23505", constraint: "read_snapshot_tasks_seller_id_snapshot_id_action_key_target_key" }); process.stdout.write(`고치기 전 같은 옵션 두 공급처의 홈 할 일: 23505 ${(r.error as h.Failure).constraint}\n`); }
  ok("TU01 직전 판의 실패를 SQLSTATE와 거부한 함수·제약까지 고정");

  // TU02 자료가 있는 upgrade. 새 열 말고는 바뀐 값이 없고, 옛 행은 정한 규칙으로 채운다.
  const added: Record<string, string> = { po_exclusions: "line_id", exceptions: "supplier_id", read_snapshot_tasks: "supplier_id" };
  const facts = async (db: pg.Client, without: boolean) => { const all: Record<string, unknown[]> = {};
    for (const x of ["purchase_orders", "po_lines", "po_assignments", "po_exclusions", "po_exclusion_template_columns", "exceptions", "fulfillment_runs", "order_items", "sale_options", "batch_template_snapshots", "batch_template_line_snapshots", "sale_option_supplier_items", "read_snapshot_tasks", "skus"]) all[x] = (await db.query(`SELECT to_jsonb(t)${without && added[x] ? `-'${added[x]}'` : ""} r FROM ${x} t ORDER BY 1::text`)).rows; return all; };
  const functions = async (db: pg.Client) => (await db.query("SELECT proname,oid,proacl::text,proowner,proconfig::text,prosecdef,md5(prosrc) body FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows as Record<string, unknown>[];
  const oldFacts = await facts(root, false), oldFunctions = await functions(root); await e.migrate(after); assert.deepEqual(await facts(root, true), oldFacts);
  const newFunctions = await functions(root), changed = newFunctions.filter(f => oldFunctions.some(p => p.oid === f.oid && p.body !== f.body)).map(f => f.proname).sort();
  assert.deepEqual(changed, ["so_batch_answer_counts", "so_create_batch_template_snapshot", "so_handoff_open_items", "so_read_snapshot_guard", "so_self_line_kept", "so_set_supplier_item_name", "so_template_exclusion_guard", "so_template_exclusion_identity", "so_template_snapshot_complete"]);
  assert.deepEqual(newFunctions.filter(f => !oldFunctions.some(p => p.oid === f.oid)).map(f => f.proname), ["so_exception_supplier"]);
  for (const f of oldFunctions) assert.deepEqual({ ...newFunctions.find(p => p.oid === f.oid), body: null }, { ...f, body: null }, String(f.proname));
  const filled = async (key: string) => (await h.one(root, "SELECT supplier_id s FROM exceptions WHERE id=$1", [key])).s;
  assert.equal((await h.one(root, "SELECT line_id l FROM po_exclusions WHERE batch_id=$1", [old.a.batch])).l, old.a.items[0]!.line, "옛 제외는 떠난 줄");
  assert.equal((await h.one(root, "SELECT line_id l FROM po_exclusions WHERE id=$1", [second.exclusion])).l, mate.line);
  assert.deepEqual([await filled(first.exception), await filled(second.exception)], [pair.supplier, pair.secondSupplier], "떠난 주문의 예외도 근거의 공급처");
  ok("TU02 옛 값은 그대로, 새 열은 근거로 채움, 바뀐 함수는 아홉 개의 본문뿐이고 권한·소유자·search_path는 같음");

  // TU03 직전 판에서 막히던 같은 자료가 통과한다.
  const one = async (a: h.Batch, batch: string, line: string, label: string) => { const s = await run(a, () => t.save(app, batch)); assert.deepEqual(await t.saved(root, s), [line], label); };
  await one(sub, subNext, subItem.line, "대체 공급처"); await one(kept, kept.batch, kept.items[0]!.line, "옛 공급처에 남긴 주문"); await one(plain.a, plain.a.batch, plain.item.line, "A→B→A"); await one(old.a, old.a.batch, old.item.line, "옛 제외가 있는 A→B→A");
  await one(sku, skuNext, skuItem.line, "옛 공급처가 남은 구성 SKU"); await run(old.a, () => t.exclude(app, old.a, old.item, old.a.batch)); assert.deepEqual(await t.saved(root, await run(old.a, () => t.save(app, old.a.batch))), []);
  await run(sub, () => t.itemName(app, sub.option, sub.secondSupplier, "대체 품목"));
  const third = await run(pair, () => t.missing(app, pair, moved, other, pair.secondSupplier, v2)); assert.equal(await filled(third.exception), pair.secondSupplier);
  const s = await homeRows(); await app.query("COMMIT"); assert.deepEqual((await root.query("SELECT supplier_id s FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [s])).rows.map(r => r.s), [pair.supplier, pair.secondSupplier]);
  ok("TU03 직전 판에서 막히던 여덟 가지가 같은 자료로 통과");
  const kill = await rollback(after); assert(kill.error); assert((kill.error as unknown as { stderr: string }).stderr.includes("되돌릴 수 없음"), String(kill.error));

  // TU04 되돌리기. 앞 판에서도 있을 수 있던 자료만 있으면 구조와 값이 그대로 돌아온다.
  const u = await environment("templatesupplierdown");
  try {
    await u.migrate(before); const db = await u.client(), shape = async () => (await execute("pg_dump", ["--schema-only", "-d", u.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
    const undo = () => outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: u.env }));
    const a = await h.batch(db, 2, { upto: "차수열림" }), [i, j] = a.items as [h.Item, h.Item], next = await t.owner(db, a, () => h.another(db, a, a.secondSupplier));
    const [w1, w2] = await h.tx(db, a, async () => [await t.template(db, a.supplier), await t.template(db, a.secondSupplier)] as const);
    const gone = await h.tx(db, a, () => t.missing(db, a, i, a.batch, a.supplier, w1)); { const snap = await t.home(db, a); await t.nameTask(db, a, snap, 1, [gone.exception]); await db.query("COMMIT"); }
    const shapeBefore = await shape(), data = await facts(db, false); await u.migrate(after); const shapeAfter = await shape(); assert.notEqual(shapeAfter, shapeBefore);
    assert.equal((await h.one(db, "SELECT supplier_id s FROM read_snapshot_tasks")).s, null, "옛 snapshot은 모름으로 둠");
    // 대체 공급처의 품목명은 앞 판의 표에도 들어가는 모양이라 남긴 채 되돌린다.
    assert.ifError((await undo()).error); assert.equal(await shape(), shapeBefore, "되돌린 구조"); assert.deepEqual(await facts(db, false), data);
    await u.migrate(after); assert.equal(await shape(), shapeAfter, "다시 올린 구조"); assert.deepEqual(await facts(db, true), data);
    const down = (await readFile(new URL(mine, source), "utf8")).split("-- migrate:down\n")[1]!;
    const attempt = async (plant?: () => Promise<unknown>) => { await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner"); await plant?.(); await db.query("SET CONSTRAINTS ALL IMMEDIATE"); const r = await outcome(db.query(down)); await db.query("ROLLBACK"); return r.error; };
    assert.equal(await attempt(), undefined); assert.equal(await attempt(() => t.itemName(db, a.option, a.secondSupplier, "대체 품목")), undefined, "대체 공급처 품목명은 남음");
    const planted: [string, () => Promise<unknown>][] = [
      ["같은 주문의 열린 예외 둘", () => t.exception(db, a, i.item, { supplier_id: a.secondSupplier })],
      ["같은 차수·주문의 제외 둘", async () => { await t.exclude(db, a, j, a.batch); await t.leave(db, j, a.batch); await h.assign(db, a, j, a.batch, a.supplier); await t.exclude(db, a, j, a.batch); }],
      ["제외한 줄 뒤에 돌아온 줄", async () => { await t.exclude(db, a, j, a.batch); await t.leave(db, j, a.batch); await h.assign(db, a, j, a.batch, a.supplier); }]];
    for (const [name, plant] of planted) { const error = await attempt(plant); assert.equal(error?.code, "55000", `${name}: ${error?.code} ${error?.message}`); }
    { const m = await h.tx(db, a, async () => { const o = await t.order(db, a, next, a.secondSupplier); return t.missing(db, a, o, next, a.secondSupplier, w2); }); assert.equal(await attempt(), undefined, "다른 주문의 예외는 앞 판에서도 됨");
      const snap = await t.home(db, a); await t.nameTask(db, a, snap, 1, [gone.exception]); await t.nameTask(db, a, snap, 2, [m.exception]); await db.query("COMMIT"); assert.equal((await attempt())?.code, "55000", "홈 할 일 두 줄"); }
    ok("TU04 되돌리기와 다시 올리기. 새 규칙으로만 저장된 네 가지는 하나씩 55000으로 거부");
  } finally { await u.close(); }
} finally { await e.close(); await rm(work, { recursive: true }); }
