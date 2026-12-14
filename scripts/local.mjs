/* global process, console, setTimeout, clearTimeout, URL, fetch, AbortController, AbortSignal */
import { spawn } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { chmod, lstat, mkdir, open, readdir, realpath, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { createConnection, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { externalMode, formatChecks, inspectLocalData } from "../apps/worker/src/local-safety.ts";
import { assertOutsideGit, canonicalDirectory, isWithin, readPrivateFile } from "../apps/worker/src/secrets.ts";
import { parseLocalTestLoginFlag } from "../packages/server/src/local-test-flag.ts";
import { prepareLocalTestConsents } from "../packages/server/src/local-test-consents.ts";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const { Client } = createRequire(new URL("../packages/db/package.json", import.meta.url))("pg");

// 체크아웃 경로로 자원을 분리한다. 컨테이너 이름·PID를 추측해 종료하지 않는다.
const project = `sellerorder-local-${createHash("sha256").update(root).digest("hex").slice(0, 12)}`;
const socketPath = join(tmpdir(), `${project}.sock`);
function composeArguments() {
  return ["compose", "--project-name", project, "--env-file", join(root, ".env"), "-f", join(root, "compose.local.yaml"),
    ...(externalMode(process.env) === "real" ? ["-f", join(root, "compose.real-data.yaml")] : [])];
}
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

// 검사(observe)와 실제 실행이 같은 Docker CLI 설정·context·보간 값을 보도록 docker 호출은 한 환경만 쓴다.
// COMPOSE_* 등 나머지 셸 변수는 넘기지 않는다. DOCKER_HOST·DOCKER_CONTEXT는 mock AUTH 경계에서 거부한다.
const dockerEnvKeys = ["PATH", "HOME", "USER", "DOCKER_CONFIG", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY",
  "POSTGRES_PORT", "LOCAL_DATA_ROOT"];
function dockerEnv() {
  return Object.fromEntries(dockerEnvKeys.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]));
}
const docker = (args, options = {}) => launch("docker", args, { ...options, env: dockerEnv() });
const compose = (...args) => docker([...composeArguments(), ...args]);
const dbmate = (command) => launch("pnpm", ["--filter", "@sellerorder/db", `db:${command}`, ...(command === "status" ? ["--strict"] : [])], {
  env: { ...process.env, DBMATE_NO_DUMP_SCHEMA: "true" },
});

