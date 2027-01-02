// Correlate the disposable unencrypted PG connection without altering application queries.
const http = require("node:http");
const { Socket } = require("node:net");
const { AsyncLocalStorage } = require("node:async_hooks");
const { createHash } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { requestCpu, loopWindows, poolTiming, backendCpu } = require("./runtime.cjs");
const contexts = new AsyncLocalStorage();
const connections = new WeakMap();
const dbPort = Number(process.env.PERF_PG_PORT);
const statementCpu = process.env.PERF_SQL_CPU === "1";
const log = value => process.stdout.write("PERF " + JSON.stringify(value) + "\n");
const cpu = requestCpu(contexts);
loopWindows(log);
poolTiming(contexts, log, require(process.env.PERF_PG_MODULE).Pool);

const httpEmit = http.Server.prototype.emit;
http.Server.prototype.emit = function (name, ...args) {
  const id = name === "request" ? args[0].headers["x-perf-sample"] : null;
  if (!id || !/^m[0-9]{1,6}$/.test(id) || !args[0].url.startsWith("/v1/")) return httpEmit.call(this, name, ...args);
  const started = performance.now();
  const entry = { id, cpuUs: 0, sqlCount: 0, pids: new Set(), pidsAt: {}, sqlErrors: [] };
  args[1].once("finish", () => {
    const ended = performance.now(), cpuMs = cpu.finish(entry);
    log({ type: "http", id, started, ended, cpuMs, firstSql: entry.firstSql, status: args[1].statusCode, trace: args[1].getHeader("x-request-id"),
      at: Date.now(), ms: ended - started, sqlCount: entry.sqlCount,
      pids: [...entry.pids], pidsAt: entry.pidsAt, sqlErrors: entry.sqlErrors });
  });
  return contexts.run(entry, () => cpu.scope(entry, () => httpEmit.call(this, name, ...args)));
};

function sqlstate(payload) {
  for (let offset = 0; offset < payload.length && payload[offset] !== 0;) {
    const end = payload.indexOf(0, offset + 1);
    if (end < 0) break;
    if (payload[offset] === 67) {
      const value = payload.toString("ascii", offset + 1, end);
      return /^[0-9A-Z]{5}$/.test(value) ? value : null;
    }
    offset = end + 1;
  }
  return null;
}

function finish(state) {
  const current = state.active;
  if (!current) return;
  state.active = null;
  const { entry, statement, start, at, error, cpuStart } = current;
  const cpuEnd = statementCpu ? backendCpu(state.pid) : null;
  const pgCpuMs = cpuEnd === null || cpuStart == null || cpuEnd < cpuStart ? null : cpuEnd - cpuStart;
  const ms = performance.now() - start;
  if (error) entry.sqlErrors.push(error);
  const work = /so_option_cost_at\s*\(/i.test(statement) ? "revenue"
    : /insert\s+into\s+"?read_snapshot_tasks"?/i.test(statement) ? "snapshot-tasks" : null;
  if (statementCpu || error || ms >= 60 || work) {
    const refs = [...statement.matchAll(/\b(?:from|join|into|update|delete from|set role)\s+("?\w+"?(?:\."?\w+"?)?)/gi)]
      .map(match => match[1].replaceAll('"', ''));
    const calls = [...statement.matchAll(/\b(so_[a-z_]+)\s*\(/gi)].map(match => match[1]);
    log({ type: "sql", id: entry.id, pid: state.pid, at, ms, pgCpuMs, sqlstate: error ?? null,
      work, digest: createHash("sha256").update(statement).digest("hex").slice(0, 12),
      refs: [...new Set([...refs, ...calls])], leading: statement.match(/^\s*(\w+)/)?.[1] ?? "" });
  }
}

function receive(state, chunk) {
  // Keep only a partial five-byte header and short PID/error frames.
  // Data rows are skipped in-place, including rows split across TCP reads.
  let offset = 0;
  while (offset < chunk.length) {
    if (state.left === 0) {
      const bytes = Math.min(chunk.length - offset, 5 - state.headerBytes);
      chunk.copy(state.header, state.headerBytes, offset, offset + bytes);
      offset += bytes;
      state.headerBytes += bytes;
      if (state.headerBytes !== 5) break;
      state.headerBytes = 0;
      state.type = state.header[0];
      state.left = state.header.readUInt32BE(1) - 4;
      state.saved = [];
      if (state.left < 0) return;
    }
    const consumed = Math.min(state.left, chunk.length - offset);
    if (state.type === 75 || state.type === 69) state.saved.push(chunk.subarray(offset, offset + consumed));
    state.left -= consumed;
    offset += consumed;
    if (state.left !== 0) continue;
    if (state.type === 75) {
      const payload = Buffer.concat(state.saved);
      if (payload.length === 8) state.pid = payload.readUInt32BE(0);
    } else if (state.type === 69 && state.active) {
      state.active.error = sqlstate(Buffer.concat(state.saved));
    } else if (state.type === 90) {
      finish(state);
    }
  }
}

const emit = Socket.prototype.emit;
Socket.prototype.emit = function (name, ...args) {
  if (name === "connect" && this.remotePort === dbPort && !connections.has(this)) {
    const state = { header: Buffer.alloc(5), headerBytes: 0, left: 0 };
    connections.set(this, state);
    this.prependListener("data", chunk => receive(state, chunk));
    this.prependOnceListener("close", () => finish(state));
  }
  const active = name === "data" ? connections.get(this)?.active : null;
  return active ? cpu.scope(active.entry, () => emit.call(this, name, ...args)) : emit.call(this, name, ...args);
};

const write = Socket.prototype.write;
Socket.prototype.write = function (chunk, ...args) {
  const state = connections.get(this), entry = contexts.getStore();
  if (state && entry && !state.active && Buffer.isBuffer(chunk) && chunk.length >= 6) {
    const type = chunk[0];
    const start = type === 81 ? 5 : type === 80 ? chunk.indexOf(0, 5) + 1 : 0;
    const end = start > 0 ? chunk.indexOf(0, start) : -1;
    if (start > 0 && end > start) {
      const at = Date.now();
      if (state.pid && !entry.pids.has(state.pid)) {
        entry.pids.add(state.pid);
        entry.pidsAt[state.pid] = at;
      }
      const startAt = performance.now();
      entry.firstSql ??= startAt;
      entry.sqlCount++;
      state.active = { entry, statement: chunk.toString("utf8", start, end), start: startAt, at, cpuStart: statementCpu ? backendCpu(state.pid) : null };
    }
  }
  return write.call(this, chunk, ...args);
};

log({ type: "preload", mode: "pg-wire-frame" });
