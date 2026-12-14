import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, symlink, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as netServer } from "node:net";
import { request as upstreamRequest } from "node:http";
import { createServer as tlsServer, request as tlsRequest } from "node:https";
import { randomUUID } from "node:crypto";
import { fixture } from "./pg-fixture.ts";

async function availablePort() {
  const server = netServer(); server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert(address && typeof address !== "string");
  await new Promise<void>(resolve => server.close(() => resolve())); return address.port;
}

/** A separate, disposable Next app; this route is never copied into the production app. */
export async function nextTlsSmoke() {
  const test = await fixture();
  const directory = await mkdtemp(join(tmpdir(), "sellerorder-t27737-next-"));
  let child: ReturnType<typeof spawn> | undefined;
  let proxy: ReturnType<typeof tlsServer> | undefined;
  try {
    const owner = await test.owner("TLS 합성 판매자");
    // Separate dependency directory: Next must never install into the workspace's node_modules.
    await mkdir(join(directory, "node_modules"));
    for (const name of ["next", "react", "react-dom", "@sellerorder"]) {
      await symlink(fileURLToPath(new URL(`../../../apps/web/node_modules/${name}`, import.meta.url)), join(directory, "node_modules", name), "dir");
    }
    await symlink(fileURLToPath(new URL("../node_modules/zod", import.meta.url)), join(directory, "node_modules/zod"), "dir");
    await writeFile(join(directory, "package.json"), JSON.stringify({ private: true, type: "module" }));
    await writeFile(join(directory, "next.config.mjs"), 'export default {transpilePackages:["@sellerorder/server","@sellerorder/db","@sellerorder/contracts"]};');
    await mkdir(join(directory, "app/v1/fixture"), { recursive: true });
    await writeFile(join(directory, "app/layout.js"), "export default function Layout({children}) { return <html><body>{children}</body></html> }");
    await writeFile(join(directory, "app/v1/fixture/route.js"), `import { createDb } from '@sellerorder/db';
import { OwnerApi, OwnerSessions } from '@sellerorder/server';
import { z } from 'zod';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
const api = new OwnerApi(createDb(process.env.DATABASE_URL), new OwnerSessions(process.env.CONSENT_MANIFEST_DIGEST));
export const GET = () => Response.json({ready:true});
export const POST = request => api.command(request, {operationId:'fixtureTlsWrite',schema:z.strictObject({}),authorize:async()=>{},
effect:async()=>({httpStatus:202,state:'accepted',resourceId:null,jobIds:[],errors:[]})});`);
    const nextPort = await availablePort(), tlsPort = await availablePort(), origin = `https://127.0.0.1:${tlsPort}`;
    child = spawn(process.execPath, [fileURLToPath(new URL("../../../apps/web/node_modules/next/dist/bin/next", import.meta.url)), "dev", directory, "--webpack", "--hostname", "127.0.0.1", "--port", String(nextPort)], {
      env: { ...process.env, DATABASE_URL: test.appUrl, CONSENT_MANIFEST_DIGEST: test.manifestDigest, PUBLIC_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "pipe",
    });
    let output = "";
    child.stdout?.on("data", c => { output = (output + c).slice(-16000); }); child.stderr?.on("data", c => { output = (output + c).slice(-16000); });
    let ready = false;
    for (let i = 0; i < 400; i++) {
      assert.equal(child.exitCode, null, `격리 Next 조기 종료: ${output}`);
      try { ready = (await fetch(`http://127.0.0.1:${nextPort}/v1/fixture`)).status === 200; } catch { /* Only this process is awaited. */ }
      if (ready) break;
      await new Promise(r => setTimeout(r, 50));
    }
    assert(ready, `격리 Next 기동 실패: ${output}`);
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(directory, "key.pem"), "-out", join(directory, "cert.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
    proxy = tlsServer({ key: await readFile(join(directory, "key.pem")), cert: await readFile(join(directory, "cert.pem")) }, (incoming, outgoing) => {
      // Model the TLS trust boundary: replace all caller-supplied forwarding metadata.
      const headers = { ...incoming.headers, host: `127.0.0.1:${tlsPort}`, "x-forwarded-proto": "https", "x-forwarded-host": `127.0.0.1:${tlsPort}`, "x-forwarded-port": String(tlsPort) };
      delete headers.forwarded;
      const upstream = upstreamRequest({ hostname: "127.0.0.1", port: nextPort, path: incoming.url, method: incoming.method, headers }, response => {
        outgoing.writeHead(response.statusCode!, response.headers); response.pipe(outgoing);
      });
      upstream.on("error", () => { outgoing.writeHead(502); outgoing.end(); }); incoming.pipe(upstream);
    });
    proxy.listen(tlsPort, "127.0.0.1"); await once(proxy, "listening");
    const key = randomUUID();
    const send = (extra: Record<string, string> = {}, body = "{}") => new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((resolve, reject) => {
      // Trust relaxation is scoped to the one synthetic loopback certificate.
      const req = tlsRequest(`${origin}/v1/fixture`, { method: "POST", rejectUnauthorized: false, headers: {
        cookie: `so_session=${owner.token}`, origin, "x-csrf-token": owner.csrf, "idempotency-key": key, "content-type": "application/json", ...extra,
      } }, response => {
        let text = ""; response.on("data", c => { text += c; }); response.on("end", () => resolve({ status: response.statusCode!, headers: response.headers, text }));
      }); req.on("error", reject); req.end(body);
    });
    const accepted = await send();
    assert.equal(accepted.status, 202, `TLS 정상 Origin: ${accepted.text}; Next: ${output}`);
    assert.equal(accepted.headers["idempotency-replayed"], "false");
    const replay = await send(); assert.equal(replay.status, 202); assert.equal(replay.headers["idempotency-replayed"], "true");
    assert.equal(JSON.parse(replay.text).commandId, JSON.parse(accepted.text).commandId);
    const badHeaders: Record<string, string>[] = [{ origin: "https://attacker.invalid" }, { origin: "https://attacker.invalid", "x-forwarded-host": "attacker.invalid", "x-forwarded-proto": "https" }, { "x-csrf-token": "invalid" }];
    for (const extra of badHeaders) {
      const denied = await send(extra); assert.equal(denied.status, 403); assert.equal(JSON.parse(denied.text).code, "CSRF_INVALID");
    }
    const oversized = await send({}, " ".repeat(1024 * 1024 + 1)); assert.equal(oversized.status, 413); assert.equal(JSON.parse(oversized.text).code, "PAYLOAD_TOO_LARGE");
    assert.equal((await test.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1 AND operation_kind='fixtureTlsWrite'", [owner.sellerId])).rows[0].n, 1);
    return "실제 Next·로컬 TLS 종단: HTTPS Origin202·동일 접수 재생202·잘못된 Origin/forwarded 위장/CSRF403·청크 초과413·저장 효과1";
  } finally {
    if (proxy) await new Promise<void>(resolve => proxy!.close(() => resolve()));
    if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
    await rm(directory, { recursive: true, force: true }); await test.close();
  }
}
