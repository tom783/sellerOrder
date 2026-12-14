import assert from "node:assert/strict";
import { environment } from "./g11-test-env.ts";
import { verifyCostLockTime, verifyCostLockOrder, verifyCostInsertGuard } from "./supply-cost-followup-fixture.ts";

const cases = [
  { name: "SC07-LOCK-TIME", signature: "so_write_option_cost(uuid,bigint,bigint)", run: verifyCostLockTime,
    mutate: (s: string) => s.replace("stamp:=clock_timestamp();", "-- 잠금 전 시각 변이").replace("BEGIN\n -- R67", "BEGIN\n stamp:=clock_timestamp();\n -- R67") },
  { name: "SC13-ROOT-BEFORE-OPTION", signature: "so_write_option_cost(uuid,bigint,bigint)", run: verifyCostLockOrder,
    mutate: (s: string) => s.replace("PERFORM public.so_lock_mutation_roots(tables_before,ids_before);", "PERFORM 1 FROM public.sale_options WHERE seller_id=sid AND id=p_option FOR UPDATE;\n PERFORM public.so_lock_mutation_roots(tables_before,ids_before);") },
  { name: "SC14-INSERT-GUARD-AMOUNT", signature: "so_option_cost_insert_guard()", run: verifyCostInsertGuard,
    mutate: (s: string) => s.replace("NEW.amount_krw,NEW.recorded_at", "c.amount_krw,NEW.recorded_at") },
  { name: "SC14-INSERT-GUARD-TIME", signature: "so_option_cost_insert_guard()", run: verifyCostInsertGuard,
    mutate: (s: string) => s.replace("NEW.recorded_at,NEW.effective_from", "c.event_at,NEW.effective_from") },
];
for (const [i, test] of cases.entries()) {
  const e = await environment(`costfollow${String.fromCharCode(97 + i)}`);
  try {
    await e.migrate(); const db = await e.client();
    const catalog = async () => (await db.query("SELECT pg_get_functiondef(oid) definition,to_jsonb(p)-'prosrc' metadata FROM pg_proc p WHERE oid=$1::regprocedure", [test.signature])).rows[0];
    const original = await catalog();
    await test.run(e);
    if (process.argv.includes("--mutations")) {
      const mutation = test.mutate(original.definition); assert.notEqual(mutation, original.definition);
      await db.query("SET ROLE sellerorder_owner"); await db.query(mutation); await db.query("RESET ROLE");
      let detected = false;
      try { await test.run(e); } catch (error) { detected = true; process.stdout.write(`변이 검출 ${test.name}: ${(error as Error).message}\n`); }
      finally {
        await db.query("SET ROLE sellerorder_owner"); await db.query(original.definition); await db.query("RESET ROLE");
        assert.deepEqual(await catalog(), original, "변이 뒤 원 함수/OID/ACL/search_path 복원");
      }
      assert(detected, `${test.name} 변이를 놓침`);
      await test.run(e);
    }
  } finally { await e.close(); }
}
