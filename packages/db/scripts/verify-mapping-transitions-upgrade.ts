import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { environment, outcome } from "./g11-test-env.ts";
import { lineGround } from "./mapping-line-fixture.ts";

// T277-174 연결 변경과 해제의 판을 올리고 내린다(DB.md §34). 이미 있는 자료는 고치지 않고, 새 전이의 사건이 있으면 내리지 않는다. 격리 PG17 전용.
const migration = "20261228090000_mapping_transitions.sql", execute = promisify(execFile), before = await mkdtemp(join(tmpdir(), "sellerorder-mapping-"));
for (const f of (await readdir("migrations")).filter(f => f.endsWith(".sql") && f < migration)) await copyFile(join("migrations", f), join(before, f));
const through = await mkdtemp(join(tmpdir(), "sellerorder-mapping-through-")); for (const f of (await readdir("migrations")).filter(f => f.endsWith(".sql") && f <= migration)) await copyFile(join("migrations", f), join(through, f));
const empty = await environment("mappingempty"), plain = await environment("mappingplain"), t = await lineGround("mappingup", before), { db, a } = t;
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 16e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const back = (e: { env: NodeJS.ProcessEnv } = t.e) => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env: e.env });
try {
  await empty.migrate(through); await plain.migrate(before); const first = await dump(plain.target), last = await dump(empty.target); assert.notEqual(first, last);
  await plain.migrate(through); assert.equal(await dump(plain.target), last); await back(plain); assert.equal(await dump(plain.target), first); await plain.migrate(through); assert.equal(await dump(plain.target), last);
  // 앞 판이 받던 자료: 연결도 공급처도 없이 발주대기가 된 주문, 반품이 온 뒤 발주대기가 된 주문, 연결을 두고 해제한 줄
  await t.begin(); const x = await t.goods(), y = await t.goods(), l = await t.line(db, x), loose = await t.sale(db, l, { waiting: true }), returned = await t.sale(db, l, { waiting: true }), follow = await t.sale(db, l), off = await t.line(db, x), left = await t.sale(db, off);
  await t.move(db, loose.run, "ORD-03"); await t.claim(db, returned.item, "return"); await t.move(db, returned.run, "ORD-03", `,supplier_id='${x.s}'`); await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [off.rule]); await t.move(db, off.rows[0]!, "MAP-07"); await db.query("COMMIT");
  // 문서에 적은 적용 전 조회를 그대로 돌린다. 옛 연결을 두고 해제한 줄의 주문은 연결이 적혀 있어 나오지 않는다
  const preflight = /<!-- sql:mapping-transitions-preflight -->\n```sql\n([\s\S]*?)```/.exec(await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"))?.[1]; assert.ok(preflight, "문서의 적용 전 조회");
  assert.deepEqual((await db.query(preflight)).rows.map(r => [r.order_item_id, r.unlinked, r.came_back]), [[loose.item, true, false], [returned.item, true, true]].sort((p, q) => String(p[0]) < String(q[0]) ? -1 : 1));
  const original = await dump(t.e.target), facts = async () => (await db.query("SELECT (SELECT jsonb_agg(to_jsonb(f)||jsonb_build_object('x',f.xmin::text) ORDER BY f.id) FROM fulfillment_runs f) f,(SELECT jsonb_agg(to_jsonb(i)||jsonb_build_object('x',i.xmin::text) ORDER BY i.id) FROM order_items i) i,(SELECT jsonb_agg(to_jsonb(s)||jsonb_build_object('x',s.xmin::text) ORDER BY s.id) FROM sales_listings s) s,(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM state_events e) e,(SELECT jsonb_agg(to_jsonb(c)||jsonb_build_object('x',c.xmin::text) ORDER BY c.id) FROM claims c) c")).rows[0], was = await facts();
  // 시험 자료의 DB에는 대역 함수가 더 있어 구조는 그 DB의 앞뒤끼리 견준다
  await t.e.migrate(through); const fresh = await dump(t.e.target); assert.notEqual(original, fresh); assert.deepEqual(await facts(), was); await back(); assert.equal(await dump(t.e.target), original); assert.deepEqual(await facts(), was); await t.e.migrate(through); assert.equal(await dump(t.e.target), fresh); assert.deepEqual(await facts(), was);
  process.stdout.write("통과 MTU01 빈 DB와 직전 판에서 올린 DB가 같고, 있던 행과 사건은 그대로, 내렸다 다시 올려도 구조와 권한이 같음\n");
  // 앞 판의 자료로 이어서 저장한다. 새 검사는 이번에 저장하는 사건만 본다
  for (const r of (await db.query("SELECT * FROM so_transition_rules()")).rows) t.rules.set(r.transition_id, r);
  await t.begin(); await t.allow("반품이 온 채 발주대기인 옛 주문을 보류", () => t.move(db, returned.run, "ORD-05")); await t.allow("연결 없이 발주대기인 옛 주문을 보류", () => t.move(db, loose.run, "ORD-05")); await t.allow("전에 해제한 줄을 다시 연결", async () => { await t.connect(db, off, y); }); assert.equal((await t.facts(left)).state, "발주대기");
  const r = await t.relink(db, l, y); await db.query("COMMIT"); assert.deepEqual([r.moved, (await t.facts(follow)).s, (await t.facts(follow)).o], [1, y.s, y.option]);
  process.stdout.write("통과 MTU02 앞 판에서 저장한 주문과 줄을 이어서 저장\n");
  const refused = async (name: string) => { const e = (await outcome(back())).error; assert.match(e?.message ?? "", /되돌릴 수 없음/, name); assert.equal(await dump(t.e.target), fresh, name); }; await refused("TRN-MAP-08(실제 저장)");
  const raw = async (sql: string, args: unknown[] = []) => { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); const v = await db.query(sql, args); await db.query("COMMIT"); return v.rows; }, claim = (await db.query("SELECT id FROM claims LIMIT 1")).rows[0].id as string;
  await raw("DELETE FROM state_events WHERE transition_id='TRN-MAP-08'");
  for (const [name, key] of [["TRN-MAP-08", l.rows[0]], ["TRN-MAP-09", l.rows[0]], ["TRN-ORD-48", follow.run], ["TRN-RET-27", claim]] as const) {
    const k = t.rules.get(name)!, made = await raw(`INSERT INTO state_events(seller_id,domain,${k.event_column},transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,$2,$3,$4,$5,$6,900,'system',clock_timestamp(),'T277-174',gen_random_uuid()) RETURNING id`, [a.seller, k.domain, key, name, k.from_state, k.to_state]); await refused(name); await raw("DELETE FROM state_events WHERE id=$1", [made[0].id]); }
  await back(); assert.equal(await dump(t.e.target), original); process.stdout.write("통과 MTU03 새 전이 넷의 사건이 하나라도 있으면 내리지 않고, 없으면 내려감\n");
} finally { await t.e.close(); await empty.close(); await plain.close(); for (const d of [before, through]) await rm(d, { recursive: true, force: true }); }
