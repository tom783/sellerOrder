import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import { assertIsolatedVerificationDb } from "./isolated-verification.ts";
import { id } from "./g11-fixture.ts";

const url = process.env.DB_VERIFY_DATABASE_URL;
const db = new pg.Client({ connectionString: url });
let invalid: pg.Client | undefined;
try {
  await db.connect(); await assertIsolatedVerificationDb(db, url, process.env.DB_VERIFY_ISOLATED);
  await assert.rejects(() => assertIsolatedVerificationDb(db, url, undefined), /격리 DB 명시/);
  const badUrl = new URL(url!); badUrl.pathname = "/sellerorder_invalid_target";
  await assert.rejects(() => assertIsolatedVerificationDb(db, badUrl.toString(), "1"), /검증 DB 이름/);
  const wrongName = `sellerorder_probe_${id().replace(/[^a-f]/g, "")}`;
  await db.query(`CREATE DATABASE ${wrongName}`);
  const actualWrong = new URL(url!); actualWrong.pathname = `/${wrongName}`;
  invalid = new pg.Client({ connectionString: actualWrong.toString() }); await invalid.connect();
  await assert.rejects(() => assertIsolatedVerificationDb(invalid!, url, "1"), /실제 DB와 선언/);
  assert.equal((await invalid.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n, 0);
  process.stdout.write("통과 R62 격리 전제: 명시 없음·잘못된 이름·실제 연결 DB 불일치 거부, 부정 대상 DDL/자료0\n");
  const original = (await db.query("SELECT prosrc,oid,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE oid='so_unmatched_cancel_event()'::regprocedure")).rows[0];
  const variants = [
    ["dispatch 사건 분기 제거", original.prosrc.replace("e.to_state IN ('발주전송됨','발송처리완료')", "e.to_state='발주전송됨'"), "previous_dispatch_event"],
    ["dispatch 시각 분기 제거", original.prosrc.replace(/ OR EXISTS\(\n {2}SELECT 1 FROM fulfillment_runs h\n {2}WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND h.dispatched_confirmed_at IS NOT NULL\n \)/, ""), "previous_dispatch_time"],
  ];
  for (const [label, body, expectedCase] of variants) {
    assert.notEqual(body, original.prosrc, `${label}: 변이가 실제 적용되지 않음`);
    try {
      await db.query(`SET ROLE sellerorder_owner; CREATE OR REPLACE FUNCTION so_unmatched_cancel_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $mutation$${body}$mutation$; RESET ROLE`);
      const result = await promisify(execFile)(process.execPath, ["scripts/verify-r58.ts"], { env: process.env, maxBuffer: 8 * 1024 * 1024 }).then(r => ({ exit: 0, stdout: r.stdout, stderr: r.stderr }), e => ({ exit: e.code, stdout: e.stdout, stderr: e.stderr }));
      process.stdout.write(result.stdout + result.stderr);
      assert.notEqual(result.exit, 0, `${label}: 제거된 분기를 시험이 검출하지 못함`);
      assert(result.stderr.includes(`직접 과거 이력 ${expectedCase}`) && result.stderr.includes("AssertionError"), `${label}: 기대 단독 자료보다 먼저 실패`);
      process.stdout.write(`통과 R62 변이 검출: ${label} → ${expectedCase}의 named guard 기대 실패\n`);
    } finally {
      await db.query(`SET ROLE sellerorder_owner; CREATE OR REPLACE FUNCTION so_unmatched_cancel_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $original$${original.prosrc}$original$; RESET ROLE`);
    }
  }
  assert.deepEqual((await db.query("SELECT prosrc,oid,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE oid='so_unmatched_cancel_event()'::regprocedure")).rows[0], original);
  process.stdout.write("통과 R62 변이 후 원 함수 본문/OID/ACL/owner/search_path 복원\n");
} finally { await invalid?.end(); await db.end(); }
