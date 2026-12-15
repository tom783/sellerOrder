import { createServer } from "node:net";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { cp } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export async function startSmokeWeb() {
  if (process.env.DATABASE_URL) throw new Error("브라우저 셸 검사는 DB 연결 없이 실행합니다.");
  const reservation = createServer();
  reservation.listen({ host: "127.0.0.1", port: 0, exclusive: true });
  await once(reservation, "listening");
  const address = reservation.address();
  if (!address || typeof address === "string") throw new Error("격리 브라우저 서버 주소가 없습니다.");
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  await cp(new URL(".next/static/", import.meta.url), new URL(".next/standalone/apps/web/.next/static/", import.meta.url), { recursive: true });
  const child = spawn(process.execPath, [fileURLToPath(new URL(".next/standalone/apps/web/server.js", import.meta.url))], {
    env: { ...process.env, NODE_ENV: "production", EXTERNAL_SERVICES_MODE: "mock", HOSTNAME: "127.0.0.1", PORT: String(address.port) }, stdio: "ignore",
  });
  const closed = once(child, "exit");
  const close = async () => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM"); await closed; };
  const url = `http://127.0.0.1:${address.port}`;
  try {
    for (let count = 0; count < 150; count++) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error("격리 웹 서버가 준비 전에 종료됐습니다.");
      try {
        const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) });
        if (response.ok && (await response.json()).service === "web") return { url, close };
      } catch { /* This check owns only this child and port. */ }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error("격리 웹 서버 준비 시간이 초과됐습니다.");
  } catch (error) { await close(); throw error; }
}
