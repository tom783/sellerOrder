/* global process, console, setTimeout, clearTimeout, URL, fetch, AbortController, AbortSignal */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, readdir, realpath, unlink } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { externalMode, formatChecks, inspectLocalData } from "../apps/worker/src/local-safety.ts";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
process.chdir(root);
const action = process.argv[2];
if (!["up", "down", "reset", "status"].includes(action)) {
  throw new Error("사용법: node scripts/local.mjs up|down|reset|status");
}
try {
  process.loadEnvFile(join(root, ".env"));
} catch {
  throw new Error("루트 .env가 필요합니다. cp .env.example .env 를 먼저 실행하세요.");
}

// 체크아웃 경로로 자원을 분리한다. 컨테이너 이름·PID를 추측해 종료하지 않는다.
const project = `sellerorder-local-${createHash("sha256").update(root).digest("hex").slice(0, 12)}`;
const socketPath = join(tmpdir(), `${project}.sock`);
const composeArgs = ["compose", "--project-name", project, "--env-file", join(root, ".env"), "-f", join(root, "compose.local.yaml")];
const realData = externalMode(process.env) === "real";
if (realData) composeArgs.push("-f", join(root, "compose.real-data.yaml"));
const children = new Map();
const abort = new AbortController();

function launch(command, args, { capture = false, ...options } = {}) {
  let output = "";
  const child = spawn(command, args, { cwd: root, stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit", detached: true, ...options });
  child.stdout?.on("data", (chunk) => { output += chunk; });
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      // 부모가 먼저 끝나도 남은 자손을 종료한다. 종료된 PID는 저장하지 않는다.
      if (child.pid) {
        try { process.kill(-child.pid, "SIGTERM"); }
        catch (error) { if (error.code !== "ESRCH") console.error(error.message); }
      }
      children.delete(child);
      if (code === 0) resolve(output);
      else reject(new Error(`${command} 실행 종료 (${signal ?? code})`));
    });
  });
  children.set(child, done);
  done.catch(() => {});
  return done;
}

const compose = (...args) => launch("docker", [...composeArgs, ...args]);
const dbmate = (command) => launch("pnpm", ["--filter", "@sellerorder/db", `db:${command}`, ...(command === "status" ? ["--strict"] : [])], {
  env: { ...process.env, DBMATE_NO_DUMP_SCHEMA: "true" },
});

async function prepareEmptyDatabase() {
  const busy = await launch("docker", [...composeArgs, "exec", "-T", "postgres", "psql", "-U", "sellerorder", "-d", "sellerorder_verify_local", "-Atc",
    "SELECT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations');"], { capture: true });
  abort.signal.throwIfAborted();
  if (busy.trim() === "f") {
    await launch("pnpm", ["--filter", "@sellerorder/db", "db:prepare:isolated"], {
      env: { ...process.env, DB_VERIFY_ISOLATED: "1" },
    });
  } else if (busy.trim() !== "t") {
    throw new Error("로컬 DB의 초기화 상태를 확인하지 못했습니다.");
  }
}

async function stopChildren() {
  function signalGroups(signal) {
    for (const child of children.keys()) {
      if (!child.pid) continue;
      try { process.kill(-child.pid, signal); }
      catch (error) { if (error.code !== "ESRCH") throw error; }
    }
  }
  signalGroups("SIGTERM");
  const timer = setTimeout(() => signalGroups("SIGKILL"), 10_000);
  await Promise.allSettled(children.values());
  clearTimeout(timer);
}

async function stopSupervisor() {
  await new Promise((resolve, reject) => {
    const socket = createConnection(socketPath);
    socket.once("connect", () => socket.end("stop\n"));
    socket.once("end", resolve);
    socket.on("data", () => {});
    socket.once("error", async (error) => {
      if (!["ENOENT", "ECONNREFUSED"].includes(error.code)) return reject(error);
      // SIGKILL 등으로 남은 소켓만 지운다. 살아 있는 프로세스에는 연결이 성공한다.
      await unlink(socketPath).catch(() => {});
      resolve();
    });
  });
}

function portValue(key) {
  const value = Number(process.env[key]);
  if (!Number.isInteger(value) || value < 1024 || value > 65535) {
    throw new Error(`.env의 ${key}는 1024~65535 정수여야 합니다.`);
  }
  return value;
}

function localConfig() {
  const ports = ["WEB_PORT", "WORKER_PORT", "POSTGRES_PORT"].map(portValue);
  if (new Set(ports).size !== ports.length) throw new Error("web·worker·PostgreSQL 포트는 서로 달라야 합니다.");
  const expected = `postgres://sellerorder:sellerorder-local-only@127.0.0.1:${ports[2]}/sellerorder_verify_local?sslmode=disable`;
  if (process.env.DATABASE_URL !== expected) {
    throw new Error("DATABASE_URL은 이 Compose의 로컬 전용 주소여야 합니다. .env.example을 확인하고 POSTGRES_PORT와 주소의 포트를 함께 맞추세요.");
  }
  if (process.env.NODE_ENV !== "development") throw new Error("로컬 명령에는 NODE_ENV=development가 필요합니다.");
  return ports;
}

