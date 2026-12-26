import { execFileSync, spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assertWorkerStartup, externalMode, formatChecks, inspectLocalData } from "./local-safety.ts";
import { localSecretStore } from "./secrets.ts";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const sentinel = ["synthetic", "redaction", "sentinel"].join("-");
let folder: string;
let root: string;
let env: Record<string, string>;
let inventory: Record<string, unknown>;
const state = { included: false, snapshots: false, commandFailure: false, namedVolume: false, portMismatch: false };

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), "sellerorder-f4a-")));
  root = join(folder, "data");
  await mkdir(root, { mode: 0o700 });
  for (const role of ["pgdata", "files", "exports", "temporary"]) await mkdir(join(root, role), { mode: 0o700 });
  env = {
    NODE_ENV: "development", EXTERNAL_SERVICES_MODE: "real", WORKER_HOST: "127.0.0.1", POSTGRES_PORT: "17432",
    DATABASE_URL: "postgres://sellerorder:sellerorder-local-only@127.0.0.1:17432/sellerorder_verify_local?sslmode=disable",
    LOCAL_DATA_ROOT: root, LOCAL_SECRET_FILE: join(root, "sellerorder-local-secrets.json"), LOCAL_DATA_INVENTORY: join(root, "sellerorder-local-inventory.json"),
  };
  inventory = {
    version: 1, storageRoot: root, volumeUUID: "fixture-volume",
    paths: Object.fromEntries(["pgdata", "files", "exports", "temporary"].map((role) => [role, join(root, role)])),
    review: { reviewer: "합성 시험", reviewedAt: "2026-01-01T00:00:00Z", syncExcluded: true, externalBackupsExcluded: true, pastCopiesUnrestorable: true, evidenceFile: join(root, "sellerorder-local-evidence.md") },
    pastCopies: [],
  };
  await writeFile(env.LOCAL_SECRET_FILE!, JSON.stringify({ TOSS_ACCESS_KEY: sentinel, TOSS_SECRET_KEY: sentinel }), { mode: 0o600 });
  await writeFile(env.LOCAL_DATA_INVENTORY!, JSON.stringify(inventory), { mode: 0o600 });
  await writeFile(join(root, "sellerorder-local-evidence.md"), "합성 관측·수동 검증 fixture. 실제 볼륨 검증이 아님.", { mode: 0o600 });
  Object.assign(state, { included: false, snapshots: false, commandFailure: false, namedVolume: false, portMismatch: false });
});

afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

// OS 관측만 주입한다. 비밀·파일·권한 검사는 실제 임시 파일로 실행한다.
async function run(program: string, args: string[], input?: string): Promise<string> {
  if (state.commandFailure) throw new Error(sentinel);
  if (program.endsWith("plutil")) return input!;
  if (program.endsWith("diskutil")) return args[0] === "info"
    ? JSON.stringify({ MountPoint: "/Volumes/fixture", FilesystemType: "apfs", Encryption: true, EncryptionThisVolumeProper: true, VolumeUUID: "fixture-volume" })
    : JSON.stringify({ Snapshots: state.snapshots ? [{}] : [] });
  if (program.endsWith("tmutil")) return args[0] === "isexcluded"
    ? JSON.stringify(args.slice(2).map((Path) => ({ Path, IsExcluded: state.included ? 0 : 1 })))
    : "Snapshots for volume group containing disk /Volumes/fixture:\n";
  if (program === "docker") {
    if (args[0] === "context") return JSON.stringify("unix:///synthetic/docker.sock");
    if (args[0] === "ps") return "abcdef123456\n";
    if (args[2]?.includes("Mounts")) return JSON.stringify([{ Type: state.namedVolume ? "volume" : "bind", Source: join(root, "pgdata"), Destination: "/var/lib/postgresql/data" }]);
    return JSON.stringify([{ HostIp: "127.0.0.1", HostPort: state.portMismatch ? "17499" : "17432" }]);
  }
  throw new Error("알 수 없는 합성 명령");
}

const inspect = () => inspectLocalData(env, { run, platform: "darwin", requireDatabase: true });

