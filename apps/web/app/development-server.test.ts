import { afterEach, describe, expect, it, vi } from "vitest";
import type { createDb } from "@sellerorder/db";
import next from "next";
import { startDevelopmentWeb } from "../development-server.ts";
import { localTestConsentManifest } from "../../../packages/server/src/local-test-consents.ts";

vi.mock("next", () => ({ default: vi.fn(() => { throw new Error("시험용 Next 준비 경계"); }) }));
afterEach(() => vi.clearAllMocks());

function options(nodeEnv: string | undefined) {
  return { port: 0, hostname: "127.0.0.1", env: { NODE_ENV: nodeEnv } as NodeJS.ProcessEnv,
    db: {} as ReturnType<typeof createDb>, manifest: localTestConsentManifest(), login: { login: vi.fn() } };
}

describe("개발 웹 기동 환경 경계(인프로세스)", () => {
  it.each(["production", "test", undefined, ""])("NODE_ENV=%s이면 Next 생성 전에 거부한다", async nodeEnv => {
    const input = options(nodeEnv);
    await expect(startDevelopmentWeb(input)).rejects.toThrow("개발 웹은 development와 실제 127.0.0.1 바인딩만 허용합니다.");
    expect(next).not.toHaveBeenCalled(); expect(input.login.login).not.toHaveBeenCalled();
  });
  it("development에서는 같은 모의 Next 준비 경계까지 도달한다", async () => {
    await expect(startDevelopmentWeb(options("development"))).rejects.toThrow("시험용 Next 준비 경계");
    expect(next).toHaveBeenCalledOnce();
  });
});
