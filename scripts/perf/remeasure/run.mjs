import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { cpus, loadavg, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { withDataset } from "./data.mjs";
import { screens, addRoundTrip, requestPath, prepareScreen } from "./browser.mjs";

const label = process.env.PERF_DATASET;
if (!["S", "H"].includes(label)) throw new Error("합성 자료 판을 지정해야 합니다.");
const temp = process.env.RUNNER_TEMP, repo = process.cwd(), out = join(temp, "t277383-raw");
const standalone = join(repo, "apps/web/.next/standalone/apps/web");
const groupPath = "/sys/fs/cgroup/t277383.slice";
const unit = "t277383-web.service", origin = "https://perf.invalid", rtt = 80;
const repeats = 5;
const profile = process.env.PERF_PROFILE ?? "home-load";
const { Client } = createRequire(join(repo, "packages/server/package.json"))("pg");
const load = () => loadavg().map(value => Number(value.toFixed(2)));
const shell = (bin, args) => execFileSync(bin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024 }).trim();
const sudo = (...args) => shell("sudo", args);
const report = { label, profile, node: process.version, chrome: null, cpu: cpus()[0].model, hostCpuCount: cpus().length,
  hostMemory: totalmem(), loadStart: load(), groups: [], rtt, runtime: [], requests: [] };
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
  const standalonePg = trace ? shell("find", [dirname(dirname(standalone)), "-type", "f", "-path", "*/pg/lib/index.js"]) : "";
  if (trace && (!standalonePg || standalonePg.includes("\n"))) throw new Error("독립 빌드의 PG 모듈을 하나로 찾지 못했습니다");
  const values = { NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: webPort, DATABASE_URL: dataset.appUrl,
    CONSENT_MANIFEST_DIGEST: manifest, PUBLIC_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: "1",
    PERF_PG_PORT: new URL(dataset.appUrl).port,
    ...(profile === "explain-server" ? { PERF_SQL_CPU: "1" } : {}),
    ...(trace ? { PERF_PG_MODULE: standalonePg, NODE_OPTIONS: "--require=" + join(repo, "scripts/perf/remeasure/trace.cjs") } : {}) };
  await writeFile(environment, Object.entries(values).map(([k, v]) => k + '="' + v + '"').join("\n"), { mode: 0o600 });
  try {
    sudo("systemd-run", "--quiet", "--collect", "--unit=" + unit, "--slice=t277383.slice",
      "--uid=" + shell("id", ["-u"]), "--working-directory=" + standalone,
      "--property=EnvironmentFile=" + environment, "--property=LogRateLimitIntervalSec=0", process.execPath, join(standalone, "server.js"));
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

async function httpBurst(base, dataset, owners, name, arrivalSpanMs, rounds = 2) {
  const group = { name, arrivalSpanMs, loadStart: load(), cgroupStart: await readGroupStats(), samples: [], locks: [] };
  report.groups.push(group);
  try {
    for (let round = 0; round < rounds; round++) {
      const stop = await startLockObserver(dataset.adminUrl);
      const burstStart = performance.now();
      try {
        const samples = await Promise.all(owners.slice(0, 20).map(async (owner, seller) => {
          const plannedMs = Math.round(seller * arrivalSpanMs / 19);
          if (plannedMs) await delay(plannedMs);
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
          return { screen: "홈 첫 HTTP 묶음", seller, round, first, arrivalMs: start - burstStart, plannedMs,
            all: requests.every(req => req.status === 200) && first !== null ? performance.now() - start : null,
            before, load: load(), api: requests };
        }));
        group.samples.push(...samples);
      } finally { group.locks.push(...await stop()); }
    }
    console.log(name, "회차", rounds, "표본", group.samples.length);
  } finally {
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

async function configurePlans(dataset) {
  const database = new URL(dataset.adminUrl).pathname.slice(1);
  if (!/^sellerorder_loading_[sh]$/.test(database)) throw new Error("격리 합성 DB 이름이 아닙니다");
  const client = new Client({ connectionString: dataset.adminUrl });
  await client.connect();
  try {
    await client.query("LOAD 'auto_explain'");
    await client.query(`ALTER DATABASE ${database} SET session_preload_libraries = 'auto_explain'`);
    await client.query(`ALTER DATABASE ${database} SET auto_explain.log_min_duration = '3ms'`);
    await client.query(`ALTER DATABASE ${database} SET auto_explain.log_analyze = on`);
    await client.query(`ALTER DATABASE ${database} SET auto_explain.log_buffers = on`);
    await client.query(`ALTER DATABASE ${database} SET auto_explain.log_triggers = on`);
    await client.query(`ALTER DATABASE ${database} SET auto_explain.log_nested_statements = on`);
    await client.query(`ALTER DATABASE ${database} SET auto_explain.log_format = 'json'`);
    await client.query(`ALTER DATABASE ${database} SET auto_explain.log_parameter_max_length = 0`);
  } finally { await client.end(); }
}

function planNodes(plan) {
  if (!plan) return [];
  return [{ kind: plan["Node Type"], relation: plan["Relation Name"], index: plan["Index Name"],
    rows: plan["Actual Rows"], loops: plan["Actual Loops"], timeMs: plan["Actual Total Time"],
    removed: plan["Rows Removed by Filter"], hit: plan["Shared Hit Blocks"], read: plan["Shared Read Blocks"] },
    ...(plan.Plans ?? []).flatMap(planNodes)];
}

function explainedQueries(pg) {
  return pg.logs().split(/(?=^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+ UTC \[\d+\] [A-Z0-9]{5} )/m).flatMap(record => {
    const match = record.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+) UTC \[(\d+)\] [A-Z0-9]{5} .*?duration: ([\d.]+) ms\s+plan:\s*([\s\S]+)/);
    if (!match) return [];
    const body = JSON.parse(match[4]);
    const entries = Array.isArray(body) ? body : [body];
    return entries.map(plan => ({ at: Date.parse(match[1].replace(" ", "T") + "Z"), pid: Number(match[2]),
      elapsedMs: Number(match[3]), digest: createHash("sha256").update(plan["Query Text"] ?? "").digest("hex").slice(0, 12),
      nodes: planNodes(plan.Plan), triggers: (plan.Triggers ?? []).map(trigger => ({ name: trigger["Trigger Name"],
        relation: trigger.Relation, timeMs: trigger.Time, calls: trigger.Calls })) }));
  });
}

async function profileEndpoint(base, owner, path, phase) {
  const result = await api(base, owner, path);
  const sample = { phase, ...result.measure };
  if (sample.status !== 200) throw new Error("합성 경로 확인 실패");
  report.endpoints.push(sample);
  return result.body;
}

async function explainServer(dataset, owners, manifest, pg) {
  report.endpoints = [];
  report.plans = [];
  for (const phase of ["cpu", "explain"]) {
    report.stage = `경로별 ${phase}`;
    if (phase === "explain") await configurePlans(dataset);
    const base = await startWeb(dataset, manifest, pg, true);
    try {
      for (let i = 0; i < (phase === "cpu" ? 6 : 2); i++) {
        const currentPhase = i === 0 && phase === "cpu" ? "warmup" : phase;
        const calls = [
          "/v1/home/summary", "/v1/dashboard", "/v1/products?sort=work_priority&limit=100",
        ];
        for (const path of i % 2 ? calls.toReversed() : calls) {
          const input = await profileEndpoint(base, owners[0], path, currentPhase);
          if (path !== "/v1/home/summary") continue;
          const query = "/v1/home/tasks?view=rows&expandDispatch=false";
          if (!input.snapshot) throw new Error("합성 요약 스냅숏 누락");
          await profileEndpoint(base, owners[0], query + "&homeSnapshot=" + encodeURIComponent(input.snapshot), currentPhase);
        }
        await persist();
      }
    } finally { stopWeb(); }
  }
  report.requests = journal();
  report.plans = explainedQueries(pg);
  if (!report.plans.some(plan => plan.triggers.length) || !report.requests.some(entry => entry.type === "sql" && entry.pgCpuMs > 0)) {
    throw new Error("실행 계획·트리거·쿼리 CPU 계측 누락");
  }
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
  if (profile !== "explain-server") {
    browser = await chromium.launch();
    report.chrome = browser.version();
  }
  report.stage = "합성 자료 준비";
  await persist();
  await withDataset(label, async (dataset, owners, manifest, pgVersion, pg) => {
    const { appUrl, adminUrl, product, ...counts } = dataset;
    report.counts = counts;
    report.pgVersion = pgVersion;
    if (profile === "explain-server") {
      try { await explainServer(dataset, owners, manifest, pg); }
      finally {
        if (!report.requests.length) report.requests = journal();
        report.pgEvidence = pgEvidence(pg);
        report.loadEnd = load();
        await persist();
      }
      report.stage = "완료";
      return;
    }
    let base, wan;
    try {
      report.stage = "브라우저 대조와 계측 확인";
      base = await startWeb(dataset, manifest, pg);
      wan = await addRoundTrip(base, rtt);
      report.rttProbe = await rttProbe(base, wan.base);
      await runScreens(browser, base, dataset, owners, "solo-0", [screens[0]], [0], repeats);
      const probe = journal();
      if (!probe.some(entry => entry.type === "http" && entry.sqlCount > 0 && entry.cpuMs > 0)
        || !probe.some(entry => entry.type === "pool" && entry.pgCpuMs > 0)) {
        throw new Error("요청별 연결 풀·앱·DB CPU 계측을 확인하지 못했습니다");
      }
      await runScreens(browser, wan.base, dataset, owners, "solo-80", [screens[0]], [0], repeats);
      report.stage = "홈 동시 접속과 분산 접속";
      const mixed = [0, 0, 0, 0, 0, 1, 2, 3, 4, 5];
      // Separate two repetitions and reverse the condition order for the second.
      const cases = [
        () => runScreens(browser, base, dataset, owners, "mixed-0", [screens[0]], mixed, 1, true),
        () => httpBurst(wan.base, dataset, owners, "burst-80", 0, 1),
        () => httpBurst(base, dataset, owners, "spread-0", 10_000, 1),
        () => runScreens(browser, wan.base, dataset, owners, "mixed-80", [screens[0]], mixed, 1, true),
        () => httpBurst(base, dataset, owners, "burst-0", 0, 1),
        () => httpBurst(wan.base, dataset, owners, "spread-80", 10_000, 1),
      ];
      for (const run of [...cases, ...cases.toReversed()]) await run();
      const sellers = Array.from({ length: 20 }, (_, index) => index);
      await runScreens(browser, base, dataset, owners, "actual-20-0", [screens[0]], sellers, 2, true);
      await runScreens(browser, wan.base, dataset, owners, "actual-20-80", [screens[0]], sellers, 2, true);
      report.stage = "상세 계측 없는 부하 대조";
      await wan.close();
      wan = null;
      stopWeb();
      report.requests = journal();
      await persist();
      base = await startWeb(dataset, manifest, pg, false);
      wan = await addRoundTrip(base, rtt);
      await runScreens(browser, base, dataset, owners, "solo-off-0", [screens[0]], [0], repeats);
      await runScreens(browser, wan.base, dataset, owners, "solo-off-80", [screens[0]], [0], repeats);
      await runScreens(browser, base, dataset, owners, "mixed-off-0", [screens[0]], mixed, 2, true);
      await runScreens(browser, wan.base, dataset, owners, "mixed-off-80", [screens[0]], mixed, 2, true);
      await httpBurst(base, dataset, owners, "burst-off-0", 0, 5);
      await httpBurst(wan.base, dataset, owners, "burst-off-80", 0, 5);
      await httpBurst(base, dataset, owners, "spread-off-0", 10_000, 2);
      await httpBurst(wan.base, dataset, owners, "spread-off-80", 10_000, 2);
      await runScreens(browser, base, dataset, owners, "actual-20-off-0", [screens[0]], sellers, 2, true);
      await runScreens(browser, wan.base, dataset, owners, "actual-20-off-80", [screens[0]], sellers, 2, true);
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
