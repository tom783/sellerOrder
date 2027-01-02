const pg = require(process.env.PERF_PG_MODULE);
const max = Number(process.env.PERF_POOL_MAX);
if (![4, 6, 8, 10].includes(max)) throw new Error("Unexpected experiment pool size");
const AppPool = pg.Pool;
pg.Pool = class extends AppPool {
  constructor(options) {
    super({ ...options, max });
    process.stdout.write("PERF " + JSON.stringify({ type: "pool-size", pid: process.pid, max: this.options.max }) + "\n");
  }
};