async function assertFree(port) {
  // macOS에서는 wildcard와 특정 주소가 함께 바인딩될 수 있어 loopback을 직접 확인한다.
  for (const host of ["127.0.0.1", "::1"]) {
    await new Promise((resolve, reject) => {
      const server = createServer();
      server.once("error", () => reject(new Error(`포트 ${port}가 사용 중입니다. 소유 프로세스를 확인하고 .env의 포트를 바꾸세요. 다른 프로젝트는 종료하지 마세요.`)));
      server.listen({ port, host, exclusive: true }, () => server.close(resolve));
    });
  }
}

async function healthy(port, service) {
  for (let attempt = 0; attempt < 120; attempt++) {
    abort.signal.throwIfAborted();
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
      const body = await response.json();
      if (response.ok && body.status === "ok" && body.service === service) return;
    } catch { /* 앱 준비 중에는 다시 확인한다. */ }
    await delay(500, undefined, { signal: abort.signal });
  }
  throw new Error(`${service} /health 준비 시간이 초과되었습니다.`);
}

async function up() {
  const ports = localConfig();
  if (realData) {
    const checks = await inspectLocalData({ ...process.env, WORKER_HOST: "127.0.0.1" });
    console.log(formatChecks(checks));
    if (checks.some((check) => !check.ok)) throw new Error("[LOCAL_REAL_DATA_REFUSED] 실데이터 모드 시작을 거부합니다. PostgreSQL·앱은 시작하지 않았습니다.");
  }
  let startedPostgres = false;
  const clients = new Set();
  const control = createServer({ allowHalfOpen: true }, (socket) => {
    clients.add(socket);
    socket.once("data", () => abort.abort());
    socket.on("error", () => {});
  });
  await new Promise((resolve, reject) => {
    control.once("error", () => reject(new Error("이 체크아웃은 이미 실행 중이거나 제어 소켓이 남아 있습니다. pnpm local:down 후 다시 실행하세요.")));
    control.listen(socketPath, resolve);
  });
  await chmod(socketPath, 0o600);
  const stop = () => abort.abort();
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
  abort.signal.addEventListener("abort", () => { void stopChildren(); }, { once: true });
  try {
    await launch("docker", ["info", "--format", "Docker {{.ServerVersion}}"]);
    await Promise.all(ports.map(assertFree));
    abort.signal.throwIfAborted();
    startedPostgres = true;
    await compose("up", "--detach", "--wait", "--wait-timeout", "90");
    abort.signal.throwIfAborted();
    const migrations = (await readdir(join(root, "packages/db/migrations"))).filter((name) => name.endsWith(".sql"));
    if (migrations.length) {
      await prepareEmptyDatabase();
      abort.signal.throwIfAborted();
      await dbmate("migrate");
    }
    else console.log("마이그레이션 파일 0개: 적용을 생략하고 dbmate status로 연결을 확인합니다.");
    abort.signal.throwIfAborted();
    await dbmate("status");
    abort.signal.throwIfAborted();
    const appEnv = { ...process.env, ...(realData ? { TMPDIR: join(process.env.LOCAL_DATA_ROOT, "temporary") } : {}) };
    const webEnv = { ...appEnv };
    for (const key of ["LOCAL_SECRET_FILE", "TOSS_ACCESS_KEY", "TOSS_SECRET_KEY"]) delete webEnv[key];
    const web = launch("pnpm", ["--filter", "@sellerorder/web", "dev", "--hostname", "127.0.0.1", "--port", String(ports[0])], { env: webEnv });
    const worker = launch("pnpm", ["--filter", "@sellerorder/worker", realData ? "start" : "dev"], { env: { ...appEnv, WORKER_HOST: "127.0.0.1" } });
    const runtime = Promise.race([
      web.then(() => { throw new Error("web이 예기치 않게 종료되었습니다."); }),
      worker.then(() => { throw new Error("worker가 예기치 않게 종료되었습니다."); }),
    ]);
    await Promise.race([
      Promise.all([healthy(ports[0], "web"), healthy(ports[1], "worker")]),
      runtime,
    ]);
    console.log(`로컬 준비 완료 (${project})\nweb: http://127.0.0.1:${ports[0]}/health\nworker: http://127.0.0.1:${ports[1]}/health\n중지: Ctrl+C 또는 다른 터미널에서 pnpm local:down`);
    await Promise.race([runtime, new Promise((resolve) => {
      if (abort.signal.aborted) resolve();
      else abort.signal.addEventListener("abort", resolve, { once: true });
    })]);
  } catch (error) {
    if (!abort.signal.aborted) throw error;
  } finally {
    abort.abort();
    await stopChildren();
    try {
      if (startedPostgres) await compose("down");
    } finally {
      for (const client of clients) client.end("중지 완료\n");
      await new Promise((resolve) => control.close(resolve));
      for (const signal of ["SIGINT", "SIGTERM"]) process.off(signal, stop);
    }
  }
}

try {
  if (action === "up") await up();
  else if (action === "status") {
    localConfig();
    await compose("ps");
    await dbmate("status");
  } else {
    await stopSupervisor();
    await compose("down", ...(action === "reset" ? ["--volumes"] : []));
  }
} catch (error) {
  console.error(error.message);
  console.error("Docker가 꺼져 있으면 open -a Docker 후 준비될 때까지 기다리세요. 자세한 절차: docs/LOCAL.md");
  process.exitCode = 1;
}
