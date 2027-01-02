import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { cpus, loadavg, totalmem } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { withDataset } from "./data.mjs";
import { screens, placeholders, addRoundTrip, requestPath, prepareScreen } from "./browser.mjs";

const label = process.env.PERF_DATASET;
if (!["S", "H"].includes(label)) throw new Error("합성 자료 판을 지정해야 합니다.");
const temp = process.env.RUNNER_TEMP, repo = process.cwd(), out = join(temp, "t277383-raw");
const standalone = join(repo, "apps/web/.next/standalone/apps/web");
const groupPath = "/sys/fs/cgroup/t277383.slice";
const unit = "t277383-web.service", origin = "https://perf.invalid", rtt = 80;
const idleMs = 300_000, repeats = 20;
const focused = process.env.PERF_PROFILE === "concurrency-rtt";
const { Client } = createRequire(join(repo, "packages/server/package.json"))("pg");
const load = () => loadavg().map(value => Number(value.toFixed(2)));
const shell = (bin, args) => execFileSync(bin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024 }).trim();
const sudo = (...args) => shell("sudo", args);
const report = { label, profile: focused ? "concurrency-rtt" : "full", node: process.version, chrome: null, cpu: cpus()[0].model, hostCpuCount: cpus().length,
  hostMemory: totalmem(), loadStart: load(), groups: [], placeholders, rtt, idleMs, runtime: [], requests: [] };
let next = 0;
const id = () => "m" + ++next;
const persist = () => writeFile(join(out, "samples.json"), JSON.stringify(report, null, 1) + "\n");
const read = async filename => (await readFile(filename, "utf8")).trim();
const readGroupStats = async () => ({
  cpu: await read(join(groupPath, "cpu.stat")),
  currentMemory: Number(await read(join(groupPath, "memory.current"))),
  peakMemory: Number(await read(join(groupPath, "memory.peak"))),
  memoryEvents: await read(join(groupPath, "memory.events")),
  ioPressure: await read(join(groupPath, "io.pressure")),
});

