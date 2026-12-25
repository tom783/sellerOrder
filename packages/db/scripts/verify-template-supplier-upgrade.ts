import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { flush } from "./g11-fixture.ts";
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
  // 적용 전 확인 조회(DB.md §16.4). 문서의 글을 그대로 앞 판에서 돌린다.
  const guide = (await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8")).split("<!-- sql:template-supplier-precheck -->\n```sql\n"); assert.equal(guide.length, 2); const precheck = guide[1]!.split("\n```")[0]!;
  const ambiguous = async (db: pg.Client) => { const all = await db.query(precheck) as unknown as pg.QueryResult[]; return all.find(r => r.command === "SELECT")!.rows[0].ambiguous as number; };
  const plain = await back(false), stay = await h.batch(root, 1, { upto: "차수열림" }); await run(stay, () => t.exclude(app, stay, stay.items[0]!, stay.batch));
  assert.equal(await ambiguous(root), 0, "제외 없이 돌아온 주문과 떠나지 않은 제외는 세지 않음");
  const old = await back(true), again = await back(true), revived = await back(true);
  // 앞 판에서 다시 빼면 같은 행의 checked_at만 새로 적힌다. 되살리기는 updated_at을 바꾸지만 checked_at은 그대로다.
  await run(again.a, () => app.query("UPDATE po_exclusions SET checked_at=clock_timestamp() WHERE batch_id=$1", [again.a.batch])); await run(revived.a, () => app.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp(),updated_at=clock_timestamp() WHERE batch_id=$1", [revived.a.batch, revived.a.user]));
  assert.equal(await ambiguous(root), 3, "판매자 셋의 행이 모두 보임");
  { // 판매자를 정하지 않은 앱 역할은 같은 조회에서 0을 본다. 문서의 글은 역할을 바꾸므로 조용한 0 대신 42501이다.
    const only = /SELECT[\s\S]*?;/.exec(precheck)![0]; await app.query("BEGIN; SET LOCAL ROLE sellerorder_app"); assert.equal((await h.one(app, only)).ambiguous, 0); await app.query("ROLLBACK"); const r = await outcome(ambiguous(app)); await app.query("ROLLBACK"); assert.equal(r.error?.code, "42501"); }
  process.stdout.write("적용 전 확인 조회: 자료가 없으면 0, 있으면 3. 판매자를 정하지 않은 앱 역할은 조회만 하면 0, 문서대로면 42501\n");
  const count = async (x: { a: h.Batch }) => { const s = await run(x.a, () => t.save(app, x.a.batch)); return (await t.saved(root, s)).length; };
  const two = await count(plain), none = await count(old); assert.deepEqual([two, none], [2, 0]); assert.equal(await count(again), 0, "다시 뺀 주문은 앞 판에서 빠져 있음");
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

  // 옛 제외가 남은 채 돌아온 주문이 있는 차수를 닫는다. 직전 판은 남은 줄로 세지 않아 배정 검사가 대신 막고, 배정이 없으면 닫힌다.
  const shuts: { a: h.Batch; name: string; assigned: boolean }[] = [];
  for (const name of t.closings) for (const assigned of [true, false]) { const a = await h.batch(root, 1, { upto: "차수열림" }), away = await t.owner(root, a, () => h.another(root, a, a.secondSupplier)); const back = await run(a, () => t.returned(app, a, away, assigned)); if (!assigned) await run(a, () => t.bare(app, a, back)); await run(a, () => t.ready(app, a, a.batch, name)); shuts.push({ a, name, assigned });
    if (assigned) await refused(`${name} 돌아온 주문이 남은 차수 닫기`, a, { by: "so_closed_batch_guard", message: "배정이 남은 차수는 취소할 수 없음" }, () => t.close(app, a, a.batch, name));
    else { await app.query("BEGIN"); await templateContext(app, a); await t.close(app, a, a.batch, name); await flush(app); assert.equal((await h.one(app, "SELECT count(*)::int n FROM po_lines l JOIN purchase_orders p ON p.id=l.batch_id WHERE p.id=$1 AND p.state='취소됨' AND l.ended_at IS NULL", [a.batch])).n, 1); await app.query("ROLLBACK"); process.stdout.write(`고치기 전 ${name} 배정 없이 돌아온 줄이 남은 차수 닫기: 저장됨\n`); } }
  // 취소된 차수의 제외 기록을 다른 차수로 옮기기. 직전 판은 저장한다.
  const parted = await h.batch(root, 1, { upto: "차수열림" }), partedTo = await t.owner(root, parted, () => h.another(root, parted, parted.supplier, 9)); await run(parted, async () => { await t.exclude(app, parted, parted.items[0]!, parted.batch); await h.move(app, parted.seller, "PO-01", parted.batch); await h.move(app, parted.seller, "PO-15", parted.batch); });
  const shift = () => app.query("UPDATE po_exclusions SET batch_id=$2 WHERE batch_id=$1", [parted.batch, partedTo]); await app.query("BEGIN"); await templateContext(app, parted); assert.equal((await shift()).rowCount, 1); await flush(app); await app.query("ROLLBACK"); process.stdout.write("고치기 전 취소된 차수의 제외를 다른 차수로 옮기기: 저장됨\n");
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
  const attached = async (x: { a: h.Batch }) => (await h.one(root, "SELECT line_id l FROM po_exclusions WHERE batch_id=$1", [x.a.batch])).l;
  assert.equal(await attached(again), again.item.line, "돌아온 뒤 다시 뺀 제외는 돌아온 줄"); assert.equal(await attached(revived), revived.a.items[0]!.line, "되살리기만 한 제외는 떠난 줄");
  assert.equal((await h.one(root, "SELECT line_id l FROM po_exclusions WHERE id=$1", [second.exclusion])).l, mate.line);
  assert.deepEqual([await filled(first.exception), await filled(second.exception)], [pair.supplier, pair.secondSupplier], "떠난 주문의 예외도 근거의 공급처");
  ok("TU02 옛 값은 그대로, 새 열은 근거로 채움, 바뀐 함수는 아홉 개의 본문뿐이고 권한·소유자·search_path는 같음");

  // TU03 직전 판에서 막히던 같은 자료가 통과한다.
  const one = async (a: h.Batch, batch: string, line: string, label: string) => { const s = await run(a, () => t.save(app, batch)); assert.deepEqual(await t.saved(root, s), [line], label); };
  await one(sub, subNext, subItem.line, "대체 공급처"); await one(kept, kept.batch, kept.items[0]!.line, "옛 공급처에 남긴 주문"); await one(plain.a, plain.a.batch, plain.item.line, "A→B→A"); await one(old.a, old.a.batch, old.item.line, "옛 제외가 있는 A→B→A");
  assert.deepEqual(await t.saved(root, await run(again.a, () => t.save(app, again.a.batch))), [], "다시 뺀 주문은 올린 뒤에도 빠져 있음"); await one(revived.a, revived.a.batch, revived.item.line, "되살린 주문");
  await one(sku, skuNext, skuItem.line, "옛 공급처가 남은 구성 SKU"); await run(old.a, () => t.exclude(app, old.a, old.item, old.a.batch)); assert.deepEqual(await t.saved(root, await run(old.a, () => t.save(app, old.a.batch))), []);
  await run(sub, () => t.itemName(app, sub.option, sub.secondSupplier, "대체 품목"));
  const third = await run(pair, () => t.missing(app, pair, moved, other, pair.secondSupplier, v2)); assert.equal(await filled(third.exception), pair.secondSupplier);
  const s = await homeRows(); await app.query("COMMIT"); assert.deepEqual((await root.query("SELECT supplier_id s FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [s])).rows.map(r => r.s), [pair.supplier, pair.secondSupplier]);
  for (const { a, name, assigned } of shuts) h.rejected((await outcome(run(a, () => t.close(app, a, a.batch, name)))).error, `${name} ${assigned}`, { by: "so_closed_batch_guard", message: "남은 발주 줄이 있는 차수는 취소할 수 없음" });
  h.rejected((await outcome(run(parted, shift))).error, "제외 옮기기", { code: "23503", constraint: "po_exclusions_line" });
  ok("TU03 직전 판에서 막히던 여덟 가지가 같은 자료로 통과. 가려졌던 남은 줄은 닫기에서 23514, 제외 옮기기는 23503");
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
    const attempt = async (plant?: () => Promise<unknown>, who = a) => { await db.query("BEGIN"); await templateContext(db, who, "sellerorder_owner"); await plant?.(); await db.query("SET CONSTRAINTS ALL IMMEDIATE"); const r = await outcome(db.query(down)); await db.query("ROLLBACK"); return r.error; };
    assert.equal(await attempt(), undefined); assert.equal(await attempt(() => t.itemName(db, a.option, a.secondSupplier, "대체 품목")), undefined, "대체 공급처 품목명은 남음");
    const planted: [string, () => Promise<unknown>][] = [
      ["같은 주문의 열린 예외 둘", () => t.exception(db, a, i.item, { supplier_id: a.secondSupplier })],
      ["같은 차수·주문의 제외 둘", async () => { await t.exclude(db, a, j, a.batch); await t.leave(db, j, a.batch); await h.assign(db, a, j, a.batch, a.supplier); await t.exclude(db, a, j, a.batch); }],
      ["제외한 줄 뒤에 돌아온 줄", async () => { await t.exclude(db, a, j, a.batch); await t.leave(db, j, a.batch); await h.assign(db, a, j, a.batch, a.supplier); }]];
    // 자체 출고: 제외된 줄이 떠났다 돌아와 새 줄로 확정된다. so_self_line_kept는 확정 뒤에 끝난 줄도 나간 것으로 읽는다.
    const own = await h.batch(db, 1, { channel: "self", upto: "차수열림" }), [k] = own.items as [h.Item];
    const kept = async (line: string) => (await h.one(db, "SELECT so_self_line_kept($1,$2) k", [own.seller, line])).k as boolean, end = (line: string) => db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line]);
    const comeback = async () => { await t.exclude(db, own, k, own.batch); await t.leave(db, k, own.batch); return h.assign(db, own, k, own.batch, own.supplier); };
    const confirm = async () => { await h.move(db, own.seller, "PO-01", own.batch); await h.move(db, own.seller, "PO-30", own.batch, { set: { frozen_at: await h.now(db) } }); };
    const ended = async (when: "확정 뒤" | "확정 전" | "확정 없음") => { let now: boolean | undefined; const error = await attempt(async () => { const line = await comeback(); if (when === "확정 뒤") await confirm(); await end(line); await db.query("SELECT so_release_ended_assignment($1,$2)", [own.batch, k.item]); if (when === "확정 전") await confirm(); now = await kept(line); }, own); return { now, code: error?.code, message: error?.message }; };
    const late = await ended("확정 뒤"); assert.equal(late.now, true); assert.equal(late.code, "55000", `확정 뒤에 끝난 줄: ${late.code} ${late.message}`);
    // 확정 전에 끝난 줄은 두 판 모두 false다. 확정하지 않은 차수의 끝난 줄은 답이 다르지만 읽는 곳이 없어 막지 않는다.
    assert.deepEqual(await ended("확정 전"), { now: false, code: undefined, message: undefined }); assert.deepEqual(await ended("확정 없음"), { now: true, code: undefined, message: undefined });
    for (const [name, plant] of planted) { const error = await attempt(plant); assert.equal(error?.code, "55000", `${name}: ${error?.code} ${error?.message}`); }
    { const m = await h.tx(db, a, async () => { const o = await t.order(db, a, next, a.secondSupplier); return t.missing(db, a, o, next, a.secondSupplier, w2); }); assert.equal(await attempt(), undefined, "다른 주문의 예외는 앞 판에서도 됨");
      const snap = await t.home(db, a); await t.nameTask(db, a, snap, 1, [gone.exception]); await t.nameTask(db, a, snap, 2, [m.exception]); await db.query("COMMIT"); assert.equal((await attempt())?.code, "55000", "홈 할 일 두 줄"); }
    ok("TU04 되돌리기와 다시 올리기. 새 규칙으로만 저장된 네 가지와 확정 뒤에 끝난 줄은 하나씩 55000으로 거부. 확정 전에 끝난 줄과 미확정 차수의 끝난 줄은 통과");
  } finally { await u.close(); }

  // TU05 발송 확정 빈틈 판(20261224090000)까지 차례로 되돌리고 다시 올린다. 두 판의 함수 본문이 섞이지 않는다.
  const w = await environment("templatesupplierchain");
  try {
    const prior = "20261224090000_dispatch_freeze_guard.sql", ground = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && f < prior)) await copyFile(new URL(f, source), join(ground, f));
    await w.migrate(ground); const db = await w.client(), look = async () => ({ schema: (await execute("pg_dump", ["--schema-only", "-d", w.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, ""), functions: await functions(db) }), undo = async () => assert.ifError((await outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: w.env }))).error);
    const strip = (x: Awaited<ReturnType<typeof look>>) => ({ schema: x.schema, functions: x.functions.map(f => ({ ...f, oid: null })).sort((p, q) => JSON.stringify(p) < JSON.stringify(q) ? -1 : 1) }), s0 = strip(await look()); await w.migrate(before); const s1 = strip(await look()); await w.migrate(after); const s2 = strip(await look()); assert.notDeepEqual(s0, s1); assert.notDeepEqual(s1, s2);
    await undo(); assert.deepEqual(strip(await look()), s1, "100000을 되돌린 구조"); await undo(); assert.deepEqual(strip(await look()), s0, "090000까지 되돌린 구조"); await w.migrate(after); assert.deepEqual(strip(await look()), s2, "다시 올린 구조");
    ok("TU05 20261224100000 → 20261224090000을 차례로 되돌리고 다시 올린 구조와 함수 본문이 같음");
  } finally { await w.close(); }
} finally { await e.close(); await rm(work, { recursive: true }); }
