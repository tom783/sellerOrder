import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { migrationChecksums } from "./migration-checksums.ts";

// dbmate dump는 ACL을 생략하므로 역할/소유자/테이블·열·함수 권한을 별도로 대조한다.
const record = process.argv.includes("--record");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const work = await mkdtemp(join(tmpdir(), "sellerorder-schema-"));
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const versions = (await client.query<{ version: string }>("SELECT version FROM schema_migrations ORDER BY version")).rows.map((row) => row.version);
  const files = (await readdir(new URL("../migrations/", import.meta.url))).filter((file) => file.endsWith(".sql")).sort();
  assert.deepEqual(versions, files.map((file) => file.split("_")[0]), "적용 이력과 migration 파일 집합 불일치");
  const checksums: { file: string; sha256: string }[] = [];
  for (const file of files) checksums.push({ file, sha256: createHash("sha256").update(await readFile(new URL(`../migrations/${file}`, import.meta.url))).digest("hex") });
  migrationChecksums(checksums);
  if (!record) {
    const baseline = JSON.parse(await readFile(new URL("../schema-security.json", import.meta.url), "utf8")) as { migrationChecksums: unknown };
    migrationChecksums(baseline.migrationChecksums);
  }
  const roles = (await client.query("SELECT rolname,rolsuper,rolcanlogin,rolbypassrls,pg_has_role(oid,'sellerorder_owner','MEMBER') owner_member FROM pg_roles WHERE rolname LIKE 'sellerorder_%' ORDER BY rolname")).rows;
  const schema = (await client.query("SELECT nspname,pg_get_userbyid(nspowner) owner,(SELECT array_agg(x::text ORDER BY x::text) FROM unnest(nspacl) x) acl FROM pg_namespace WHERE nspname='public'")).rows;
  const tables = (await client.query(`SELECT c.relname,pg_get_userbyid(c.relowner) owner,c.relrowsecurity,c.relforcerowsecurity,
      -- pg_dump/restore는 기본 owner-only ACL을 NULL로 복원할 수 있다. 유효 기본 ACL로 정규화한다.
      (SELECT array_agg(x::text ORDER BY x::text) FROM unnest(coalesce(c.relacl,acldefault('r',c.relowner))) x) acl
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','v') ORDER BY c.relname`)).rows;
  const columns = (await client.query(`SELECT c.relname,a.attname,
      (SELECT array_agg(x::text ORDER BY x::text) FROM unnest(a.attacl) x) acl
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND a.attnum>0 AND a.attacl IS NOT NULL ORDER BY c.relname,a.attnum`)).rows;
  const functions = (await client.query(`SELECT p.proname,p.prosecdef,pg_get_userbyid(p.proowner) owner,
      (SELECT array_agg(x::text ORDER BY x::text) FROM unnest(p.proacl) x) acl
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' ORDER BY p.proname`)).rows;
  const defaultPrivileges = (await client.query(`SELECT pg_get_userbyid(d.defaclrole) owner,
      coalesce(n.nspname,'*') schema,d.defaclobjtype,
      (SELECT array_agg(x::text ORDER BY x::text) FROM unnest(d.defaclacl) x) acl
    FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
    WHERE d.defaclrole='sellerorder_owner'::regrole ORDER BY schema,d.defaclobjtype`)).rows;
  const snapshot = JSON.stringify({ migrationChecksums: checksums, schema, roles, tables, columns, functions, defaultPrivileges }, null, 2) + "\n";
  const dump = join(work, "schema.sql");
  await promisify(execFile)("dbmate", ["--migrations-dir", "./migrations", "--schema-file", dump, "dump"], { env: process.env });
  // 동일 PG patch의 배포판 표기는 물리 schema 차이가 아니다. 엔진/덤프 숫자판은 보존한다.
  const actualSchema = (await readFile(dump, "utf8")).replace(/^(-- Dumped (?:from database|by pg_dump) version \d+\.\d+) \(Homebrew\)$/gm, "$1");
  if (record) {
    await writeFile(new URL("../schema.sql", import.meta.url), actualSchema);
    await writeFile(new URL("../schema-security.json", import.meta.url), snapshot);
    process.stdout.write("schema.sql·역할/ACL·migration checksum snapshot 기록\n");
  } else {
    assert.equal(actualSchema, await readFile(new URL("../schema.sql", import.meta.url), "utf8"), "schema dump drift 발견");
    assert.equal(snapshot, await readFile(new URL("../schema-security.json", import.meta.url), "utf8"), "역할/ACL/소유자/checksum drift 발견");
    process.stdout.write(`schema dump 차이 0, 역할/ACL/checksum 차이 0, migration 이력 ${versions.length}개 일치\n`);
  }
  await client.query("ROLLBACK");
} finally {
  await client.end();
  await rm(work, { recursive: true });
}
