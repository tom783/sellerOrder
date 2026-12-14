import { parseArgs } from "node:util";
import { createDb } from "@sellerorder/db";
import { startDevelopmentWeb } from "./development-server.ts";
import { LocalIdentityLogin } from "../../packages/server/src/local-identity.ts";
import { localAuthDatabaseUrl, localTestConsentManifest } from "../../packages/server/src/local-test-consents.ts";
import { parseLocalTestLoginFlag } from "../../packages/server/src/local-test-flag.ts";

let db: ReturnType<typeof createDb> | undefined;
try {
  parseLocalTestLoginFlag(process.env.LOCAL_TEST_LOGIN_ENABLED);
  const { values } = parseArgs({ options: { hostname: { type: "string", default: "127.0.0.1" }, port: { type: "string" } }, strict: true });
  if (!values.port || !/^\d+$/.test(values.port)) throw new Error("명시 포트가 필요합니다.");
  const manifest = localTestConsentManifest();
  db = createDb(localAuthDatabaseUrl(process.env));
  const web = await startDevelopmentWeb({ hostname: values.hostname, port: Number(values.port), env: process.env, db, manifest, login: new LocalIdentityLogin(db, manifest) });
  const address = web.server.address();
  if (!address || typeof address === "string") throw new Error("서버 주소가 없습니다.");
  process.stdout.write(`시험용 AUTH 웹 준비 완료: http://127.0.0.1:${address.port}/v1/auth/local-test/login\n`);
  let closing = false;
  const close = () => {
    if (closing) return; closing = true;
    void web.close().then(() => db!.destroy()).then(() => process.exit(0)).catch(() => process.exit(1));
  };
  process.once("SIGTERM", close); process.once("SIGINT", close);
} catch {
  await db?.destroy();
  process.stderr.write("[LOCAL_AUTH_REFUSED] 개발 전용 설정·포트·제한 DATABASE_URL과 명시 합성 동의판 준비를 확인하세요.\n");
  process.exitCode = 1;
}
