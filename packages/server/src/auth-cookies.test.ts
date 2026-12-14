import { describe, expect, it } from "vitest";
import { newSessionToken, sessionCookie, sessionCsrf, serializeSessionCookie } from "./auth-cookies.ts";
import { randomUUID } from "node:crypto";
import { ConsentManifest } from "./consent-manifest.ts";

describe("세션 비밀·동의 문서 snapshot", () => {
  it("CSRF는 세션 비밀로부터 안정적으로 계산하며 다른 세션과 섞이지 않는다", () => {
    const user = randomUUID(), first = newSessionToken(user), second = newSessionToken(user);
    expect(sessionCsrf(first)).toBe(sessionCsrf(first)); expect(sessionCsrf(first)).not.toBe(sessionCsrf(second));
    expect(sessionCsrf(first)).not.toContain(first.split(".")[1]);
    expect(serializeSessionCookie("owner", first, new Date())).toContain("Path=/v1; HttpOnly; SameSite=Lax;");
    expect(serializeSessionCookie("owner", first, new Date())).toMatch(/; Secure$/);
  });
  it("중복 쿠키와 selector만 있는 쿠키를 거절하고 종류별 쿠키는 분리한다", () => {
    const token = newSessionToken(randomUUID());
    const request = (cookie: string) => new Request("http://127.0.0.1/v1", { headers: { cookie } });
    expect(() => sessionCookie(request(`so_signup=${token}; so_signup=${token}`), "signup")).toThrow("SIGNUP_SESSION_INVALID");
    expect(() => sessionCookie(request(`so_signup=${randomUUID()}`), "signup")).toThrow("SIGNUP_SESSION_INVALID");
    expect(sessionCookie(request(`so_signup=${token}`), "owner")).toBeUndefined();
  });
  it("문서 본문·판·필수 여부는 한 번 검증한 불변 snapshot이며 digest에 함께 묶인다", () => {
    const documents = { terms: { version: "v1", content: "합성 약관", required: true as const }, privacyPolicy: { version: "v1", content: "합성 방침", required: true as const }, productUpdates: { version: "v1", content: "합성 선택 안내", required: false as const } };
    const one = new ConsentManifest("시험", documents);
    documents.terms.content = "입력 원본 수정";
    expect(one.documents.terms.content).toBe("합성 약관");
    expect(() => { one.documents.terms.content = "발급 뒤 수정"; }).toThrow();
    expect(new ConsentManifest("시험", documents).digest).not.toBe(one.digest);
  });
});
