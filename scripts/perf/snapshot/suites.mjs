// 기존 거부 시험을 main과 시제품 DB에 그대로 돌리고, PG 로그의 거부를 (SQLSTATE, 문구, 함수)로 센다. 실행기 안의 일회용 PG만 쓴다.
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const variant = process.env.PERF_VARIANT, kind = process.env.PERF_SUITE, write = process.env.PERF_SNAPSHOT_WRITE ?? "", out = join(process.env.RUNNER_TEMP, "t277383-raw"), container = process.env.PERF_PG;
mkdirSync(out, { recursive: true });
const sql = { main: null, p1: "p1-functions.sql", p2: "p2-statement.sql" }[variant]; if (sql === undefined) throw new Error("갈래 이름");
// 시제품은 마지막 migration으로만 얹는다. 저장소의 migration은 그대로다.
if (sql) copyFileSync(new URL(sql, import.meta.url), "packages/db/migrations/20270199000000_perf_t277410.sql");
const db = ["read-snapshots", "read-snapshot-identity", "read-snapshot-salt", "product-list-snapshot", "home-snapshot-deadline", "home-snapshot-facts", "home-snapshot-targets", "snapshot-source-refs", "snapshot-remaining", "home-unfinished-orders",
  "home-quantity-unknown", "home-self-ship-resend", "claim-followup", "self-dispatch", "self-dispatch-guard", "ready-count", "template-supplier", "send-result", "dispatch-slot", "schedule-count"];
const server = ["home-claim-option", "home-judgment-regression", "home-pending-summary", "home-product-quantity", "home-product-tasks", "home-r355", "home-read", "home-snapshot-batches", "home-task-selection", "home-v2-deadlines", "home-v2-details", "home-v2-excluded",
  "home-v2-products", "home-v2-values", "product-detail", "read-identity", "read-mask-boundary", "read-retention", "read-snapshot", "today-dispatch-counts", "claim-read", "exclusion-line"];
const jobs = kind === "db" ? db.map(name => ({ name, bin: process.execPath, args: [`scripts/verify-${name}.ts`], cwd: "packages/db" }))
  : server.map(name => ({ name, bin: "node_modules/.bin/vitest", args: ["run", "--config", "vitest.integration.config.ts", `test/${name}.integration.test.ts`], cwd: "packages/server" }));
const only = process.env.PERF_ONLY?.split(","), list = only ? jobs.filter(j => only.includes(j.name)) : jobs, results = [];
const env = { ...process.env, PATH: `${process.cwd()}/packages/db/node_modules/.bin:${process.env.PATH}` };
async function worker() { for (let job; (job = list.shift());) { const t = Date.now();
  const r = await new Promise(resolve => execFile(job.bin, job.args, { cwd: job.cwd, env, maxBuffer: 64 * 1024 * 1024, timeout: 480_000 }, (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr })));
  results.push({ name: job.name, ok: r.ok, seconds: Math.round((Date.now() - t) / 1000), tail: r.ok ? undefined : (r.stdout.slice(-2500) + "\n" + r.stderr.slice(-2500)) });
  console.log(r.ok ? "통과" : "실패", job.name, results.at(-1).seconds + "초"); if (!r.ok) console.log(results.at(-1).tail); } }
await Promise.all(Array.from({ length: 3 }, worker));
const logs = spawnSync("docker", ["logs", container], { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 }).stderr, counts = {};
for (const record of logs.split(/(?=^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+ UTC \[\d+\] )/m)) {
  const m = record.match(/UTC \[\d+\] (\S*) ([0-9A-Z]{5}) ERROR:\s+(?:[0-9A-Z]{5}: )?(.*)/); if (!m) continue;
  const fn = record.match(/CONTEXT:[\s\S]*?PL\/pgSQL function (?:public\.)?(\w+)\(/)?.[1] ?? "-";
  const key = [m[2], m[3].slice(0, 160).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#").replace(/"[^"]*_\d+[^"]*"/g, "#"), fn].join("|"); counts[key] = (counts[key] ?? 0) + 1;
}
writeFileSync(join(out, `suites-${variant}-${kind}${write ? "-" + write : ""}.json`), JSON.stringify({ variant, kind, write, results, counts }, null, 1));
console.log(`통과 ${results.filter(r => r.ok).length} / ${results.length}`); if (results.some(r => !r.ok)) process.exitCode = 1;
