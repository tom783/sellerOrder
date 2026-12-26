import assert from "node:assert/strict";
import pg from "pg";
import { flush, id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { assign, delivered, move, tx } from "./manual-handoff-fixture.ts";
import * as q from "./quantity-multiplier-fixture.ts";
import { revision } from "./supplier-template-test.ts";

const e = await environment("unknownquantity");
const policy = "R478";
const reason = "quantity_unknown";
const code = (error: unknown) => (error as { code?: string } | undefined)?.code;
type Result = { excluded_order_item_ids: string[]; remaining_count: number; mutation_revision: string };

try {
  await e.migrate();
  const seed = await e.client(), app = await e.client("sellerorder_app"), rival = await e.client("sellerorder_app");
  await seed.query("BEGIN");
  const a = await q.ground(seed);
  const two = await q.rule(seed, a, 2);
  assert(two.listing_id);
  const listing = two.listing_id;
  await move(seed, a.seller, "MAP-02", listing, { owner: a.user });
  const otherOption = await insert(seed, "sale_options", { seller_id: a.seller, product_id: a.product, name: "새 옵션" });
  await insert(seed, "option_components", { seller_id: a.seller, sale_option_id: otherOption, sku_id: a.sku, units: 3 });
  const plain = { ...a, supplier: a.secondSupplier };
  await seed.query("COMMIT");

  const normal = { unit: "listing", quantity: 1, rule: two };
  const unknown = { unit: "listing", quantity: 1, rule: { ...two, mapping_rule_id: null } };
  const reg = async (...sales: q.Sale[]) => (await q.register(app, a, null, sales)).items;
  const check = (db: pg.Client, batch: string, expected: string, correlation: string = id()) =>
    db.query<Result>("SELECT * FROM so_exclude_unknown_order_quantities($1,$2,$3,$4)", [batch, expected, policy, correlation]).then(r => r.rows[0]!);
  const runCheck = async (batch: string, correlation?: string) => check(app, batch, await revision(app, "purchase_orders", batch), correlation);
  const facts = (line: q.Item) => q.one(app, `SELECT f.state,f.supplier_id,i.sale_option_id,i.listing_id,i.mapping_rule_id,
    l.ended_at IS NOT NULL AS ended,l.mapping_multiplier,
    EXISTS(SELECT 1 FROM po_assignments a WHERE a.line_id=l.id) AS assigned,
    x.reason,x.override_by,
    e.reason_code,e.actor_type,e.correlation_id,e.policy_revision,
    (l.ended_at=x.checked_at AND x.checked_at=e.occurred_at AND e.aggregate_version=f.version) AS same_event
    FROM po_lines l JOIN fulfillment_runs f ON f.id=l.fulfillment_id JOIN order_items i ON i.id=l.order_item_id
    LEFT JOIN po_exclusions x ON x.line_id=l.id
    LEFT JOIN state_events e ON e.fulfillment_id=f.id AND e.reason_code='quantity_unknown'
    WHERE l.id=$1`, [line.line]);

  const mixed = await tx(app, a, async () => {
    const items = await reg(unknown, normal);
    for (const method of ["direct", "paste", "excel"] as const) {
      const from = await q.intake(app, a, method);
      items.push(...(await q.register(app, a, from, [{ unit: "sale_option", quantity: 2 }])).items);
    }
    const batch = await q.load(app, a, items);
    await flush(app);
    return batch;
  });
  const removed = mixed.placed[0]!, correlation = id();
  await tx(app, a, async () => {
    const before = await revision(app, "purchase_orders", mixed.batch);
    const saved = await check(app, mixed.batch, before, correlation);
    assert.deepEqual(saved, {
      excluded_order_item_ids: [removed.item], remaining_count: 4,
      mutation_revision: await revision(app, "purchase_orders", mixed.batch),
    });
    assert.notEqual(saved.mutation_revision, before);
    await move(app, a.seller, "PO-01", mixed.batch);
    // 보내기 전 transaction에서도 종료와 제외를 전송 전의 사실로 인정한다.
    await flush(app);
    const snap = await q.form(app, mixed.batch);
    await q.freeze(app, a, mixed.batch, snap);
    assert.equal(await q.read(app, mixed.placed, mixed.batch), "-/-/- 2/6/2 2/6/1 2/6/1 2/6/1");
    await delivered(app, { ...a, batch: mixed.batch, items: mixed.placed });
  });
  await tx(app, a, async () => {
    assert.deepEqual(await facts(removed), {
      state: "매칭필요", supplier_id: null, sale_option_id: a.option, listing_id: two.listing_id, mapping_rule_id: null,
      ended: true, mapping_multiplier: null, assigned: false, reason, override_by: null, reason_code: reason,
      actor_type: "system", correlation_id: correlation, policy_revision: policy, same_event: true,
    });
    for (const line of mixed.placed.slice(1)) {
      const fact = await facts(line);
      assert.deepEqual([fact.state, fact.reason, fact.reason_code], ["발주전송됨", null, null]);
    }
  });
  process.stdout.write("통과 UQ01 혼합 차수 제외와 전송, 직접 입력·붙여넣기·엑셀의 옵션 수량, 같은 사건과 배정 종료\n");

  await tx(app, a, async () => {
    // 해제는 판매처 줄을 남기고 옵션과 연결을 비운다. 이미 매칭필요라 주문 상태는 그대로다.
    await q.retire(app, two);
    await move(app, a.seller, "MAP-07", listing, { owner: a.user });
    await app.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=$1", [removed.item]);
  });
  const three = await tx(app, a, async () => {
    const unlinked = await facts(removed);
    assert.deepEqual([unlinked.state, unlinked.sale_option_id, unlinked.mapping_rule_id], ["매칭필요", null, null]);
    const three = await q.rule(app, a, 3, otherOption, two);
    await move(app, a.seller, "MAP-02", listing, { owner: a.user });
    await app.query("UPDATE order_items SET sale_option_id=$2,mapping_rule_id=$3 WHERE id=$1", [removed.item, otherOption, three.mapping_rule_id]);
    await move(app, a.seller, "ORD-03", removed.run, { set: { supplier_id: a.supplier } });
    const next = await q.load(app, a, []);
    const line = await assign(app, { ...a, batch: next.batch, items: next.placed }, removed, next.batch, a.supplier);
    assert.deepEqual((await runCheck(next.batch)).excluded_order_item_ids, []);
    await move(app, a.seller, "PO-01", next.batch);
    await q.freeze(app, a, next.batch, await q.form(app, next.batch));
    assert.equal(await q.read(app, [{ ...removed, line }], next.batch), "3/9/3");
    assert.equal((await facts(removed)).reason, reason);
    return three;
  });
  process.stdout.write("통과 UQ02 해제해 판매 옵션을 비운 뒤 새 옵션·연결로 함께 갱신, 새 차수는 배수 3\n");

  await tx(app, a, async () => {
    const all = await q.load(app, plain, await reg(unknown, unknown));
    await q.leave(app, plain, all.batch, all.placed[0]!);
    await q.revive(app, plain, all.placed[0]!);
    const saved = await runCheck(all.batch);
    assert.deepEqual(saved.excluded_order_item_ids, all.placed.map(x => x.item).sort());
    assert.equal(saved.remaining_count, 0);
    assert.deepEqual((await runCheck(all.batch)).excluded_order_item_ids, []);
    await move(app, a.seller, "PO-01", all.batch);
    await flush(app);
    await move(app, a.seller, "PO-15", all.batch, { event: { reason_code: reason } });
    assert.deepEqual(await q.one(app, "SELECT state,frozen_at,template_snapshot_id FROM purchase_orders WHERE id=$1", [all.batch]),
      { state: "취소됨", frozen_at: null, template_snapshot_id: null });
    assert.deepEqual(await q.one(app, `SELECT
      (SELECT count(*)::int FROM batch_template_snapshots WHERE batch_id=$1) AS forms,
      (SELECT count(*)::int FROM batch_preview_assets WHERE batch_id=$1) AS previews,
      (SELECT count(*)::int FROM batch_handoff_files WHERE batch_id=$1) AS files,
      (SELECT count(*)::int FROM delivery_attempts WHERE batch_id=$1) AS attempts,
      (SELECT count(*)::int FROM job_input_snapshots WHERE batch_id=$1) AS job_inputs,
      (SELECT count(DISTINCT transaction_id)::int FROM state_events
       WHERE batch_id=$1 OR (fulfillment_id=ANY($2::uuid[]) AND reason_code=$3)) AS transactions
      `, [all.batch, all.placed.map(line => line.run), reason]),
    { forms: 0, previews: 0, files: 0, attempts: 0, job_inputs: 0, transactions: 1 });
    for (const line of all.placed) {
      const fact = await facts(line);
      assert.deepEqual([fact.state, fact.reason, fact.override_by], ["매칭필요", reason, null]);
    }
  });
  process.stdout.write("통과 UQ03 전부 제외 시 TRN-PO-15로 닫음, 파일·확정·전송 시도 없음, 되살렸던 줄과 재호출\n");

  const rollback = await tx(app, a, async () => q.load(app, plain, await reg(unknown, normal)));
  const waiting = rollback.placed[0]!;
  await app.query("BEGIN");
  await q.as(app, a);
  assert.deepEqual((await runCheck(rollback.batch)).excluded_order_item_ids, [waiting.item]);
  await move(app, a.seller, "PO-01", rollback.batch);
  assert.equal(code((await outcome(app.query("SELECT 1/0"))).error), "22012");
  await app.query("ROLLBACK");
  await tx(app, a, async () => {
    const fact = await facts(waiting);
    assert.deepEqual([fact.state, fact.assigned, fact.ended, fact.reason, fact.reason_code], ["발주대기", true, false, null, null]);
    assert.equal((await q.one(app, "SELECT state FROM purchase_orders WHERE id=$1", [rollback.batch])).state, "차수열림");
  });

  await app.query("BEGIN");
  await q.as(app, a);
  await rival.query("BEGIN");
  await q.as(rival, a);
  const expected = await revision(rival, "purchase_orders", rollback.batch);
  const appPid = (await q.one(app, "SELECT pg_backend_pid() AS pid")).pid as number;
  const rivalPid = (await q.one(rival, "SELECT pg_backend_pid() AS pid")).pid as number;
  assert.deepEqual((await check(app, rollback.batch, expected)).excluded_order_item_ids, [waiting.item]);
  const contending = outcome(check(rival, rollback.batch, expected));
  await blocked(e.control, rivalPid, appPid);
  await move(app, a.seller, "PO-01", rollback.batch);
  await flush(app);
  await q.freeze(app, plain, rollback.batch, null);
  await app.query("COMMIT");
  assert.equal(code((await contending).error), "40001");
  await rival.query("ROLLBACK");
  await tx(app, a, async () => {
    assert.equal(await q.read(app, rollback.placed, rollback.batch), "-/-/- -/-/2");
    assert.equal((await q.one(app, "SELECT count(*)::int n FROM state_events WHERE fulfillment_id=$1 AND reason_code=$2", [waiting.run, reason])).n, 1);
  });
  process.stdout.write("통과 UQ04 후속 실패의 전체 롤백, 두 세션 실제 잠금 대기·옛 판 40001, 양식 없는 정상 줄 확정\n");

  const sent = mixed.placed[1]!;
  // 옛 판에서 보낸 줄의 고정 배수가 없고 주문 연결도 사라진 상태를 재현한다.
  await seed.query("BEGIN; SET LOCAL session_replication_role=replica");
  await seed.query("UPDATE po_lines SET mapping_multiplier=NULL WHERE id=$1", [sent.line]);
  await seed.query("UPDATE order_items SET mapping_rule_id=NULL WHERE id=$1", [sent.item]);
  await seed.query("COMMIT");
  const previous = await tx(app, a, () => facts(sent));
  assert.deepEqual([previous.state, previous.mapping_rule_id, previous.mapping_multiplier], ["발주전송됨", null, null]);
  assert.equal(code((await outcome(tx(app, a, () => runCheck(mixed.batch)))).error), "40001");
  assert.deepEqual(await tx(app, a, () => facts(sent)), previous);
  assert.equal(code((await outcome(tx(app, { ...a, seller: id() }, () => check(app, mixed.batch, "0")))).error), "42501");
  process.stdout.write("통과 UQ05 이미 보낸 옛 미상 줄의 상태·배수·할 일 근거 유지 및 다른 판매자 차단\n");

  const editing = await tx(app, a, async () => q.load(app, a, await reg(unknown)));
  const changing = editing.placed[0]!;
  await rival.query("BEGIN");
  await q.as(rival, a);
  const stale = await revision(rival, "purchase_orders", editing.batch);
  await app.query("BEGIN");
  await q.as(app, a);
  await app.query("SELECT so_lock_mutation_roots($1,$2)", [
    ["suppliers", "products", "sale_options", "sale_options", "sales_listings", "order_items", "purchase_orders"],
    [a.supplier, a.product, a.option, otherOption, listing, changing.item, editing.batch],
  ]);
  await app.query("UPDATE order_items SET sale_option_id=$2,mapping_rule_id=$3 WHERE id=$1", [changing.item, otherOption, three.mapping_rule_id]);
  const afterEdit = outcome(check(rival, editing.batch, stale));
  await blocked(e.control, rivalPid, appPid);
  await app.query("COMMIT");
  assert.equal(code((await afterEdit).error), "40001");
  await rival.query("ROLLBACK");
  await tx(app, a, async () => {
    const saved = await runCheck(editing.batch);
    assert.deepEqual([saved.excluded_order_item_ids, saved.remaining_count], [[], 1]);
    await move(app, a.seller, "PO-01", editing.batch);
    await q.freeze(app, a, editing.batch, await q.form(app, editing.batch));
    assert.equal(await q.read(app, editing.placed, editing.batch), "3/9/3");
  });
  process.stdout.write("통과 UQ06 연결 저장을 기다린 검사에서 옛 판 충돌, 최신 판으로 재시도하면 제외 없이 발주\n");

  const duplicateLine = async (original: q.Item, batch: string): Promise<q.Item> => {
    const row = await q.one(app, `INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,
      option_snapshot,sku_snapshot,quantity,supplier_id)
      SELECT seller_id,$2,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id
      FROM po_lines WHERE id=$1 RETURNING id`, [original.line, batch]);
    return { ...original, line: row.id as string };
  };
  const readFacts = async (db: pg.Client, lines: q.Item[]) => (await db.query(
    `SELECT l.id,l.ended_at,f.state,f.supplier_id,x.reason,
     a.order_item_id IS NOT NULL AS assigned,e.correlation_id,e.aggregate_version,e.occurred_at,
     l.ended_at=x.checked_at AND e.occurred_at=x.checked_at AS tied
     FROM po_lines l JOIN fulfillment_runs f ON f.id=l.fulfillment_id
     LEFT JOIN po_assignments a ON a.line_id=l.id
     LEFT JOIN po_exclusions x ON x.line_id=l.id
     LEFT JOIN state_events e ON e.fulfillment_id=f.id AND e.reason_code=$2
     WHERE l.id=ANY($1::uuid[]) ORDER BY array_position($1::uuid[],l.id),e.aggregate_version`,
    [lines.map(line => line.line), reason],
  )).rows;

  for (const across of [false, true]) {
    const { first, second, missing, extra } = await tx(app, a, async () => {
      const first = await q.load(app, plain, await reg(unknown, normal));
      const second = across ? await q.load(app, plain, await reg(normal)) : first;
      const missing = first.placed[0]!;
      const extra = await duplicateLine(missing, second.batch);
      return { first, second, missing, extra };
    });
    const lines = [missing, extra, first.placed[1]!, ...(across ? second.placed : [])];
    const original = await tx(app, a, () => readFacts(app, lines));
    assert.deepEqual(original.map(f => [f.state, f.ended_at, f.assigned, f.reason]),
      [["발주대기", null, true, null], ["발주대기", null, false, null],
        ...lines.slice(2).map(() => ["발주대기", null, true, null])]);

    const failAfterExcluding = await outcome(tx(app, a, async () => {
      assert.deepEqual((await runCheck(first.batch)).excluded_order_item_ids, [missing.item]);
      await move(app, a.seller, "PO-01", first.batch);
      await flush(app);
      await app.query("SELECT 1/0");
    }));
    assert.equal(code(failAfterExcluding.error), "22012", failAfterExcluding.error?.message);
    assert.deepEqual(await tx(app, a, () => readFacts(app, lines)), original);

    const request = id();
    await app.query("BEGIN");
    await q.as(app, a);
    // 같은 저장에서 이미 제외된 줄에는 최초 제외 사유를 남기고 종료만 한다.
    const preexcluded = await duplicateLine(missing, second.batch);
    await q.leave(app, plain, second.batch, preexcluded, { reason: "재조회 실패" });
    const old = await revision(app, "purchase_orders", first.batch);
    const saved = await check(app, first.batch, old, request);
    assert.deepEqual([saved.excluded_order_item_ids, saved.remaining_count], [[missing.item], 1]);
    assert.deepEqual((await runCheck(first.batch)).excluded_order_item_ids, []);
    const excluded = await readFacts(app, [missing, extra, preexcluded]);
    assert.deepEqual(excluded.map(f => [f.state, f.supplier_id, f.assigned, f.reason, f.correlation_id, f.tied]),
      [["매칭필요", null, false, reason, request, true], ["매칭필요", null, false, reason, request, true],
        ["매칭필요", null, false, "재조회 실패", request, false]]);
    assert.deepEqual(excluded.map(f => f.ended_at), excluded.map(() => excluded[0].occurred_at));
    assert.deepEqual(await q.one(app, "SELECT count(*)::int n FROM state_events WHERE fulfillment_id=$1 AND reason_code=$2", [missing.run, reason]), { n: 1 });
    assert.deepEqual(await readFacts(app, lines.slice(2)), original.slice(2));

    let contending: ReturnType<typeof outcome<Result>> | undefined;
    if (across) {
      await rival.query("BEGIN");
      await q.as(rival, a);
      const staleSecond = await revision(rival, "purchase_orders", second.batch);
      contending = outcome(check(rival, second.batch, staleSecond));
      await blocked(e.control, rivalPid, appPid);
    }
    await move(app, a.seller, "PO-01", first.batch);
    await flush(app);
    await q.freeze(app, plain, first.batch, null);
    await delivered(app, { ...plain, batch: first.batch, items: first.placed });
    await app.query("COMMIT");
    await tx(app, a, async () => {
      assert.equal(await q.read(app, first.placed, first.batch), "-/-/- -/-/2");
      assert.equal((await facts(first.placed[1]!)).state, "발주전송됨");
    });

    if (contending) {
      assert.equal(code((await contending).error), "40001");
      await rival.query("ROLLBACK");
      await tx(app, a, async () => {
        const current = await runCheck(second.batch);
        assert.deepEqual([current.excluded_order_item_ids, current.remaining_count], [[], 1]);
        assert.deepEqual(await readFacts(app, second.placed), original.slice(3));
        await move(app, a.seller, "PO-01", second.batch);
        await q.freeze(app, plain, second.batch, null);
        await delivered(app, { ...plain, batch: second.batch, items: second.placed });
        assert.equal(await q.read(app, second.placed, second.batch), "-/-/2");
        assert.equal((await facts(second.placed[0]!)).state, "발주전송됨");
      });
    }
    process.stdout.write(`통과 ${across ? "UQ08 다른 차수" : "UQ07 같은 차수"} 활성 줄 중복, 전체 롤백·재시도, 제외마다 같은 사건 하나, 정상 주문 전송\n`);
  }

  const { open, retained } = await tx(app, a, async () => {
    const open = await q.load(app, plain, await reg(unknown, normal));
    const preparing = await q.load(app, plain, []);
    const retained = await duplicateLine(open.placed[0]!, preparing.batch);
    await app.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1",
      [retained.item, preparing.batch, retained.line]);
    await move(app, a.seller, "PO-01", preparing.batch);
    return { open, retained };
  });
  await tx(app, a, async () => {
    const original = await facts(retained);
    assert.deepEqual([original.state, original.ended, original.assigned], ["발주대기", false, true]);
    const saved = await runCheck(open.batch);
    assert.deepEqual([saved.excluded_order_item_ids, saved.remaining_count], [[retained.item], 1]);
    assert.deepEqual(await facts(retained), original);
    const removed = await facts(open.placed[0]!);
    assert.deepEqual([removed.ended, removed.reason, removed.reason_code], [true, reason, null]);
    await move(app, a.seller, "PO-01", open.batch);
    await q.freeze(app, plain, open.batch, null);
    await delivered(app, { ...plain, batch: open.batch, items: open.placed });
    assert.equal((await facts(open.placed[1]!)).state, "발주전송됨");
  });
  process.stdout.write("통과 UQ09 이미 전송전확인에 들어간 다른 차수의 같은 이행 줄·배정과 상태 보존\n");
} finally {
  await e.close();
  const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL });
  await control.connect();
  try {
    await control.query(`DROP DATABASE ${e.target.pathname.slice(1)}`);
  } finally {
    await control.end();
  }
}
