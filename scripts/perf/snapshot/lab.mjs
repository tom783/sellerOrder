// T277-410 측정 공용 부품. GitHub 기본 실행기 안의 일회용 PG와 독립 웹 빌드만 쓴다.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { cpus, loadavg } from "node:os";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

export const repo = process.cwd(), temp = process.env.RUNNER_TEMP, out = join(temp, "t277383-raw");
const standalone = join(repo, "apps/web/.next/standalone/apps/web"), groupPath = "/sys/fs/cgroup/t277383.slice";
export const { Client } = createRequire(join(repo, "packages/server/package.json"))("pg");
const shell = (bin, args) => execFileSync(bin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 }).trim();
const sudo = (...args) => shell("sudo", args);
export const cpuModel = () => cpus()[0].model;
export const median = values => { const s = values.filter(Number.isFinite).sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** p95는 올림 순위다. 표본이 적을 때 낙관적으로 잡지 않는다. */
export const p95 = values => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.ceil(s.length * 0.95) - 1] : null; };

/** DB 갈래와 서버 갈래. write가 비면 main과 같은 SQL을 보낸다. */
export const ARMS = {
  main: { db: "perf_main", sql: null, write: "" },
  p1: { db: "perf_p1", sql: "p1-functions.sql", write: "" },
  p2old: { db: "perf_p2", sql: "p2-statement.sql", write: "" },
  p2: { db: "perf_p2", sql: "p2-statement.sql", write: "values" },
  p2json: { db: "perf_p2", sql: "p2-statement.sql", write: "json" },
  main_nostat: { db: "perf_main_nostat", sql: null, write: "", nostat: true },
  p2_nostat: { db: "perf_p2_nostat", sql: "p2-statement.sql", write: "values", nostat: true },
};
const at = (address, name) => { const url = new URL(address); url.pathname = "/" + name; return url.href; };

/** 같은 시드 DB를 갈래마다 파일째 복제한다. 원본은 더 쓰지 않는다. */
export async function cloneArms(dataset, names) {
  const source = new URL(dataset.adminUrl).pathname.slice(1), login = new URL(dataset.appUrl).searchParams.get("user") ?? new URL(dataset.appUrl).username;
  if (!/^sellerorder_loading_[sh]$/.test(source) || !/^fone_[a-z]+$/.test(login)) throw new Error("격리 합성 DB가 아닙니다");
  const admin = new Client({ connectionString: at(dataset.adminUrl, "sellerorder_verify_loading") }); await admin.connect();
  const done = new Map(), arms = [];
  try {
    for (const name of names) {
      const arm = ARMS[name];
      if (!done.has(arm.db)) {
        await admin.query(`CREATE DATABASE ${arm.db} TEMPLATE ${source} OWNER sellerorder_owner STRATEGY FILE_COPY`);
        await admin.query(`GRANT CONNECT ON DATABASE ${arm.db} TO ${login}`);
        const db = new Client({ connectionString: at(dataset.adminUrl, arm.db) }); await db.connect();
        try {
          if (arm.sql) { await db.query("BEGIN"); await db.query(readFileSync(new URL(arm.sql, import.meta.url), "utf8").split("-- migrate:down")[0]); await db.query("COMMIT"); }
          if (arm.nostat) {
            await db.query("DELETE FROM pg_statistic WHERE starelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace)");
            await db.query("UPDATE pg_class SET reltuples=-1,relpages=0,relallvisible=0 WHERE relnamespace='public'::regnamespace AND relkind IN ('r','i')");
          }
          done.set(arm.db, Number((await db.query("SELECT pg_database_size(current_database()) n")).rows[0].n));
        } finally { await db.end(); }
      }
      arms.push({ name, ...arm, appUrl: at(dataset.appUrl, arm.db), adminUrl: at(dataset.adminUrl, arm.db), unit: `t277410-${name.replaceAll("_", "-")}.service`, bytes: done.get(arm.db) });
    }
  } finally { await admin.end(); }
  return arms;
}

async function freePort() {
  const server = createServer(); server.listen(0, "127.0.0.1"); await once(server, "listening");
  const { port } = server.address(); await new Promise(resolve => server.close(resolve)); return port;
}
const read = async file => (await readFile(file, "utf8")).trim();
export const groupCpuMs = async () => Number((await read(join(groupPath, "cpu.stat"))).match(/usage_usec (\d+)/)[1]) / 1000;

