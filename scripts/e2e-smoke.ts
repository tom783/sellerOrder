import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { startSmokeWeb } from "../apps/web/smoke-server.ts";

if (process.env.DATABASE_URL) throw new Error("DATABASE_URL을 비운 격리 환경에서 브라우저 시험을 실행하세요.");
async function command(args: string[], env = process.env) {
  const child = spawn("pnpm", args, { stdio: "inherit", env });
  const [status] = await once(child, "exit");
  return Number(status ?? 1);
}
await mkdir(".e2e-output", { recursive: true });
if (await command(["exec", "playwright", "install", "--only-shell", "chromium"])) throw new Error("브라우저 준비 실패");
if (await command(["--filter", "@sellerorder/web", "build"])) throw new Error("브라우저용 웹 빌드 실패");
const web = await startSmokeWeb();
try {
  const shards = Number(process.env.PLAYWRIGHT_SHARDS ?? "2");
  if (!Number.isInteger(shards) || shards < 1 || shards > 3) throw new Error("브라우저 샤드는 1~3개만 허용합니다.");
  const shard = Number(process.env.PLAYWRIGHT_BENCHMARK_SHARD ?? "0");
  const indices = Array.from({ length: shards }, (_, index) => index + 1).filter(index => shard === 0 || shard === index);
  const reports = indices.map(index => resolve(`.e2e-output/shard-${index}.json`));
  const outcomes = await Promise.all(reports.map((report, index) => command(["exec", "playwright", "test", "--project", "chromium", `--shard=${indices[index]}/${shards}`], {
    ...process.env, SELLERORDER_SMOKE_URL: web.url, SELLERORDER_SMOKE_SHARD: String(indices[index]), PLAYWRIGHT_JSON_OUTPUT_FILE: report,
  })));
  const documents = await Promise.all(reports.map(async report => JSON.parse(await readFile(report, "utf8"))));
  for (const [index, document] of documents.entries()) {
    console.log(`묶음 ${indices[index]}/${shards}: ${(document.stats.duration / 1000).toFixed(1)}초`);
  }
  const stats = { startTime: documents[0].stats.startTime, duration: Math.max(...documents.map(document => document.stats.duration)), expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  for (const document of documents) for (const key of ["expected", "unexpected", "flaky", "skipped"] as const) stats[key] += document.stats[key] ?? 0;
  await writeFile(process.env.E2E_REPORT ?? "e2e-smoke-report.json", JSON.stringify({ stats, suites: documents.flatMap(document => document.suites), errors: documents.flatMap(document => document.errors ?? []) }, null, 2));
  process.stdout.write(`브라우저 smoke 실행 ${stats.expected + stats.unexpected + stats.flaky}건 · 성공 ${stats.expected} · 실패 ${stats.unexpected} · 불안정 ${stats.flaky} · 건너뜀 ${stats.skipped}\n`);
  if (outcomes.some(status => status !== 0) || stats.expected === 0 || stats.unexpected > 0 || stats.flaky > 0 || stats.skipped > 0) process.exitCode = 1;
} finally { await web.close(); }
