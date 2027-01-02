// T277-410. PERF_MODE: cost(요청별 CPU) | explain(트리거 시간·중첩 문장·묶음 부품) | load(고정 20명·혼합 10개) | rate(초당 홈 열기)
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { withDataset } from "../remeasure/data.mjs";
import { prepareScreen, screens } from "../remeasure/browser.mjs";
import { Client, call, cloneArms, cpuModel, groupCpuMs, journal, load, median, openHome, p95, sampleId, save, settle, startWeb, stopWeb } from "./lab.mjs";
import { resetStatements, readStatements } from "./statements.mjs";

const label = process.env.PERF_DATASET, mode = process.env.PERF_MODE, home = process.env.PERF_HOME;
const names = process.env.PERF_ARMS.split(",");
const report = { task: "T277-410", label, mode, home, arms: names, cpu: cpuModel(), node: process.version, startedAt: new Date().toISOString(), loadStart: load() };
const turn = (list, i) => i % 2 ? [...list].reverse() : list;
const digest = value => createHash("sha256").update(value).digest("hex").slice(0, 12);
const stable = value => JSON.stringify(value, (key, v) => ["snapshot", "asOf", "observedAt"].includes(key) ? undefined : v);

async function cost(arms, owners, manifest, pg) {
  const repeats = Number(process.env.PERF_REPEATS ?? 8);
  for (const arm of arms) await startWeb(arm, manifest, pg, true);
  report.samples = [];
  const product = (await call(arms[0].base, owners[0], "/v1/products?sort=work_priority&limit=1")).body.items[0].id;
  for (let i = 0; i <= repeats; i++) for (const arm of turn(arms, i)) {
    const phase = i ? "measure" : "warmup", take = async path => { const r = await call(arm.base, owners[0], path); if (r.status !== 200) throw new Error("합성 경로 확인 실패 " + r.path + " " + r.status); return r; };
    const push = (r, extra = {}) => report.samples.push({ arm: arm.name, phase, round: i, id: r.id, path: r.path.split("&homeSnapshot")[0], ms: r.ms, ...extra });
    push(await take("/v1/seller/business-name"));
    const summary = await take("/v1/home/summary"); push(summary, { same: digest(stable(summary.body)) });
    const snapshot = encodeURIComponent(summary.body.snapshot), rows = await take("/v1/home/tasks?view=rows&expandDispatch=false&homeSnapshot=" + snapshot);
    push(rows, { same: digest(stable([rows.body.total, rows.body.groupCounts, rows.body.items.map(x => x.displayName)])) });
    const detail = await take(`/v1/home/tasks?scope=all&homeSnapshot=${snapshot}&limit=100&productId=${rows.body.items[0].representativeProductId ?? product}`); push({ ...detail, path: "/v1/home/tasks?scope=all&productId" });
    push(await take("/v1/products/" + (rows.body.items[0].representativeProductId ?? product)));
    push(await take("/v1/dashboard"));
    const list = await take("/v1/products?sort=work_priority&limit=100"); push(list, { same: digest(stable(list.body.items.map(x => [x.id, x.name, x.todoCount]))) });
  }
  await delay(300);
  const http = new Map(), pool = new Map(), sql = new Map();
  for (const arm of arms) {
    stopWeb(arm);
    for (const e of journal(arm)) {
      if (e.type === "http") http.set(e.id, e.cpuMs);
      if (e.type === "pool" && e.pgCpuMs != null) pool.set(e.id, (pool.get(e.id) ?? 0) + e.pgCpuMs);
      if (e.type === "sql") { const list = sql.get(e.id) ?? []; list.push([e.digest, e.leading, e.refs[0] ?? "", e.pgCpuMs]); sql.set(e.id, list); }
    }
  }
  for (const s of report.samples) Object.assign(s, { nodeCpuMs: http.get(s.id) ?? null, pgCpuMs: pool.get(s.id) ?? null, sql: sql.get(s.id) ?? [] });
  if (report.samples.some(s => s.phase === "measure" && (s.nodeCpuMs === null || s.pgCpuMs === null))) throw new Error("요청별 CPU 계측 누락");
  report.summary = arms.map(arm => ({ arm: arm.name, paths: Object.fromEntries([...new Set(report.samples.map(s => s.path))].map(path => {
    const set = report.samples.filter(s => s.arm === arm.name && s.phase === "measure" && s.path === path);
    return [path, { n: set.length, pg: +median(set.map(s => s.pgCpuMs)).toFixed(2), node: +median(set.map(s => s.nodeCpuMs)).toFixed(2), wall: +median(set.map(s => s.ms)).toFixed(1), same: [...new Set(set.map(s => s.same).filter(Boolean))] }];
  })) }));
  console.log(JSON.stringify(report.summary, null, 1));
}

