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
import { fixture } from "./supplier-template-test.ts";

const migration = "20261228080000_exchange_reshipment.sql";
const execute = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "sellerorder-exchange-reshipment-"));
const before = join(work, "before");
const upgraded = await environment("exchangereshipup");
const empty = await environment("exchangereshipempty");
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 16e6 }))
  .stdout.replace(/^\\(un)?restrict .*$/gm, "");

try {
  await mkdir(before);
  for (const file of (await readdir("migrations")).filter(file => file.endsWith(".sql") && file < migration)) {
    await copyFile(join("migrations", file), join(before, file));
  }
  await upgraded.migrate(before);
  await empty.migrate();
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
  const rollback = () => execute("dbmate", ["--migrations-dir", "migrations", "--no-dump-schema", "rollback"], { env: upgraded.env });
  await upgraded.migrate();
  assert.equal(await dump(upgraded.target), fresh);
  assert.deepEqual(await facts(), originalFacts);
  assert.equal((await db.query("SELECT return_observed_state FROM claims WHERE id=$1", [first])).rows[0].return_observed_state, null);
  await rollback();
  assert.equal(await dump(upgraded.target), original);
  assert.deepEqual(await facts(), originalFacts);
  await upgraded.migrate();
  assert.equal(await dump(upgraded.target), fresh);
  assert.deepEqual(await facts(), originalFacts);
  process.stdout.write("통과 XRU01 빈 DB·직전 판 이관 일치, 기존 행·회수 사건·가림 기한 보존, down/up 구조·권한 동일\n");

  const reopened = await b.save(seller, c => insert(c, "claims", {
    ...row, claim_round: 2, observed_at: day(9), return_observed_state: "received",
  }));
  const blocked = await outcome(rollback());
  assert.match(blocked.error?.message ?? "", /반품·교환 관측이나 새 회차가 저장되어 되돌릴 수 없음/);
  assert.equal(await dump(upgraded.target), fresh);
  assert.equal((await db.query("SELECT claim_round FROM claims WHERE id=$1", [reopened])).rows[0].claim_round, 2);
  process.stdout.write("통과 XRU02 새 반품 회차가 들어온 뒤 down을 거부하고 회차와 권한·스키마를 보존\n");
} finally {
  await upgraded.close();
  await empty.close();
  const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL });
  await control.connect();
  try {
    for (const database of [upgraded, empty]) await control.query(`DROP DATABASE ${database.target.pathname.slice(1)}`);
  } finally {
    await control.end();
    await rm(work, { recursive: true });
  }
}
