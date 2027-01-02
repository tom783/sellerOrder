// Node preload for the disposable synthetic run. No headers, parameters or SQL text are logged.
const http = require("node:http");
const { AsyncLocalStorage } = require("node:async_hooks");
const { createHash } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { createRequire } = require("node:module");
const requestContext = new AsyncLocalStorage();
const emit = http.Server.prototype.emit;
const log = value => process.stdout.write("PERF " + JSON.stringify(value) + "\n");

http.Server.prototype.emit = function (name, ...args) {
  const id = name === "request" ? args[0].headers["x-perf-sample"] : null;
  if (!id || !/^m[0-9]{1,6}$/.test(id) || !args[0].url.startsWith("/v1/")) return emit.call(this, name, ...args);
  const started = performance.now();
  const entry = { id, sqlCount: 0, pids: new Set(), pidsAt: {}, sqlErrors: [], finish: false };
  args[1].once("finish", () => {
    entry.finish = true;
    log({ type: "http", id, status: args[1].statusCode, trace: args[1].getHeader("x-request-id"),
      at: Date.now(), ms: performance.now() - started, sqlCount: entry.sqlCount,
      pids: [...entry.pids], pidsAt: entry.pidsAt, sqlErrors: entry.sqlErrors });
  });
  return requestContext.run(entry, () => emit.call(this, name, ...args));
};

const resolved = new Set();
for (const location of process.env.PERF_PG_RESOLVERS.split(":")) {
  const localRequire = createRequire(location);
  let key;
  try { key = localRequire.resolve("pg"); } catch { continue; }
  if (resolved.has(key)) continue;
  resolved.add(key);
  const { Client } = localRequire("pg");
  const query = Client.prototype.query;
  Client.prototype.query = function (...args) {
    const entry = requestContext.getStore();
    const statement = typeof args[0] === "string" ? args[0] : args[0]?.text;
    if (!entry || typeof statement !== "string" || typeof args.at(-1) === "function") return query.apply(this, args);
    const start = performance.now(), at = Date.now(), pid = this.processID;
    entry.sqlCount++;
    if (!entry.pids.has(pid)) {
      entry.pids.add(pid);
      entry.pidsAt[pid] = at;
    }
    const record = error => {
      const ms = performance.now() - start;
      const code = error && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : null;
      if (code) entry.sqlErrors.push(code);
      if (error || ms >= 60) {
        const refs = [...statement.matchAll(/\b(?:from|join|into|update|delete from|set role)\s+("?\w+"?(?:\."?\w+"?)?)/gi)]
          .map(match => match[1].replaceAll('"', ''));
        const calls = [...statement.matchAll(/\b(so_[a-z_]+)\s*\(/gi)].map(match => match[1]);
        log({ type: "sql", id: entry.id, pid, at, ms, sqlstate: code,
          digest: createHash("sha256").update(statement).digest("hex").slice(0, 12),
          refs: [...new Set([...refs, ...calls])], leading: statement.match(/^\s*(\w+)/)?.[1] ?? "" });
      }
    };
    const result = query.apply(this, args);
    if (result && typeof result.then === "function") return result.then(value => { record(); return value; }, error => { record(error); throw error; });
    return result;
  };
}
log({ type: "preload", pgImplementations: resolved.size });
