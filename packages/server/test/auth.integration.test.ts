import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { authFixture, syntheticManifest } from "./auth-fixture.ts";
import { routeSellerAuth, SellerAuthApi } from "../src/seller-auth-api.ts";
import { ConsentRepository } from "../src/consent-repository.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";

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
    vi.spyOn(sessions, "authenticate").mockImplementation(async (tx, credential) => {
      await slowAuthentication(tx, "/v1/session");
      return authenticate(tx, credential);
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
