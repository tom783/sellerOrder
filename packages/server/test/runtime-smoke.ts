import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { fixture } from "./pg-fixture.ts";
import { Commands } from "../src/commands.ts";
import { TenantTransactions } from "../src/transaction.ts";
import { commandSchema, problemSchema } from "@sellerorder/contracts";

// A built Next server, a real restricted PG login, and synthetic sessions only.
const test = await fixture();
let child: ReturnType<typeof spawn> | undefined;
try {
  const a = await test.owner("빌드 시험 A"), b = await test.owner("빌드 시험 B");
  const accepted = await new TenantTransactions(test.db).run({ sellerId: a.sellerId, actor: { type: "owner", id: a.userId } }, context =>
    new Commands().execute(context, { operationId: "fixtureRuntime", key: randomUUID(), digest: "합성 고정 지문" }, async () => ({ httpStatus: 202, state: "accepted", resourceId: null, jobIds: [], errors: [] })));
  const reservation = createServer(); reservation.listen(0, "127.0.0.1"); await once(reservation, "listening");
  const address = reservation.address(); assert(address && typeof address !== "string");
  const port = address.port; await new Promise<void>(resolve => reservation.close(() => resolve()));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [fileURLToPath(new URL("../../../apps/web/.next/standalone/apps/web/server.js", import.meta.url))], {
    env: { ...process.env, DATABASE_URL: test.appUrl, CONSENT_MANIFEST_DIGEST: test.manifestDigest, HOSTNAME: "127.0.0.1", PORT: String(port) }, stdio: "pipe",
  });
  let ready = false;
  for (let count = 0; count < 100; count++) {
    assert.equal(child.exitCode, null, "Next 서버가 시작 전에 종료됐습니다.");
    try { ready = (await fetch(`${base}/health`)).status === 200; } catch { /* Wait only for our own server. */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert(ready, "Next 서버 기동 시간 초과");
  const path = `${base}/v1/commands/${accepted.receipt.commandId}`;
  const good = await fetch(path, { headers: { cookie: `so_session=${a.token}` } });
  assert.equal(good.status, 200); assert.equal(commandSchema.parse(await good.json()).id, accepted.receipt.commandId);
  assert.equal(good.headers.get("cache-control"), "no-store"); assert(good.headers.get("x-request-id"));
  process.stdout.write("통과: 빌드된 Next /v1/commands 실제 세션 조회 200, 계약 응답·no-store·trace\n");
  for (const [label, headers, expected] of [["인증 없음", {}, 401], ["다른 tenant", { cookie: `so_session=${b.token}` }, 404]] as const) {
    const response = await fetch(path, { headers }); assert.equal(response.status, expected);
    problemSchema.parse(await response.json()); process.stdout.write(`통과: ${label} ${expected}, Problem 계약\n`);
  }
  await test.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [a.sessionId]);
  assert.equal((await fetch(path, { headers: { cookie: `so_session=${a.token}` } })).status, 401);
  process.stdout.write("통과: 빌드된 Next에서 회수 세션 재검사 401\n");
  assert.equal((await fetch(`${base}/v1/runner/jobs`)).status, 404);
  process.stdout.write("통과: web의 worker 전용 경로 거부 404\n");
  assert.equal((await fetch(`${base}/v1/fixture`, { method: "POST", body: "{}" })).status, 404);
  process.stdout.write("통과: 운영 빌드에 쓰기 검증 전용 route 없음 404\n");
} finally {
  if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  await test.close();
}
