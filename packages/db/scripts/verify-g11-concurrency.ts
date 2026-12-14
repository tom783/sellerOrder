import assert from "node:assert/strict";
import type pg from "pg";
import { activate, closeAccount, context, flush, id, insert, login, subject, submit, type Context, type Policy, type Subject } from "./g11-fixture.ts";
import { blocked, environment, guard, outcome } from "./g11-test-env.ts";

const e = await environment("authrace");
try {
  await e.migrate();
  const root = await e.client(), left = await e.client("sellerorder_auth"), right = await e.client("sellerorder_auth");
  const lp = (await left.query("SELECT pg_backend_pid() pid")).rows[0].pid, rp = (await right.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  const ap = (await root.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  async function begin(c: pg.Client, u: Subject, p: Policy) {
    await c.query("BEGIN; SET LOCAL statement_timeout='10s'; SET LOCAL lock_timeout='8s'"); await context(c, u, p);
  }
  async function seed(label: string, kind: Context["kind"] = "reconsent", ttl?: number) {
    await root.query("BEGIN"); const p = await activate(root, `합성-race-${label}`), u = await subject(root, p);
    const s = await login(root, u, p, kind, ttl); await flush(root); await root.query("COMMIT"); return { p, u, s };
  }
  async function finish(c: pg.Client) { await flush(c); await c.query("COMMIT"); }

  // A06-1: 제출이 공유 fence를 먼저 잡으면 활성화가 실제로 대기한다.
  {
    const { p, u, s } = await seed("submit-first"); await begin(left, u, p);
    const r = await submit(left, s, p); await flush(left);
    await root.query("BEGIN"); const activation = outcome(activate(root, "합성-race-submit-next"));
    await blocked(e.control, ap, lp); await left.query("COMMIT");
    const result = await activation; assert.ifError(result.error); const next = result.value!; await root.query("COMMIT");
    assert.equal((await root.query("SELECT count(*)::int n FROM seller_sessions WHERE id=$1 AND session_kind='owner'", [r.result])).rows[0].n, 1);
    await begin(left, u, next);
    const check = await outcome(left.query("SELECT * FROM so_confirm_consent_receipt($1,'reconsent',$2,$3)", [r.result, r.key, r.requestDigest]));
    guard(check.error, "42501", "so_confirm_consent_receipt", "현재 owner 재동의 필요"); await left.query("ROLLBACK");
    process.stdout.write("통과 A06 실제 두 세션 제출→활성화: head 배타 대기 관찰·옛 성공 보존·새 판 owner 재확인 거부\n");
  }
  // A06-2: 활성화가 먼저 head 배타를 잡으면 제출이 대기 뒤 낡은 digest를 거부한다.
  {
    const { p, u, s } = await seed("activate-first"); await root.query("BEGIN"); const next = await activate(root, "합성-race-activate-next");
    await begin(left, u, p); const submitted = outcome(submit(left, s, p));
    await blocked(e.control, lp, ap); await root.query("COMMIT");
    const result = await submitted; guard(result.error, "55000", "so_lock_consent_fence", "불일치 또는 부재"); await left.query("ROLLBACK");
    assert.equal((await root.query("SELECT count(*)::int n FROM reconsent_command_receipts WHERE user_id=$1", [u.user])).rows[0].n, 0);
    assert.equal((await root.query("SELECT count(*)::int n FROM user_consent_events WHERE user_id=$1 AND source_reconsent_receipt_id IS NOT NULL", [u.user])).rows[0].n, 0);
    await begin(left, u, next); const retried = await submit(left, s, next); await finish(left); assert(retried.result);
    process.stdout.write("통과 A06 실제 두 세션 활성화→제출: 공유 잠금 대기 뒤 낡은 manifest 거부·사건/접수0·새 판 새 접수 성공\n");
  }
  // A05: 같은 키 동시 제출은 저장 효과 하나만 commit한다.
  {
    const { p, u, s } = await seed("duplicate"); const key = id();
    await begin(left, u, p); const first = await submit(left, s, p, false, false, p, key); await flush(left);
    await begin(right, u, p); const second = outcome(submit(right, s, p, false, false, p, key));
    await blocked(e.control, rp, lp); await left.query("COMMIT");
    assert.equal((await second).error?.code, "23505"); await right.query("ROLLBACK");
    await begin(right, u, p); const proof = (await right.query("SELECT * FROM so_confirm_consent_receipt($1,'reconsent',$2,$3)", [s.session, key, first.requestDigest])).rows[0];
    assert.equal(proof.receipt_id, first.receipt); assert.equal(proof.http_status, 422); await finish(right);
    assert.equal((await root.query("SELECT count(*)::int n FROM user_consent_events WHERE source_reconsent_receipt_id=$1", [first.receipt])).rows[0].n, 2);
    process.stdout.write("통과 A05 실제 두 auth 세션 동시 같은 key: 대기 후 UNIQUE 거부·동일 receipt 재확인·사건2/owner0\n");
  }
  // A03: user 잠금 대기 중 TTL이 끝나면 새 DB 시각으로 거부한다.
  {
    const { p, u, s } = await seed("ttl", "owner", 1800);
    await begin(left, u, p); await left.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [u.user]);
    assert.equal((await root.query("SELECT expires_at>clock_timestamp() valid FROM seller_sessions WHERE id=$1", [s.session])).rows[0].valid, true);
    await begin(right, u, p); const access = outcome(right.query("SELECT so_assert_auth_access($1,'owner')", [s.session]));
    await blocked(e.control, rp, lp);
    await root.query("SELECT pg_sleep(greatest(0,extract(epoch FROM (expires_at-clock_timestamp())))::double precision+0.02) FROM seller_sessions WHERE id=$1", [s.session]);
    await left.query("COMMIT"); guard((await access).error, "42501", "so_assert_auth_access", "TTL 무효"); await right.query("ROLLBACK");
    process.stdout.write("통과 A03 실제 잠금 대기 전 유효→대기 중 만료→해제 뒤 권한0(fresh DB 시각)\n");
  }
  // A03: 마지막 fence 잠금까지 기다린 뒤에도 현재 시각을 다시 검사한다.
  for (const purpose of ["access", "issue", "proof", "receipt"] as const) {
    const { p, u, s } = await seed(`fence-ttl-${purpose}`, purpose === "proof" || purpose === "receipt" ? "reconsent" : "owner", 1800);
    let receipt: Awaited<ReturnType<typeof submit>> | undefined;
    if (purpose === "proof") { await root.query("BEGIN"); receipt = await submit(root, s, p, false, false); await flush(root); await root.query("COMMIT"); }
    await root.query("BEGIN"); await activate(root, p.revision);
    await begin(left, u, p);
    const pending = outcome<unknown>(purpose === "access" ? left.query("SELECT so_assert_auth_access($1,'owner')", [s.session])
      : purpose === "issue" ? login(left, u, p, "owner", 1800)
      : purpose === "proof" ? left.query("SELECT * FROM so_confirm_consent_receipt($1,'reconsent',$2,$3)", [s.session, receipt!.key, receipt!.requestDigest])
      : submit(left, s, p, false, false));
    await blocked(e.control, lp, ap);
    // 발급 시도도 대기 시작 전에 만들어졌으므로 두 상한을 모두 넘긴다.
    await e.control.query("SELECT pg_sleep(2)"); await root.query("COMMIT");
    const result = await pending;
    if (purpose === "access") guard(result.error, "42501", "so_assert_auth_access", "잠금 후 TTL 무효");
    else if (purpose === "issue") guard(result.error, "23514", "so_auth_session_snapshot", "잠금 후 TTL 만료");
    else if (purpose === "proof") guard(result.error, "42501", "so_confirm_consent_receipt", "잠금 후 proof TTL 무효");
    else guard(result.error, "23514", "so_auth_receipt_snapshot", "잠금 후 원 제한 문맥 TTL 만료");
    await left.query("ROLLBACK");
    process.stdout.write(`통과 A03 실제 fence 잠금 대기 후 ${purpose} TTL 만료 거부\n`);
  }
  // A02: 같은 OIDC 거래의 row CAS와 대기 후 만료를 실제 두 세션으로 구분한다.
  for (const expiresDuringWait of [false, true]) {
    const { p, u } = await seed(`oidc-${expiresDuringWait}`);
    await root.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
    const state = id(), cookie = id();
    // 같은 DB 시각에서 두 경계를 계산한다. JS 시계 두 번 읽기의 +1ms가 TTL 상한을 넘기지 않는다.
    const tx = (await root.query(`WITH tick AS MATERIALIZED (SELECT clock_timestamp() at)
      INSERT INTO oidc_login_transactions(provider_app_ref,state_hash,nonce_hash,login_cookie_hash,issued_at,expires_at,state)
      SELECT '합성',$1,$2,$3,at,at+$4::interval,'pending' FROM tick RETURNING id`,
    [state, id(), cookie, expiresDuringWait ? "1800 milliseconds" : "10 minutes"])).rows[0].id as string;
    await root.query("COMMIT");
    for (const c of [left, right]) {
      await begin(c, u, p); await c.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)", [state, cookie]);
    }
    const cas = "UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp() WHERE id=$1 AND state='pending' AND expires_at>clock_timestamp() RETURNING id";
    if (expiresDuringWait) await left.query("SELECT id FROM oidc_login_transactions WHERE id=$1 FOR UPDATE", [tx]);
    else assert.equal((await left.query(cas, [tx])).rowCount, 1);
    const contender = outcome(right.query(cas, [tx])); await blocked(e.control, rp, lp);
    if (expiresDuringWait) await root.query("SELECT pg_sleep(greatest(0,extract(epoch FROM (expires_at-clock_timestamp())))::double precision+0.02) FROM oidc_login_transactions WHERE id=$1", [tx]);
    await left.query("COMMIT"); const result = await contender;
    if (expiresDuringWait) { guard(result.error, "23514", "so_oidc_consume_guard", "재소비/만료 위반"); await right.query("ROLLBACK"); }
    else { assert.ifError(result.error); assert.equal(result.value!.rowCount, 0); await right.query("COMMIT"); }
    process.stdout.write(`통과 A02 실제 두 세션 OIDC ${expiresDuringWait ? "행 잠금 대기 후 만료 guard" : "소비 CAS1·재소비0"}\n`);
  }
  // A08: 발급/종료 두 직렬 순서. 종료 후 결과는 어떤 새 owner도 남기지 않는다.
  for (const closureFirst of [false, true]) {
    const { p, u, s } = await seed(`closure-${closureFirst}`, "owner");
    await begin(left, u, p); await begin(right, u, p);
    if (closureFirst) {
      await closeAccount(left, s); await flush(left);
      const contender = outcome(login(right, u, p, "owner")); await blocked(e.control, rp, lp); await left.query("COMMIT");
      guard((await contender).error, "23514", "so_auth_current_connection", "종료/연결 불명"); await right.query("ROLLBACK");
    } else {
      const issued = await login(left, u, p, "owner"); await flush(left);
      const contender = outcome(closeAccount(right, s)); await blocked(e.control, rp, lp); await left.query("COMMIT");
      assert.ifError((await contender).error); await finish(right);
      assert((await root.query("SELECT revoked_at FROM seller_sessions WHERE id=$1", [issued.session])).rows[0].revoked_at);
    }
    assert.equal((await root.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1 AND revoked_at IS NULL", [u.user])).rows[0].n, 0);
    assert.equal((await root.query("SELECT count(*)::int n FROM account_closure_requests WHERE user_id=$1", [u.user])).rows[0].n, 1);
    process.stdout.write(`통과 A08 실제 두 세션 ${closureFirst ? "종료→발급 거부" : "발급→종료가 새 세션까지 회수"}\n`);
  }
  {
    const { p, u, s } = await seed("duplicate-closure", "owner");
    await begin(left, u, p); const first = await closeAccount(left, s); await flush(left);
    const original = (await left.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE id=$1", [first])).rows[0];
    await begin(right, u, p); const contender = outcome(closeAccount(right, s));
    await blocked(e.control, rp, lp); await left.query("COMMIT");
    assert.equal((await contender).error?.code, "23505"); await right.query("ROLLBACK");
    assert.deepEqual((await root.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE user_id=$1", [u.user])).rows, [original]);
    assert.equal((await root.query("SELECT first_effective_closure_request_id FROM users WHERE id=$1", [u.user])).rows[0].first_effective_closure_request_id, first);
    process.stdout.write("통과 A07 실제 두 세션 다른 key 종료 접수 경합: 첫 참조/T/due1·후속 UNIQUE·첫 효력 이동0\n");
  }
  process.stdout.write("G11 실제 non-superuser·두 PG 세션 경합 완료, HTTP/외부 효과 미실행\n");
} finally { await e.close(); }
