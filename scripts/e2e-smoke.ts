import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { startSmokeWeb } from "../apps/web/smoke-server.ts";

if (process.env.DATABASE_URL) throw new Error("DATABASE_URL을 비운 격리 환경에서 브라우저 시험을 실행하세요.");
const selectedShard = process.env.PLAYWRIGHT_SHARD;
if (selectedShard !== undefined && !/^[1-3]\/3$/.test(selectedShard)) throw new Error("CI Chromium 묶음은 1/3, 2/3, 3/3 중 하나여야 합니다.");
const shardCount = Number(process.env.PLAYWRIGHT_SHARDS ?? "2");
if (!Number.isInteger(shardCount) || shardCount < 1 || shardCount > 3) throw new Error("브라우저 샤드는 1~3개만 허용합니다.");
const shards = selectedShard ? [selectedShard] : Array.from({ length: shardCount }, (_, index) => `${index + 1}/${shardCount}`);

async function command(args: string[], env = process.env) {
  const child = spawn("pnpm", args, { stdio: "inherit", env });
  const [status] = await once(child, "exit");
  return Number(status ?? 1);
}
await mkdir(".e2e-output", { recursive: true });
if (process.env.E2E_CHROMIUM_READY !== "1" && await command(["exec", "playwright", "install", "--only-shell", "chromium"])) {
  throw new Error("브라우저 준비 실패");
}
if (await command(["--filter", "@sellerorder/web", "build"])) throw new Error("브라우저용 웹 빌드 실패");
const web = await startSmokeWeb();
try {
  const reports = shards.map(shard => resolve(`.e2e-output/shard-${shard.split("/")[0]}.json`));
  await Promise.all(reports.map(report => rm(report, { force: true })));
  const outcomes = await Promise.all(shards.map((shard, index) => command(["exec", "playwright", "test", "--project", "chromium", `--shard=${shard}`], {
    ...process.env, SELLERORDER_SMOKE_URL: web.url, SELLERORDER_SMOKE_SHARD: shard.split("/")[0], PLAYWRIGHT_JSON_OUTPUT_FILE: reports[index],
  })));
  const documents = await Promise.all(reports.map(async report => JSON.parse(await readFile(report, "utf8"))));
  for (const [index, document] of documents.entries()) {
    process.stdout.write(`Chromium 묶음 ${shards[index]}: ${(document.stats.duration / 1000).toFixed(1)}초\n`);
  }
  const stats = { startTime: documents[0].stats.startTime, duration: Math.max(...documents.map(document => document.stats.duration)), expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  for (const document of documents) for (const key of ["expected", "unexpected", "flaky", "skipped"] as const) stats[key] += document.stats[key] ?? 0;
  await writeFile(process.env.E2E_REPORT ?? "e2e-smoke-report.json", JSON.stringify({ stats, suites: documents.flatMap(document => document.suites), errors: documents.flatMap(document => document.errors ?? []) }, null, 2));
  process.stdout.write(`브라우저 smoke 실행 ${stats.expected + stats.unexpected + stats.flaky}건 · 성공 ${stats.expected} · 실패 ${stats.unexpected} · 불안정 ${stats.flaky} · 건너뜀 ${stats.skipped}\n`);
  if (outcomes.some(status => status !== 0) || documents.some(({ stats }) => !Number.isSafeInteger(stats.expected) || stats.expected <= 0)
      || stats.unexpected > 0 || stats.flaky > 0 || stats.skipped > 0) process.exitCode = 1;
} finally { await web.close(); }
