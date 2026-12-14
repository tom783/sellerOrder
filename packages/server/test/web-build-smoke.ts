import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../../apps/web/.next/standalone/apps/web/server.js", import.meta.url));
await access(entry);
for (const [label, configuration] of [
  ["기본 비활성", { LOCAL_TEST_LOGIN_ENABLED: "", EXTERNAL_SERVICES_MODE: "mock" }],
  ["production 명시 활성화", { LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock" }],
  ["standalone 클라우드 표식", { LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock", K_SERVICE: "synthetic-build-check" }],
] as const) {
  const reservation = createServer();
  reservation.listen({ port: 0, host: "127.0.0.1", exclusive: true });
  await once(reservation, "listening");
  const address = reservation.address();
  assert(address && typeof address !== "string");
  const port = address.port;
  await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  const base = `http://127.0.0.1:${port}`;
  // No application database or credentials: blocked routes must fail before service initialization.
  const env: NodeJS.ProcessEnv = { ...process.env, ...configuration, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port) };
  delete env.DATABASE_URL;
  const child = spawn(process.execPath, [entry], { env, stdio: "ignore" });
  const closed = once(child, "exit");
  try {
    let ready = false;
    for (let count = 0; count < 150; count++) {
      assert.equal(child.exitCode, null, "standalone 서버가 준비 전에 종료됐습니다.");
      assert.equal(child.signalCode, null, "standalone 서버가 준비 전에 중단됐습니다.");
      try {
        const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1000) });
        ready = response.status === 200 && (await response.json()).service === "web";
      } catch { /* Only wait for the child owned by this check. */ }
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(ready, "standalone health 준비 시간이 초과됐습니다.");
    for (const forwarded of [false, true]) {
      for (const method of ["GET", "POST"] as const) {
        const headers = new Headers({ origin: base });
        if (forwarded) { headers.set("x-forwarded-host", "localhost"); headers.set("x-forwarded-for", "127.0.0.1"); }
        const response = await fetch(`${base}/v1/auth/local-test/login`, { method, redirect: "manual", signal: AbortSignal.timeout(5000), headers });
        assert.equal(response.status, 404, `${label}: ${method} 전달 헤더=${forwarded} 시험 로그인 경로는 404여야 합니다.`);
        assert.equal(response.headers.get("set-cookie"), null);
      }
    }
    process.stdout.write(`통과: standalone ${label} health200·시험 로그인 GET/POST404·쿠키 발급0\n`);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await closed;
  }
}
