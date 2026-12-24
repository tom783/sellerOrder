import assert from "node:assert/strict";
import type pg from "pg";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-205 양식 저장과 줄 끝내기·옮기기·품목명·제외의 경합(DB.md §16.2). 앱 역할의 실제 두 세션이고, 뒤쪽이 앞쪽을 기다리는 것을 pg_blocking_pids로 확인한 뒤 commit한다. 격리 PG17 전용.
const b = await h.bench("templatesupplierrace"), { e, root, app: first, make, run, ok } = b, closed = { upto: "차수열림" } as const;
type Act = (db: pg.Client) => Promise<unknown>;
const seconds = Number(process.env.TEMPLATE_MIX_SECONDS ?? 4);
try {
  const second = await e.client("sellerorder_app"), pid = async (db: pg.Client) => (await h.one(db, "SELECT pg_backend_pid() p")).p as number, p1 = await pid(first), p2 = await pid(second);
  async function race(x: h.Batch, left: Act, right: Act) {
    await first.query("BEGIN"); await templateContext(first, x); const value = await left(first);
    const waits = outcome(h.tx(second, x, () => right(second))); await blocked(e.control, p2, p1); await first.query("COMMIT"); return { first: value, ...await waits } as { first: unknown; value?: unknown; error?: h.Failure };
  }
  const lost = (r: { error?: h.Failure }, label: string) => h.rejected(r.error, label, { code: "40001", by: "so_create_batch_template_snapshot" });
  const lines = (snap: unknown) => t.saved(root, snap as string), ready = async (n = 2) => { const x = await make(n, closed), other = await t.owner(root, x, () => h.another(root, x, x.secondSupplier)); return { x, other, i: x.items[0]!, all: x.items.map(i => i.line).sort() }; };

  /** 서버가 지킬 순서: 공급처 → 상품 → 옵션 → 상품주문 → 차수를 먼저 잠근다. 줄을 먼저 고치면 양식 저장과 교착한다(TC05). */
  const roots = (db: pg.Client, s: Awaited<ReturnType<typeof ready>>) => { const r = [["suppliers", s.x.supplier], ["suppliers", s.x.secondSupplier], ["products", s.x.product], ["sale_options", s.x.option], ["order_items", s.i.item], ["purchase_orders", s.x.batch], ["purchase_orders", s.other]]; return db.query("SELECT so_lock_mutation_roots($1,$2)", [r.map(x => x[0]), r.map(x => x[1])]); };

  // TC01 줄 끝내기, 다른 공급처로 옮기기
  for (const [label, act] of [["끝내기", (s: Awaited<ReturnType<typeof ready>>) => async (db: pg.Client) => { await roots(db, s); return t.leave(db, s.i, s.x.batch); }], ["옮기기", (s: Awaited<ReturnType<typeof ready>>) => async (db: pg.Client) => { await roots(db, s); return t.carry(db, s.x, s.i, s.x.batch, s.other, s.x.secondSupplier); }]] as const) {
    { const s = await ready(), r = await race(s.x, act(s), db => t.save(db, s.x.batch)); lost(r, `${label} → 저장`); const again = await run(s.x, db => t.save(db, s.x.batch)); assert.deepEqual(await lines(again), s.all.filter(l => l !== s.i.line), `${label} 뒤 다시 저장`); }
    { const s = await ready(), r = await race(s.x, db => t.save(db, s.x.batch), act(s)); assert.ifError(r.error); assert.deepEqual(await lines(r.first), s.all, `저장 → ${label}`);
      // 먼저 저장한 양식은 옛 줄을 담고 있어 확정에 쓸 수 없다.
      const stale = await outcome(run(s.x, db => db.query("UPDATE purchase_orders SET template_snapshot_id=$2,frozen_at=clock_timestamp() WHERE id=$1", [s.x.batch, r.first]))); h.rejected(stale.error, "옛 양식의 확정", { code: "40001", by: "so_template_binding_guard" }); }
  }
  ok("TC01 줄 끝내기·옮기기와 양식 저장. 뒤의 저장은 40001 뒤 남은 줄만, 앞의 저장은 확정에서 40001");

  // TC02 품목명. 차수의 판은 그대로라 뒤의 저장이 새 이름을 읽는다.
  { const s = await ready(1), text = async (snap: unknown) => (await h.one(root, "SELECT supplier_item_name_text n FROM batch_template_line_snapshots WHERE snapshot_id=$1", [snap])).n, name = (value: string, supplier = s.x.supplier) => (db: pg.Client) => t.itemName(db, s.x.option, supplier, value);
    await run(s.x, async db => { await t.template(db, s.x.supplier); await name("처음")(db); });
    { const r = await race(s.x, name("둘째"), db => t.save(db, s.x.batch)); assert.ifError(r.error); assert.equal(await text(r.value), "둘째"); } { const r = await race(s.x, db => t.save(db, s.x.batch), name("셋째")); assert.ifError(r.error); assert.equal(await text(r.first), "둘째"); }
    // 대체 공급처의 이름은 공급처 행이 달라도 상품과 옵션에서 만난다.
    { const r = await race(s.x, name("대체", s.x.secondSupplier), db => t.save(db, s.x.batch)); assert.ifError(r.error); assert.equal(await text(r.value), "셋째"); } { const r = await race(s.x, db => t.save(db, s.x.batch), name("대체 둘", s.x.secondSupplier)); assert.ifError(r.error); } }
  ok("TC02 품목명 저장과 양식 저장은 어느 순서든 한 이름만 담음");

  // TC03 제외. 줄을 고르는 동안 그 줄이 끝나고 새 줄이 생기면 새 줄을 뺀다.
  { const s = await ready(1), r = await race(s.x, async db => { await roots(db, s); await t.leave(db, s.i, s.x.batch); return h.assign(db, s.x, s.i, s.x.batch, s.x.supplier); }, db => t.exclude(db, s.x, s.i, s.x.batch)); assert.ifError(r.error); assert.equal((await h.one(root, "SELECT line_id l FROM po_exclusions WHERE batch_id=$1", [s.x.batch])).l, r.first, "기다린 뒤의 새 줄"); }
  { const s = await ready(), r = await race(s.x, async db => { await roots(db, s); return t.exclude(db, s.x, s.i, s.x.batch); }, db => t.save(db, s.x.batch)); lost(r, "제외 → 저장"); }
  { const s = await ready(1), r = await race(s.x, db => t.exclude(db, s.x, s.i, s.x.batch), db => t.exclude(db, s.x, s.i, s.x.batch)); h.rejected(r.error, "같은 줄 제외 둘", { code: "23505", constraint: "po_exclusions_line_once" }); }
  ok("TC03 제외는 기다린 뒤의 줄에 붙음");

  // TC04 섞어 돌린다. 판 충돌은 다시 하면 되지만 교착은 없어야 한다.
  { const s = await ready(4), { x, other } = s; await run(x, async db => { await t.itemName(db, x.option, x.supplier, "이름"); });
    const tally: Record<string, number> = {}, until = Date.now() + seconds * 1000; let where = s.i, home = true;
    const loop = async (db: pg.Client, acts: Act[]) => { for (let n = 0; Date.now() < until; n++) { const r = await outcome(h.tx(db, x, () => acts[n % acts.length]!(db))); const key = r.error ? (r.error as h.Failure).code : "ok"; tally[key] = (tally[key] ?? 0) + 1; } };
    let n = 0; const shuttle: Act = async db => { await roots(db, s); const moved = home ? await t.carry(db, x, where, x.batch, other, x.secondSupplier) : await t.carry(db, x, where, other, x.batch, x.supplier); where = moved; home = !home; };
    await Promise.all([loop(first, [db => t.save(db, x.batch), db => t.save(db, other)]), loop(second, [shuttle, db => t.itemName(db, x.option, x.secondSupplier, `이름 ${++n}`), db => t.itemName(db, x.option, x.supplier, `이름 ${++n}`)])]);
    assert.deepEqual(Object.keys(tally).filter(k => !["ok", "40001"].includes(k)), [], JSON.stringify(tally)); assert(tally.ok! > 20, JSON.stringify(tally));
    const last = await run(x, db => t.save(db, x.batch)); assert.deepEqual(await lines(last), [...s.all.filter(l => l !== s.i.line), ...(home ? [where.line] : [])].sort()); ok(`TC04 ${seconds}초 섞어 돌림: ${JSON.stringify(tally)}, 교착 없음`); }
  // TC05 순서를 어기고 줄부터 끝내면 PG가 한쪽을 끊는다. 정한 순서가 필요한 까닭이다.
  { const s = await ready(); await first.query("BEGIN"); await templateContext(first, s.x); await t.leave(first, s.i, s.x.batch); const waits = outcome(h.tx(second, s.x, () => t.save(second, s.x.batch))); await blocked(e.control, p2, p1);
    const mine = await outcome(first.query("COMMIT")), theirs = await waits; await first.query("ROLLBACK"); assert.equal([mine.error, theirs.error].filter(x => (x as h.Failure | undefined)?.code === "40P01").length, 1); }
  ok("TC05 순서를 어기면 40P01로 한쪽만 실패");
} finally { await e.close(); }
