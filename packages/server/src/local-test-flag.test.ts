import { describe, expect, it } from "vitest";
import { parseLocalTestLoginFlag } from "./local-test-flag.ts";
import { localTestLoginConfigured } from "./local-test-login.ts";

describe("기동·앱의 단일 플래그 해석", () => {
  it("미설정·빈값·false는 off, 정확한 true만 on이다", () => {
    for (const [value, expected] of [[undefined, false], ["", false], ["false", false], ["true", true]] as const) {
      expect(parseLocalTestLoginFlag(value)).toBe(expected);
      expect(localTestLoginConfigured({ NODE_ENV: "development", EXTERNAL_SERVICES_MODE: "mock", LOCAL_TEST_LOGIN_ENABLED: value })).toBe(expected);
    }
  });
  it("다른 값은 기동용 parser가 거절하고 앱에서는 fail-closed한다", () => {
    for (const value of ["TRUE", "FALSE", "1", "yes", " true", "true ", "null"]) {
      expect(() => parseLocalTestLoginFlag(value)).toThrow();
      expect(localTestLoginConfigured({ NODE_ENV: "development", EXTERNAL_SERVICES_MODE: "mock", LOCAL_TEST_LOGIN_ENABLED: value })).toBe(false);
    }
  });
});
