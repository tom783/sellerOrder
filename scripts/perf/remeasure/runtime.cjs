const { createHook } = require("node:async_hooks");
const { readFileSync } = require("node:fs");
const { threadCpuUsage } = require("node:process");
const { performance } = require("node:perf_hooks");

// Only the tagged segments of the Node main thread, with exclusive nested scopes.
function requestCpu(contexts) {
  const owners = [];
  let owner, since;
  function switchTo(next) {
    if (next === owner) return;
    const sample = threadCpuUsage();
    if (owner && !owner.ended) owner.cpuUs += sample.user + sample.system - since;
    owner = next;
    since = sample.user + sample.system;
  }
  function enter(next) {
    owners.push(owner);
    switchTo(next);
  }
  function leave() { switchTo(owners.pop()); }
  createHook({ before: () => enter(contexts.getStore()), after: leave }).enable();
  return {
    scope(entry, run) {
      enter(entry);
      try { return run(); } finally { leave(); }
    },
    finish(entry) {
      if (owner === entry) switchTo(undefined);
      entry.ended = true;
      return entry.cpuUs / 1000;
    },
  };
}

// Timer lateness exposes when the event loop could not run a due callback.
// Keep exact windows so the collector can intersect them with HTTP and pool lifetimes.
function loopWindows(log) {
  const interval = 10;
  let due = performance.now() + interval;
  const timer = setInterval(() => {
    const now = performance.now(), lateMs = now - due;
    if (lateMs >= 1) log({ type: "loop", from: due, to: now });
    due = now + interval;
  }, interval);
  timer.unref();
}

function backendCpu(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try { return Number(readFileSync(`/proc/${pid}/schedstat`, "utf8").split(" ", 1)[0]) / 1e6; }
  catch { return null; }
}

function poolTiming(contexts, log, Pool) {
  const pending = new WeakMap(), held = new WeakMap(), observed = new WeakSet();
  const { connect, newClient, _acquireClient } = Pool.prototype;
  if (![connect, newClient, _acquireClient].every(fn => typeof fn === "function")) {
    throw new Error("pg-pool 3.14 acquire hooks missing");
  }
  function tagStart(pool, item, opening) {
    const measurement = pending.get(item.callback);
    if (measurement && measurement.dispatched === undefined) {
      measurement.dispatched = performance.now();
      measurement.opening = opening;
      measurement.waitingAtDispatch = pool.waitingCount;
    }
  }
  Pool.prototype.newClient = function (item, ...args) {
    tagStart(this, item, true);
    return newClient.call(this, item, ...args);
  };
  Pool.prototype._acquireClient = function (client, item, ...args) {
    tagStart(this, item, false);
    return _acquireClient.call(this, client, item, ...args);
  };
  Pool.prototype.connect = function (callback) {
    const entry = contexts.getStore();
    if (!entry) return connect.call(this, callback);
    if (!observed.has(this)) {
      observed.add(this);
      this.on("release", (_error, client) => {
        const active = held.get(client);
        if (!active) return;
        held.delete(client);
        const cpuEnd = backendCpu(client.processID);
        log({ ...active.measurement, type: "pool", released: performance.now(), pid: client.processID,
          pgCpuMs: cpuEnd === null || active.cpuStart === null || cpuEnd < active.cpuStart ? null : cpuEnd - active.cpuStart });
      });
    }
    const measurement = { id: entry.id, requested: performance.now(), waitingAtStart: this.waitingCount,
      sizeAtStart: this.totalCount, idleAtStart: this.idleCount, max: this.options.max };
    const complete = (error, client, release) => {
      measurement.acquired = performance.now();
      if (error || !client) log({ ...measurement, type: "pool", failed: true });
      else held.set(client, { measurement, cpuStart: backendCpu(client.processID) });
      callback(error, client, release);
    };
    if (callback) {
      pending.set(complete, measurement);
      return connect.call(this, complete);
    }
    return new this.Promise((resolve, reject) => {
      callback = (error, client) => { if (error) reject(error); else resolve(client); };
      pending.set(complete, measurement);
      connect.call(this, complete);
    });
  };
}

module.exports = { requestCpu, loopWindows, poolTiming, backendCpu };