async function port() {
  const reserve = createServer();
  reserve.listen(0, "127.0.0.1");
  await once(reserve, "listening");
  const { port } = reserve.address();
  await new Promise((resolve, reject) => reserve.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startWeb(dataset, manifest, pg, trace = true) {
  const webPort = await port(), base = "http://127.0.0.1:" + webPort;
  const environment = join(temp, "t277383-runtime.env");
  const values = { NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: webPort, DATABASE_URL: dataset.appUrl,
    CONSENT_MANIFEST_DIGEST: manifest, PUBLIC_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: "1",
    PERF_PG_PORT: new URL(dataset.appUrl).port,
    ...(trace ? { NODE_OPTIONS: "--require=" + join(repo, "scripts/perf/remeasure/trace.cjs") } : {}) };
  await writeFile(environment, Object.entries(values).map(([k, v]) => k + '="' + v + '"').join("\n"), { mode: 0o600 });
  try {
    sudo("systemd-run", "--quiet", "--collect", "--unit=" + unit, "--slice=t277383.slice",
      "--uid=" + shell("id", ["-u"]), "--working-directory=" + standalone,
      "--property=EnvironmentFile=" + environment, process.execPath, join(standalone, "server.js"));
    for (let attempt = 0; attempt < 100; attempt++) {
      const health = await fetch(base + "/health", { signal: AbortSignal.timeout(700) }).catch(() => null);
      if (health?.ok && (await health.json()).service === "web") {
        const webPid = sudo("systemctl", "show", unit, "--property=MainPID", "--value");
        const [web, db, browser] = await Promise.all([webPid, pg.pid(), process.pid].map(async pid => ({
          cgroup: await read("/proc/" + pid + "/cgroup"),
          cpu: (await read("/proc/" + pid + "/status")).match(/^Cpus_allowed_list:\s*(.+)$/m)?.[1],
        })));
        if (!web.cgroup.includes("/t277383.slice/") || !db.cgroup.includes("/t277383.slice/")
          || web.cpu !== "0-1" || db.cpu !== "0-1" || browser.cpu !== "2-3") throw new Error("앱·DB·부하 발생기의 자원 격리가 예상과 다릅니다.");
        report.runtime.push({ trace, web, db: { cpu: db.cpu, inSharedSlice: true }, browser,
          quota: await read(join(groupPath, "cpu.max")), allowedCpu: await read(join(groupPath, "cpuset.cpus.effective")),
          memoryMax: Number(await read(join(groupPath, "memory.max"))), swapMax: Number(await read(join(groupPath, "memory.swap.max"))) });
        return base;
      }
      await delay(100);
    }
    throw new Error("웹 서버 준비 시간 초과");
  } catch (error) { stopWeb(); throw error; }
  finally { await unlink(environment); }
}

function stopWeb() {
  try { sudo("systemctl", "stop", unit); } catch {}
}

function journal() {
  const lines = sudo("journalctl", "--no-pager", "--unit=" + unit, "--output=cat").split("\n");
  return lines.filter(line => line.startsWith("PERF ")).map(line => JSON.parse(line.slice(5)));
}

function pgEvidence(pg) {
  return pg.logs().split("\n").flatMap(line => {
    const parts = line.match(/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+) UTC \[(\d+)\] ([A-Z0-9]{5})\s+/);
    if (!parts) return [];
    const [, date, pid, sqlstate] = parts;
    const type = /still waiting/.test(line) ? "lock_wait" : /acquired .* after/.test(line) ? "lock_acquired"
      : /terminating connection|canceling statement|ERROR:/.test(line) ? "error" : null;
    return type ? [{ time: Date.parse(date.replace(" ", "T") + "Z"), pid: +pid, sqlstate, type,
      waitMs: Number(line.match(/after ([\d.]+) ms/)?.[1] ?? 0) || null }] : [];
  });
}

async function startLockObserver(database) {
  const client = new Client({ connectionString: database });
  await client.connect();
  const seen = [];
  let running = true;
  const observe = (async () => {
    while (running) {
      const result = await client.query("SELECT pid,wait_event_type,wait_event,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock'");
      if (result.rows.length) seen.push({ at: Date.now(), rows: result.rows });
      await delay(100);
    }
  })();
  return async () => { running = false; try { await observe; } finally { await client.end(); } return seen; };
}

async function runScreens(browser, base, dataset, owners, name, selected, sellerIds = [0], rounds = 1, monitor = false) {
  const group = { name, loadStart: load(), cgroupStart: await readGroupStats(), samples: [], locks: [] };
  report.groups.push(group);
  try {
    for (const screen of selected) {
      for (let i = 0; i < rounds; i++) {
        const jobs = await Promise.all(sellerIds.map(index => prepareScreen(browser, base, owners[index], dataset.product, screen, id)));
        try {
          const before = load(), begin = Date.now();
          const stop = monitor ? await startLockObserver(dataset.adminUrl) : null;
          let samples;
          try { samples = await Promise.all(jobs.map(job => job.sample())); }
          finally { if (stop) group.locks.push(...await stop()); }
          group.samples.push(...samples.map((sample, index) => ({ ...sample, before, load: load(), round: i, seller: sellerIds[index], begin })));
        } finally { await Promise.allSettled(jobs.map(job => job.close())); }
      }
      console.log(name, screen[0], "회차", rounds, "표본", rounds * sellerIds.length);
      await persist();
    }
  } finally {
    group.loadEnd = load();
    group.cgroupEnd = await readGroupStats();
    await persist();
  }
  return group;
}

async function api(base, owner, path) {
  const started = Date.now(), t = performance.now(), sampleId = id();
  try {
    const response = await fetch(base + path, { headers: { cookie: "so_session=" + owner.token,
      accept: "application/json", "x-perf-sample": sampleId }, signal: AbortSignal.timeout(16000) });
    const body = await response.json().catch(() => null);
    return { body, measure: { id: sampleId, path: requestPath(base + path), started, ms: performance.now() - t,
      status: response.status, trace: response.headers.get("x-request-id") } };
  } catch (error) {
    return { measure: { id: sampleId, path: requestPath(base + path), started, ms: performance.now() - t, failure: error.name } };
  }
}

async function httpBurst(base, dataset, owners) {
  const group = { name: "http-20-sellers", loadStart: load(), cgroupStart: await readGroupStats(), samples: [], locks: [] };
  report.groups.push(group);
  const stop = await startLockObserver(dataset.adminUrl);
  try {
    await Promise.all(owners.slice(0, 20).map(async (owner, seller) => {
      const start = performance.now(), before = load(), requests = [];
      async function get(path) {
        const result = await api(base, owner, path);
        requests.push(result.measure);
        return result;
      }
      let first = null;
      await Promise.all([
        get("/v1/seller/business-name"),
        get("/v1/dashboard"),
        get("/v1/products?sort=work_priority&limit=100"),
        get("/v1/home/summary").then(async summary => {
          if (summary.measure.status !== 200 || !summary.body?.snapshot) return;
          const tasks = await get("/v1/home/tasks?view=rows&expandDispatch=false&homeSnapshot=" + encodeURIComponent(summary.body.snapshot));
          if (tasks.measure.status === 200) first = performance.now() - start;
        }),
      ]);
      group.samples.push({ screen: "홈 첫 HTTP 묶음", seller, first, all: requests.every(req => req.status === 200) && first !== null ? performance.now() - start : null,
        before, load: load(), api: requests });
    }));
  } finally {
    group.locks = await stop();
    group.loadEnd = load();
    group.cgroupEnd = await readGroupStats();
    await persist();
  }
}

async function rttProbe(direct, wan) {
  const probes = [];
  for (let i = 0; i < 5; i++) {
    for (const [name, address] of [["loopback", direct], ["rtt", wan]]) {
      const at = performance.now();
      const response = await fetch(address + "/health");
      await response.arrayBuffer();
      probes.push({ name, ms: performance.now() - at, status: response.status });
    }
  }
  return probes;
}

function safeFailure(error) {
  const result = { name: error.name, sqlstate: /^[0-9A-Z]{5}$/.test(error.code) ? error.code : null,
    stage: report.stage, systemCode: /^(?:ECONNREFUSED|EPIPE|ETIMEDOUT|ENOBUFS)$/.test(error.code) ? error.code : null, source: error.stack?.match(/remeasure\/[a-z.]+:\d+/)?.[0] };
  if (typeof error.message === "string" && /^[가-힣·\s]+$/.test(error.message)) result.message = error.message;
  return result;
}

await mkdir(out, { recursive: true });
let browser;
try {
  report.stage = "브라우저 시작";
  browser = await chromium.launch();
  report.chrome = browser.version();
  report.stage = "합성 자료 준비";
  await persist();
  await withDataset(label, async (dataset, owners, manifest, pgVersion, pg) => {
    const { appUrl, adminUrl, product, ...counts } = dataset;
    report.counts = counts;
    report.pgVersion = pgVersion;
    let base, wan;
    try {
      report.stage = "자료 직후";
      base = await startWeb(dataset, manifest, pg);
      await runScreens(browser, base, dataset, owners, "fresh-seed", [screens[0]]);
      report.requests = journal();
      await persist();
      if (!report.requests.some(entry => entry.type === "http" && entry.sqlCount > 0)) throw new Error("합성 읽기의 DB 계측을 확인하지 못했습니다");
      stopWeb();
      report.stage = "웹·DB 재시작 직후";
      await pg.restart();
      base = await startWeb(dataset, manifest, pg);
      await runScreens(browser, base, dataset, owners, "restart", [screens[0]]);
      report.stage = "단독 대조·80ms 왕복";
      wan = await addRoundTrip(base, rtt);
      report.rttProbe = await rttProbe(base, wan.base);
      const selected = focused ? screens.filter(screen => ["/", "/products/mapping", "/products/@product"].includes(screen[1])) : screens;
      await runScreens(browser, base, dataset, owners, "loopback", selected, [0], repeats);
      await runScreens(browser, wan.base, dataset, owners, "rtt80", selected, [0], repeats);
      report.stage = "동시 접속";
      await runScreens(browser, base, dataset, owners, "same-seller-5", [screens[0]], [0, 0, 0, 0, 0], 4, true);
      await runScreens(browser, base, dataset, owners, "five-plus-five", [screens[0]], [0, 0, 0, 0, 0, 1, 2, 3, 4, 5], 2, true);
      await httpBurst(base, dataset, owners);
      if (focused) {
        await runScreens(browser, wan.base, dataset, owners, "five-plus-five-rtt80", [screens[0]], [0, 0, 0, 0, 0, 1, 2, 3, 4, 5], 2, true);
      }
      await wan.close();
      wan = null;
      report.requests = journal();
      report.pgEvidence = pgEvidence(pg);
      await persist();
      report.stage = "오래 쉰 뒤";
      const idleStarted = Date.now();
      await delay(idleMs);
      report.actualIdleMs = Date.now() - idleStarted;
      await runScreens(browser, base, dataset, owners, "idle", [screens[0]]);
      report.stage = "계측 유무 짝 비교";
      for (let i = 0; i < 2; i++) {
        for (const trace of i % 2 === 0 ? [false, true] : [true, false]) {
          stopWeb();
          base = await startWeb(dataset, manifest, pg, trace);
          await runScreens(browser, base, dataset, owners, "overhead-warmup", [screens[0]]);
          await runScreens(browser, base, dataset, owners, trace ? "overhead-on" : "overhead-off", [screens[0]], [0], 5);
        }
      }
      report.stage = "완료";
    } finally {
      await wan?.close();
      stopWeb();
      report.requests = journal();
      report.pgEvidence = pgEvidence(pg);
      report.loadEnd = load();
      await persist();
    }
  });
} catch (error) {
  report.failure = safeFailure(error);
  console.error(JSON.stringify(report.failure));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await persist();
}
