import assert from "node:assert/strict";
import pg from "pg";

// DevOps가 격리 CI/로컬 클러스터에서만 쓰는 사전 준비. 업무 migration은 역할을 생성하지 않는다.
const url = process.env.DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1", "격리 환경 명시가 필요합니다.");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_(verify[a-z_]*|ci)$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/") || ["127.0.0.1", "localhost"].includes(parsed.hostname), "격리 로컬 주소만 허용합니다.");
const client = new pg.Client({ connectionString: url });
const roles = ["sellerorder_owner", "sellerorder_app", "sellerorder_auth", "sellerorder_connector", "sellerorder_delivery", "sellerorder_cleanup"];
try {
  await client.connect();
  assert.equal((await client.query("SELECT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations') busy")).rows[0].busy, false, "빈 DB 사전 준비만 허용합니다.");
  await client.query("BEGIN");
  for (const role of roles) {
    const existing = (await client.query("SELECT rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname=$1", [role])).rows[0];
    if (existing) assert.deepEqual(existing, { rolsuper: false, rolbypassrls: false, rolcanlogin: false }, "기존 역할 속성을 바꾸지 않습니다.");
    else await client.query(`CREATE ROLE ${role} NOLOGIN NOBYPASSRLS NOSUPERUSER`);
  }
  const database = (await client.query<{ name: string }>("SELECT current_database() name")).rows[0]!.name;
  assert.match(database, /^sellerorder_(verify[a-z_]*|ci)$/);
  await client.query(`ALTER DATABASE ${database} OWNER TO sellerorder_owner`);
  await client.query("COMMIT");
  process.stdout.write("격리 DB의 NOLOGIN 역할 6개·소유자 사전 준비 완료\n");
} finally {
  await client.end();
}
