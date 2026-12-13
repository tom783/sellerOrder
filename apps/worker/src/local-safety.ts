import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { assertOutsideGit, canonicalDirectory, isWithin, localSecretStore, LocalSafetyError, readPrivateFile, SECRET_NAMES } from "./secrets.ts";
import type { SecretStore } from "./secrets.ts";

const exec = promisify(execFile);
const observerEnv = () => ({ PATH: process.env.PATH, HOME: process.env.HOME });
const repository = fileURLToPath(new URL("../../../", import.meta.url));
const roles = ["pgdata", "files", "exports", "temporary"] as const;
type Environment = Record<string, string | undefined>;
type Command = (command: string, args: string[], input?: string) => Promise<string>;
export type Check = { name: string; ok: boolean; detail: string };

// 자식 프로세스의 stderr·예외는 비밀이나 경로를 포함할 수 있어 그대로 출력하지 않는다.
const command: Command = async (program, args) => {
  const { stdout } = await exec(program, args, { timeout: 10_000, maxBuffer: 1024 * 1024, env: observerEnv() });
  return stdout;
};

async function plist(program: string, args: string[], run: Command): Promise<Record<string, unknown>> {
  const xml = await run(program, args);
  return JSON.parse(await run("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], xml)) as Record<string, unknown>;
}

// execFile의 stdin에 plist만 전달한다. 자식 환경에는 비밀과 앱 설정을 물려주지 않는다.
const macCommand: Command = async (program, args, input) => {
  if (input === undefined) return command(program, args);
  return new Promise((resolve, reject) => {
    const child = execFile(program, args, { timeout: 10_000, maxBuffer: 1024 * 1024, env: observerEnv() }, (error, stdout) => {
      if (error) reject(new Error("관측 명령 실패"));
      else resolve(stdout);
    });
    child.stdin?.on("error", reject);
    child.stdin?.end(input);
  });
};

export function externalMode(env: Environment): "mock" | "real" {
  const mode = env.EXTERNAL_SERVICES_MODE || "mock";
  if (mode !== "mock" && mode !== "real") throw new LocalSafetyError("LOCAL_MODE", "EXTERNAL_SERVICES_MODE은 mock 또는 real이어야 합니다.");
  return mode;
}

export async function inspectLocalData(env: Environment, options: { run?: Command; platform?: string; repository?: string; requireDatabase?: boolean } = {}): Promise<Check[]> {
  const checks: Check[] = [];
  const run = options.run ?? macCommand;
  const repo = await realpath(options.repository ?? repository);
  async function check(name: string, inspect: () => Promise<string>) {
    try { checks.push({ name, ok: true, detail: await inspect() }); }
    catch (error) {
      checks.push({ name, ok: false, detail: error instanceof LocalSafetyError ? error.message : "관측 실패 또는 설정 누락. docs/LOCAL.md의 점검 절차를 확인하세요." });
    }
  }
  const require = (ok: unknown, code: string, message: string) => {
    if (!ok) throw new LocalSafetyError(code, message);
  };
  await check("실행 환경", async () => {
    require((options.platform ?? process.platform) === "darwin" && env.NODE_ENV === "development"
      && env.WORKER_HOST === "127.0.0.1", "LOCAL_RUNTIME", "실데이터는 macOS development·WORKER_HOST=127.0.0.1에서만 허용합니다.");
    require(!env.DOCKER_HOST && !env.DOCKER_CONTEXT, "LOCAL_DOCKER_CONTEXT", "실데이터 점검은 Docker 기본 로컬 컨텍스트만 사용합니다. DOCKER_HOST·DOCKER_CONTEXT 재정의를 해제하세요.");
    return "macOS 로컬 전용";
  });
  await check("환경변수 비밀 금지", async () => {
    require(!SECRET_NAMES.some((name) => env[name]), "LOCAL_ENV_SECRET", "토스 비밀 값은 환경변수에 넣지 말고 worker 전용 비밀 파일에 보관하세요.");
    return "토스 비밀 환경변수 없음";
  });
  let root = "";
  let volume: Record<string, unknown> = {};
  await check("전용 암호화 저장소", async () => {
    root = await canonicalDirectory(env.LOCAL_DATA_ROOT ?? "");
    await assertOutsideGit(root);
    const rootStat = await lstat(root);
    require(rootStat.uid === process.getuid?.() && (rootStat.mode & 0o777) === 0o700, "LOCAL_STORAGE", "저장 루트는 현재 사용자 소유·700 권한이어야 합니다.");
    require(!isWithin(repo, root) && !isWithin(root, repo), "LOCAL_STORAGE", "저장 위치와 저장소는 서로 겹칠 수 없습니다.");
    volume = await plist("/usr/sbin/diskutil", ["info", "-plist", root], run);
    require(typeof volume.MountPoint === "string" && volume.MountPoint.startsWith("/Volumes/")
      && volume.FilesystemType === "apfs" && volume.Encryption === true && volume.EncryptionThisVolumeProper === true
      && typeof volume.VolumeUUID === "string", "LOCAL_ENCRYPTION", "별도 마운트한 암호화 APFS 볼륨을 확인하지 못했습니다. FileVault만으로는 통과하지 않습니다.");
    return "전용 APFS 볼륨 자체 암호화 확인";
  });
  const paths: string[] = [];
  await check("PGDATA·파일·내보내기·임시본", async () => {
    require(root && volume.VolumeUUID, "LOCAL_STORAGE", "전용 암호화 저장소 점검이 먼저 통과해야 합니다.");
    for (const role of roles) {
      const path = await canonicalDirectory(join(root, role));
      const stat = await lstat(path);
      require((stat.mode & 0o777) === 0o700 && (role === "pgdata" || stat.uid === process.getuid?.()), "LOCAL_STORAGE", "데이터 디렉터리는 700 권한이어야 하며 파일·내보내기·임시본은 현재 사용자 소유여야 합니다.");
      const info = await plist("/usr/sbin/diskutil", ["info", "-plist", path], run);
      require(info.VolumeUUID === volume.VolumeUUID, "LOCAL_VOLUME", "데이터 경로가 검증한 볼륨과 다릅니다.");
      paths.push(path);
    }
    for (const key of ["LOCAL_SECRET_FILE", "LOCAL_DATA_INVENTORY"]) {
      await readPrivateFile(env[key] ?? "", root, repo);
      paths.push(await realpath(env[key]!));
    }
    paths.push(root);
    return "데이터 4종·비밀·inventory의 실제 경로 확인";
  });
  await check("Time Machine 포함 여부", async () => {
    require(paths.length === 7, "LOCAL_INVENTORY", "저장 경로 inventory를 완성해야 합니다.");
    const xml = await run("/usr/bin/tmutil", ["isexcluded", "-X", ...paths]);
    const entries: unknown = JSON.parse(await run("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], xml));
    require(Array.isArray(entries) && entries.length === paths.length && entries.every((entry, index) =>
      entry.Path === paths[index] && (entry.IsExcluded === 1 || entry.IsExcluded === true)), "LOCAL_TIME_MACHINE", "Time Machine에 포함된 경로 또는 확인 불가능한 경로가 있습니다.");
    return "모든 경로 제외 확인(과거 사본은 별도 점검)";
  });
  await check("APFS·Time Machine 로컬 스냅샷", async () => {
    require(volume.MountPoint, "LOCAL_STORAGE", "검증한 볼륨이 필요합니다.");
    const result = await plist("/usr/sbin/diskutil", ["apfs", "listSnapshots", "-plist", String(volume.MountPoint)], run);
    require(Array.isArray(result.Snapshots) && result.Snapshots.length === 0, "LOCAL_SNAPSHOT", "APFS 스냅샷이 남아 있거나 목록을 확인할 수 없습니다.");
    const snapshots = (await run("/usr/bin/tmutil", ["listlocalsnapshots", String(volume.MountPoint)])).trim().split("\n");
    require(snapshots.length === 1 && /^Snapshots for .+:$/.test(snapshots[0]!), "LOCAL_SNAPSHOT", "Time Machine 로컬 스냅샷이 남아 있거나 목록을 확인할 수 없습니다.");
    return "현재 두 종류의 스냅샷 0개";
  });
  await check("동기화·외장 백업·과거 사본", async () => {
    require(root && paths.length === 7, "LOCAL_INVENTORY", "저장 경로 inventory가 필요합니다.");
    require(!paths.some((path) => /\/(?:Mobile Documents|CloudStorage|Desktop|Documents|Dropbox|OneDrive|Google Drive)(?:\/|$)/i.test(path)), "LOCAL_SYNC", "알려진 동기화 위치의 데이터는 허용하지 않습니다.");
    const inventory = JSON.parse(await readPrivateFile(env.LOCAL_DATA_INVENTORY ?? "", root, repo));
    require(inventory.version === 1 && inventory.storageRoot === root && inventory.volumeUUID === volume.VolumeUUID
      && roles.every((role) => inventory.paths?.[role] === join(root, role)), "LOCAL_INVENTORY", "inventory의 판·저장 위치·볼륨·데이터 경로가 실제 설정과 다릅니다.");
    const review = inventory.review;
    require(review && typeof review.reviewer === "string" && review.reviewer.trim()
      && Number.isFinite(Date.parse(review.reviewedAt)) && Date.parse(review.reviewedAt) <= Date.now()
      && review.syncExcluded === true && review.externalBackupsExcluded === true && review.pastCopiesUnrestorable === true,
    "LOCAL_COPY_REVIEW", "iCloud·타 동기화·외장 백업·과거 사본의 수동 검증 기록이 필요합니다.");
    const evidence = await readPrivateFile(review.evidenceFile, root, repo);
    require(evidence.trim().length > 0 && Array.isArray(inventory.pastCopies), "LOCAL_COPY_REVIEW", "검증 근거 파일과 과거 사본 목록이 필요합니다.");
    for (const copy of inventory.pastCopies) {
      const deadline = Date.parse(copy.originalDeadline);
      const removed = Date.parse(copy.removedAt);
      const verified = Date.parse(copy.restoreImpossibleVerifiedAt);
      require([deadline, removed, verified].every(Number.isFinite) && removed <= verified && verified <= Date.now()
        && verified <= deadline + 7 * 86400_000, "LOCAL_COPY_DEADLINE", "과거 사본의 원 기한+7일 내 제거·복원 불가 증거가 없습니다.");
    }
    return "수동 증거와 원 기한+7일 기록 대조(자동 물리 파기 실증 아님)";
  });
  await check("토스 필수 비밀", async () => {
    require(root, "LOCAL_STORAGE", "저장 위치가 필요합니다.");
    const store = localSecretStore(env.LOCAL_SECRET_FILE ?? "", root, repo);
    for (const name of SECRET_NAMES) await store.getSecret(name);
    return "필수 이름 존재·비어 있지 않음(값·형식·외부 연결은 출력/검증하지 않음)";
  });
  if (options.requireDatabase) await check("실행 중 PGDATA 연결", async () => {
    require(root, "LOCAL_STORAGE", "검증한 저장 위치가 필요합니다.");
    const port = Number(env.POSTGRES_PORT);
    require(Number.isInteger(port) && port >= 1024 && port <= 65535
      && env.DATABASE_URL === `postgres://sellerorder:sellerorder-local-only@127.0.0.1:${port}/sellerorder_verify_local?sslmode=disable`,
    "LOCAL_DATABASE", "DATABASE_URL은 이 체크아웃의 로컬 Compose 주소여야 합니다.");
    const endpoint = JSON.parse(await run("docker", ["context", "inspect", "--format", "{{json .Endpoints.docker.Host}}"]));
    require(typeof endpoint === "string" && endpoint.startsWith("unix:///"), "LOCAL_DOCKER_CONTEXT", "Docker 컨텍스트는 로컬 Unix socket이어야 합니다.");
    const project = `sellerorder-local-${createHash("sha256").update(repo).digest("hex").slice(0, 12)}`;
    const ids = (await run("docker", ["ps", "--filter", `label=com.docker.compose.project=${project}`, "--filter", "label=com.docker.compose.service=postgres", "--format", "{{.ID}}"])).trim();
    require(/^[a-f0-9]{12,64}$/.test(ids), "LOCAL_DATABASE", "이 체크아웃의 실행 중 PostgreSQL을 한 개 확인해야 합니다.");
    // 전체 inspect에는 환경변수가 있으므로 필요한 Mounts·포트 정보만 읽는다.
    const mounts = JSON.parse(await run("docker", ["inspect", "--format", "{{json .Mounts}}", ids]));
    const binding = JSON.parse(await run("docker", ["inspect", "--format", "{{json (index .NetworkSettings.Ports \"5432/tcp\")}}", ids]));
    require(Array.isArray(mounts) && mounts.filter((mount) => mount.Destination === "/var/lib/postgresql/data").length === 1
      && mounts.some((mount) => mount.Type === "bind" && mount.Source === join(root, "pgdata") && mount.Destination === "/var/lib/postgresql/data")
      && Array.isArray(binding) && binding.length === 1 && binding[0].HostIp === "127.0.0.1" && binding[0].HostPort === String(port),
    "LOCAL_DATABASE", "PGDATA bind 경로·DB 포트가 점검한 로컬 설정과 다릅니다. Docker 이름 볼륨은 실데이터에 허용하지 않습니다.");
    return "이 체크아웃 PostgreSQL의 실제 bind·loopback 포트 일치";
  });
  return checks;
}

export function formatChecks(checks: Check[]): string {
  return checks.map((check) => `${check.ok ? "통과" : "실패"} — ${check.name}: ${check.detail}`).join("\n");
}

export async function assertWorkerStartup(env: Environment = process.env): Promise<SecretStore | undefined> {
  if (externalMode(env) === "mock") return;
  const checks = await inspectLocalData(env, { requireDatabase: true });
  if (checks.some((check) => !check.ok)) {
    throw new LocalSafetyError("LOCAL_REAL_DATA_REFUSED", `실데이터 모드 시작을 거부합니다.\n${formatChecks(checks)}`);
  }
  return localSecretStore(env.LOCAL_SECRET_FILE!, env.LOCAL_DATA_ROOT!, await realpath(repository));
}
