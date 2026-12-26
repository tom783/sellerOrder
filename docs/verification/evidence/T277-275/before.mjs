// 고치기 전 빌드(standalone 폴더)를 빈 포트에 띄운다. compare.mjs와 rest.mjs가 함께 쓴다.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";

export async function startBefore(before) {
  const reservation = createServer(); reservation.listen({ host: "127.0.0.1", port: 0, exclusive: true }); await once(reservation, "listening");
  const { port } = reservation.address(); await new Promise(done => reservation.close(done));
  const child = spawn(process.execPath, [resolve(before, "apps/web/server.js")], { env: { ...process.env, NODE_ENV: "production", EXTERNAL_SERVICES_MODE: "mock", HOSTNAME: "127.0.0.1", PORT: String(port) }, stdio: "ignore" });
  const url = `http://127.0.0.1:${port}`;
  for (let count = 0; count < 150; count++) { try { if ((await fetch(`${url}/health`)).ok) return { url, close: async () => { child.kill("SIGTERM"); await once(child, "exit"); } }; } catch { /* 아직 뜨는 중 */ } await new Promise(done => setTimeout(done, 100)); }
  child.kill("SIGTERM"); throw new Error("고치기 전 서버가 뜨지 않았습니다.");
}
