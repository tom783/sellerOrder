import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { costContext } from "./cost-test-fixture.ts";
import { insert } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";
import { publicSubject, startSubmission, publicLine } from "./public-order-fixture.ts";

const input = JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-35-inputs.json", import.meta.url), "utf8")) as { originalMigrations: { file: string; sha256: string }[] };
const work = await mkdtemp(join(tmpdir(), "sellerorder-public-eight-"));
const nine = await mkdtemp(join(tmpdir(), "sellerorder-public-nine-"));
try {
  // 8→9의 기존 함수/제약 보존 기준은 유지한다. 최신 추가는9→10 시험으로 검증한다.
  const target=JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-44-inputs.json",import.meta.url),"utf8")) as {migrationChecksums:{file:string;sha256:string}[]};
  assert.equal(target.migrationChecksums.length,9);
  for(const row of target.migrationChecksums){const bytes=await readFile(`migrations/${row.file}`);assert.equal(createHash("sha256").update(bytes).digest("hex"),row.sha256);await copyFile(`migrations/${row.file}`,join(nine,row.file));}
  assert.equal(input.originalMigrations.length, 8);
  for (const row of input.originalMigrations) {
    const bytes = await readFile(`migrations/${row.file}`); assert.equal(createHash("sha256").update(bytes).digest("hex"), row.sha256);
    await copyFile(`migrations/${row.file}`, join(work, row.file));
  }
  for (const invalid of [false, true]) {
    const e = await environment(invalid ? "publicbadupgrade" : "publicupgrade");
    try {
      await e.migrate(work); const db = await e.client();
      await db.query("BEGIN"); const who = await publicSubject(db, false);
      const legacy = await insert(db, "order_form_lines", { seller_id: who.seller, form_id: who.form, listing_id: who.choices[0]!.listing, sale_option_id: who.option, position: 0 });
      who.choices[0]!.selection = legacy;
      if (invalid) await startSubmission(db, who);
      await db.query("COMMIT");
      const facts = "SELECT to_jsonb(f)-'selected_mapping_rule_id'-'selected_mapping_revision'-'selected_quantity_multiplier'-'selected_product_id' original FROM order_form_lines f ORDER BY id";
      const functions = "SELECT oid,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid";
      const before = { facts: (await db.query(facts)).rows, functions: (await db.query(functions)).rows };
      if (invalid) {
        await assert.rejects(e.migrate(nine), (error: unknown) => { const r = error as { stdout: string; stderr: string }; return /55000/.test(r.stdout + r.stderr) && /기존 form 접수/.test(r.stdout + r.stderr); });
        assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 8);
        assert.equal((await db.query("SELECT count(*)::int n FROM information_schema.columns WHERE table_name='order_form_lines' AND column_name='selected_product_id'")).rows[0].n, 0);
        assert.deepEqual((await db.query(functions)).rows, before.functions);
        assert.equal((await db.query("SELECT count(*)::int n FROM intakes WHERE intake_method='form'")).rows[0].n, 1);
        process.stdout.write("통과 PO17-PREFLIGHT 기존 form 접수/receipt55000·원 사실/history8·DDL 전체 rollback·추정 보정0\n");
      } else {
        await db.query("BEGIN"); await db.query("SELECT id FROM order_form_lines WHERE id=$1 FOR UPDATE", [legacy]);
        const migrating = outcome(e.migrate(nine)); let waited = false;
        for (let n = 0; n < 200; n++) {
          waited = (await db.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE relation='order_form_lines'::regclass AND mode='AccessExclusiveLock' AND NOT granted) waiting")).rows[0].waiting;
          if (waited) break;
          await db.query("SELECT pg_sleep(0.01)");
        }
        await db.query("COMMIT"); const migrated = await migrating; assert.ifError(migrated.error);
        assert(waited, "9번째 ALTER의 실제 table lock 대기 필요");
        await e.migrate(nine); assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 9);
        assert.deepEqual((await db.query(facts)).rows, before.facts);
        const after = (await db.query(functions)).rows;
        for (const old of before.functions) assert.deepEqual(after.find(r => r.oid === old.oid), old);
        assert.deepEqual((await db.query("SELECT selected_mapping_rule_id,selected_mapping_revision,selected_quantity_multiplier,selected_product_id FROM order_form_lines WHERE id=$1", [legacy])).rows[0], { selected_mapping_rule_id: null, selected_mapping_revision: null, selected_quantity_multiplier: null, selected_product_id: null });
        await db.query("BEGIN"); await costContext(db, who, "sellerorder_owner");
        const result = await outcome((async () => { const s = await startSubmission(db, who); await publicLine(db, who, s, 0); })()); await db.query("ROLLBACK");
        guard(result.error, "23514", "so_public_line_guard", "주문서 선택 변경");
        process.stdout.write("통과 PO17-UPGRADE 지정8→9 실제 ALTER/writer 잠금 대기·재실행/history9·기존 선택/함수 본문/OID/ACL/search_path 보존·옛 snapshot NULL/제출 거부(HTTP409 BE 인수)\n");
      }
      assert.deepEqual((await db.query(facts)).rows, before.facts);
    } finally { await e.close(); }
  }
} finally { await rm(work, { recursive: true }); await rm(nine,{recursive:true}); }
