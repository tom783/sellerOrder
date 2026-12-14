import { describe, expect, it } from "vitest";
import { localAuthDatabaseUrl, localTestConsentManifest } from "./local-test-consents.ts";

const configured = { NODE_ENV: "development", LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock", POSTGRES_PORT: "17432",
  DATABASE_URL: "postgres://synthetic@127.0.0.1:17432/sellerorder_verify_local?sslmode=disable" };
describe("명시 합성 동의판 준비 경계", () => {
  it("개발·명시 플래그·mock·동일 loopback 포트·격리 DB가 모두 일치해야 한다", () => {
    expect(localAuthDatabaseUrl(configured)).toBe(configured.DATABASE_URL);
    for (const override of [{ NODE_ENV: "production" }, { LOCAL_TEST_LOGIN_ENABLED: "" }, { EXTERNAL_SERVICES_MODE: "real" }, { EXTERNAL_SERVICES_MODE: "" },
      { POSTGRES_PORT: "17433" }, { GOOGLE_CLOUD_PROJECT: "synthetic" }, { DATABASE_URL: "postgres://synthetic@db.example.test:17432/sellerorder_verify_local" },
      { DATABASE_URL: "postgres://synthetic@127.0.0.1:17432/sellerorder" },
      { DATABASE_URL: `${configured.DATABASE_URL}&host=external.example.test` }]) {
      expect(() => localAuthDatabaseUrl({ ...configured, ...override })).toThrow();
    }
  });
  it("본문과 문서판은 실제 약관과 구별되는 local-test 불변 snapshot이다", () => {
    const manifest = localTestConsentManifest();
    expect(manifest.revision).toMatch(/^local-test:/);
    for (const document of Object.values(manifest.documents)) {
      expect(document.version).toMatch(/^local-test-/); expect(document.content).toContain("합성 시험용"); expect(Object.isFrozen(document)).toBe(true);
    }
  });
});
