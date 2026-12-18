import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Kysely, PostgresDialect } from "kysely";
import pgDriver from "pg";
import type { Database } from "@sellerorder/db";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { ReadSnapshotCleanup } from "../src/read-cleanup.ts";
import { ReadSourceRepository } from "../src/read-source.ts";
import { ReadProvider } from "../src/read-provider.ts";
import type { TenantContext } from "../src/transaction.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>, cleanupDb: Kysely<Database>, cleanup: ReadSnapshotCleanup;
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("보존 경계 합성 판매자"); const data = await seedReadProvider(pg, owner, 3); await seedTodayDispatch(pg, owner, data);
  http = await readProviderHttp(pg);
  cleanupDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: new pgDriver.Pool({ connectionString: pg.adminUrl }) }) });
  cleanup = new ReadSnapshotCleanup(cleanupDb);
});
afterAll(async () => { await http?.close(); await cleanupDb?.destroy(); await pg?.close(); });
const get = (query: string) => http.get(`/products?homeFilter=today_dispatch&${query}`, owner.token);
async function homeCursor() {
  const home = await get("limit=1"); expect(home.status).toBe(200);
  const initial = await home.json();
  const token = initial.homeSelection.snapshot as string;
  const page = await get(`homeSnapshot=${token}&q=가&sort=registered&limit=1`); expect(page.status).toBe(200);
  const cursor = (await page.json()).nextCursor as string;
  const root = (await pg.setup.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [token])).rows[0].snapshot_id as string;
  return { token, cursor, root, scr: initial.connectionSummary.snapshot as string };
}
/** Privileged synthetic clock seed only; there is no runtime TTL override or alternate guard. */
async function move(root: string, seconds: number) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()+$2*interval '1 second' expiry) UPDATE read_snapshots SET as_of=t.expiry-interval '900 seconds',expires_at=t.expiry,forget_at=t.expiry+interval '86400 seconds' FROM t WHERE id=$1", [root, seconds]);
    await pg.setup.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE t.snapshot_id=s.id AND s.id=$1", [root]);
    await pg.setup.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
