import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { id } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { move, tx } from "./manual-handoff-fixture.ts";
import * as q from "./quantity-multiplier-fixture.ts";

const migration = "20261228070000_exclude_unknown_order_quantities.sql";
const execute = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "sellerorder-unknown-quantity-"));
const before = join(work, "before"), through = join(work, "through");
const e = await environment("unknownquantityup"), empty = await environment("unknownquantityempty");
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 16e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  await mkdir(before);
  await mkdir(through);
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= migration)) {
    await copyFile(join("migrations", file), join(through, file));
    if (file < migration) await copyFile(join("migrations", file), join(before, file));
  }
  await e.migrate(before);
  await empty.migrate(through);
  const original = await dump(e.target), fresh = await dump(empty.target);
  const db = await e.client(), app = await e.client("sellerorder_app");

  await db.query("BEGIN");
  const a = await q.ground(db);
  const two = await q.rule(db, a, 2);
  const { items } = await q.register(db, a, null, [
    { unit: "listing", quantity: 1, rule: { ...two, mapping_rule_id: null } },
    { unit: "listing", quantity: 1, rule: two },
  ]);
  const x = await q.load(db, a, items);
  const missing = x.placed[0]!;
  await db.query("DELETE FROM po_assignments WHERE line_id=$1", [missing.line]);
  await db.query("COMMIT");
  const extra = await tx(app, a, () => q.one(app, `INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,
    product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id)
    SELECT seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id
    FROM po_lines WHERE id=$1 RETURNING id`, [missing.line]));
  const facts = async () => (await db.query(`SELECT l.id,i.xmin::text AS item_xmin,l.xmin::text AS line_xmin,l.ended_at,
    f.state,f.xmin::text AS run_xmin,e.reason
    FROM order_items i JOIN po_lines l ON l.order_item_id=i.id JOIN fulfillment_runs f ON f.id=l.fulfillment_id
    LEFT JOIN po_exclusions e ON e.line_id=l.id WHERE l.id=ANY($1::uuid[]) ORDER BY l.id`,
  [[missing.line, extra.id]])).rows;
  const existing = await facts();
  const denied = (await outcome(tx(app, a, () => q.form(app, x.batch)))).error as { constraint?: string } | undefined;
  assert.equal(denied?.constraint, "order_item_multiplier_known");

  await e.migrate(through);
  assert.equal(await dump(e.target), fresh);
  assert.deepEqual(await facts(), existing);
  await tx(app, a, async () => {
    const result = await q.one(app, `SELECT p.* FROM purchase_orders b
      CROSS JOIN LATERAL so_exclude_unknown_order_quantities(b.id,b.mutation_revision,'R478',$2) p WHERE b.id=$1`, [x.batch, id()]);
    assert.deepEqual([result.excluded_order_item_ids, result.remaining_count], [[missing.item], 1]);
    await move(app, a.seller, "PO-01", x.batch);
  });
  const excluded = await facts();
  assert.deepEqual(excluded.map(row => [row.state, row.reason]), [
    ["매칭필요", "quantity_unknown"], ["매칭필요", "quantity_unknown"],
  ]);
  assert(excluded[0].ended_at);
  assert.deepEqual(excluded[0].ended_at, excluded[1].ended_at);
  process.stdout.write("통과 UU01 빈 DB와 직전 판 upgrade 구조·ACL 일치, 기존 행 재작성 0, 직전 판이 받아들인 미배정 중복 줄 둘을 함께 제외\n");

  await execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env: e.env });
  assert.equal(await dump(e.target), original);
  assert.deepEqual(await facts(), excluded);
  await e.migrate(through);
  assert.equal(await dump(e.target), fresh);
  assert.deepEqual(await facts(), excluded);
  process.stdout.write("통과 UU02 down/up 구조·ACL 복원 및 이미 저장한 제외, 매칭 상태, 줄 시각 보존\n");
} finally {
  await e.close();
  await empty.close();
  const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL });
  await control.connect();
  try {
    for (const db of [e, empty]) await control.query(`DROP DATABASE ${db.target.pathname.slice(1)}`);
  } finally {
    await control.end();
    await rm(work, { recursive: true });
  }
}