export async function startWeb(arm, manifest, pg, trace) {
  const port = await freePort(), base = "http://127.0.0.1:" + port, environment = join(temp, `t277410-${arm.name}.env`);
  const module = trace ? shell("find", [dirname(dirname(standalone)), "-type", "f", "-path", "*/pg/lib/index.js"]) : "";
  if (trace && (!module || module.includes("\n"))) throw new Error("독립 빌드의 PG 모듈을 하나로 찾지 못했습니다");
  const values = { NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: port, DATABASE_URL: arm.appUrl, CONSENT_MANIFEST_DIGEST: manifest, PUBLIC_ORIGIN: "https://perf.invalid",
    NEXT_TELEMETRY_DISABLED: "1", PERF_SNAPSHOT_WRITE: arm.write, ...(trace ? { PERF_PG_PORT: new URL(arm.appUrl).port, PERF_SQL_CPU: "1", PERF_PG_MODULE: module, NODE_OPTIONS: "--require=" + join(repo, "scripts/perf/remeasure/trace.cjs") } : {}) };
  await writeFile(environment, Object.entries(values).map(([k, v]) => `${k}="${v}"`).join("\n"), { mode: 0o600 });
  try {
    sudo("systemd-run", "--quiet", "--collect", "--unit=" + arm.unit, "--slice=t277383.slice", "--uid=" + shell("id", ["-u"]), "--working-directory=" + standalone,
      "--property=EnvironmentFile=" + environment, "--property=LogRateLimitIntervalSec=0", process.execPath, join(standalone, "server.js"));
    for (let attempt = 0; attempt < 150; attempt++) {
      const health = await fetch(base + "/health", { signal: AbortSignal.timeout(700) }).catch(() => null);
      if (health?.ok) {
        const pids = [sudo("systemctl", "show", arm.unit, "--property=MainPID", "--value"), pg.pid(), process.pid];
        const [web, db, self] = await Promise.all(pids.map(async pid => ({ group: await read(`/proc/${pid}/cgroup`), cpu: (await read(`/proc/${pid}/status`)).match(/^Cpus_allowed_list:\s*(.+)$/m)?.[1] })));
        if (!web.group.includes("/t277383.slice/") || !db.group.includes("/t277383.slice/") || web.cpu !== "0-1" || db.cpu !== "0-1" || self.cpu !== "2-3") throw new Error("앱·DB·부하 발생기의 자원 격리가 예상과 다릅니다.");
        arm.base = base; return base;
      }
      await delay(100);
    }
    throw new Error("웹 서버 준비 시간 초과");
  } catch (error) { stopWeb(arm); throw error; } finally { await unlink(environment); }
}
export function stopWeb(arm) { try { sudo("systemctl", "stop", arm.unit); } catch {} }
export const journal = arm => sudo("journalctl", "--no-pager", "--unit=" + arm.unit, "--output=cat").split("\n").filter(line => line.startsWith("PERF ")).map(line => JSON.parse(line.slice(5)));

let next = 0;
export const sampleId = () => "m" + ++next;
export async function call(base, owner, path) {
  const id = sampleId(), t = performance.now();
  try {
    const response = await fetch(base + path, { headers: { cookie: "so_session=" + owner.token, accept: "application/json", "x-perf-sample": id }, signal: AbortSignal.timeout(16_000) });
    const body = await response.json().catch(() => null);
    return { id, path: path.replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g, ":id"), status: response.status, ms: performance.now() - t, body };
  } catch (error) { return { id, path: path.split("?")[0], status: 0, failure: error.name, ms: performance.now() - t, body: null }; }
}
const rowsPath = snapshot => "/v1/home/tasks?view=rows&expandDispatch=false&homeSnapshot=" + encodeURIComponent(snapshot);
const note = ({ body, ...rest }) => rest;

/** bundle: T277-406의 고정 HTTP 묶음. web468: PR #468이 들어간 웹의 홈이 실제로 보내는 다섯 요청. */
export async function openHome(base, owner, kind, sequential = false) {
  const requests = [], start = performance.now();
  const get = async path => { const result = await call(base, owner, path); requests.push(note(result)); return result; };
  const chain = async () => {
    const summary = await get("/v1/home/summary"); if (summary.status !== 200) return;
    const rows = await get(rowsPath(summary.body.snapshot)); if (rows.status !== 200 || kind !== "web468") return;
    const product = rows.body.items[0]?.representativeProductId; if (!product) throw new Error("첫 줄이 상품 줄이 아닙니다");
    const detail = [() => get(`/v1/home/tasks?scope=all&homeSnapshot=${encodeURIComponent(summary.body.snapshot)}&limit=100&productId=${product}`), () => get("/v1/products/" + product)];
    if (sequential) for (const run of detail) await run(); else await Promise.all(detail.map(run => run()));
  };
  const parts = [() => get("/v1/seller/business-name"), ...(kind === "bundle" ? [() => get("/v1/dashboard"), () => get("/v1/products?sort=work_priority&limit=100")] : []), chain];
  if (sequential) for (const run of parts) await run(); else await Promise.all(parts.map(run => run()));
  const expected = 5;
  return { ms: performance.now() - start, ok: requests.length === expected && requests.every(r => r.status === 200), requests };
}
export const save = async (name, value) => { await mkdir(out, { recursive: true }); await writeFile(join(out, name), JSON.stringify(value) + "\n"); };
export const load = () => loadavg()[0];
/** 앞 회차의 늦은 질의가 다음 회차에 섞이지 않게 활성 질의가 없어질 때까지 기다린다. */
export async function settle(arm) {
  const db = new Client({ connectionString: arm.adminUrl }); await db.connect();
  try { for (let i = 0; i < 120; i++) { if ((await db.query("SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend' AND state<>'idle'")).rows[0].n === 0) return; await delay(100); } }
  finally { await db.end(); }
  throw new Error("앞 회차의 질의가 끝나지 않았습니다");
}
