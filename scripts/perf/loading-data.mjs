import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import process from "node:process";
import { URL } from "node:url";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { fixture } from "../../packages/server/test/pg-fixture.ts";

const { Client, Pool } = createRequire(new URL("../../packages/server/package.json", import.meta.url))("pg");
const seed = readFileSync(new URL("./loading-seed.sql", import.meta.url), "utf8");
const dbUrl = (address, name) => { const url = new URL(address); url.pathname = "/" + name; return url.href; };
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

async function withSeedPool(address, name, work) {
  const pool = new Pool({ connectionString: dbUrl(address, name), max: 4 });
  try { return await work(pool); } finally { await pool.end(); }
}

async function seedSql(pool, apply) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN; SET LOCAL session_replication_role=replica; SET LOCAL synchronous_commit=off; SET LOCAL jit=off; SET LOCAL work_mem='32MB'");
    await apply(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function waitForDatabase(address) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const client = new Client({ connectionString: address, connectionTimeoutMillis: 1000 });
    try { await client.connect(); await client.query("SELECT 1"); return; }
    catch (error) { if (attempt === 119) throw error; }
    finally { await client.end(); }
    await delay(250);
  }
}

/** Every run owns a disposable PG17 instance. Credentials stay in memory. */
export async function withLoadingData(use) {
  const name = "sellerorder-loading-" + randomBytes(6).toString("hex"), password = randomBytes(24).toString("hex");
  const base = "sellerorder_verify_loading";
  docker("run", "--detach", "--rm", "--name", name, "--publish", "127.0.0.1::5432",
    "--env", `POSTGRES_PASSWORD=${password}`, "--env", `POSTGRES_DB=${base}`, "postgres:17.12-alpine");
  const previousUrl = process.env.DATABASE_URL;
  try {
    const port = Number(docker("port", name, "5432/tcp").split(":").at(-1));
    if (!port) throw new Error("격리 PostgreSQL의 포트를 찾지 못했습니다.");
    const address = `postgresql://postgres:${password}@127.0.0.1:${port}/${base}?sslmode=disable`;
    await waitForDatabase(address);
    process.env.DATABASE_URL = address;
    const pg = await fixture();
    try {
      const owners = [];
      for (let index = 0; index < 21; index++) owners.push(await pg.owner(`성능 합성 판매자 ${index}`));
      const { sellerId } = owners[0];
      const template = new URL(pg.adminUrl).pathname.slice(1);
      const admin = new Client({ connectionString: address });
      await admin.connect();
      try {
        await pg.setup.query(seed);
        await pg.setup.end();
        await admin.query(`CREATE DATABASE sellerorder_loading_s TEMPLATE ${template}`);
        await withSeedPool(address, "sellerorder_loading_s", async pool => {
          await Promise.all(owners.slice(0, 20).map(owner => seedSql(pool, async client => {
            await client.query("SELECT perf.catalog($1,$2,100,10,30)", [owner.sellerId, owner.userId]);
            await client.query("SELECT perf.history($1,300,0,29)", [owner.sellerId]);
            await client.query("SELECT perf.todo($1,300,30)", [owner.sellerId]);
          })));
          await pool.query("VACUUM ANALYZE");
        });
        await admin.query("CREATE DATABASE sellerorder_loading_h TEMPLATE sellerorder_loading_s");
        await withSeedPool(address, "sellerorder_loading_h", pool =>
          Promise.all(Array.from({ length: 13 }, (_, index) => 30 + index * 28).map(from =>
            seedSql(pool, client => client.query("SELECT perf.history($1,300,$2,$3)", [sellerId, from, Math.min(from + 27, 366)])))));
        const datasets = [];
        for (const [label, database] of [["S", "sellerorder_loading_s"], ["H", "sellerorder_loading_h"]]) {
          await admin.query(`GRANT CONNECT ON DATABASE ${database} TO ${pg.login}`);
          const counts = await withSeedPool(address, database, async pool => {
            await seedSql(pool, async client => {
              await client.query("UPDATE claims SET cancel_state='판매자전달대기' WHERE id IN (SELECT id FROM claims WHERE seller_id=$1 AND closed_at IS NULL AND cancel_state='감지됨' ORDER BY id LIMIT 25)", [sellerId]);
              await client.query("UPDATE fulfillment_runs SET state='송장반영중' WHERE seller_id=$1 AND ended_at IS NULL AND state='발송처리완료' AND order_item_id IN (SELECT order_item_id FROM claims WHERE seller_id=$1 AND cancel_state='판매자전달대기')", [sellerId]);
              await client.query("UPDATE seller_sessions SET issued_at=now(),expires_at=now()+interval '12 hours'");
            });
            await pool.query("VACUUM ANALYZE");
            return (await pool.query(`SELECT (SELECT count(*)::int FROM orders WHERE seller_id=$1) AS orders,
              (SELECT count(*)::int FROM orders) AS total_orders, (SELECT count(*)::int FROM products WHERE seller_id=$1) AS products,
              (SELECT count(*)::int FROM exceptions WHERE seller_id=$1 AND resolved_at IS NULL) AS task_evidence,
              (SELECT id FROM products WHERE seller_id=$1 ORDER BY id LIMIT 1) AS product`, [sellerId])).rows[0];
          });
          datasets.push({ label, appUrl: dbUrl(pg.appUrl, database), ...counts });
        }
        return await use(datasets, owners[0], pg.manifestDigest, (await admin.query("SHOW server_version")).rows[0].server_version);
      } finally {
        try {
          await admin.query("DROP DATABASE IF EXISTS sellerorder_loading_h WITH (FORCE)");
          await admin.query("DROP DATABASE IF EXISTS sellerorder_loading_s WITH (FORCE)");
        } finally { await admin.end(); }
      }
    } finally { await pg.close(); }
  } finally {
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
    docker("stop", name);
  }
}
