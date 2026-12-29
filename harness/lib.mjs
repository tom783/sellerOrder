import { spawn } from "node:child_process";
import { readFileSync, openSync } from "node:fs";
import { loadavg } from "node:os";
export const A = process.env.A, W = process.env.W;
export const info = (() => { try { return JSON.parse(readFileSync(`${A}/raw/db.json`)); } catch { return {}; } })(); // create.ts가 만든다. 끝나고 지웠다
export const appUrl = db => { const u = new URL(info.appUrl); u.pathname = "/" + db; return u.href; };
export const origin = "https://perf.invalid";
export async function web(db, port) {
  const log = openSync(`${A}/raw/web-${db}.log`, "w");
  const child = spawn(process.execPath, [`${W}/apps/web/.next/standalone/apps/web/server.js`], { stdio: ["ignore", log, log],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port), DATABASE_URL: appUrl(db), CONSENT_MANIFEST_DIGEST: info.manifestDigest, PUBLIC_ORIGIN: origin } });
  process.on("exit", () => child.kill());
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + "/health")).status < 500) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  return { base, child, stop: () => new Promise(r => { child.once("exit", r); child.kill(); }) };
}
export async function hit(base, owner, path, init = {}) {
  const t = performance.now();
  const r = await fetch(base + path, { ...init, headers: { cookie: `so_session=${owner.token}`, accept: "application/json", ...(init.method ? { origin, "x-csrf-token": owner.csrf } : {}), ...init.headers } });
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch {}
  return { ms: performance.now() - t, status: r.status, bytes: text.length, body };
}
export const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.max(0, Math.ceil(s.length * p) - 1)]; };
export const med = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
export const load = () => loadavg().map(x => x.toFixed(2)).join("/");
