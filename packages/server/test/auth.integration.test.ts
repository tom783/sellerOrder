import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { sql } from "kysely";
import pgDriver from "pg";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bench, type Who } from "../../db/scripts/cancel-close-fixture.ts";
import { closeAccount, policyOf, roots, seller as sellerContext } from "../../db/scripts/auth-user-lock-fixture.ts";
import { authFixture, syntheticManifest } from "./auth-fixture.ts";
import { routeSellerAuth, SellerAuthApi } from "../src/seller-auth-api.ts";
import { ConsentRepository } from "../src/consent-repository.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions, ownerCredential, snapshotReadOperations } from "../src/auth.ts";
import { Commands } from "../src/commands.ts";
import { LocalIdentityLogin } from "../src/local-identity.ts";
import { routeWebApi } from "../src/routing.ts";

let pg: Awaited<ReturnType<typeof authFixture>>, api: SellerAuthApi;
beforeAll(async () => { pg = await authFixture(); api = new SellerAuthApi(pg.db, pg.manifest, new OwnerSessions(pg.manifest.digest, base)); });
afterAll(async () => { await pg?.close(); });
type Source = Awaited<ReturnType<typeof pg.signupSource>>;
const base = "http://127.0.0.1:17430";
function input() {
  return { termsVersion: pg.manifest.documents.terms.version, termsAccepted: true,
    privacyPolicyVersion: pg.manifest.documents.privacyPolicy.version, privacyPolicyAccepted: true,
    productUpdatesNoticeVersion: pg.manifest.documents.productUpdates.version };
}
function submit(source: Source, key = randomUUID(), body: object = input(), headers: Record<string, string> = {}) {
  return new Request(`${base}/v1/auth/signup/consents`, { method: "POST", headers: { cookie: `so_signup=${source.token}`, origin: base,
    "x-signup-csrf-token": source.csrf, "idempotency-key": key, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}
function read(path: string, cookie: string) { return new Request(`${base}${path}`, { headers: { cookie } }); }

function serverSources() {
  const src = new URL("../src/", import.meta.url);
  return readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter(file => file.endsWith(".ts") && !file.endsWith(".test.ts")).sort()
    .map(file => ({ file, text: readFileSync(new URL(file, src), "utf8") }));
}

async function deadlineRequests() {
  const signup = await pg.signupSource();
  const created = await api.submitSignupConsents(submit(await pg.signupSource()));
  expect(created.status).toBe(204);
  const ownerCookie = created.headers.get("set-cookie")!.split(";")[0]!;
  return () => [read("/v1/session", ownerCookie), read("/v1/auth/consents", `so_signup=${signup.token}`)];
}

async function expectAuthDeadlines(reads: Promise<Response | undefined>[]) {
  const checked = reads.map(async (pending, index) => {
    const path = index === 0 ? "/v1/session" : "/v1/auth/consents";
    const response = await Promise.race([pending, delay(11_000, undefined, { ref: false }).then(() => {
      throw new Error(`11초가 지나도 ${path} 응답이 없습니다.`);
    })]);
    expect(response?.status, path).toBe(503);
    expect(response!.headers.get("content-type")).toBe("application/problem+json");
    expect(await response!.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
  });
  await Promise.all(checked);
}

describe("세션과 동의 문서 조회의 전체 10초 한도", () => {
  it("포화된 풀에서 두 조회가 503으로 끝나고 늦게 받은 연결을 풀에 반환한다", async () => {
    const requests = await deadlineRequests();
    const held = await Promise.all(Array.from({ length: pg.pool.options.max! }, () => pg.pool.connect()));
    const authenticate = vi.spyOn(api.sessions, "authenticate");
    const identify = vi.spyOn(api.consents, "identify");
    const reads = requests().map(request => routeSellerAuth(request, () => api));
    try {
      try { await expectAuthDeadlines(reads); }
      finally {
        for (const client of held) client.release();
        await Promise.allSettled(reads);
      }
      await expect.poll(() => [pg.pool.waitingCount, pg.pool.idleCount]).toEqual([0, held.length]);
      expect(authenticate).not.toHaveBeenCalled();
      expect(identify).not.toHaveBeenCalled();
      for (const request of requests()) expect((await routeSellerAuth(request, () => api))?.status).toBe(200);
    } finally { authenticate.mockRestore(); identify.mockRestore(); }
  }, 20_000);

  it("두 조회 모두 연결을 기다린 시간을 인증 SQL의 10초 한도에서 차감한다", async () => {
    const requests = await deadlineRequests();
    const sessions = new OwnerSessions(pg.manifest.digest, base), consents = new ConsentRepository();
    const cancelled: string[] = [];
    async function slowAuthentication(tx: Parameters<OwnerSessions["authenticate"]>[0], path: string) {
      await sql`select pg_sleep(4)`.execute(tx);
      try { await sql`select pg_sleep(4)`.execute(tx); }
      catch (error) {
        if (error && typeof error === "object" && "code" in error && (error.code === "25P04" || error.code === "57014")) cancelled.push(path);
        throw error;
      }
    }
    const authenticate = sessions.authenticate.bind(sessions), identify = consents.identify.bind(consents);
    vi.spyOn(sessions, "authenticate").mockImplementation(async (tx, ...args) => {
      await slowAuthentication(tx, "/v1/session");
      return authenticate(tx, ...args);
    });
    vi.spyOn(consents, "identify").mockImplementation(async (tx, ...args) => {
      await slowAuthentication(tx, "/v1/auth/consents");
      return identify(tx, ...args);
    });
    const slowApi = new SellerAuthApi(pg.db, pg.manifest, sessions, consents);
    const held = await Promise.all(Array.from({ length: pg.pool.options.max! }, () => pg.pool.connect()));
    const reads = requests().map(request => routeSellerAuth(request, () => slowApi));
    const release = delay(4_000).then(() => { for (const client of held) client.release(); });
    try {
      await Promise.all([release, expectAuthDeadlines(reads)]);
      await expect.poll(() => [...cancelled].sort()).toEqual(["/v1/auth/consents", "/v1/session"]);
      for (const request of requests()) expect((await routeSellerAuth(request, () => api))?.status).toBe(200);
    } finally { await Promise.allSettled([release, ...reads]); }
  }, 20_000);
});

async function state(userId: string) {
  return (await pg.setup.query(`SELECT (SELECT count(*)::int FROM sellers WHERE owner_user_id=$1) sellers,
    (SELECT count(*)::int FROM seller_sessions WHERE user_id=$1 AND session_kind='owner') owners,
    (SELECT count(*)::int FROM signup_command_receipts WHERE user_id=$1) receipts,
    (SELECT count(*)::int FROM user_consent_events WHERE user_id=$1) events`, [userId])).rows[0];
}

describe("PG17 제한 역할 가입·동의·서버 세션", () => {
  it("동시 최초 로그인도 고정 user·기존 연결 generation을 재사용하고 실제 local 원인과 DB 시각을 보존한다", async () => {
    const label = randomUUID().replaceAll("-", "");
    const [first, second] = await Promise.all([pg.login(label), pg.login(label)]);
    expect(first.userId).toBe(second.userId); expect(first.token).not.toBe(second.token);
    const row = (await pg.setup.query(`SELECT (SELECT count(*)::int FROM users WHERE id=$1) users,
      (SELECT count(*)::int FROM kakao_connections WHERE user_id=$1) connections,
      (SELECT count(*)::int FROM oidc_login_transactions WHERE verified_user_id=$1) oidc,
      count(*)::int verifications,bool_and(v.provider_app_ref='local-test:auth-1' AND v.auth_subject='local-test:auth-1:'||v.user_id::text
        AND v.connection_generation=1 AND v.verified_at=s.issued_at AND s.login_transaction_id IS NULL) exact
      FROM local_identity_verifications v JOIN seller_sessions s ON s.local_identity_verification_id=v.id WHERE v.user_id=$1`, [first.userId])).rows[0];
    expect(row).toEqual({ users: 1, connections: 1, oidc: 0, verifications: 2, exact: true });
  });
  it("전용 문맥의 문서/CSRF 조회와 가입 성공은 한 번만 기록하고 owner/proof 재생은 쿠키를 복원하지 않는다", async () => {
    const source = await pg.signupSource(), key = randomUUID();
    const context = await api.getConsentDocuments(read("/v1/auth/consents", `so_signup=${source.token}`));
    expect(context.status).toBe(200); expect(await context.json()).toMatchObject({ purpose: "signup", csrfToken: source.csrf, documents: pg.manifest.documents });
    const first = await api.submitSignupConsents(submit(source, key)); expect(first.status).toBe(204);
    const cookie = first.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly; SameSite=Lax; Expires=.*; Secure$/);
    const ownerCookie = cookie.split(";")[0]!;
    const owner = await api.getSession(read("/v1/session", ownerCookie)); expect(owner.status).toBe(200);
    const session = await owner.json(); expect(session).toMatchObject({ principalId: source.userId, role: "대표" });
    const replay = await api.submitSignupConsents(submit(source, key));
    expect(replay.status).toBe(200); expect(await replay.json()).toEqual({ state: "succeeded", nextAction: "loginRequired" });
    expect(replay.headers.get("set-cookie")).toBeNull(); expect(replay.headers.get("idempotency-replayed")).toBe("true");
    const current = await api.submitSignupConsents(submit(source, key, input(), { cookie: ownerCookie, "x-csrf-token": session.csrfToken }));
    expect(await current.json()).toEqual({ state: "succeeded", nextAction: "useCurrentSession" }); expect(current.headers.get("set-cookie")).toBeNull();
    expect(await state(source.userId)).toEqual({ sellers: 1, owners: 1, receipts: 1, events: 3 });
    expect((await pg.setup.query("SELECT name, business_name FROM sellers WHERE owner_user_id=$1", [source.userId])).rows[0]).toEqual({ name: null, business_name: null });
    expect((await pg.setup.query("SELECT action FROM user_consent_events WHERE user_id=$1 AND consent_kind='feature_news'", [source.userId])).rows[0].action).toBe("decline");
    expect((await api.getConsentDocuments(read("/v1/auth/consents", `so_signup=${source.token}`))).status).toBe(401);
    expect((await api.getSession(read("/v1/session", `so_session=${source.token}`))).status).toBe(401);
    expect((await api.getConsentDocuments(read("/v1/auth/consents", ownerCookie))).status).toBe(401);
    expect((await api.submitSignupConsents(submit(source))).status).toBe(403);
    expect((await api.submitSignupConsents(submit(source, key, { ...input(), termsAccepted: false }))).status).toBe(409);
  });

  it("같은 키 동시 제출은 seller·owner·receipt 하나와 세 동의 사건만 남긴다", async () => {
    const source = await pg.signupSource(), key = randomUUID();
    const responses = await Promise.all([api.submitSignupConsents(submit(source, key)), api.submitSignupConsents(submit(source, key))]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 204]);
    expect(await state(source.userId)).toEqual({ sellers: 1, owners: 1, receipts: 1, events: 3 });
  });

  it("필수 미동의는422와 실제 제출 사건을 보존하고, 낡은 판은409와 사건 없는 영수증만 남긴다", async () => {
    const source = await pg.signupSource(), key = randomUUID();
    const declined = { ...input(), termsAccepted: false };
    expect((await api.submitSignupConsents(submit(source, key, declined))).status).toBe(422);
    expect((await api.submitSignupConsents(submit(source, key, declined))).status).toBe(422);
    expect(await state(source.userId)).toEqual({ sellers: 0, owners: 0, receipts: 1, events: 3 });
    expect((await api.submitSignupConsents(submit(source, randomUUID(), { ...input(), termsVersion: "지난 판" }))).status).toBe(409);
    expect(await state(source.userId)).toEqual({ sellers: 0, owners: 0, receipts: 2, events: 3 });
    expect((await api.submitSignupConsents(submit(source))).status).toBe(204);
    expect(await state(source.userId)).toEqual({ sellers: 1, owners: 1, receipts: 3, events: 6 });
  });

  it("잘못된 Origin·CSRF·추가 필드는 가입 효과를 만들지 않고 동의 전 세션의 업무 접근은 거절한다", async () => {
    const source = await pg.signupSource();
    const invalidHeaders: Record<string, string>[] = [{ origin: "https://attacker.invalid" }, { "x-signup-csrf-token": "invalid" }, { "x-signup-csrf-token": "", "x-csrf-token": source.csrf }];
    for (const headers of invalidHeaders) {
      expect((await api.submitSignupConsents(submit(source, randomUUID(), input(), headers))).status).toBe(403);
    }
    expect((await api.submitSignupConsents(submit(source, randomUUID(), { ...input(), sellerId: randomUUID() }))).status).toBe(422);
    expect((await api.submitSignupConsents(submit(source, randomUUID(), input(), { cookie: `so_session=${source.token}`, "x-csrf-token": source.csrf }))).status).toBe(401);
    expect((await api.getSession(read("/v1/session", `so_session=${source.token}`))).status).toBe(401);
    expect((await new OwnerApi(pg.db, new OwnerSessions(pg.manifest.digest, base)).getCommand(read("/v1/commands/x", `so_session=${source.token}`), "x")).status).toBe(401);
    expect(await state(source.userId)).toEqual({ sellers: 0, owners: 0, receipts: 0, events: 0 });
  });

  it("가입 후 commit 전 실패는 동의·seller·owner·교체·receipt를 모두 롤백하고 같은 키로 다시 성공한다", async () => {
    class FailingConsents extends ConsentRepository {
      override async signup(...args: Parameters<ConsentRepository["signup"]>): ReturnType<ConsentRepository["signup"]> {
        await super.signup(...args); throw new Error("합성 commit 전 실패");
      }
    }
    const source = await pg.signupSource(), key = randomUUID();
    const failing = new SellerAuthApi(pg.db, pg.manifest, new OwnerSessions(pg.manifest.digest, base), new FailingConsents());
    expect((await failing.submitSignupConsents(submit(source, key))).status).toBe(503);
    expect(await state(source.userId)).toEqual({ sellers: 0, owners: 0, receipts: 0, events: 0 });
    expect((await pg.setup.query("SELECT replaced_at FROM seller_sessions WHERE id=$1", [source.sessionId])).rows[0].replaced_at).toBeNull();
    expect((await api.submitSignupConsents(submit(source, key))).status).toBe(204);
  });

  it("로그아웃은 현재 owner만 회수하고 이후 세션·업무·같은 로그아웃은401이다", async () => {
    const source = await pg.signupSource();
    const first = await api.submitSignupConsents(submit(source));
    const cookie = first.headers.get("set-cookie")!.split(";")[0]!;
    const current = await (await api.getSession(read("/v1/session", cookie))).json();
    const logout = (token = current.csrfToken) => new Request(`${base}/v1/auth/logout`, { method: "POST", headers: { cookie, origin: base, "x-csrf-token": token, "idempotency-key": randomUUID() } });
    expect((await api.logoutSeller(logout("invalid"))).status).toBe(403);
    expect((await api.getSession(read("/v1/session", cookie))).status).toBe(200);
    const response = await api.logoutSeller(logout()); expect(response.status).toBe(204); expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await api.getSession(read("/v1/session", cookie))).status).toBe(401);
    expect((await new OwnerApi(pg.db, new OwnerSessions(pg.manifest.digest, base)).getCommand(read("/v1/commands/x", cookie), "x")).status).toBe(401);
    expect((await api.logoutSeller(logout())).status).toBe(401);
  });

  it("필수판 재동의는 기존 seller·가입시각·선택 이력을 유지하며 혼합 미동의와 성공을 별도 영수증으로 기록한다", async () => {
    const source = await pg.signupSource();
    const signup = await api.submitSignupConsents(submit(source)); expect(signup.status).toBe(204);
    const oldOwner = signup.headers.get("set-cookie")!.split(";")[0]!;
    const before = (await pg.setup.query("SELECT signup_completed_at,(SELECT id FROM sellers WHERE owner_user_id=$1) seller FROM users WHERE id=$1", [source.userId])).rows[0];
    const next = syntheticManifest("local-test-consent-v2");
    await pg.activate(next);
    try {
      const proof = await pg.reconsentSource(source.userId, next), revised = new SellerAuthApi(pg.db, next, new OwnerSessions(next.digest, base));
      const denied = await revised.getSession(read("/v1/session", oldOwner));
      expect(denied.status).toBe(403); expect(await denied.json()).toMatchObject({ code: "RECONSENT_REQUIRED" });
      expect(proof.kind).toBe("reconsent");
      const body = { termsVersion: next.documents.terms.version, termsAccepted: true, privacyPolicyVersion: next.documents.privacyPolicy.version, privacyPolicyAccepted: true };
      const request = (input: object, key = randomUUID()) => new Request(`${base}/v1/auth/reconsents`, { method: "POST", headers: { cookie: `so_reconsent=${proof.token}`, origin: base,
        "x-reconsent-csrf-token": proof.csrf, "idempotency-key": key, "content-type": "application/json" }, body: JSON.stringify(input) });
      expect((await revised.getSession(read("/v1/session", `so_session=${proof.token}`))).status).toBe(401);
      expect((await revised.submitReconsents(request({ ...body, privacyPolicyAccepted: false }))).status).toBe(422);
      expect((await revised.submitReconsents(request({ ...body, productUpdatesAccepted: true }))).status).toBe(422);
      const key = randomUUID(), response = await revised.submitReconsents(request(body, key));
      expect(response.status).toBe(204);
      const replay = await revised.submitReconsents(request(body, key));
      expect(replay.status).toBe(200); expect(replay.headers.get("set-cookie")).toBeNull();
      const after = (await pg.setup.query("SELECT signup_completed_at,(SELECT id FROM sellers WHERE owner_user_id=$1) seller FROM users WHERE id=$1", [source.userId])).rows[0];
      expect(after).toEqual(before);
      expect((await pg.setup.query("SELECT policy_version,action FROM user_consent_events WHERE user_id=$1 AND consent_kind='feature_news'", [source.userId])).rows).toEqual([{ policy_version: pg.manifest.documents.productUpdates.version, action: "decline" }]);
      expect((await pg.setup.query("SELECT count(*)::int count FROM reconsent_command_receipts WHERE user_id=$1", [source.userId])).rows[0].count).toBe(2);
    } finally { await pg.activate(pg.manifest); }
  });
});