const planTriggers = logs => logs.split(/(?=^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+ UTC \[\d+\] [A-Z0-9]{5} )/m).flatMap(record => {
  const m = record.match(/^(\S+ \S+) UTC \[(\d+)\] [A-Z0-9]{5} .*?duration: ([\d.]+) ms\s+plan:\s*([\s\S]+)/); if (!m) return [];
  let body; try { body = JSON.parse(m[4]); } catch { return []; }
  return (Array.isArray(body) ? body : [body]).filter(p => p.Triggers?.length).map(p => ({ at: Date.parse(m[1].replace(" ", "T") + "Z"), ms: +m[3], digest: digest(p["Query Text"] ?? ""), head: (p["Query Text"] ?? "").replace(/\s+/g, " ").slice(0, 60),
    triggers: p.Triggers.map(t => ({ name: t["Trigger Name"], relation: t.Relation, ms: t.Time, calls: t.Calls })) }));
});

async function explain(arms, owners, manifest, pg, dataset) {
  const admin = async arm => { const c = new Client({ connectionString: arm.adminUrl }); await c.connect(); return c; };
  // 1) 트리거 시간. CPU와 따로 잰 값이라 더하지 않는다.
  for (const arm of arms) { const c = await admin(arm); await c.query("LOAD 'auto_explain'");
    for (const [k, v] of Object.entries({ session_preload_libraries: "auto_explain", "auto_explain.log_min_duration": "3ms", "auto_explain.log_analyze": "on", "auto_explain.log_triggers": "on", "auto_explain.log_format": "json", "auto_explain.log_parameter_max_length": "0" })) await c.query(`ALTER DATABASE ${arm.db} SET ${k}='${v}'`);
    await c.end(); await startWeb(arm, manifest, pg, false); }
  const windows = [];
  for (let i = 0; i < 6; i++) for (const arm of turn(arms, i)) { const from = Date.now(); const r = await call(arm.base, owners[0], "/v1/home/summary"); if (r.status !== 200) throw new Error("요약 실패"); await delay(30); windows.push({ arm: arm.name, round: i, from, to: Date.now() }); }
  const plans = planTriggers(pg.logs());
  report.triggers = windows.filter(w => w.round > 0).flatMap(w => plans.filter(p => p.at >= w.from && p.at <= w.to).map(p => ({ arm: w.arm, round: w.round, ...p })));
  if (!report.triggers.length) throw new Error("트리거 시간 계측 누락");
  for (const arm of arms) { stopWeb(arm); const c = await admin(arm); await c.query(`ALTER DATABASE ${arm.db} RESET ALL`); await c.end(); }
  // 2) 중첩 문장. 계측이 켜져 절대 시간은 조금 크다. 횟수와 비율을 본다.
  const first = await admin(arms[0]);
  for (const s of ["shared_preload_libraries='pg_stat_statements'", "pg_stat_statements.track='all'", "pg_stat_statements.track_planning=on", "track_functions='all'"]) await first.query("ALTER SYSTEM SET " + s).catch(async error => { if (!s.startsWith("pg_stat")) throw error; await first.query("LOAD 'pg_stat_statements'").catch(() => {}); });
  await first.end(); await pg.restart();
  const again = await admin(arms[0]); await again.query("ALTER SYSTEM SET pg_stat_statements.track='all'"); await again.query("ALTER SYSTEM SET pg_stat_statements.track_planning=on"); await again.query("SELECT pg_reload_conf()"); await again.end();
  report.statements = {};
  for (const arm of arms) {
    const c = await admin(arm); await c.query("CREATE EXTENSION pg_stat_statements SCHEMA public"); await startWeb(arm, manifest, pg, false);
    for (let i = 0; i < 6; i++) await call(arm.base, owners[0], "/v1/home/summary");
    await resetStatements(c); for (let i = 0; i < 6; i++) { const r = await call(arm.base, owners[0], "/v1/home/summary"); if (r.status !== 200) throw new Error("요약 실패"); }
    stopWeb(arm); await delay(400); report.statements[arm.name] = { requests: 6, ...await readStatements(c, 120) }; await c.end();
  }
  report.parts = await bundleParts(arms[0], owners[0]);
}

