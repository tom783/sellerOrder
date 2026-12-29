import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { bench, day } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { download, move, now, type Batch } from "./manual-handoff-fixture.ts";
import { sender } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

const migration = "20261228080000_exchange_reshipment.sql";
const execute = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "sellerorder-exchange-reshipment-"));
const before = join(work, "before"), through = join(work, "through");
const upgraded = await environment("exchangereshipup");
const empty = await environment("exchangereshipempty");
const linked = await environment("exchangereshipreply");
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 16e6 }))
  .stdout.replace(/^\\(un)?restrict .*$/gm, "");

try {
  await mkdir(before);
  await mkdir(through);
  for (const file of (await readdir("migrations")).filter(file => file.endsWith(".sql") && file < migration)) {
    await copyFile(join("migrations", file), join(before, file));
  }
  // 뒤에 더한 판이 있어도 이 판까지만 올리고 내린다
  for (const file of (await readdir("migrations")).filter(file => file.endsWith(".sql") && file <= migration)) {
    await copyFile(join("migrations", file), join(through, file));
  }
  await upgraded.migrate(before);
  await empty.migrate(through);
  const original = await dump(upgraded.target), fresh = await dump(empty.target);
  const db = await upgraded.client(), app = await upgraded.client("sellerorder_app");
  await db.query("BEGIN");
  const seller = await fixture(db);
  await db.query("COMMIT");
  const b = bench(db, app);
  await b.load();
  const item = await b.make(seller, "manual", "발송처리완료");
  const key = id();
  const row = {
    seller_id: seller.seller, order_item_id: item.item, sales_source_id: seller.source,
    external_claim_key: key, origin: "channel", kind: "return", return_state: "접수감지",
    external_status_raw: "접수", observed_at: day(8),
  };
  const first = await b.save(seller, async c => {
    const claim = await insert(c, "claims", row);
    for (const step of ["RET-01", "RET-02", "RET-24"]) await b.move(c, seller, claim, step, day(8));
    return claim;
  });
  const facts = async () => (await db.query(`SELECT c.xmin::text AS claim_version,c.return_state,c.claim_round,
    (SELECT count(*)::int FROM state_events WHERE claim_id=c.id) AS events,i.retention_basis,r.mask_due_at
    FROM claims c JOIN order_items i ON i.seller_id=c.seller_id AND i.id=c.order_item_id
    JOIN order_recipients r ON r.seller_id=i.seller_id AND r.order_item_id=i.id WHERE c.id=$1`, [first])).rows;

  const originalFacts = await facts();
  const rollback = (target = upgraded) => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"],
    { env: target.env });
  await upgraded.migrate(through);
  assert.equal(await dump(upgraded.target), fresh);
  assert.deepEqual(await facts(), originalFacts);
  assert.equal((await db.query("SELECT return_observed_state FROM claims WHERE id=$1", [first])).rows[0].return_observed_state, null);
  await rollback();
  assert.equal(await dump(upgraded.target), original);
  assert.deepEqual(await facts(), originalFacts);
  await upgraded.migrate(through);
  assert.equal(await dump(upgraded.target), fresh);
  assert.deepEqual(await facts(), originalFacts);
  process.stdout.write("통과 XRU01 빈 DB·직전 판 이관 일치, 기존 행·회수 사건·가림 기한 보존, down/up 구조·권한 동일\n");

  const oldObservation = await b.attempt(seller, c => c.query(`UPDATE claims
    SET external_status_raw='늦게 받은 접수',return_observed_state='received',observed_at=$2 WHERE id=$1`, [first, day(7)]));
  assert.equal(oldObservation?.code, "23514");
  assert.deepEqual((await db.query("SELECT external_status_raw,return_observed_state,observed_at FROM claims WHERE id=$1", [first])).rows,
    [{ external_status_raw: row.external_status_raw, return_observed_state: null, observed_at: row.observed_at }]);
  assert.equal((await b.attempt(seller, c => c.query(
    "UPDATE claims SET external_status_raw='같은 시각의 다른 원문' WHERE id=$1", [first],
  )))?.code, "23514");
  assert.equal((await b.attempt(seller, c => c.query(
    "UPDATE claims SET external_status_raw='같은 시각의 다른 원문',return_observed_state='withdrawn' WHERE id=$1", [first],
  )))?.code, "23514");
  assert.equal(await b.attempt(seller, async c => {
    await c.query("UPDATE claims SET return_observed_state='withdrawn' WHERE id=$1", [first]);
    assert.deepEqual((await c.query("SELECT external_status_raw,return_observed_state,observed_at FROM claims WHERE id=$1", [first])).rows,
      [{ external_status_raw: row.external_status_raw, return_observed_state: "withdrawn", observed_at: row.observed_at }]);
  }), undefined);
  for (const observedAt of [day(7), day(8)]) {
    const stale = await b.attempt(seller, c => insert(c, "claims", {
      ...row, claim_round: 2, observed_at: observedAt, return_observed_state: "received",
    }));
    assert.equal(stale?.code, "23514");
  }
  const reopened = await b.save(seller, c => insert(c, "claims", {
    ...row, claim_round: 2, observed_at: day(9), return_observed_state: "received",
  }));
  const blocked = await outcome(rollback());
  assert.match(blocked.error?.message ?? "", /반품·교환 관측·새 회차 또는 재발송 취소가 저장되어 되돌릴 수 없음/);
  assert.equal(await dump(upgraded.target), fresh);
  assert.equal((await db.query("SELECT claim_round FROM claims WHERE id=$1", [reopened])).rows[0].claim_round, 2);
  process.stdout.write("통과 XRU02 기존 행의 원문·시각을 보존한 첫 정규화, 같은 시각의 원문 변경 거부, 새 반품 회차 뒤 down 거부와 회차·권한·스키마 보존\n");

  const freshDb = await empty.client(), freshApp = await empty.client("sellerorder_app");
  await freshDb.query("BEGIN");
  const anotherSeller = await fixture(freshDb);
  await freshDb.query("COMMIT");
  const files = bench(freshDb, freshApp);
  await files.load();
  const originalOrder = await files.make(anotherSeller, "manual", "발송처리완료");
  const exchange = await files.save(anotherSeller, c => files.reship(c, anotherSeller,
    originalOrder, originalOrder.supplier, day(6), false));
  const batch = { ...anotherSeller, batch: exchange.batch, supplier: exchange.supplier, items: [exchange] } as unknown as Batch;
  const send = sender(freshDb, files, anotherSeller);
  await files.save(anotherSeller, send.play(exchange, "PO-01", "PO-03", "PO-07:post_failed"));
  const file = await files.save(anotherSeller, c => download(c, batch));
  await files.save(anotherSeller, c => c.query("UPDATE claims SET exchange_outcome='rejected',exchange_outcome_at=$2 WHERE id=$1",
    [exchange.swap, day(8)]));
  await files.save(anotherSeller, async c => {
    const answer = id();
    await c.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [file, answer]);
    await move(c, anotherSeller.seller, "PO-34", batch.batch, { owner: anotherSeller.user, eventId: answer });
    const at = await now(c);
    await move(c, anotherSeller.seller, "ORD-05", exchange.run, { at });
    await c.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [exchange.line, at]);
    await c.query("SELECT so_release_ended_assignment($1,$2)", [batch.batch, exchange.item]);
  });
  const fileDown = await outcome(rollback(empty));
  assert.match(fileDown.error?.message ?? "", /교환 재발송을 뺀 받은 파일의 답이 저장되어 되돌릴 수 없음/);
  assert.equal(await dump(empty.target), fresh);
  process.stdout.write("통과 XRU03 교환 재발송만 뺀 파일의 답을 저장한 뒤 down을 거부\n");

  await linked.migrate(before);
  const replyDb = await linked.client(), replyApp = await linked.client("sellerorder_app");
  await replyDb.query("BEGIN");
  const replySeller = await fixture(replyDb);
  await replyDb.query("COMMIT");
  const replies = bench(replyDb, replyApp);
  await replies.load();
  const oldOrder = await replies.make(replySeller, "manual", "출고중지됨");
  await linked.migrate(through);
  assert.deepEqual((await replyDb.query(`SELECT stop_delivery_event_id FROM state_events
    WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-14'`, [oldOrder.run])).rows, [{ stop_delivery_event_id: null }]);
  const order = await replies.make(replySeller, "manual", "발주전송됨");
  const mark = await replies.save(replySeller, async c => {
    const key = await replies.claim(c, replySeller, order, day(8));
    await replies.move(c, replySeller, order.run, "ORD-12", day(8));
    await replies.move(c, replySeller, key, "CAN-23", day(8));
    const at = await now(c), eventId = id();
    await insert(c, "delivery_attempts", { seller_id: replySeller.seller, claim_id: key, channel: "manual",
      confirmation_kind: "seller_mark", confirmed_by: replySeller.user, confirmed_at: at, mark_event_id: eventId });
    await move(c, replySeller.seller, "CAN-24", key, { at, owner: replySeller.user, eventId });
    return eventId;
  });
  await replies.save(replySeller, c => replies.move(c, replySeller, order.run, "ORD-14", day(9), {},
    { stop_delivery_event_id: mark }));
  const savedEvents = () => replyDb.query("SELECT * FROM state_events WHERE fulfillment_id=$1 ORDER BY aggregate_version", [order.run]);
  const saved = (await savedEvents()).rows;
  const replyDown = await outcome(rollback(linked));
  assert.match(replyDown.error?.message ?? "", /취소 회차에 연결한 출고 중지 회신이 있어 되돌릴 수 없음.*55000/);
  assert.equal(await dump(linked.target), fresh);
  assert.deepEqual((await savedEvents()).rows, saved);
  assert.equal((await replyDb.query("SELECT 1 FROM schema_migrations WHERE version=$1", [migration.slice(0, 14)])).rowCount, 1);
  process.stdout.write("통과 XRU04 과거 회신은 귀속 없이 보존, 새 회신 연결만 저장해도 down 55000과 자료·권한·이력 보존\n");
} finally {
  await upgraded.close();
  await empty.close();
  await linked.close();
  const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL });
  await control.connect();
  try {
    for (const database of [upgraded, empty, linked]) await control.query(`DROP DATABASE ${database.target.pathname.slice(1)}`);
  } finally {
    await control.end();
    await rm(work, { recursive: true });
  }
}
