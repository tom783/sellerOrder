import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flush, id, insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";

const old = [
  ["20261213133000_initial.sql", "1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939"],
  ["20261213140000_snapshot_context_and_function_defaults.sql", "4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da"],
  ["20261213143000_order_retention.sql", "c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a"],
  ["20261214021000_g09_core.sql", "5a5fc3d443f7a0babaef1aa579d02fbd6c6b807440980d5e8aa8b88734f64187"],
  ["20261214043600_unmatched_cancel.sql", "dbab15553033d14f1c861422b3276a1302e6de824596e32e527e9b0098110bc7"],
  ["20261214060000_unmatched_cancel_evidence.sql", "3e0979d7957d847245f09a70a6a2ff96bb2afc95ff5c1f98c8c13e2d92ac4f28"],
] as const;
const work = await mkdtemp(join(tmpdir(), "sellerorder-g11-six-"));
const seven = await mkdtemp(join(tmpdir(), "sellerorder-g11-seven-"));
try {
  for (const [file, expected] of old) {
    const bytes = await readFile(`migrations/${file}`); assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, file);
    await copyFile(`migrations/${file}`, join(work, file));
    await copyFile(`migrations/${file}`, join(seven, file));
  }
  // Preserve the original G11 6→7 test boundary independently of later migrations.
  await copyFile("migrations/20261214063000_auth_lifecycle.sql", join(seven, "20261214063000_auth_lifecycle.sql"));
  for (const mode of ["clean", "closure", "marker"] as const) {
    const unknownT = mode !== "clean";
    const e = await environment(unknownT ? "authupbad" : "authupgood");
    try {
      await e.migrate(work); const db = await e.client();
      assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 6);
      await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
      const user = await insert(db, "users", { auth_subject: id(), display_name: "G11 upgrade 합성" });
      for (const [i, kind] of ["terms", "privacy_processing", "feature_news"].entries()) await insert(db, "user_consent_events", { user_id: user, sequence: i + 1, consent_kind: kind, policy_version: "과거판", action: i === 2 ? "decline" : "agree", occurred_at: new Date() });
      const seller = await insert(db, "sellers", { owner_user_id: user, name: "과거 판매자", registered_at: new Date() });
      const connection = await insert(db, "kakao_connections", { user_id: user, provider_app_ref: "과거앱", generation: 1, state: "linked", linked_at: new Date() });
      await db.query("UPDATE users SET current_kakao_connection_id=$1,signup_completed_at=clock_timestamp() WHERE id=$2", [connection, user]);
      const now = new Date(), tx = await insert(db, "oidc_login_transactions", { provider_app_ref: "과거앱", state_hash: id(), nonce_hash: id(), login_cookie_hash: id(), issued_at: now, expires_at: new Date(now.getTime() + 3600000), state: "pending" });
      await db.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2", [user, tx]);
      const session = await insert(db, "seller_sessions", { user_id: user, seller_id: seller, session_kind: "owner", token_hash: id(), csrf_secret_hash: id(), issued_at: now, expires_at: new Date(now.getTime() + 3600000), login_transaction_id: tx });
      await db.query("UPDATE oidc_login_transactions SET state='completed',result_session_id=$1 WHERE id=$2", [session, tx]);
      await flush(db);
      if (mode === "closure") await insert(db, "account_closure_requests", { user_id: user, kakao_connection_id: connection, connection_generation: 1, seller_id: seller, source: "webhook", state: "accepted", device_revoke_state: "not_required", provider_unlink_state: "pending", ledger_apply_state: "pending", requested_at: now });
      if (mode === "marker") await db.query("UPDATE users SET withdrawn_at=clock_timestamp() WHERE id=$1", [user]);
      await db.query("COMMIT");
      const facts = "SELECT to_jsonb(u)-'first_effective_closure_request_id' u,to_jsonb(s)-'policy_snapshot_id'-'kakao_connection_id'-'connection_generation'-'reconsent_receipt_id'-'auth_contract_revision' s,to_jsonb(k) k,to_jsonb(t) t,(SELECT jsonb_agg(to_jsonb(v)-'source_reconsent_receipt_id' ORDER BY sequence) FROM user_consent_events v WHERE v.user_id=u.id) events FROM users u JOIN seller_sessions s ON s.user_id=u.id JOIN kakao_connections k ON k.user_id=u.id JOIN oidc_login_transactions t ON t.id=s.login_transaction_id";
      const functions = "SELECT oid,proname,prosrc,proowner,proacl,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid";
      const triggers = "SELECT oid,tgrelid,tgfoid,tgname,tgtype,tgenabled,tgdeferrable,tginitdeferred FROM pg_trigger WHERE tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace) ORDER BY oid";
      const fks = "SELECT oid,conrelid,conname,confdeltype,condeferrable,condeferred FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='f' ORDER BY oid";
      const tables = "SELECT oid,relname,relowner,relacl,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY oid";
      const before = { facts: (await db.query(facts)).rows, functions: (await db.query(functions)).rows, triggers: (await db.query(triggers)).rows, fks: (await db.query(fks)).rows, tables: (await db.query(tables)).rows };
      if (unknownT) {
        await assert.rejects(e.migrate(seven), (error: unknown) => {
          const failed = error as { stdout?: string; stderr?: string }; const output = failed.stdout + "\n" + failed.stderr; process.stdout.write(output);
          return output.includes("55000") && output.includes("G11 사전점검: 기존 종료의 최초 유효 T 미확인");
        });
        assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 6);
        assert.equal((await db.query("SELECT to_regclass('auth_consent_head') t")).rows[0].t, null);
        assert.deepEqual((await db.query(facts)).rows, before.facts);
        assert.deepEqual((await db.query(functions)).rows, before.functions); assert.deepEqual((await db.query(triggers)).rows, before.triggers);
        process.stdout.write(`통과 A12 실제 불명 최초T ${mode}:55000·revision6 유지·DDL/자료 전체 rollback·과거 requested/completed/now 합성0\n`);
      } else {
        await e.migrate(seven); await e.migrate(seven);
        assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 7);
        assert.deepEqual((await db.query(facts)).rows, before.facts);
        const after = (await db.query(functions)).rows;
        for (const original of before.functions) {
          const current = after.find(row => row.oid === original.oid); assert(current, original.proname);
          if (original.proname === "so_session_guard") {
            assert.notEqual(current.prosrc, original.prosrc); assert.deepEqual({ ...current, prosrc: original.prosrc }, original);
          } else assert.deepEqual(current, original, `기존 함수 본문/OID/ACL/search_path ${original.proname}`);
        }
        for (const [sql, original] of [[triggers, before.triggers], [fks, before.fks]] as const) {
          const current = (await db.query(sql)).rows; const ids = new Set(original.map(row => row.oid));
          assert.deepEqual(current.filter(row => ids.has(row.oid)), original);
        }
        const afterTables = (await db.query(tables)).rows;
        for (const original of before.tables) {
          const current = afterTables.find(row => row.oid === original.oid); assert(current);
          if (["account_closure_requests", "account_closure_attempts", "kakao_unlink_inbox"].includes(original.relname)) assert.deepEqual({ ...current, relacl: original.relacl }, original);
          else assert.deepEqual(current, original, `기존 테이블 권한 ${original.relname}`);
        }
        assert.deepEqual((await db.query("SELECT auth_contract_revision,policy_snapshot_id,kakao_connection_id,connection_generation FROM seller_sessions WHERE id=$1", [session])).rows[0], { auth_contract_revision: null, policy_snapshot_id: null, kakao_connection_id: null, connection_generation: null });
        assert.equal((await db.query("SELECT has_table_privilege('sellerorder_auth','account_closure_requests','UPDATE') a,has_table_privilege('sellerorder_auth','account_closure_attempts','INSERT') b,has_column_privilege('sellerorder_auth','kakao_unlink_inbox','assignment_state','UPDATE') c")).rows[0].a, false);
        const acl = (await db.query("SELECT has_table_privilege('sellerorder_auth','account_closure_attempts','INSERT') a,has_column_privilege('sellerorder_auth','kakao_unlink_inbox','assignment_state','UPDATE') b")).rows[0]; assert.deepEqual(acl, { a: false, b: false });
        // 과거 행은 사실 보존 대상이며 새 자격으로 승격하지 않고 회수할 수 있다.
        await db.query("BEGIN; SET LOCAL ROLE sellerorder_auth"); await db.query("SELECT set_config('app.user_id',$1,true)", [user]);
        await db.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [session]); await db.query("COMMIT");
        assert((await db.query("SELECT revoked_at FROM seller_sessions WHERE id=$1", [session])).rows[0].revoked_at);
        process.stdout.write(`통과 A01 실제6→7 upgrade·기존6개 checksum·과거 TTL/사실 보존·함수${before.functions.length}개 OID/ACL(세션 guard 본문 교체만)·기존FK/지연 trigger·권한 의도변경3표·재실행·legacy 회수\n`);
      }
    } finally { await e.close(); }
  }
} finally { await rm(work, { recursive: true }); await rm(seven, { recursive: true }); }