/** 묶음 한 행 안의 부품. 검사를 뺀 저장·읽기만 재서 그 안의 아래쪽 한계를 본다. 같은 행을 같은 표 모양에 넣는다. */
async function bundleParts(arm, owner) {
  const c = new Client({ connectionString: arm.adminUrl }); await c.connect(); const result = {};
  const cpu = async run => { const t = performance.now(); await run(); return performance.now() - t; };
  try {
    await c.query("SET session_replication_role=replica; CREATE TABLE public.perf_bundle(seller_id uuid,snapshot_id uuid,kind text,payload jsonb,PRIMARY KEY(seller_id,snapshot_id,kind))");
    const root = (await c.query("SELECT id FROM read_snapshots WHERE seller_id=$1 AND kind='home' AND payload_purged_at IS NULL ORDER BY as_of DESC LIMIT 1", [owner.sellerId])).rows[0].id;
    for (const table of ["read_snapshot_tasks", "read_snapshot_dispatch_items"]) {
      const cols = (await c.query("SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attname NOT IN ('id','snapshot_id')", [table])).rows[0].c;
      const payload = (await c.query(`SELECT jsonb_agg(to_jsonb(t))::text p FROM ${table} t WHERE snapshot_id=$1`, [root])).rows[0].p;
      const rows = [], bundle = [], readRows = [], readBundle = [];
      for (let i = 0; i < 12; i++) {
        const id = (await c.query("SELECT gen_random_uuid() id")).rows[0].id;
        const a = await cpu(() => c.query(`INSERT INTO ${table}(id,snapshot_id,${cols}) SELECT gen_random_uuid(),$1::uuid,${cols} FROM ${table} WHERE snapshot_id=$2`, [id, root]));
        const b = await cpu(() => c.query("INSERT INTO public.perf_bundle VALUES($1,$2,$3,$4::jsonb)", [owner.sellerId, id, table, payload]));
        const r1 = await cpu(() => c.query(`SELECT * FROM ${table} WHERE snapshot_id=$1`, [id]));
        const r2 = await cpu(() => c.query(`SELECT r.* FROM public.perf_bundle b,jsonb_populate_recordset(null::${table},b.payload) r WHERE b.seller_id=$1 AND b.snapshot_id=$2 AND b.kind=$3`, [owner.sellerId, id, table]));
        if (i) { rows.push(a); bundle.push(b); readRows.push(r1); readBundle.push(r2); }
      }
      result[table] = { payloadBytes: payload.length, insertRowsNoTriggerMs: median(rows), insertBundleMs: median(bundle), readRowsMs: median(readRows), readBundleMs: median(readBundle), n: rows.length };
    }
  } finally { await c.end(); }
  return result;
}

