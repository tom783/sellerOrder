import { randomUUID } from "node:crypto";
import { fixture } from "./pg-fixture.ts";
import { ConsentManifest } from "../src/consent-manifest.ts";
import { sessionCsrf } from "../src/auth-cookies.ts";
import { tokenHash } from "../src/auth.ts";
import { LocalIdentityLogin, localTestUserId } from "../src/local-identity.ts";

export function syntheticManifest(version = "local-test-consent-v1") {
  return new ConsentManifest(`local-test:${version}`, {
    terms: { version: `${version}:terms`, content: "로컬 합성 시험용 이용약관입니다. 실제 약관이 아닙니다.", required: true },
    privacyPolicy: { version: `${version}:privacy`, content: "로컬 합성 시험용 개인정보 처리 안내입니다. 실제 방침이 아닙니다.", required: true },
    productUpdates: { version: `${version}:news`, content: "로컬 합성 시험용 선택 소식 안내입니다.", required: false },
  });
}

export async function authFixture(manifest = syntheticManifest()) {
  const pg = await fixture();
  const labels = new Map<string, string>();
  async function activate(snapshot: ConsentManifest) {
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT so_register_local_identity_database(current_database()::name)");
      await pg.setup.query("SELECT so_activate_consent_snapshot($1,$2,$3,$4,$5,$6,$7,$8)", [snapshot.revision, snapshot.digest,
        snapshot.documents.terms.version, snapshot.documents.privacyPolicy.version, snapshot.documents.productUpdates.version,
        snapshot.digests.terms, snapshot.digests.privacyPolicy, snapshot.digests.productUpdates]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  }
  await activate(manifest);
  async function login(label: string, snapshot = manifest) {
    const result = await new LocalIdentityLogin(pg.db, snapshot).login(label);
    const userId = localTestUserId(label);
    labels.set(userId, label);
    const sessionId = (await pg.setup.query("SELECT id FROM seller_sessions WHERE token_hash=$1", [tokenHash(result.token)])).rows[0].id as string;
    return { ...result, userId, sessionId, csrf: sessionCsrf(result.token), label };
  }
  const signupSource = () => login(randomUUID().replaceAll("-", ""));
  async function reconsentSource(userId: string, snapshot: ConsentManifest) {
    const label = labels.get(userId); if (!label) throw new Error("시험용 selector가 없습니다.");
    return login(label, snapshot);
  }
  return { ...pg, manifest, activate, login, signupSource, reconsentSource };
}
