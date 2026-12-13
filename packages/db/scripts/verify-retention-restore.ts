import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";

const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
const socket = parsed.searchParams.get("host");
assert(socket && socket.startsWith("/tmp/sellerorder-t27726-"));
const source = new pg.Client({ connectionString: url });
const work = await mkdtemp(join(tmpdir(), "sellerorder-t27726-restore-"));
const execute = promisify(execFile);
let restored: pg.Client | undefined;
async function purge(client: pg.Client, seller: string, target: string) {
  await client.query("BEGIN; SET LOCAL ROLE sellerorder_cleanup");
  await client.query("SELECT set_config('app.seller_id',$1,true)", [seller]);
  await client.query("SELECT so_purge_pii('intake',$1)", [target]);
  await client.query("COMMIT");
}
try {
  await source.connect();
  const engine = (await source.query("SELECT current_database() name,current_setting('server_version') version,current_setting('listen_addresses') listener")).rows[0];
  assert.match(engine.version, /^17\./); assert.equal(engine.listener, "");
  const targets = (await source.query("SELECT i.id,i.seller_id,i.discard_reason,i.pii_purge_due_at,i.record_purge_due_at,i.retention_policy_revision FROM intakes i JOIN sellers s ON s.id=i.seller_id WHERE s.name='upgrade 합성' AND i.intake_method='paste' ORDER BY i.original_asset_id NULLS LAST")).rows;
  // verify-retention-upgrade.ts가 만든 합성 DB만 소비한다.
  assert.equal(targets.length, 2);
  const pii = targets.find((row) => row.pii_purge_due_at.toISOString() === "2019-01-07T01:00:00.000Z")!;
  const record = targets.find((row) => row.id !== pii.id)!;
  assert(pii && record);
  assert.equal((await source.query("SELECT encrypted_original_text IS NOT NULL present FROM intakes WHERE id=$1", [pii.id])).rows[0].present, true);
  const archive = join(work, "synthetic.dump");
  await execute("pg_dump", ["--host", socket, "--dbname", engine.name, "--format", "custom", "--file", archive]);
  await purge(source, pii.seller_id, pii.id);
  const ledger = targets.map((row) => ({ target_kind: "intake", target_id: row.id, seller_id: row.seller_id, pii_due_at: row.pii_purge_due_at, record_due_at: row.record_purge_due_at, policy_revision: row.retention_policy_revision }));
  await writeFile(join(work, "synthetic-control.json"), JSON.stringify(ledger));
  const name = `${engine.name}_restored`;
  assert.match(name, /^sellerorder_verify[a-z_]*$/);
  assert.equal((await source.query("SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname=$1) present", [name])).rows[0].present, false);
  await source.query(`CREATE DATABASE ${name} OWNER sellerorder_owner`);
  await execute("pg_restore", ["--host", socket, "--dbname", name, "--clean", "--if-exists", "--exit-on-error", archive]);
  const target = new URL(url); target.pathname = `/${name}`;
  restored = new pg.Client({ connectionString: target.toString() }); await restored.connect();
  assert.equal((await restored.query("SELECT encrypted_original_text IS NOT NULL present FROM intakes WHERE id=$1", [pii.id])).rows[0].present, true);
  const replay = JSON.parse(await readFile(join(work, "synthetic-control.json"), "utf8")) as { target_id: string; policy_revision: string }[];
  assert.equal(replay.find((row) => row.target_id === pii.id)?.policy_revision, pii.retention_policy_revision);
  await purge(restored, pii.seller_id, pii.id);
  assert.equal((await restored.query("SELECT encrypted_original_text IS NULL gone,pii_purge_due_at due FROM intakes WHERE id=$1", [pii.id])).rows[0].gone, true);
  assert.equal((await restored.query("SELECT count(*)::integer n FROM intake_lines WHERE intake_id=$1 AND encrypted_recipient IS NOT NULL", [pii.id])).rows[0].n, 0);
  assert.equal((await restored.query("SELECT pii_purge_due_at due FROM intakes WHERE id=$1", [pii.id])).rows[0].due.toISOString(), pii.pii_purge_due_at.toISOString());
  await restored.query("BEGIN; SET LOCAL ROLE sellerorder_cleanup");
  await restored.query("SELECT set_config('app.seller_id',$1,true)", [record.seller_id]);
  await assert.rejects(restored.query("SELECT so_purge_record('intake',$1)", [record.id]), (error: unknown) => (error as { code: string }).code === "55000");
  await restored.query("ROLLBACK");
  // 공개 기능은 닫힌 채, owner 전용 primitive의 복원 후 실제 자식 제거만 시험한다.
  await restored.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
  await restored.query("SELECT set_config('app.seller_id',$1,true)", [record.seller_id]);
  assert((await restored.query("SELECT so_purge_record_primitive('intake',$1) n", [record.id])).rows[0].n > 0);
  await restored.query("COMMIT");
  assert.equal((await restored.query("SELECT count(*)::integer n FROM state_events WHERE intake_id=$1", [record.id])).rows[0].n, 0);
  assert.equal((await restored.query("SELECT count(*)::integer n FROM intakes WHERE id=$1", [record.id])).rows[0].n, 0);
  assert.equal((await restored.query("SELECT count(*)::integer n FROM retention_steps WHERE target_kind='asset' AND stage='object' AND state<>'completed'")).rows[0].n, 1);
  const metadata = await execute(process.execPath, ["scripts/schema-snapshot.ts"], { env: { ...process.env, DATABASE_URL: target.toString() } });
  process.stdout.write(metadata.stdout);
  process.stdout.write("통과 PG17 pg_dump/pg_restore 실제 격리 복원→합성 비민감 ID 목록 대조→PII 실제 재제거/원 기한 유지·공개 기록 파기 55000·owner primitive의 복원된 만료 기록/이력 제거\n");
  process.stdout.write("미실행: 최신 외부 원장·PITR/백업 잔존 설정·객체 모든 버전/실제 삭제/실행기 통합. 객체 단계는 미완료 그대로이며 실제 서비스 개방 근거가 아닙니다.\n");
} finally { await restored?.end(); await source.end(); await rm(work, { recursive: true }); }