const MIXED = [0, 0, 0, 0, 0, 1, 2, 3, 4, 5], FIXED = Array.from({ length: 20 }, (_, i) => i);
async function loadRun(arms, owners, manifest, pg, dataset) {
  const { chromium } = await import("@playwright/test"), browser = await chromium.launch(); report.groups = [];
  try {
    for (const arm of arms) await startWeb(arm, manifest, pg, false);
    for (const arm of arms) for (const kind of ["bundle", "web468"]) await openHome(arm.base, owners[19], kind);
    const http = (sellers, kind) => async arm => { const homes = await Promise.all(sellers.map(s => openHome(arm.base, owners[s], kind))); return { homes: homes.map(h => ({ ms: h.ms, ok: h.ok, requests: h.requests.map(r => ({ path: r.path.split("&homeSnapshot")[0], status: r.status, ms: r.ms })) })) }; };
    const screen = async arm => { const jobs = await Promise.all(MIXED.map(s => prepareScreen(browser, arm.base, owners[s], dataset.product, screens[0], sampleId)));
      try { const from = await groupCpuMs(), samples = await Promise.all(jobs.map(j => j.sample())); return { from, homes: samples.map(s => ({ ms: s.all, first: s.first, ok: s.all !== null, requests: s.api.map(a => ({ path: a.path, status: a.status, ms: a.ms })) })) }; } finally { await Promise.allSettled(jobs.map(j => j.close())); } };
    const cases = { "고정 20명": http(FIXED, "bundle"), "혼합 10개 화면": screen, "고정 20명 #468 홈": http(FIXED, "web468"), "혼합 10개 #468 홈": http(MIXED, "web468") };
    const rounds = Number(process.env.PERF_REPEATS ?? 5), only = process.env.PERF_CASES?.split(",");
    for (const [name, run] of Object.entries(cases).filter(([name]) => !only || only.includes(name))) for (let i = 0; i < rounds; i++) for (const arm of turn(arms, i)) {
      await settle(arm); const before = await groupCpuMs(), t = performance.now(), result = await run(arm); await settle(arm);
      const cpuSec = (await groupCpuMs() - (result.from ?? before)) / 1000, all = result.homes.flatMap(h => h.requests);
      const row = { name, arm: arm.name, round: i, cpuSec: +cpuSec.toFixed(3), wallMs: Math.round(performance.now() - t), done: result.homes.filter(h => h.ok).length, tried: result.homes.length, s503: all.filter(r => r.status === 503).length, requests: all.length,
        maxRequestMs: Math.round(Math.max(...all.map(r => r.ms ?? 0))), p95HomeMs: Math.round(p95(result.homes.map(h => h.ok ? h.ms : 1e6))), homes: result.homes };
      report.groups.push(row); const { homes, ...shown } = row; console.log(JSON.stringify(shown)); await save(`${mode}.json`, report);
    }
  } finally { await browser.close(); for (const arm of arms) stopWeb(arm); }
}