async function prepareEmptyDatabase() {
  const busy = await docker([...composeArguments(), "exec", "-T", "postgres", "psql", "-U", "sellerorder", "-d", "sellerorder_verify_local", "-Atc",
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

async function migrateDatabase() {
  const migrations = (await readdir(join(root, "packages/db/migrations"))).filter((name) => name.endsWith(".sql"));
  if (migrations.length) {
    await prepareEmptyDatabase();
    abort.signal.throwIfAborted();
    await dbmate("migrate");
  } else console.log("마이그레이션 파일 0개: 적용을 생략하고 dbmate status로 연결을 확인합니다.");
  abort.signal.throwIfAborted();
  await dbmate("status");
}

class LocalAuthError extends Error {
  constructor(code, message) { super(`[LOCAL_AUTH_${code}] ${message}`); }
}
function requireAuth(ok, code, message) {
  if (!ok) throw new LocalAuthError(code, message);
}
// T277-42 앱(localTestLoginConfigured)은 정확히 "true"만 켬으로 본다. 여기서는 그 해석과 어긋날 수 있는 값
// ("TRUE"·"1"·"yes" 등: 사용자는 켰다고 생각하지만 앱은 끔)을 기동 전에 거부하고, 받아들이는 값은 앱과 같은 결과를 낸다.
export function localTestLoginFlag(env) {
  try { return parseLocalTestLoginFlag(env.LOCAL_TEST_LOGIN_ENABLED); }
  catch { throw new LocalAuthError("FLAG", "LOCAL_TEST_LOGIN_ENABLED는 빈 값·true·false 중 하나여야 합니다(소문자 그대로)."); }
}

const observe = (command, args) => launch(command, args, {
  capture: true, stdio: ["ignore", "pipe", "ignore"],
  env: command === "docker" ? dockerEnv() : { PATH: process.env.PATH, HOME: process.env.HOME },
});
const observeDocker = (args) => observe("docker", args).catch(() => {
  throw new LocalAuthError("COMPOSE", "검사용 docker 명령이 실패했습니다. Docker 실행 상태와 DOCKER_CONFIG(실제 실행과 같은 설정을 씁니다)를 확인하세요.");
});

async function assertMockContext() {
  requireAuth(process.env.EXTERNAL_SERVICES_MODE === "mock" && process.env.NODE_ENV === "development", "MODE",
    "명시 EXTERNAL_SERVICES_MODE=mock·NODE_ENV=development에서만 시험용 DB를 준비·사용합니다.");
  requireAuth(isWithin(root, await realpath(process.cwd()))
    && (await observe("git", ["rev-parse", "--show-toplevel"])).trim() === root, "WORKTREE",
  "현재 스크립트의 Git 워크트리 안에서 실행하세요.");
  localConfig();
  requireAuth(!process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT, "COMPOSE",
    "DOCKER_HOST·DOCKER_CONTEXT 재정의를 해제하고 로컬 Docker를 사용하세요.");
  const endpoint = JSON.parse(await observeDocker(["context", "inspect", "--format", "{{json .Endpoints.docker.Host}}"]));
  requireAuth(typeof endpoint === "string" && endpoint.startsWith("unix:///"), "COMPOSE", "로컬 Docker Unix socket만 허용합니다.");
  const config = JSON.parse(await observeDocker([...composeArguments(), "config", "--format", "json"]));
  const db = config.services?.postgres, port = portValue("POSTGRES_PORT");
  requireAuth(config.name === project && Object.keys(config.services).length === 1 && db?.image === "postgres:17.7-alpine"
    && db.environment?.POSTGRES_USER === "sellerorder" && db.environment?.POSTGRES_PASSWORD === "sellerorder-local-only"
    && db.environment?.POSTGRES_DB === "sellerorder_verify_local"
    && db.ports?.length === 1 && db.ports[0].host_ip === "127.0.0.1" && db.ports[0].published === String(port) && db.ports[0].target === 5432
    && db.volumes?.length === 1 && db.volumes[0].type === "volume" && db.volumes[0].source === "postgres_data"
    && db.volumes[0].target === "/var/lib/postgresql/data" && config.volumes?.postgres_data?.name === `${project}_postgres_data`,
  "COMPOSE", "Compose 설정이 이 워크트리의 격리 mock PostgreSQL과 다릅니다.");
}

// 오류 본문·SQL·접속 문자열은 자격을 포함할 수 있어 출력하지 않는다. 코드 형식이 맞는 값만 남긴다.
export function failureCode(error) {
  const code = error?.code;
  if (typeof code !== "string") return "";
  if (/^[0-9A-Z]{5}$/.test(code)) return ` (SQLSTATE ${code})`;
  if (/^E[A-Z0-9_]{2,30}$/.test(code)) return ` (${code})`;
  return "";
}

// 앱의 명시 합성 준비 명령도 이 경계를 재사용한다. import만으로 .env 로드·기동·DB 쓰기를 하지 않는다.
// 호출자가 .env를 로드한다. callback에는 검증 후의 관리자 Client와 비밀 없는 대상 정보만 전달한다.
export async function withMockLocalDatabase(callback) {
  let client;
  try {
    await assertMockContext();
    const port = portValue("POSTGRES_PORT");
    const id = (await observe("docker", [...composeArguments(), "ps", "--quiet", "postgres"])).trim();
    requireAuth(/^[a-f0-9]{64}$/.test(id), "COMPOSE", "이 워크트리의 실행 중 Compose PostgreSQL 한 개가 필요합니다.");
    const inspect = JSON.parse(await observe("docker", ["inspect", "--format",
      '{"labels":{{json .Config.Labels}},"image":{{json .Config.Image}},"mounts":{{json .Mounts}},"ports":{{json .NetworkSettings.Ports}},"running":{{json .State.Running}}}', id]));
    const labels = inspect.labels ?? {}, mounts = inspect.mounts ?? [], binding = inspect.ports?.["5432/tcp"];
    requireAuth(inspect.running && inspect.image === "postgres:17.7-alpine"
      && labels["com.docker.compose.project"] === project && labels["com.docker.compose.service"] === "postgres"
      && labels["com.docker.compose.project.working_dir"] === root
      && labels["com.docker.compose.project.config_files"] === join(root, "compose.local.yaml")
      && mounts.length === 1 && mounts[0].Type === "volume" && mounts[0].Name === `${project}_postgres_data`
      && mounts[0].Destination === "/var/lib/postgresql/data"
      && Array.isArray(binding) && binding.length === 1 && binding[0].HostIp === "127.0.0.1" && binding[0].HostPort === String(port),
    "COMPOSE", "실제 컨테이너의 프로젝트·워크트리·이미지·mock 볼륨·loopback 포트가 일치하지 않습니다.");
    const systemId = (await observe("docker", ["exec", id, "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-U", "sellerorder", "-d", "sellerorder_verify_local",
      "-c", "SELECT system_identifier FROM pg_control_system()"])).trim();
    client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000, query_timeout: 5000 });
    client.on("error", () => {});
    await client.connect();
    const target = (await client.query(`SELECT current_database() AS database, current_user AS username,
      current_setting('server_version_num')::int / 10000 AS major, inet_server_port() AS port,
      system_identifier::text AS system_id, (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS database_oid
      FROM pg_control_system()`)).rows[0];
    requireAuth(target.database === "sellerorder_verify_local" && target.username === "sellerorder" && target.major === 17
      && target.port === 5432 && /^\d+$/.test(systemId) && target.system_id === systemId, "COMPOSE",
    "TCP 접속 대상이 이 Compose PostgreSQL 17과 일치하지 않습니다.");
    return await callback(client, { root, project, port, systemId, databaseOid: target.database_oid });
  } catch (error) {
    // 접속/SQL 오류와 callback 오류는 자격·SQL 본문을 포함할 수 있다.
    if (error instanceof LocalAuthError) throw error;
    throw new LocalAuthError("DATABASE", `격리 DB 확인·명시 준비에 실패했습니다${failureCode(error)}. Docker·DB 상태와 준비 설정을 확인하세요.`);
  } finally {
    await client?.end().catch(() => {});
  }
}

const webLogin = "sellerorder_local_web";
const webRoles = ["sellerorder_app", "sellerorder_auth"];
async function authStorage() {
  try {
    const home = await canonicalDirectory(homedir());
    const directory = join(home, ".sellerorder-local-auth");
    await assertOutsideGit(home);
    await mkdir(directory, { mode: 0o700 }).catch((error) => { if (error.code !== "EEXIST") throw error; });
    await canonicalDirectory(directory);
    await assertOutsideGit(directory);
    const stat = await lstat(directory);
    requireAuth(stat.uid === process.getuid?.() && (stat.mode & 0o777) === 0o700, "CONFIG", "자격 보관 디렉터리는 사용자 소유·0700이어야 합니다.");
    return { directory, file: join(directory, `${project}.json`) };
  } catch {
    throw new LocalAuthError("CONFIG", "저장소 밖 ~/.sellerorder-local-auth의 실제 경로·사용자 소유·0700 권한을 확인하세요.");
  }
}
async function readAuthRecord(required = true) {
  const { directory, file } = await authStorage();
  try { await lstat(file); }
  catch (error) {
    if (error.code !== "ENOENT") throw new LocalAuthError("CONFIG", "자격 보관 파일을 확인할 수 없습니다.");
    requireAuth(!required, "PREPARE", "먼저 EXTERNAL_SERVICES_MODE=mock node scripts/local.mjs prepare-auth 를 실행하세요. 이미 준비했는데 이 메시지가 나오면 자격 파일을 잃은 것입니다: docs/LOCAL.md '자격 파일 복구'.");
    return;
  }
  try {
    const record = JSON.parse(await readPrivateFile(file, directory, root));
    requireAuth(record.version === 1 && record.root === root && record.project === project && record.port === portValue("POSTGRES_PORT")
      && record.login === webLogin && typeof record.password === "string" && /^[a-f0-9]{64}$/.test(record.password)
      && /^\d+$/.test(record.systemId) && /^\d+$/.test(record.databaseOid), "CONFIG", "준비 정보가 현재 워크트리·포트와 일치하지 않습니다.");
    return record;
  } catch {
    throw new LocalAuthError("CONFIG", "준비 파일의 귀속·형식·사용자 소유·0600 권한을 확인하세요. 값을 출력하지 마세요.");
  }
}
function restrictedUrl(record) {
  const url = new URL(process.env.DATABASE_URL);
  url.username = record.login;
  url.password = record.password;
  return url.toString();
}
async function assertWebRole(client) {
  const role = (await client.query(`SELECT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls
    AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND rolconfig IS NULL AND rolvaliduntil IS NULL AS ok
    FROM pg_roles WHERE rolname=$1`, [webLogin])).rows[0];
  const groups = (await client.query(`SELECT count(*)=2 AND bool_and(NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
    AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND rolconfig IS NULL) AS ok
    FROM pg_roles WHERE rolname=ANY($1::text[])`, [webRoles])).rows[0];
  const memberships = (await client.query(`SELECT r.rolname, m.admin_option, m.inherit_option, m.set_option
    FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid WHERE m.member=(SELECT oid FROM pg_roles WHERE rolname=$1)
    ORDER BY r.rolname`, [webLogin])).rows;
  const extras = (await client.query(`SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname<>$1
      AND rolname<>ALL($2::text[]) AND pg_has_role($1,oid,'MEMBER'))
    OR EXISTS(SELECT 1 FROM pg_shdepend WHERE refclassid='pg_authid'::regclass
      AND refobjid=(SELECT oid FROM pg_roles WHERE rolname=$1)
      AND NOT(classid='pg_database'::regclass AND objid=(SELECT oid FROM pg_database WHERE datname=current_database()) AND deptype='a'))
    OR EXISTS(SELECT 1 FROM pg_database d CROSS JOIN LATERAL aclexplode(d.datacl) a
      WHERE a.grantee=(SELECT oid FROM pg_roles WHERE rolname=$1)
      AND (d.datname<>current_database() OR a.privilege_type<>'CONNECT' OR a.is_grantable))
    OR EXISTS(SELECT 1 FROM pg_db_role_setting WHERE setrole=(SELECT oid FROM pg_roles WHERE rolname=$1)) AS found`, [webLogin, webRoles])).rows[0];
  requireAuth(role?.ok && groups.ok && !extras.found && JSON.stringify(memberships) === JSON.stringify(webRoles.map(rolname => ({ rolname,
    admin_option: false, inherit_option: false, set_option: true }))), "ROLE", "웹 역할의 속성·멤버십·직접 권한이 제한 계약과 다릅니다. 자동 보정하지 않습니다.");
}
async function validateAuthRecord(client, target, record) {
  requireAuth(record.systemId === target.systemId && record.databaseOid === target.databaseOid, "RECORD_STALE",
    "준비된 DB와 현재 DB가 다릅니다. 초기화했다면 docs/LOCAL.md '자격 파일 복구'에 따라 자격 파일을 지우고 prepare-auth를 다시 실행하세요.");
  await assertWebRole(client);
  const web = new Client({ connectionString: restrictedUrl(record), connectionTimeoutMillis: 5000, query_timeout: 5000 });
  web.on("error", () => {});
  try {
    await web.connect();
    requireAuth((await web.query("SELECT current_user AS username")).rows[0].username === webLogin, "ROLE", "제한 웹 로그인 확인에 실패했습니다.");
    for (const role of webRoles) {
      await web.query("BEGIN");
      await web.query(`SET LOCAL ROLE ${role}`);
      await web.query("COMMIT");
      requireAuth((await web.query("SELECT current_user AS username")).rows[0].username === webLogin, "ROLE", "역할 문맥이 transaction 밖에 남았습니다.");
    }
  } finally { await web.end().catch(() => {}); }
}
// 난수 비밀번호 원문은 SQL/명령 인자에도 넣지 않고 SCRAM verifier만 서버에 보낸다.
function passwordVerifier(password) {
  const salt = randomBytes(16), key = pbkdf2Sync(password, salt, 4096, 32, "sha256");
  const stored = createHash("sha256").update(createHmac("sha256", key).update("Client Key").digest()).digest("base64");
  const server = createHmac("sha256", key).update("Server Key").digest("base64");
  return `SCRAM-SHA-256$4096:${salt.toString("base64")}$${stored}:${server}`;
}
async function prepareAuth() {
  await assertMockContext();
  let started = false;
  try {
    const existing = (await observe("docker", [...composeArguments(), "ps", "--quiet", "postgres"])).trim();
    if (!existing) {
      await assertFree(portValue("POSTGRES_PORT"));
      started = true;
      await compose("up", "--detach", "--wait", "--wait-timeout", "90");
    }
    await withMockLocalDatabase(async (client, target) => {
      await migrateDatabase();
      let record = await readAuthRecord(false);
      if (!record) {
        // 역할이 남은 채 파일만 잃었으면 새 비밀번호 파일을 쓰지 않는다. 쓰면 DB의 verifier와 어긋난 파일이 남아
        // 다음 실행도 같은 불일치로 막힌다. 역할 비밀번호를 자동으로 바꾸지 않고 복구 절차를 안내한다.
        const { file } = await authStorage();
        requireAuth(!(await client.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [webLogin])).rowCount, "RECORD_MISSING",
          `웹 역할 ${webLogin}은 이 DB에 있지만 자격 파일(${file})이 없습니다. 새 비밀번호 파일을 만들지 않았습니다. `
          + `복구: docs/LOCAL.md '자격 파일 복구'에 따라 Compose 프로젝트 ${project}에서 이 역할만 삭제한 뒤 prepare-auth를 다시 실행하세요. `
          + "로컬 DB 데이터를 버려도 되면 pnpm local:reset 후 prepare-auth도 됩니다.");
        record = { version: 1, ...target, login: webLogin, password: randomBytes(32).toString("hex") };
        const handle = await open(file, "wx", 0o600);
        try { await handle.writeFile(JSON.stringify(record)); await handle.sync(); }
        finally { await handle.close(); }
      }
      requireAuth(record.systemId === target.systemId && record.databaseOid === target.databaseOid, "RECORD_STALE",
        "자격 파일이 다른(초기화 전) DB에 속합니다. local:reset 등으로 DB를 새로 만들었다면 docs/LOCAL.md '자격 파일 복구'에 따라 파일을 지우고 prepare-auth를 다시 실행하세요.");
      await client.query("BEGIN");
      try {
        await client.query("SELECT pg_advisory_xact_lock(277,48)");
        if (!(await client.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [webLogin])).rowCount) {
          await client.query("SET LOCAL log_statement='none'; SET LOCAL log_min_duration_statement=-1; SET LOCAL log_min_duration_sample=-1; SET LOCAL log_statement_sample_rate=0; SET LOCAL log_transaction_sample_rate=0; SET LOCAL log_min_error_statement='panic'");
          await client.query(`CREATE ROLE ${webLogin} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD ${client.escapeLiteral(passwordVerifier(record.password))}`);
          await client.query(`GRANT sellerorder_app, sellerorder_auth TO ${webLogin} WITH INHERIT FALSE`);
          await client.query(`GRANT CONNECT ON DATABASE sellerorder_verify_local TO ${webLogin}`);
        }
        await assertWebRole(client);
        await client.query("COMMIT");
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      await validateAuthRecord(client, target, record);
    });
    console.log("격리 mock 웹 DB 로그인 준비 완료. 자격은 저장소 밖 사용자 전용 설정에 보관했습니다(값 비출력).");
  } finally { if (started) await compose("down"); }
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
  const authEnabled = localTestLoginFlag(process.env);
  const realData = externalMode(process.env) === "real";
  let authRecord;
  if (authEnabled) {
    await assertMockContext();
    authRecord = await readAuthRecord();
  }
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
    await docker(["info", "--format", "Docker {{.ServerVersion}}"]);
    await Promise.all(ports.map(assertFree));
    abort.signal.throwIfAborted();
    startedPostgres = true;
    await compose("up", "--detach", "--wait", "--wait-timeout", "90");
    abort.signal.throwIfAborted();
    if (authEnabled) await withMockLocalDatabase((client, target) => validateAuthRecord(client, target, authRecord));
    await migrateDatabase();
    abort.signal.throwIfAborted();
    const appEnv = { ...process.env, ...(realData ? { TMPDIR: join(process.env.LOCAL_DATA_ROOT, "temporary") } : {}) };
    if (authEnabled) {
      // 관리 접속과 libpq/dbmate 대체 설정은 앱에 상속하지 않는다.
      for (const [key, value] of Object.entries(appEnv)) {
        if (/^(DATABASE|DBMATE|DB_VERIFY|PG)/.test(key) || value.includes(process.env.DATABASE_URL)
          || value.includes("sellerorder-local-only")) delete appEnv[key];
      }
    }
    const webEnv = { ...appEnv };
    for (const key of ["LOCAL_SECRET_FILE", "TOSS_ACCESS_KEY", "TOSS_SECRET_KEY"]) delete webEnv[key];
    if (authEnabled) webEnv.DATABASE_URL = restrictedUrl(authRecord);
    // AUTH-1은 이 명령 선택만 dev:auth로 교체하며 동일한 hostname/port 인자를 사용한다.
    const webCommand = authEnabled ? "dev:auth" : "dev";
    const web = launch("pnpm", ["--filter", "@sellerorder/web", webCommand, "--hostname", "127.0.0.1", "--port", String(ports[0])], { env: webEnv });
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

async function main() {
  const action = process.argv[2];
  if (!["up", "down", "reset", "status", "prepare-auth", "prepare-consents"].includes(action)) {
    throw new Error("사용법: node scripts/local.mjs up|down|reset|status|prepare-auth|prepare-consents");
  }
  try { process.loadEnvFile(join(root, ".env")); }
  catch { throw new Error("루트 .env가 필요합니다. cp .env.example .env 를 먼저 실행하세요."); }
  if (action === "up") await up();
  else if (action === "prepare-auth") await prepareAuth();
  else if (action === "prepare-consents") {
    if (!localTestLoginFlag(process.env)) throw new LocalAuthError("FLAG", "합성 약관 준비에는 명시 LOCAL_TEST_LOGIN_ENABLED=true가 필요합니다.");
    await withMockLocalDatabase(client => prepareLocalTestConsents(client));
    console.log("합성 시험용 동의판과 로컬 신원 gate 준비 완료. 운영 약관이 아닙니다.");
  }
  else if (action === "status") {
    localConfig();
    await compose("ps");
    await dbmate("status");
  } else {
    await stopSupervisor();
    await compose("down", ...(action === "reset" ? ["--volumes"] : []));
  }
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(); }
  catch (error) {
    console.error(error.message);
    console.error("Docker가 꺼져 있으면 open -a Docker 후 준비될 때까지 기다리세요. 자세한 절차: docs/LOCAL.md");
    process.exitCode = 1;
  }
}
