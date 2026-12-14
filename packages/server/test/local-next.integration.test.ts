import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { it } from "vitest";
import { authFixture } from "./auth-fixture.ts";
import { localTestConsentManifest } from "../src/local-test-consents.ts";
import { localTestUserId } from "../src/local-identity.ts";

it("격리 실제 Next HTTP에서 로컬 신원→동의→세션·재생→로그아웃을 제한 PG17로 소비한다", async () => {
  const pg = await authFixture(localTestConsentManifest());
  const directory = await mkdtemp(join(tmpdir(), "sellerorder-auth42-next-"));
  let child: ReturnType<typeof spawn> | undefined;
  try {
    await mkdir(join(directory, "node_modules"));
    for (const name of ["next", "react", "react-dom", "@sellerorder"]) {
      await symlink(fileURLToPath(new URL(`../../../apps/web/node_modules/${name}`, import.meta.url)), join(directory, "node_modules", name), "dir");
    }
    await writeFile(join(directory, "package.json"), JSON.stringify({ private: true, type: "module" }));
    await writeFile(join(directory, "next.config.mjs"), 'export default {transpilePackages:["@sellerorder/server","@sellerorder/db","@sellerorder/contracts"]};');
    for (const path of ["health/route", "v1/[...path]/route"]) {
      const target = join(directory, "app", `${path}.js`);
      await mkdir(join(target, ".."), { recursive: true });
      const source = await readFile(new URL(`../../../apps/web/app/${path}.ts`, import.meta.url), "utf8");
      await writeFile(target, ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText);
    }
    const reservation = createServer(); reservation.listen(0, "127.0.0.1"); await once(reservation, "listening");
    const address = reservation.address(); assert(address && typeof address !== "string");
    const port = address.port; await new Promise<void>(resolve => reservation.close(() => resolve()));
    const base = `http://127.0.0.1:${port}`;
    const sourceUrl = (path: string) => new URL(path, import.meta.url).href;
    await writeFile(join(directory, "server.mjs"), `import {createDb} from ${JSON.stringify(sourceUrl("../../db/src/index.ts"))};
import {startDevelopmentWeb} from ${JSON.stringify(sourceUrl("../../../apps/web/development-server.ts"))};
import {LocalIdentityLogin} from ${JSON.stringify(sourceUrl("../src/local-identity.ts"))};
import {localTestConsentManifest} from ${JSON.stringify(sourceUrl("../src/local-test-consents.ts"))};
const db=createDb(process.env.DATABASE_URL),manifest=localTestConsentManifest();
const web=await startDevelopmentWeb({port:${port},hostname:"127.0.0.1",directory:${JSON.stringify(directory)},webpack:true,env:process.env,db,manifest,login:new LocalIdentityLogin(db,manifest)});
process.once("SIGTERM",()=>{void web.close().then(()=>db.destroy()).then(()=>process.exit(0));});`);
    child = spawn(process.execPath, [join(directory, "server.mjs")], { env: { ...process.env, NODE_ENV: "development", LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock", DATABASE_URL: pg.appUrl, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore" });
    let ready = false;
    for (let count = 0; count < 600; count++) {
      assert.equal(child.exitCode, null, "격리 Next 조기 종료");
      try { ready = (await fetch(`${base}/health`, { signal: AbortSignal.timeout(1000) })).status === 200; } catch { /* Our child only. */ }
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(ready, "격리 Next 준비 시간 초과");
    const loginPath = `${base}/v1/auth/local-test/login`, page = await fetch(loginPath);
    assert.equal(page.status, 200); assert.equal(page.headers.get("referrer-policy"), "same-origin");
    const flow = /name="flow" value="([^"]+)"/.exec(await page.text())![1]!;
    const flowCookie = page.headers.getSetCookie()[0]!.split(";")[0]!;
    const label = randomUUID().replaceAll("-", "");
    const login = (origin: string) => fetch(loginPath, { method: "POST", redirect: "manual", headers: { origin, cookie: flowCookie }, body: new URLSearchParams({ flow, label }) });
    assert.equal((await login("null")).status, 403);
    assert.equal((await login("https://attacker.invalid")).status, 403);
    const issued = await login(base); assert.equal(issued.status, 303);
    const signupCookie = issued.headers.getSetCookie().find(cookie => cookie.startsWith("so_signup="))!.split(";")[0]!;
    const contextResponse = await fetch(`${base}/v1/auth/consents`, { headers: { cookie: signupCookie } });
    assert.equal(contextResponse.status, 200, "실제 Next의 제한 동의 문맥");
    const context = await contextResponse.json();
    const body = { termsVersion: context.documents.terms.version, termsAccepted: true, privacyPolicyVersion: context.documents.privacyPolicy.version,
      privacyPolicyAccepted: true, productUpdatesNoticeVersion: context.documents.productUpdates.version };
    const key = randomUUID();
    const submit = (extra: Record<string, string> = {}) => fetch(`${base}/v1/auth/signup/consents`, { method: "POST", headers: {
      origin: base, cookie: signupCookie, "x-signup-csrf-token": context.csrfToken, "idempotency-key": key, "content-type": "application/json", ...extra }, body: JSON.stringify(body) });
    assert.equal((await submit({ "x-signup-csrf-token": "invalid" })).status, 403);
    assert.equal((await submit({ origin: "https://attacker.invalid", "x-forwarded-host": `127.0.0.1:${port}` })).status, 403);
    const first = await submit(); assert.equal(first.status, 204, "동일 Origin·Next 내부 전달 헤더에서 정상 가입");
    const ownerCookie = first.headers.getSetCookie()[0]!.split(";")[0]!;
    const replay = await submit(); assert.equal(replay.status, 200); assert.equal(replay.headers.get("set-cookie"), null);
    assert.deepEqual(await replay.json(), { state: "succeeded", nextAction: "loginRequired" });
    const session = await fetch(`${base}/v1/session`, { headers: { cookie: ownerCookie } }); assert.equal(session.status, 200);
    const owner = await session.json(); assert.equal(owner.principalId, localTestUserId(label));
    assert.equal((await fetch(`${base}/v1/auth/consents`, { headers: { cookie: signupCookie } })).status, 401);
    const command = `${base}/v1/commands/${randomUUID()}`;
    assert.equal((await fetch(command, { headers: { cookie: ownerCookie } })).status, 404);
    const logout = await fetch(`${base}/v1/auth/logout`, { method: "POST", headers: { origin: base, cookie: ownerCookie, "x-csrf-token": owner.csrfToken, "idempotency-key": randomUUID() } });
    assert.equal(logout.status, 204); assert(logout.headers.get("set-cookie")?.includes("Max-Age=0"));
    assert.equal((await fetch(`${base}/v1/session`, { headers: { cookie: ownerCookie } })).status, 401);
    assert.equal((await fetch(command, { headers: { cookie: ownerCookie } })).status, 401);
    const state = (await pg.setup.query(`SELECT (SELECT count(*)::int FROM sellers WHERE owner_user_id=$1) sellers,
      (SELECT count(*)::int FROM signup_command_receipts WHERE user_id=$1) receipts,
      (SELECT count(*)::int FROM user_consent_events WHERE user_id=$1) events,
      (SELECT count(*)::int FROM local_identity_verifications WHERE user_id=$1) verifications,
      (SELECT count(*)::int FROM oidc_login_transactions WHERE verified_user_id=$1) oidc`, [owner.principalId])).rows[0];
    assert.deepEqual(state, { sellers: 1, receipts: 1, events: 3, verifications: 1, oidc: 0 });
    process.stdout.write("통과: 실제 Next HTTP 로그인303·문서200·Origin/CSRF403·가입204·재생200/쿠키0·owner200·로그아웃204/이후401·local 원인1/OIDC0\n");
  } finally {
    if (child && child.exitCode === null) {
      const stopped = once(child, "exit"); child.kill("SIGTERM");
      const timer = setTimeout(() => child!.kill("SIGKILL"), 10_000); await stopped; clearTimeout(timer);
    }
    await rm(directory, { recursive: true, force: true }); await pg.close();
  }
}, 90_000);