/** 일정한 간격으로 홈을 연다. 판매자 20명을 차례로 돈다. 모두 성공하고 p95가 2초 안이면 통과다. */
async function rateStep(arm, owners, kind, perSecond, seconds) {
  const total = Math.max(20, Math.round(perSecond * seconds)), gap = 1000 / perSecond, limit = 2000, allowed = total - Math.ceil(total * 0.95);
  await settle(arm); const cpu = await groupCpuMs(), start = performance.now(), homes = []; let bad = 0, stopped = false; const running = [];
  for (let i = 0; i < total && !stopped; i++) {
    const wait = start + i * gap - performance.now(); if (wait > 0) await delay(wait); if (stopped) break;
    running.push(openHome(arm.base, owners[i % 20], kind).then(h => { homes.push({ ms: Math.round(h.ms), ok: h.ok, at: Math.round(i * gap) }); if (!h.ok || h.ms > limit) bad++; if (!h.ok || bad > allowed) stopped = true; }));
  }
  const wallMs = performance.now() - start; await Promise.all(running); await settle(arm);
  const value = p95(homes.map(h => h.ms)), pass = !stopped && homes.length === total && homes.every(h => h.ok) && value <= limit;
  return { perSecond: +perSecond.toFixed(3), total, opened: homes.length, pass, stopped, p95: value, max: Math.max(...homes.map(h => h.ms)), failed: homes.filter(h => !h.ok).length, cpuSec: +((await groupCpuMs() - cpu) / 1000).toFixed(2), wallMs: Math.round(wallMs), homes };
}
async function rate(arms, owners, manifest, pg) {
  const seconds = Number(process.env.PERF_SECONDS ?? 25); report.steps = []; report.capacity = {};
  for (const arm of arms) { await startWeb(arm, manifest, pg, false); for (let i = 0; i < 3; i++) await openHome(arm.base, owners[i], home); }
  for (const arm of arms) for (const sellers of [owners.slice(0, 20)]) {
    // 계산 상한: 혼자 차례로 연 홈 한 번의 앱·PG CPU. 부하를 줄 때의 값이 아니다.
    await settle(arm); const before = await groupCpuMs(), t = performance.now(); let n = 0; for (const s of sellers.slice(0, 10)) { const h = await openHome(arm.base, s, home); if (!h.ok) throw new Error("홈 확인 실패"); n++; }
    await settle(arm); const cpu = (await groupCpuMs() - before) / n; report.capacity[arm.name] = { homeCpuMs: +cpu.toFixed(1), perSecond: +(2000 / cpu).toFixed(3), soloWallMs: +((performance.now() - t) / n).toFixed(1) };
  }
  console.log(JSON.stringify(report.capacity));
  const state = new Map(arms.map(a => [a.name, { lo: 0, hi: 1.1, confirmed: null }])), run = async (arm, factor, stage) => {
    const step = await rateStep(arm, owners, home, report.capacity[arm.name].perSecond * factor, seconds); report.steps.push({ arm: arm.name, factor: +factor.toFixed(4), stage, ...step });
    const { homes, ...shown } = step; console.log(arm.name, stage, factor.toFixed(3), JSON.stringify(shown)); await save(`${mode}.json`, report); return step.pass; };
  for (let i = 0; i < 5; i++) for (const arm of turn(arms, i)) { const s = state.get(arm.name), factor = i ? (s.lo + s.hi) / 2 : 0.7; if (await run(arm, factor, "찾기")) s.lo = factor; else s.hi = factor; }
  // 경계는 두 번 더 통과해야 한다. 아니면 계산 상한의 4%씩 내린다.
  for (const arm of arms) { let factor = state.get(arm.name).lo; for (let tries = 0; factor > 0.05 && tries < 8; tries++) { if (await run(arm, factor, "확인") && await run(arm, factor, "확인")) { state.get(arm.name).confirmed = factor; break; } factor -= 0.04; } }
  report.result = Object.fromEntries(arms.map(a => [a.name, { confirmedPerSecond: state.get(a.name).confirmed === null ? null : +(state.get(a.name).confirmed * report.capacity[a.name].perSecond).toFixed(3), computedPerSecond: report.capacity[a.name].perSecond }]));
  console.log(JSON.stringify(report.result)); for (const arm of arms) stopWeb(arm);
}

let arms = [];
try {
  await withDataset(label, async (dataset, owners, manifest, pgVersion, pg) => {
    report.pgVersion = pgVersion; const { appUrl, adminUrl, ...counts } = dataset; report.counts = counts; report.seededAt = new Date().toISOString();
    if (names.some(n => n.endsWith("nostat"))) { const c = new Client({ connectionString: adminUrl }); await c.connect(); await c.query("ALTER SYSTEM SET autovacuum=off"); await c.query("SELECT pg_reload_conf()"); await c.end(); }
    arms = await cloneArms(dataset, names); report.armSizes = Object.fromEntries(arms.map(a => [a.name, a.bytes])); report.readyAt = new Date().toISOString();
    try { await { cost, explain, load: loadRun, rate }[mode](arms, owners, manifest, pg, dataset); } finally { for (const arm of arms) stopWeb(arm); }
  });
  report.finishedAt = new Date().toISOString(); report.loadEnd = load();
} catch (error) {
  report.failure = { name: error.name, code: error.code ?? null, message: /postgres(ql)?:\/\//.test(error.message) ? "접속 문자열이 든 오류" : error.message, at: error.stack?.match(/snapshot\/[a-z.]+:\d+/)?.[0] };
  console.error(JSON.stringify(report.failure)); process.exitCode = 1;
} finally { await save(`${mode}.json`, report); }