describe("로컬 비밀·실데이터 경계", () => {
  it("모의 모드는 비밀·OS 관측 없이 시작하고 알 수 없는 모드는 거부한다", async () => {
    await expect(assertWorkerStartup({ EXTERNAL_SERVICES_MODE: "mock" })).resolves.toBeUndefined();
    expect(externalMode({})).toBe("mock");
    expect(() => externalMode({ EXTERNAL_SERVICES_MODE: "raeel" })).toThrow("LOCAL_MODE");
  });

  it("모든 전제가 충족된 합성 관측을 통과하고 getSecret은 worker 메모리에 값을 반환한다", async () => {
    const checks = await inspect();
    expect(checks.filter((check) => !check.ok)).toEqual([]);
    expect(await localSecretStore(env.LOCAL_SECRET_FILE!, root, repository).getSecret("TOSS_ACCESS_KEY")).toBe(sentinel);
    expect(formatChecks(checks)).not.toContain(sentinel);
  });

  it.each(["included", "snapshots", "commandFailure", "namedVolume", "portMismatch"] as const)("%s 상태는 시작 조건을 통과하지 못하고 원문 오류를 숨긴다", async (key) => {
    state[key] = true;
    const checks = await inspect();
    expect(checks.some((check) => !check.ok)).toBe(true);
    expect(formatChecks(checks)).not.toContain(sentinel);
  });

  it("파일 644·심볼릭 링크·누락 비밀·잘못된 JSON을 값 출력 없이 거부한다", async () => {
    const store = localSecretStore(env.LOCAL_SECRET_FILE!, root, repository);
    await chmod(env.LOCAL_SECRET_FILE!, 0o644);
    await expect(store.getSecret("TOSS_ACCESS_KEY")).rejects.toThrow("LOCAL_PRIVATE_FILE");
    await chmod(env.LOCAL_SECRET_FILE!, 0o600);
    const alias = join(root, "alias.json");
    await symlink(env.LOCAL_SECRET_FILE!, alias);
    await expect(localSecretStore(alias, root, repository).getSecret("TOSS_ACCESS_KEY")).rejects.toThrow("LOCAL_PRIVATE_FILE");
    await writeFile(env.LOCAL_SECRET_FILE!, JSON.stringify({ TOSS_ACCESS_KEY: "" }));
    await expect(store.getSecret("TOSS_ACCESS_KEY")).rejects.toThrow("LOCAL_SECRET_MISSING");
    await writeFile(env.LOCAL_SECRET_FILE!, sentinel);
    await expect(store.getSecret("TOSS_ACCESS_KEY")).rejects.toThrow("LOCAL_SECRET_FORMAT");
    expect(formatChecks(await inspect())).not.toContain(sentinel);
    await mkdir(join(folder, ".git"));
    await expect(store.getSecret("TOSS_ACCESS_KEY")).rejects.toThrow("LOCAL_PRIVATE_FILE");
  });

  it("저장소 안 비밀·환경변수 비밀·검증 누락·D+7 초과를 거부한다", async () => {
    await expect(localSecretStore(env.LOCAL_SECRET_FILE!, root, folder).getSecret("TOSS_ACCESS_KEY")).rejects.toThrow("LOCAL_PRIVATE_FILE");
    env.TOSS_SECRET_KEY = sentinel;
    expect((await inspect()).find((check) => check.name === "환경변수 비밀 금지")?.ok).toBe(false);
    delete env.TOSS_SECRET_KEY;
    inventory.review = {};
    await writeFile(env.LOCAL_DATA_INVENTORY!, JSON.stringify(inventory));
    expect((await inspect()).find((check) => check.name === "동기화·외장 백업·과거 사본")?.ok).toBe(false);
    inventory.review = { reviewer: "합성 시험", reviewedAt: "2026-01-01T00:00:00Z", syncExcluded: true, externalBackupsExcluded: true, pastCopiesUnrestorable: true, evidenceFile: join(root, "sellerorder-local-evidence.md") };
    inventory.pastCopies = [{ originalDeadline: "2026-01-01T00:00:00Z", removedAt: "2026-01-09T00:00:00Z", restoreImpossibleVerifiedAt: "2026-01-09T00:00:00Z" }];
    await writeFile(env.LOCAL_DATA_INVENTORY!, JSON.stringify(inventory));
    expect(formatChecks(await inspect())).toContain("LOCAL_COPY_DEADLINE");
  });

  it("실제 worker 프로세스가 누락 설정에서 포트를 열지 않고 exit 1로 종료한다", () => {
    const result = spawnSync(process.execPath, ["apps/worker/src/main.ts"], {
      cwd: repository, env: { PATH: process.env.PATH, NODE_ENV: "development", WORKER_HOST: "127.0.0.1", EXTERNAL_SERVICES_MODE: "real", WORKER_PORT: "0", TOSS_SECRET_KEY: sentinel }, encoding: "utf8", timeout: 15_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("LOCAL_REAL_DATA_REFUSED");
    expect(result.stdout).not.toContain("worker started");
    expect(result.stderr).not.toContain(sentinel);
  });

  it("web에서 정적·동적 worker import와 re-export는 ESLint가 거부한다", async () => {
    // 저장소 설정을 한 번만 읽고 네 코드를 따로 검사한다. 코드마다 ESLint 프로세스를 띄우면 CI에서 5초를 넘는다.
    const eslint = new ESLint({ cwd: repository });
    for (const [code, rule] of [
      ['import { localSecretStore } from "../../worker/src/secrets.ts"; void localSecretStore;', "no-restricted-imports"],
      ['export { localSecretStore } from "../../worker/src/secrets.ts";', "no-restricted-imports"],
      ['void import("../../worker/src/secrets.ts");', "no-restricted-syntax"],
      ['const source = "../../worker/src/secrets.ts"; void import(source);', "no-restricted-syntax"],
    ] as const) {
      const results = await eslint.lintText(code, { filePath: "apps/web/src/boundary-check.ts" });
      const errors = results.flatMap((result) => result.messages).filter((message) => message.severity === 2).map((message) => message.ruleId);
      expect(errors, code).toContain(rule);
    }
    expect(execFileSync("git", ["check-ignore", "apps/worker/sellerorder-local-secrets.json"], { cwd: repository, encoding: "utf8" }).trim()).toBe("apps/worker/sellerorder-local-secrets.json");
  });
});