async function expectCode(query: string, status: number, code: string) {
  const response = await get(query); expect(response.status).toBe(status); expect(await response.json()).toMatchObject({ code });
}
describe("T277-94 실제 HTTP의 salt/보존 인수", () => {
  it("일반 products도 독립 SCR을 유지하며 900초·410 보존·forget400과 전용 payload 정리를 따른다", async () => {
    const firstResponse = await http.get("/products?q=가&sort=registered&limit=1", owner.token); expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json(), cursor = first.nextCursor as string;
    const root = (await pg.setup.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [cursor])).rows[0].snapshot_id as string;
    const path = `/products?q=가&cursor=${cursor}`;
    const lifetime = (await pg.setup.query("SELECT kind,expires_at-as_of ttl,forget_at-expires_at memory FROM read_snapshots WHERE id=$1", [root])).rows[0];
    expect(lifetime).toMatchObject({ kind: "products", ttl: { minutes: 15 }, memory: { days: 1 } });
    expect((await http.get(path, owner.token)).status).toBe(200);
    await move(root, -1);
    for (const purged of [false, true]) {
      if (purged) await cleanup.run(owner.sellerId, 100);
      expect((await http.get(path, owner.token)).status).toBe(410);
      expect((await http.get(`/products?q=다름&cursor=${cursor}`, owner.token)).status).toBe(400);
      expect((await http.get(`/listing-connection-rows?snapshot=${first.connectionSummary.snapshot}`, owner.token)).status).toBe(200);
    }
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_product_list_items WHERE snapshot_id=$1", [root])).rows[0].n).toBe(0);
    await move(root, -86401);
    expect((await http.get(path, owner.token)).status).toBe(400);
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [root])).rows[0].n).toBe(1);
    await cleanup.run(owner.sellerId, 100);
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [root])).rows[0].n).toBe(0);
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_tokens WHERE id=$1", [cursor])).rows[0].n).toBe(0);
  });
  it("독립 home/SCR root마다 솔트가 다르고 후속 페이지가 수명·솔트를 연장하지 않는다", async () => {
    const a = await homeCursor(), b = await homeCursor();
    const rows = (await pg.setup.query("SELECT id,request_fingerprint_salt,request_fingerprint_version,expires_at-as_of lifetime,forget_at-expires_at memory FROM read_snapshots WHERE id=ANY($1::uuid[]) OR id IN(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=ANY($2::uuid[])) ORDER BY id", [[a.root, b.root], [a.scr, b.scr]])).rows;
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map(r => (r.request_fingerprint_salt as Buffer).toString("hex"))).size).toBe(4);
    expect(rows.every(r => r.request_fingerprint_version === 2 && r.request_fingerprint_salt.length === 32 && r.lifetime.minutes === 15 && r.memory.days === 1)).toBe(true);
    const before = (await pg.setup.query("SELECT expires_at,request_fingerprint_salt FROM read_snapshots WHERE id=$1", [a.root])).rows[0];
    expect((await get(`homeSnapshot=${a.token}&q=가&cursor=${a.cursor}&limit=100`)).status).toBe(200);
    expect((await pg.setup.query("SELECT expires_at,request_fingerprint_salt FROM read_snapshots WHERE id=$1", [a.root])).rows[0]).toEqual(before);
    expect(a.token).not.toBe(b.token);
  });
  it("정당 만료410·변경 범위400을 payload 정리 전후에 유지하고 SCR을 독립 보존한다", async () => {
    const saved = await homeCursor(); await move(saved.root, -1);
    await expectCode(`homeSnapshot=${saved.token}&q=가&cursor=${saved.cursor}`, 410, "CURSOR_EXPIRED");
    await expectCode(`homeSnapshot=${saved.token}&q=다름&cursor=${saved.cursor}`, 400, "INVALID_CURSOR");
    await cleanup.run(owner.sellerId, 100);
    const stripped = (await pg.setup.query("SELECT actor_user_id,payload_purged_at,request_fingerprint_salt FROM read_snapshots WHERE id=$1", [saved.root])).rows[0];
    expect(stripped.actor_user_id).toBeNull(); expect(stripped.payload_purged_at).not.toBeNull(); expect(stripped.request_fingerprint_salt).toHaveLength(32);
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_products WHERE snapshot_id=$1", [saved.root])).rows[0].n).toBe(0);
    await expectCode(`homeSnapshot=${saved.token}&q=가&cursor=${saved.cursor}`, 410, "CURSOR_EXPIRED");
    await expectCode(`homeSnapshot=${saved.token}&q=다름&cursor=${saved.cursor}`, 400, "INVALID_CURSOR");
    expect((await http.get(`/listing-connection-rows?snapshot=${saved.scr}`, owner.token)).status).toBe(200);
  });
  it("forget_at 뒤 물리 행이 남아도400이며 정리 후 솔트와 모든 token을 공동 삭제한다", async () => {
    const saved = await homeCursor(); await move(saved.root, -1); await cleanup.run(owner.sellerId, 100);
    await move(saved.root, -86401);
    await expectCode(`homeSnapshot=${saved.token}&q=가&cursor=${saved.cursor}`, 400, "INVALID_CURSOR");
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [saved.root])).rows[0].n).toBe(1);
    await cleanup.run(owner.sellerId, 100);
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [saved.root])).rows[0].n).toBe(0);
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_tokens WHERE id=ANY($1::uuid[])", [[saved.token, saved.cursor]])).rows[0].n).toBe(0);
    expect((await http.get(`/listing-connection-rows?snapshot=${saved.scr}`, owner.token)).status).toBe(200);
  });
  it("잠긴 만료 root는 cleanup이 건너뛰며 웹 LOGIN은 cleanup 역할로 전환하지 못한다", async () => {
    const saved = await homeCursor(); await move(saved.root, -1);
    const lock = new pgDriver.Client({ connectionString: pg.adminUrl }); await lock.connect();
    try {
      await lock.query("BEGIN"); await lock.query("SELECT id FROM read_snapshots WHERE id=$1 FOR SHARE", [saved.root]);
      const before = (await pg.setup.query("SELECT payload_purged_at FROM read_snapshots WHERE id=$1", [saved.root])).rows[0]; expect(before.payload_purged_at).toBeNull();
      await cleanup.run(owner.sellerId, 100);
      expect((await pg.setup.query("SELECT payload_purged_at FROM read_snapshots WHERE id=$1", [saved.root])).rows[0].payload_purged_at).toBeNull();
      await lock.query("COMMIT");
    } finally { await lock.end(); }
    await cleanup.run(owner.sellerId, 100);
    expect((await pg.setup.query("SELECT payload_purged_at FROM read_snapshots WHERE id=$1", [saved.root])).rows[0].payload_purged_at).not.toBeNull();
    await expect(new ReadSnapshotCleanup(pg.db).run(owner.sellerId, 1)).rejects.toMatchObject({ code: "42501" });
  });
  it("실제 HTTP reader가 parent 잠금을 기다리는 동안 정리가 선행하면 새 MVCC에서 재인가하고410을 반환한다", async () => {
    class ObservedSource extends ReadSourceRepository {
      calls = 0;
      override async load(context: TenantContext) { this.calls++; return super.load(context); }
    }
    const saved = await homeCursor(), source = new ObservedSource(), racing = await readProviderHttp(pg, new ReadProvider(source));
    const lock = new pgDriver.Client({ connectionString: pg.adminUrl }); await lock.connect();
    try {
      await move(saved.root, 2);
      await lock.query("BEGIN"); await lock.query("SELECT id FROM read_snapshots WHERE id=$1 FOR UPDATE", [saved.root]);
      const pending = racing.get(`/products?homeFilter=today_dispatch&homeSnapshot=${saved.token}&q=가&cursor=${saved.cursor}`, owner.token);
      let waiting = false;
      for (let n = 0; n < 80; n++) {
        waiting = (await pg.setup.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%so_lock_read_snapshot%') yes")).rows[0].yes;
        if (waiting) break;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      expect(waiting).toBe(true);
      await lock.query("SELECT pg_sleep(GREATEST(0,extract(epoch FROM expires_at-clock_timestamp()))+0.03) FROM read_snapshots WHERE id=$1", [saved.root]);
      await lock.query("SET LOCAL ROLE sellerorder_cleanup");
      await lock.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id','',true)", [owner.sellerId]);
      await lock.query("SELECT so_cleanup_read_snapshots(100)"); await lock.query("COMMIT");
      const response = await pending; expect(response.status).toBe(410); expect(await response.json()).toMatchObject({ code: "CURSOR_EXPIRED" });
      expect(source.calls).toBe(2);
      expect((await pg.setup.query("SELECT payload_purged_at FROM read_snapshots WHERE id=$1", [saved.root])).rows[0].payload_purged_at).not.toBeNull();
      expect((await http.get(`/listing-connection-rows?snapshot=${saved.scr}`, owner.token)).status).toBe(200);
    } finally { await lock.query("ROLLBACK").catch(() => {}); await lock.end(); await racing.close(); }
  });
});
