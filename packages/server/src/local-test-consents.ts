import { sql, type Kysely } from "kysely";
import type { Database } from "@sellerorder/db";
import type pg from "pg";
import { ConsentManifest } from "./consent-manifest.ts";
import { localTestLoginConfigured } from "./local-test-login.ts";
import { limitTransaction } from "./transaction.ts";

export function localTestConsentManifest(version = "local-test-v1"): ConsentManifest {
  return new ConsentManifest(`local-test:${version}`, {
    terms: { version: `${version}:terms`, content: "로컬 합성 시험용 이용약관입니다. 실제 약관이 아닙니다. 합성 시험 계정과 합성 데이터로만 sellerOrder 기능을 확인합니다.", required: true },
    privacyPolicy: { version: `${version}:privacy`, content: "로컬 합성 시험용 개인정보 처리 안내입니다. 실제 방침이 아닙니다. 실제 카카오 신원·수취인 개인정보를 입력하지 않습니다.", required: true },
    productUpdates: { version: `${version}:news`, content: "로컬 합성 시험용 선택 소식 안내입니다. 선택 여부의 저장만 시험하며 실제 소식을 보내지 않습니다.", required: false },
  });
}

export function localAuthDatabaseUrl(env: NodeJS.ProcessEnv): string {
  if (!localTestLoginConfigured(env)) throw new Error("합성 동의판 준비에는 development·명시 true·명시 mock 설정이 필요합니다.");
  const value = env.DATABASE_URL;
  if (!value) throw new Error("격리 로컬 DATABASE_URL이 필요합니다.");
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" || url.pathname !== "/sellerorder_verify_local"
    || !env.POSTGRES_PORT || url.port !== env.POSTGRES_PORT || url.searchParams.has("host") || url.searchParams.has("hostaddr") || url.searchParams.has("service")) {
    throw new Error("합성 동의판 준비는 이 체크아웃의 loopback·POSTGRES_PORT·sellerorder_verify_local DB만 허용합니다.");
  }
  return value;
}

/** Only the explicit local preparation command calls this deploy-role boundary. */
export async function prepareLocalTestConsents(client: Pick<pg.Client, "query">, manifest = localTestConsentManifest()): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL ROLE sellerorder_owner");
    const database = (await client.query<{ name: string }>("SELECT current_database() name")).rows[0]!.name;
    if (database !== "sellerorder_verify_local") throw new Error("합성 동의판은 명시한 격리 로컬 DB에서만 준비합니다.");
    await client.query("SELECT so_register_local_identity_database(current_database()::name)");
    // Serialize the non-test check with every sanctioned snapshot activation.
    await client.query("LOCK TABLE auth_consent_head IN EXCLUSIVE MODE");
    const existing = (await client.query<{ foreign_data: boolean }>(`select exists(select 1 from users where auth_subject not like 'local-test:%')
      or exists(select 1 from kakao_connections where provider_app_ref not like 'local-test:%')
      or exists(select 1 from auth_consent_snapshots where deployment_revision not like 'local-test:%') foreign_data`)).rows[0]!.foreign_data;
    if (existing || !manifest.revision.startsWith("local-test:")) throw new Error("시험용 namespace 밖의 신원·동의판이 있어 준비를 거부합니다.");
    await client.query("SELECT so_activate_consent_snapshot($1,$2,$3,$4,$5,$6,$7,$8)", [manifest.revision, manifest.digest,
      manifest.documents.terms.version, manifest.documents.privacyPolicy.version, manifest.documents.productUpdates.version,
      manifest.digests.terms, manifest.digests.privacyPolicy, manifest.digests.productUpdates]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; }
}

export async function assertLocalTestRuntime(db: Kysely<Database>, manifest: ConsentManifest): Promise<void> {
  const role = (await sql<{ rolcanlogin: boolean; rolsuper: boolean; rolbypassrls: boolean; rolinherit: boolean; rolcreatedb: boolean; rolcreaterole: boolean; owner_member: boolean }>`
    select rolcanlogin,rolsuper,rolbypassrls,rolinherit,rolcreatedb,rolcreaterole,pg_has_role(session_user,'sellerorder_owner','MEMBER') owner_member
    from pg_roles where rolname=session_user`.execute(db)).rows[0];
  if (!role || !role.rolcanlogin || role.rolsuper || role.rolbypassrls || role.rolinherit || role.rolcreatedb || role.rolcreaterole || role.owner_member) {
    throw new Error("웹에는 owner 권한 없는 제한 LOGIN NOINHERIT DATABASE_URL이 필요합니다.");
  }
  await db.transaction().execute(async tx => {
    await limitTransaction(tx);
    await sql`set local role sellerorder_auth`.execute(tx);
    await sql`select so_lock_consent_fence(${manifest.digest})`.execute(tx);
  });
}