describe("PG17·HTTP 읽기 인증과 세션 회수", () => {
  type AuthArguments = Parameters<OwnerSessions["authenticate"]>;
  type Owner = Awaited<ReturnType<typeof makeOwner>>;
  const sessions = () => new OwnerSessions(pg.manifest.digest, base);
  const storeName = (cookie: string, csrf: string): RequestInit => ({
    method: "PUT",
    headers: { cookie, origin: base, "x-csrf-token": csrf, "idempotency-key": randomUUID(), "content-type": "application/json" },
    body: JSON.stringify({ businessName: "겹치기 시험 상호" }),
  });

  async function makeOwner() {
    const source = await pg.signupSource();
    expect((await api.submitSignupConsents(submit(source))).status).toBe(204);
    const owner = await pg.login(source.label);
    expect(owner.kind).toBe("owner");
    const { seller_id: sellerId, kakao_connection_id: connectionId } = (await pg.setup.query<{ seller_id: string; kakao_connection_id: string }>(
      "SELECT seller_id,kakao_connection_id FROM seller_sessions WHERE id=$1", [owner.sessionId])).rows[0]!;
    return { ...owner, sellerId, connectionId, cookie: `so_session=${owner.token}` };
  }

  async function withHttp(run: (send: (path: string, init: RequestInit) => Promise<Response>) => Promise<void>,
    auth = sessions(), owner = new OwnerApi(pg.db, auth), seller = new SellerAuthApi(pg.db, pg.manifest, auth)) {
    const server = createServer((incoming, outgoing) => {
      void (async () => {
        const chunks: Uint8Array[] = [];
        for await (const chunk of incoming) chunks.push(chunk as Uint8Array);
        const request = new Request(`${base}${incoming.url}`, {
          method: incoming.method, headers: incoming.headers as Record<string, string>,
          ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
        });
        const response = await routeSellerAuth(request, () => seller) ?? await routeWebApi(request, () => owner);
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        outgoing.end(await response.text());
      })().catch(error => outgoing.destroy(error));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    try { await run((path, init) => fetch(`http://127.0.0.1:${port}/v1${path}`, init)); }
    finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  }

  const backend = async (tx: AuthArguments[0]) => (await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(tx)).rows[0]!.pid;
  async function waitForBlock(blocker: number | null, pattern: string) {
    await expect.poll(async () => (await pg.setup.query(`SELECT pid FROM pg_stat_activity
      WHERE datname=current_database() AND query LIKE $2 AND (
        ($1::integer IS NULL AND cardinality(pg_blocking_pids(pid))>0) OR $1=ANY(pg_blocking_pids(pid))
      )`, [blocker, pattern])).rowCount, { message: pattern, timeout: 3_000 }).toBe(1);
  }

  function entered<T>(gate: Promise<T>, request: Promise<unknown>) {
    return Promise.race([gate, request.then(() => { throw new Error("대기 지점에 도달하기 전에 요청이 끝났습니다."); })]);
  }

  function holdAuthentication(auth: OwnerSessions, matches: (...args: AuthArguments) => boolean = () => true) {
    const checked = Promise.withResolvers<number>(), release = Promise.withResolvers<void>();
    const authenticate = auth.authenticate.bind(auth);
    let first = true;
    vi.spyOn(auth, "authenticate").mockImplementation(async (...args) => {
      const principal = await authenticate(...args);
      if (first && matches(...args)) {
        first = false;
        checked.resolve(await backend(args[0]));
        await release.promise;
      }
      return principal;
    });
    return { checked: checked.promise, release: release.resolve };
  }

  it("새 인증 뒤의 저장과 행 잠금, 인증 재호출 및 처음부터 READ ONLY인 인증을 25006으로 막는다", async () => {
    const owner = await makeOwner(), auth = sessions(), credential = ownerCredential(read("/v1/session", owner.cookie));
    const ordinary = (tx: AuthArguments[0]) => auth.authenticate(tx, credential, "read");
    const effects = [
      (tx: AuthArguments[0]) => sql`update users set display_name='합성' where id=${owner.userId}::uuid`.execute(tx),
      (tx: AuthArguments[0]) => sql`select id from users where id=${owner.userId}::uuid for share`.execute(tx),
      ordinary,
    ];
    for (const effect of effects) {
      await expect(pg.db.transaction().execute(async tx => {
        await ordinary(tx);
        expect((await sql<{ transaction_read_only: string }>`show transaction_read_only`.execute(tx)).rows[0]).toEqual({ transaction_read_only: "on" });
        await effect(tx);
      })).rejects.toMatchObject({ code: "25006" });
    }
    await expect(pg.db.transaction().setAccessMode("read only").execute(ordinary)).rejects.toMatchObject({ code: "25006" });
    await pg.db.transaction().execute(async tx => {
      await auth.authenticate(tx, credential);
      expect((await sql<{ transaction_read_only: string }>`show transaction_read_only`.execute(tx)).rows[0]).toEqual({ transaction_read_only: "off" });
    });
  });

  it("정해 둔 읽기 일곱 개만 스냅숏 쓰기 권한을 받는다", async () => {
    const owner = await makeOwner(), auth = sessions(), credential = ownerCredential(read("/v1/session", owner.cookie));
    const snapshots = [
      "getHomeSummary", "listHomeTasks", "listHomeDispatches", "listHomeProductDispatches",
      "listHomeProductSales", "listProducts", "listListingConnectionRows",
    ] as const;
    expect(snapshotReadOperations).toEqual(snapshots);
    for (const operation of [...snapshots, "read", "getDashboard", "getProduct", "getHomeMenuSummary"] as const) {
      await pg.db.transaction().execute(async tx => {
        await auth.authenticate(tx, credential, operation);
        const state = (await sql<{ transaction_read_only: string }>`show transaction_read_only`.execute(tx)).rows[0]!;
        expect(state.transaction_read_only, operation).toBe(snapshots.some(name => name === operation) ? "off" : "on");
      });
    }
  });

  it("스냅숏 예외 이름의 전달은 지정된 인증 호출과 공통 읽기 경로로 제한된다", () => {
    const src = new URL("../src/", import.meta.url);
    const files = new Map(serverSources().map(({ file }) => [fileURLToPath(new URL(file, src)), file]));
    const config = ts.getParsedCommandLineOfConfigFile(fileURLToPath(new URL("../tsconfig.json", import.meta.url)), {}, {
      ...ts.sys, onUnRecoverableConfigFileDiagnostic: diagnostic => { throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")); },
    });
    const program = ts.createProgram([...files.keys()], config!.options);
    const checker = program.getTypeChecker();
    const contract = program.getSourceFile(fileURLToPath(new URL("read-request.ts", src)))!;
    const operation = contract.statements.find(node => ts.isTypeAliasDeclaration(node) && node.name.text === "ReadOperation");
    if (!operation || !ts.isTypeAliasDeclaration(operation)) throw new Error("ReadOperation 타입 선언을 찾을 수 없습니다.");
    const operationType = checker.getTypeFromTypeNode(operation.type);

    // Find authentication-compatible operation parameters, including aliases and narrower literal unions.
    const expectedParameters = {
      "auth.ts:assertReadAccess": [2], "auth.ts:authenticate": [2],
      "owner-api.ts:readResponse": [2], "owner-api.ts:read": [1], "read-request.ts:readQuery": [1],
    };
    const parameters: [string, number[]][] = [];
    const isReadOperation = (type: ts.Type) => type.isStringLiteral() && checker.isTypeAssignableTo(type, operationType);
    const isAuthMode = (type: ts.Type) => (type.flags & ts.TypeFlags.Undefined) !== 0 || isReadOperation(type)
      || type.isStringLiteral() && (type.value === "read" || type.value === "write");
    // For wrappers bound to ordinary read or write, pin their arity and the mode parameter if present.
    const wrappers = new Map<string, [arity: number, mode?: number]>([
      ["owner-api.ts:authenticated", [5, 4]], ["owner-api.ts:readTenantResponse", [2]],
      ["owner-api.ts:templateRead", [4]], ["owner-api.ts:awayWrite", [4]],
    ]);
    type Call = [caller: string, arity: number, mode: string | null];
    const targets = new Map<ts.SignatureDeclaration, { name: string; position: number | undefined }>();
    const signatures: Record<string, string> = {};
    const sites: { caller: string; node: ts.CallExpression }[] = [];
    for (const [path, file] of files) {
      function visit(node: ts.Node, caller: string) {
        if (ts.isFunctionLike(node)) {
          const name = node.name ?? (ts.isVariableDeclaration(node.parent) ? node.parent.name : undefined);
          if (name) caller = `${file}:${name.getText()}`;
          const positions = node.parameters.flatMap((parameter, index) => {
            const type = checker.getTypeAtLocation(parameter);
            const members = type.isUnion() ? type.types : [type];
            return members.some(isReadOperation) && members.every(isAuthMode) ? [index] : [];
          });
          const declarationName = name ? caller : `${caller}:<익명>`;
          if (positions.length) parameters.push([declarationName, positions]);
          const wrapper = wrappers.get(declarationName), position = positions[0] ?? wrapper?.[1];
          if (positions.length || wrapper) {
            if (wrapper) expect(node.parameters.length, declarationName).toBe(wrapper[0]);
            targets.set(node, { name: declarationName, position });
            if (position !== undefined) signatures[declarationName] = node.parameters[position]!.getText().replace(/\s+/g, " ");
          }
        }
        if (ts.isCallExpression(node)) sites.push({ caller, node });
        ts.forEachChild(node, child => visit(child, caller));
      }
      visit(program.getSourceFile(path)!, file);
    }
    expect(parameters).toEqual(Object.entries(expectedParameters));
    expect(signatures).toEqual({
      "auth.ts:assertReadAccess": 'operation: "read" | ReadOperation',
      "auth.ts:authenticate": 'access: "write" | "read" | ReadOperation = "write"',
      "owner-api.ts:authenticated": 'access: "write" | "read" = "write"',
      "owner-api.ts:readResponse": "operation?: ReadOperation",
      "owner-api.ts:read": "operation: ReadOperation",
      "read-request.ts:readQuery": "operation: ReadOperation",
    });
    const calls: Record<string, Call[]> = {};
    for (const { caller, node } of sites) {
      const declaration = checker.getResolvedSignature(node)?.declaration;
      const target = declaration && ts.isFunctionLike(declaration) ? targets.get(declaration) : undefined;
      if (target) {
        const argument = target.position === undefined ? undefined : node.arguments[target.position];
        (calls[target.name] ??= []).push([caller, node.arguments.length, argument?.getText().replace(/\s+/g, " ") ?? null]);
      }
    }
    expect(calls).toEqual({
      "auth.ts:assertReadAccess": [["auth.ts:authenticate", 3, "access"]],
      "auth.ts:authenticate": [
        ["owner-api.ts:authenticated", 3, "access"], ["owner-api.ts:awayWrite", 2, null], ["owner-api.ts:awayWrite", 2, null],
        ["owner-api.ts:readResponse", 3, 'operation ?? "read"'], ["owner-api.ts:openHome", 3, '"read"'],
        ["seller-auth-api.ts:getSession", 3, '"read"'], ["seller-auth-api.ts:logoutSeller", 2, null],
      ],
      "owner-api.ts:readResponse": [
        ["owner-api.ts:businessName", 2, null], ["owner-api.ts:readTenantResponse", 2, null], ["owner-api.ts:read", 3, "operation"],
        ["owner-api.ts:getClaim", 2, null], ["owner-api.ts:getClaimManualMessage", 2, null],
      ],
      "owner-api.ts:read": [
        ["owner-api.ts:getHomeSummary", 3, '"getHomeSummary"'], ["owner-api.ts:getHomeMenuSummary", 3, '"getHomeMenuSummary"'],
        ["owner-api.ts:listHomeTasks", 3, '"listHomeTasks"'], ["owner-api.ts:listHomeDispatches", 3, '"listHomeDispatches"'],
        ["owner-api.ts:listHomeProductDispatches", 3, '"listHomeProductDispatches"'], ["owner-api.ts:listHomeProductSales", 3, '"listHomeProductSales"'],
        ["owner-api.ts:getDashboard", 3, '"getDashboard"'], ["owner-api.ts:listProducts", 3, '"listProducts"'],
        ["owner-api.ts:getProduct", 3, '"getProduct"'], ["owner-api.ts:listConnectionRows", 3, '"listListingConnectionRows"'],
      ],
      "owner-api.ts:readTenantResponse": [
        ["owner-api.ts:getCommand", 2, null], ["owner-api.ts:readAway", 2, null],
        ["owner-api.ts:getSupplierItemName", 2, null], ["owner-api.ts:getSupplierTemplate", 2, null],
      ],
      "owner-api.ts:authenticated": [
        ["owner-api.ts:templateRead", 5, '"read"'], ["owner-api.ts:businessName", 4, null],
        ["owner-api.ts:confirmAway", 4, null], ["owner-api.ts:command", 4, null],
      ],
      "owner-api.ts:templateRead": [
        ["owner-api.ts:previewSupplierTemplate", 4, null], ["owner-api.ts:inspectSupplierTemplate", 4, null],
        ["owner-api.ts:inspectSupplierTemplate", 4, null], ["owner-api.ts:inspectSupplierTemplate", 4, null],
      ],
      "owner-api.ts:awayWrite": [["owner-api.ts:openHome", 4, null], ["owner-api.ts:openHome", 4, null], ["owner-api.ts:confirmAway", 4, null]],
      "read-request.ts:readQuery": [["owner-api.ts:read", 2, "operation"]],
    });
  }, 60_000);

  it("자리 비움 안내와 상호, 세션 조회는 일반 읽기 인증을 요청한다", async () => {
    const owner = await makeOwner(), auth = sessions();
    const authenticate = vi.spyOn(auth, "authenticate");
    await withHttp(async send => {
      for (const path of ["/home/away-notice", "/seller/business-name", "/session"]) {
        authenticate.mockClear();
        const response = await send(path, { headers: { cookie: owner.cookie } });
        expect(response.status, path).toBe(200);
        expect(authenticate.mock.calls.map(([, , access]) => access), path).toEqual(["read"]);
      }
    }, auth);
  });

  it("서버의 읽기 인증 SQL 호출은 대소문자와 줄바꿈에 관계없이 auth.ts의 두 곳으로 제한된다", () => {
    const callSites = serverSources()
      .flatMap(({ file, text }) => [...text.matchAll(/\bso_assert_auth_read\s*\(([^)]*)\)/gi)]
        .map(match => ({ file, args: match[1]!.split(",").map(arg => arg.trim()) })));
    expect(callSites).toEqual([
      { file: "auth.ts", args: ["${sessionId}::uuid", "true"] },
      { file: "auth.ts", args: ["${sessionId}::uuid"] },
    ]);
  });

  const changes = [
    ["모든 기기 로그아웃", 401, "UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL"],
    ["필수 동의 철회", 403, `INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at)
      SELECT $1,max(sequence)+1,'terms',$2,'withdraw',clock_timestamp() FROM user_consent_events WHERE user_id=$1`],
    ["계정 정지", 401, "UPDATE users SET disabled_at=clock_timestamp() WHERE id=$1"],
    ["세션 교체", 401, "UPDATE seller_sessions SET replaced_at=clock_timestamp(),replaced_by_session_id=$2 WHERE id=$1"],
  ] as const;

  it.each(changes)("%s와 읽기·저장이 두 순서로 겹쳐도 이후 요청은 거부한다", async (name, deniedStatus, change) => {
    const revoker = new pgDriver.Client({ connectionString: pg.adminUrl });
    await revoker.connect();
    const revokerPid = (await revoker.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    try {
      for (const reading of [true, false]) for (const requestFirst of [true, false]) {
        const who = await makeOwner();
        const replacement = name === "세션 교체" ? await pg.login(who.label) : undefined;
        const auth = sessions(), held = requestFirst ? holdAuthentication(auth) : undefined;
        await withHttp(async send => {
          const request = (owner: Owner = who) => reading
            ? send("/session", { headers: { cookie: owner.cookie } })
            : send("/seller/business-name", storeName(owner.cookie, owner.csrf));
          const pending: Promise<unknown>[] = [];
          const changeAccess = async () => {
            await revoker.query("SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", [who.userId]);
            const args = replacement ? [who.sessionId, replacement.sessionId]
              : name === "필수 동의 철회" ? [who.userId, pg.manifest.documents.terms.version] : [who.userId];
            expect((await revoker.query(change, args)).rowCount).toBeGreaterThan(0);
          };
          await revoker.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
          try {
            if (held) {
              const requestRun = request();
              pending.push(requestRun);
              const pid = await entered(held.checked, requestRun);
              const revoke = changeAccess();
              pending.push(revoke);
              await waitForBlock(pid, reading ? "%clock_timestamp()%" : "%FOR NO KEY UPDATE%");
              held.release();
              expect((await requestRun).status).toBe(200);
              await revoke;
              await revoker.query("COMMIT");
            } else {
              await changeAccess();
              const requestRun = request();
              pending.push(requestRun);
              await waitForBlock(revokerPid, reading ? "%so_assert_auth_read%" : "%so_assert_auth_access%");
              await revoker.query("COMMIT");
              // Account suspension can be detected at lookup or inside the guard, depending on timing.
              expect((await requestRun).status).toBe(name === "계정 정지" ? 403 : deniedStatus);
            }
            const late = await request();
            expect(late.status).toBe(deniedStatus);
            await late.body?.cancel();
            if (replacement) expect((await request({ ...who, ...replacement, cookie: `so_session=${replacement.token}` })).status).toBe(200);
          } finally {
            held?.release();
            // Release the revocation transaction before waiting for any HTTP requests it blocked.
            await revoker.query("ROLLBACK");
            await Promise.allSettled(pending);
          }
        }, auth);
      }
    } finally { await revoker.end(); }
  });

  it("실제 HTTP 로그아웃은 이미 확인한 읽기를 기다리고 뒤에 온 읽기를 거부한다", async () => {
    const who = await makeOwner(), auth = sessions();
    const held = holdAuthentication(auth, (_tx, _credential, access) => access === "read");
    await withHttp(async send => {
      const readSession = () => send("/session", { headers: { cookie: who.cookie } });
      const firstRead = readSession();
      let logout: Promise<Response> | undefined;
      try {
        const pid = await entered(held.checked, firstRead);
        logout = send("/auth/logout", { method: "POST", headers: {
          cookie: who.cookie, origin: base, "x-csrf-token": who.csrf, "idempotency-key": randomUUID(),
        } });
        await waitForBlock(pid, "%so_logout_owner_session%");
        held.release();
        expect((await firstRead).status).toBe(200);
        expect((await logout).status).toBe(204);
        expect((await readSession()).status).toBe(401);
        expect((await send("/seller/business-name", storeName(who.cookie, who.csrf))).status).toBe(401);
      } finally {
        held.release();
        await Promise.allSettled([firstRead, logout]);
      }
    }, auth);
  });

  it("읽기·저장과 대표 변경이 겹쳐도 DB가 기존 세션의 대표 변경을 fk_253으로 막는다", async () => {
    const closer = new pgDriver.Client({ connectionString: pg.adminUrl });
    await closer.connect();
    try {
      for (const requestFirst of [true, false]) {
        const who = await makeOwner(), next = await pg.signupSource();
        const auth = sessions(), held = requestFirst ? holdAuthentication(auth) : undefined;
        await withHttp(async send => {
          const readSession = () => send("/session", { headers: { cookie: who.cookie } });
          const write = () => send("/seller/business-name", storeName(who.cookie, who.csrf));
          const attempts: Promise<Response>[] = [];
          const transfer = async () => {
            await closer.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
            expect((await closer.query("UPDATE sellers SET owner_user_id=$1 WHERE id=$2", [next.userId, who.sellerId])).rowCount).toBe(1);
          };
          try {
            if (held) {
              attempts.push(readSession());
              await entered(held.checked, attempts[0]!);
              await transfer();
              attempts.push(write());
            } else {
              await transfer();
              attempts.push(readSession(), write());
            }
            await expect(closer.query("COMMIT")).rejects.toMatchObject({ code: "23503", constraint: "fk_253" });
            held?.release();
            expect((await Promise.all(attempts)).map(response => response.status)).toEqual([200, 200]);
            expect((await send("/session", { headers: { cookie: `so_session=${next.token}` } })).status).toBe(401);
          } finally {
            held?.release();
            await closer.query("ROLLBACK");
            await Promise.allSettled(attempts);
          }
        }, auth);
      }
    } finally { await closer.end(); }
  });

  it.each(["읽기", "저장"])("실제 DB 시계로 만료되면 이후 %s는 세션을 거부한다", async kind => {
    const who = await makeOwner(), auth = sessions(), held = holdAuthentication(auth);
    await withHttp(async send => {
      // Only seed the short TTL in the isolated fixture. The request transactions use the guarded sessions normally.
      await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
      try {
        await pg.setup.query("UPDATE seller_sessions SET expires_at=clock_timestamp()+interval '2 seconds' WHERE id=$1", [who.sessionId]);
        await pg.setup.query("COMMIT");
      } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
      const request = () => kind === "읽기" ? send("/session", { headers: { cookie: who.cookie } })
        : send("/seller/business-name", storeName(who.cookie, who.csrf));
      const earlier = request();
      try {
        await entered(held.checked, earlier);
        await pg.setup.query(`SELECT pg_sleep(greatest(0,extract(epoch FROM expires_at-clock_timestamp()))+0.01)
          FROM seller_sessions WHERE id=$1`, [who.sessionId]);
        held.release();
        expect((await earlier).status).toBe(200);
        expect((await request()).status).toBe(401);
      } finally {
        held.release();
        await Promise.allSettled([earlier]);
      }
    }, auth);
  });

  it("로그인 두 건, 대표 HTTP 저장, 대표 인증 없는 송장 저장이 실제 잠금을 잡고 겹쳐도 모두 끝난다", async () => {
    const who = await makeOwner();
    const app = new pgDriver.Client({ connectionString: pg.appUrl });
    await app.connect();
    const [supplier, product, option, source] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const shop = { seller: who.sellerId, user: who.userId, supplier, product, option, source } as unknown as Who;
    const orders = bench(pg.setup, app);
    const issued = Promise.withResolvers<number>(), release = Promise.withResolvers<void>();
    const login = new LocalIdentityLogin(pg.db, pg.manifest);
    const create = login.source.create;
    let first = true;
    vi.spyOn(login.source, "create").mockImplementation(async (...args) => {
      if (first) {
        first = false;
        issued.resolve(await backend(args[0]));
        await release.promise;
      }
      return create(...args);
    });
    try {
      await pg.setup.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성 공급처','supplier','합성','manual','manual','합성')", [supplier, who.sellerId]);
      await pg.setup.query("INSERT INTO products(id,seller_id,name,default_supplier_id) VALUES($1,$2,'합성 상품',$3)", [product, who.sellerId, supplier]);
      await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) VALUES($1,$2,$3,'합성 옵션')", [option, who.sellerId, product]);
      await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성 판매')", [source, who.sellerId]);
      await pg.setup.query("COMMIT");
      await orders.load();
      const order = await orders.make(shop, "manual", "발주전송됨");
      await app.query("BEGIN; SET LOCAL lock_timeout='3s'");
      await sellerContext(app, shop);
      await roots(app, order.item);
      await orders.ship(app, shop, order.run, new Date(Date.now() - 3600_000));

      class OrderLockingCommands extends Commands {
        override async execute(...args: Parameters<Commands["execute"]>) {
          await sql`select so_lock_mutation_roots(ARRAY['order_items'], ARRAY[${order.item}::uuid])`.execute(args[0].tx);
          return super.execute(...args);
        }
      }
      const auth = sessions();
      await withHttp(async send => {
        const firstLogin = login.login(who.label);
        const pending: Promise<unknown>[] = [firstLogin];
        try {
          const loginPid = await entered(issued.promise, firstLogin);
          const save = send("/seller/business-name", storeName(who.cookie, who.csrf));
          pending.push(save);
          await waitForBlock(loginPid, "%so_assert_auth_access%");
          const secondLogin = login.login(who.label);
          pending.push(secondLogin);
          void secondLogin.catch(() => {});
          // PostgreSQL can queue the second login behind the already waiting owner write.
          await waitForBlock(null, '%from "users"%for%update%');
          // Deferred shipment FKs require KEY SHARE on users and must finish while the first login holds its lock.
          await app.query("COMMIT");
          release.resolve();
          expect((await firstLogin).kind).toBe("owner");
          expect((await secondLogin).kind).toBe("owner");
          expect((await save).status).toBe(200);
          expect((await pg.setup.query("SELECT id FROM shipments WHERE fulfillment_id=$1", [order.run])).rowCount).toBe(1);
        } finally {
          release.resolve();
          await app.query("ROLLBACK");
          await Promise.allSettled(pending);
        }
      }, auth, new OwnerApi(pg.db, auth, new OrderLockingCommands()));
    } finally {
      await pg.setup.query("ROLLBACK");
      await app.end();
    }
  });

  it("계정 종료가 먼저 잠그면 뒤따르는 로그인이 새 원인 거래나 세션을 남기지 않는다", async () => {
    const who = await makeOwner(), policy = await policyOf(pg.setup);
    const counts = async () => (await pg.setup.query(`SELECT
      (SELECT count(*)::int FROM seller_sessions WHERE user_id=$1) sessions,
      (SELECT count(*)::int FROM local_identity_verifications WHERE user_id=$1) verifications,
      (SELECT count(*)::int FROM oidc_login_transactions WHERE verified_user_id=$1) trades`, [who.userId])).rows[0];
    const before = await counts();
    const closer = new pgDriver.Client({ connectionString: pg.adminUrl });
    await closer.connect();
    let loggingIn: ReturnType<LocalIdentityLogin["login"]> | undefined;
    try {
      const pid = (await closer.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      await closer.query("BEGIN");
      await closeAccount(closer, { user: who.userId, seller: who.sellerId, connection: who.connectionId, session: who.sessionId, kind: "owner", policy });
      loggingIn = new LocalIdentityLogin(pg.db, pg.manifest).login(who.label);
      void loggingIn.catch(() => {});
      await waitForBlock(pid, '%from "users"%');
      await closer.query("COMMIT");
      await expect(loggingIn).rejects.toMatchObject({ code: "OWNER_REQUIRED" });
      expect(await counts()).toEqual(before);
    } finally {
      await closer.query("ROLLBACK");
      await Promise.allSettled([loggingIn]);
      await closer.end();
    }
  });

  it("동의 증명은 외래 키가 잡는 users의 KEY SHARE와 함께 끝난다", async () => {
    const proof = await pg.signupSource();
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SELECT id FROM users WHERE id=$1 FOR KEY SHARE", [proof.userId]);
      await pg.db.transaction().execute(async tx => {
        await sql`set local lock_timeout='1s'`.execute(tx);
        const repository = new ConsentRepository();
        const session = await repository.identify(tx, proof, pg.manifest);
        await repository.documents(tx, session);
        expect(session.id).toBe(proof.sessionId);
      });
    } finally { await pg.setup.query("ROLLBACK"); }
  });

  it("홈 초기 조회 네 건이 모두 인증을 마치고 멈춰 있어도 같은 판매자의 HTTP 저장이 끝난다", async () => {
    const who = await makeOwner(), auth = sessions(), authorize = auth.authenticate.bind(auth);
    const allChecked = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const reads = new Set<string>(), maxConnections = pg.pool.options.max;
    pg.pool.options.max = 6;
    vi.spyOn(auth, "authenticate").mockImplementation(async (...args) => {
      const principal = await authorize(...args);
      const access = args[2];
      if (access && access !== "write") {
        reads.add(access);
        if (reads.size === 4) allChecked.resolve();
        await release.promise;
      }
      return principal;
    });
    try {
      await withHttp(async send => {
        const active = ["/seller/business-name", "/dashboard", "/products", "/home/summary"]
          .map(path => send(path, { headers: { cookie: who.cookie } }));
        try {
          await entered(allChecked.promise, Promise.race(active));
          expect(reads).toEqual(new Set(["read", "getDashboard", "listProducts", "getHomeSummary"]));
          const saved = await send("/seller/business-name", storeName(who.cookie, who.csrf));
          expect(saved.status).toBe(200);
          release.resolve();
          expect((await Promise.all(active)).map(response => response.status)).toEqual([200, 200, 200, 200]);
        } finally {
          release.resolve();
          await Promise.allSettled(active);
        }
      }, auth);
    } finally { pg.pool.options.max = maxConnections; }
  });

  it("재동의에서 필수 동의를 거절하면 실제 40001을 받은 홈 요청을 새 transaction에서 다시 확인해 거부한다", async () => {
    const who = await makeOwner(), auth = sessions();
    const next = syntheticManifest("local-test-refusal");
    await pg.activate(next);
    const proof = await pg.reconsentSource(who.userId, next);
    expect(proof.kind).toBe("reconsent");
    await pg.activate(pg.manifest);

    const observed = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const authorize = auth.authenticate.bind(auth), attempts: string[] = [], errors: unknown[] = [];
    vi.spyOn(auth, "authenticate").mockImplementation(async (...args) => {
      attempts.push((await sql<{ xid: string }>`select pg_current_xact_id()::text as xid`.execute(args[0])).rows[0]!.xid);
      if (attempts.length === 1) {
        observed.resolve();
        await release.promise;
      }
      try { return await authorize(...args); }
      catch (error) { errors.push(error); throw error; }
    });
    await withHttp(async send => {
      const pending = send("/home/summary", { headers: { cookie: who.cookie } });
      try {
        await entered(observed.promise, pending);
        const refusal = await send("/auth/reconsents", {
          method: "POST",
          headers: { cookie: `so_reconsent=${proof.token}`, origin: base, "x-reconsent-csrf-token": proof.csrf,
            "idempotency-key": randomUUID(), "content-type": "application/json" },
          body: JSON.stringify({ termsVersion: pg.manifest.documents.terms.version, termsAccepted: false,
            privacyPolicyVersion: pg.manifest.documents.privacyPolicy.version, privacyPolicyAccepted: true }),
        });
        expect(refusal.status, await refusal.clone().text()).toBe(422);
        expect(await refusal.json()).toMatchObject({ code: "RECONSENT_CONSENT_REQUIRED" });
        release.resolve();
        const denied = await pending;
        expect(denied.status).toBe(403);
        expect(await denied.json()).toMatchObject({ code: "RECONSENT_REQUIRED" });
        expect(errors).toMatchObject([{ code: "40001" }, { code: "RECONSENT_REQUIRED" }]);
        expect(attempts).toHaveLength(2);
        expect(new Set(attempts).size).toBe(2);
        expect((await pg.setup.query("SELECT 1 FROM read_snapshots WHERE seller_id=$1", [who.sellerId])).rowCount).toBe(0);
      } finally {
        release.resolve();
        await Promise.allSettled([pending]);
      }
    }, auth);
  });

  it("실제 교착으로 40P01을 받은 홈 읽기는 재시도 때 그 사이 끝난 회수를 다시 확인한다", async () => {
    const who = await makeOwner(), auth = sessions(), authorize = auth.authenticate.bind(auth);
    const held = Promise.withResolvers<number>(), release = Promise.withResolvers<void>(), revoked = Promise.withResolvers<void>();
    const errors: unknown[] = [];
    let attempts = 0;
    vi.spyOn(auth, "authenticate").mockImplementation(async (...args) => {
      const tx = args[0];
      if (++attempts === 1) {
        // Add an isolated test lock to form a real cycle with the production auth gate.
        await sql`select pg_advisory_xact_lock(390, 1)`.execute(tx);
        held.resolve(await backend(tx));
        await release.promise;
      }
      try { return await authorize(...args); }
      catch (error) {
        errors.push(error);
        if (attempts === 1) await revoked.promise;
        throw error;
      }
    });
    const revoker = new pgDriver.Client({ connectionString: pg.adminUrl });
    await revoker.connect();
    try {
      await withHttp(async send => {
        const pending = send("/home/summary", { headers: { cookie: who.cookie } });
        let wait: Promise<unknown> | undefined;
        try {
          const pid = await entered(held.promise, pending);
          await revoker.query("BEGIN; SET LOCAL deadlock_timeout='5s'; SET LOCAL ROLE sellerorder_owner");
          await revoker.query("SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", [who.userId]);
          await revoker.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [who.sessionId]);
          wait = revoker.query("SELECT pg_advisory_xact_lock(390, 1)");
          await waitForBlock(pid, "%pg_advisory_xact_lock(390, 1)%");
          release.resolve();
          await wait;
          await revoker.query("COMMIT");
          revoked.resolve();
          const denied = await pending;
          expect(denied.status).toBe(401);
          expect(await denied.json()).toMatchObject({ code: "UNAUTHENTICATED" });
          expect(errors).toMatchObject([{ code: "40P01" }, { code: "UNAUTHENTICATED" }]);
          expect(attempts).toBe(2);
        } finally {
          release.resolve();
          revoked.resolve();
          await Promise.allSettled([pending, wait]);
          await revoker.query("ROLLBACK");
        }
      }, auth);
    } finally { await revoker.end(); }
  });
});
