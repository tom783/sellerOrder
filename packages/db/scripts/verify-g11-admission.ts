import assert from "node:assert/strict";
import type pg from "pg";
import { activate, closeAccount, context, flush, id, insert, login, subject, type Subject } from "./g11-fixture.ts";
import { blocked, environment, guard, outcome } from "./g11-test-env.ts";

const e = await environment("authadmission");
try {
  await e.migrate(); const root = await e.client(), left = await e.client("sellerorder_auth"), right = await e.client("sellerorder_auth");
  const lp = (await left.query("SELECT pg_backend_pid() pid")).rows[0].pid, rp = (await right.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  async function seed(label: string) {
    await root.query("BEGIN"); const p = await activate(root, `합성-admission-${label}`), u = await subject(root, p), s = await login(root, u, p, "owner"); await flush(root);
    await context(root, u, p, "sellerorder_owner");
    const source = await insert(root, "sales_sources", { seller_id: u.seller, kind: "toss", label: "합성" });
    const connection = await insert(root, "channel_connections", { seller_id: u.seller, sales_source_id: source, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
    const device = await insert(root, "runner_devices", { seller_id: u.seller, public_key: id(), key_generation: 1, device_name: "합성", os: "mac", app_version: "1", min_version_seen: "1", state: "연결됨" });
    await flush(root); await root.query("COMMIT"); return { u, p, s, source, connection, device };
  }
  async function seller(c: pg.Client, u: Subject) {
    await c.query("BEGIN; SET LOCAL statement_timeout='8s'; SET LOCAL ROLE sellerorder_app");
    await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id','',true)", [u.seller]);
    assert.equal((await c.query("SELECT so_user_id() u")).rows[0].u, null);
  }
  async function enqueue(c: pg.Client, u: Subject, connection: string) {
    const now = new Date();
    const job = await insert(c, "jobs", { seller_id: u.seller, connection_id: connection, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", scheduled_at: now, available_at: now, idempotency_key: id(), policy_revision: "합성-R64", state: "예약됨", input_revision: 0 });
    await insert(c, "job_input_snapshots", { seller_id: u.seller, job_id: job, input_revision: 0, kind: "order.collect", policy_revision: "합성-R64", initial_scheduled_at: now, read_deadline_at: new Date(now.getTime() + 1800000), enqueue_cause: "scheduled", query_start: new Date(now.getTime() - 3600000), query_end: now, status_policy_revision: "합성-R64" });
    return job;
  }
  {
    const { u, s, connection } = await seed("closure-first");
    await left.query("BEGIN"); await closeAccount(left, s); await flush(left);
    await seller(right, u); const admission = outcome(enqueue(right, u, connection));
    await blocked(e.control, rp, lp); await left.query("COMMIT");
    guard((await admission).error, "23514", "so_account_admission_guard", "종료/연결 불명 신규 인수 차단"); await right.query("ROLLBACK");
    assert.equal((await root.query("SELECT count(*)::int n FROM jobs WHERE seller_id=$1", [u.seller])).rows[0].n, 0);
    process.stdout.write("통과 R64/A08 실제 두 세션 종료 FOR UPDATE→seller FOR SHARE 대기→23514 named guard·job0\n");
  }
  {
    const { u, p, s, source, connection, device } = await seed("admission-first");
    await root.query("BEGIN"); await context(root, u, p, "sellerorder_owner");
    await root.query("INSERT INTO platform_control(singleton_key,recovery_epoch,recovery_state,applied_ledger_revision) VALUES('platform',1,'ready','합성') ON CONFLICT(singleton_key) DO NOTHING");
    const now = new Date(), expires = new Date(now.getTime() + 600000);
    const intake = await insert(root, "intakes", { seller_id: u.seller, sales_source_id: source, intake_method: "paste", state: "접수됨", received_at: now });
    const task = await insert(root, "ai_tasks", { seller_id: u.seller, intake_id: intake, kind: "intake", kind_version: "1", state: "대기", input_revision: 1, candidate_snapshot: [], output_schema_version: "1", created_at: now, expires_at: new Date(now.getTime() + 7 * 86400000) });
    const attempt = id();
    const ai = await insert(root, "ai_claims", { seller_id: u.seller, task_id: task, runner_device_id: device, attempt_id: attempt, generation: 1, device_key_generation: 1, recovery_epoch: 1, local_run_id: id(), trigger: "seller_button", input_revision: 1, claimed_at: now, expires_at: expires, lease_token_hash: "합성" });
    await root.query("UPDATE ai_tasks SET current_claim_id=$1,claimed_runner_id=$2,claim_attempt_id=$3,claim_generation=1,claim_expires_at=$4,claim_device_key_generation=1,claim_recovery_epoch=1 WHERE id=$5", [ai, device, attempt, expires, task]); await flush(root); await root.query("COMMIT");
    await seller(left, u); const job = await enqueue(left, u, connection);
    const lease = await insert(left, "account_leases", { seller_id: u.seller, connection_id: connection, job_id: job, generation: 1, recovery_epoch: 1, lease_token_hash: null, expires_at: new Date(Date.now() + 600000), external_write_uncertain: false }); await flush(left);
    await right.query("BEGIN; SET LOCAL statement_timeout='8s'"); const closing = outcome(closeAccount(right, s));
    await blocked(e.control, rp, lp); await left.query("COMMIT"); assert.ifError((await closing).error); await flush(right); await right.query("COMMIT");
    assert.equal((await root.query("SELECT l.expires_at<=c.accepted_at revoked FROM account_leases l JOIN account_closure_requests c ON c.seller_id=l.seller_id WHERE l.id=$1", [lease])).rows[0].revoked, true);
    assert((await root.query("SELECT revoke_requested_at FROM runner_devices WHERE id=$1", [device])).rows[0].revoke_requested_at);
    assert.equal((await root.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1 AND revoked_at IS NULL", [u.user])).rows[0].n, 0);
    await seller(left, u);
    const renewal = await outcome(left.query("UPDATE account_leases SET expires_at=clock_timestamp()+interval '10 minutes' WHERE id=$1", [lease]));
    guard(renewal.error, "23514", "so_account_admission_guard", "종료/연결 불명 신규 인수 차단"); await left.query("ROLLBACK");
    assert((await root.query("SELECT ended_at FROM ai_claims WHERE id=$1", [ai])).rows[0].ended_at);
    await seller(left, u); const revive = await outcome(left.query("UPDATE ai_claims SET ended_at=NULL,end_reason=NULL WHERE id=$1", [ai]));
    guard(revive.error, "23514", "so_account_admission_guard", "종료/연결 불명 신규 인수 차단"); await left.query("ROLLBACK");
    process.stdout.write("통과 R64/A08 실제 seller admission FOR SHARE→종료 대기→기존 lease 상한 회수·기기 회수 의도·세션 회수\n");
  }
  {
    const { u, connection } = await seed("parallel"); await seller(left, u); const first = await enqueue(left, u, connection); await flush(left);
    await seller(right, u); const second = await enqueue(right, u, connection); await flush(right);
    assert.notEqual(first, second); await right.query("COMMIT"); await left.query("COMMIT");
    assert.equal((await root.query("SELECT count(*)::int n FROM jobs WHERE seller_id=$1", [u.seller])).rows[0].n, 2);
    process.stdout.write("통과 R64 실제 두 seller worker user 문맥NULL·FOR SHARE 호환·첫 transaction 열린 중 둘째 정상 commit\n");
  }
  {
    const own = await seed("scope"), other = await seed("foreign"); await seller(left, own.u);
    const cross = await outcome(enqueue(left, other.u, other.connection)); guard(cross.error, "42501", "so_account_admission_guard", "seller 문맥 누락/불일치"); await left.query("ROLLBACK");
    await root.query("BEGIN"); await context(root, own.u, own.p);
    await insert(root, "kakao_unlink_inbox", { user_id: own.u.user, provider_app_ref: "G11-합성", observed_connection_id: own.u.connection, observed_generation: 1, referrer_type: "UNLINK_FROM_APPS", first_received_at: new Date(), last_received_at: new Date() }); await root.query("COMMIT");
    await seller(left, own.u); const ambiguous = await outcome(enqueue(left, own.u, own.connection));
    guard(ambiguous.error, "23514", "so_account_admission_guard", "종료/연결 불명 신규 인수 차단"); await left.query("ROLLBACK");
    assert.equal((await root.query("SELECT count(*)::int n FROM account_closure_requests WHERE user_id=$1", [own.u.user])).rows[0].n, 0);
    process.stdout.write("통과 R64 다른 seller 거부·ambiguous seller23514/closure 시계0·owner user 위장0\n");
  }
} finally { await e.close(); }
