import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { costContext, costSubject, revision, writeCost } from "./cost-test-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";

const input = JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-36-review-inputs.json", import.meta.url), "utf8")) as { originalMigrations: { file: string; sha256: string }[] };
const work = await mkdtemp(join(tmpdir(), "sellerorder-cost-seven-"));
const nine = await mkdtemp(join(tmpdir(), "sellerorder-cost-nine-"));
try {
  // 과거7→9 보존 시험의 목표 revision을 고정한다. 최신9→10은 전용 시험이 소유한다.
  const target=JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-44-inputs.json",import.meta.url),"utf8")) as {migrationChecksums:{file:string;sha256:string}[]};
  assert.equal(target.migrationChecksums.length,9);
  for(const row of target.migrationChecksums){const bytes=await readFile(`migrations/${row.file}`);assert.equal(createHash("sha256").update(bytes).digest("hex"),row.sha256);await copyFile(`migrations/${row.file}`,join(nine,row.file));}
  assert.equal(input.originalMigrations.length, 7);
  for (const row of input.originalMigrations) {
    const bytes = await readFile(`migrations/${row.file}`); assert.equal(createHash("sha256").update(bytes).digest("hex"), row.sha256);
    await copyFile(`migrations/${row.file}`, join(work, row.file));
  }
  for (const invalid of [false, true]) {
    const e = await environment(invalid ? "costbadupgrade" : "costupgrade");
    try {
      await e.migrate(work); const db = await e.client(); await db.query("BEGIN"); const who = await costSubject(db); await costContext(db, who, "sellerorder_owner");
      const initial = invalid ? null : await insert(db, "option_cost_versions", { seller_id: who.seller, sale_option_id: who.option, approved_by: who.user, amount_krw: 0, recorded_at: "2020-01-01T00:00:00Z", initial_backfill: true });
      await insert(db, "option_cost_versions", { seller_id: who.seller, sale_option_id: who.option, approved_by: who.user, amount_krw: 9000, recorded_at: "2020-01-02T00:00:00Z", effective_from: "2020-01-03T00:00:00Z", initial_backfill: false });
      const source = await insert(db, "sales_sources", { seller_id: who.seller, kind: "manual", label: "합성" });
      const order = await insert(db, "orders", { seller_id: who.seller, sales_source_id: source, external_order_id: id(), origin: "manual", ordered_at: "2019-01-01Z", paid_at: "2019-01-01Z" });
      for (const pin of invalid ? [null] : [initial, null]) await insert(db, "order_items", { seller_id: who.seller, order_id: order, sales_source_id: source, external_order_item_id: id(), sale_option_id: who.option, quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "PAID", external_order_type: "SALE", external_observed_at: "2019-01-01Z", cost_version_id: pin });
      await flush(db); await db.query("COMMIT");
      const facts = "SELECT (SELECT jsonb_agg(to_jsonb(c)-'value_state'-'cost_contract_revision' ORDER BY id) FROM option_cost_versions c) costs,(SELECT jsonb_agg(to_jsonb(i) ORDER BY id) FROM order_items i) items";
      const previous = (await db.query(facts)).rows;
      const constraints = (await db.query("SELECT oid,conname,pg_get_constraintdef(oid) def FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY oid")).rows;
      if (invalid) {
        await assert.rejects(e.migrate(nine), (error: unknown) => { const r = error as { stdout: string; stderr: string }; return /55000/.test(r.stdout + r.stderr) && /공급가 사전점검/.test(r.stdout + r.stderr); });
        assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 7);
        assert.deepEqual((await db.query(facts)).rows, previous);
        assert.equal((await db.query("SELECT count(*)::int n FROM information_schema.columns WHERE table_name='option_cost_versions' AND column_name='value_state'")).rows[0].n, 0);
        process.stdout.write("통과 SC02 사전점검 최초판 부재 55000·7개 이력/원 사실 보존·전체 DDL rollback\n");
      } else {
        await e.migrate(nine); await e.migrate(nine); assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 9);
        assert.deepEqual((await db.query(facts)).rows, previous);
        const after = (await db.query("SELECT oid,conname,pg_get_constraintdef(oid) def FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY oid")).rows;
        for (const row of constraints) assert.deepEqual(after.find(r => r.oid === row.oid), row);
        assert.equal((await db.query("SELECT bool_and(value_state='value' AND cost_contract_revision IS NULL) valid FROM option_cost_versions")).rows[0].valid, true);
        await db.query("BEGIN"); await costContext(db, who, "sellerorder_owner");
        assert.equal((await db.query("SELECT amount_krw FROM so_option_cost_at($1,'2019-01-01Z')", [who.option])).rows[0].amount_krw, "0");
        const cleared = await writeCost(db, who.option, await revision(db, who.option), null);
        assert.equal((await db.query("SELECT amount_krw FROM so_option_cost_at($1,'2020-01-04Z')", [who.option])).rows[0].amount_krw, "9000");
        assert.equal((await db.query("SELECT amount_krw FROM so_option_cost_at($1,$2)", [who.option, cleared.recorded_at])).rows[0].amount_krw, null);
        await db.query("COMMIT");
        await assert.rejects(async () => {
          const { execFile } = await import("node:child_process"), { promisify } = await import("node:util");
          await promisify(execFile)("dbmate", ["--migrations-dir", nine, "--no-dump-schema", "rollback", "--strict"], { env: e.env });
        }, (error: unknown) => { const r = error as { stdout: string; stderr: string }; return /55000/.test(r.stdout + r.stderr) && /공개 선택 원본 계약/.test(r.stdout + r.stderr); });
        assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 9);
        process.stdout.write("통과 SC01/02/05/12 지정7→9 재실행·기존 값/0원/두 시각/ID/FK/pin/최초 소급 보존·clear 이후 과거 경계 보존·down55000\n");
      }
    } finally { await e.close(); }
  }
} finally { await rm(work, { recursive: true }); await rm(nine,{recursive:true}); }
