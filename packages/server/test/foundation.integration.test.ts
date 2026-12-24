import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { sql, Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { Database } from "@sellerorder/db";
import { commandSchema, commandReceiptSchema, problemSchema } from "@sellerorder/contracts";
import { fixture } from "./pg-fixture.ts";
import { OwnerSessions } from "../src/auth.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { StateChanges, expectedRevision } from "../src/state-changes.ts";
import { TenantTransactions } from "../src/transaction.ts";
import { AccountLeases } from "../src/account-leases.ts";
import { ApiError } from "../src/problem.ts";
import { GET as webGet } from "../../../apps/web/app/v1/[...path]/route.ts";

let pgFixture: Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let a: Owner, b: Owner, api: OwnerApi, server: Server, base: string;
let executions = 0, projection = "현재 가림 결과";
let effectGate: { enter: () => void; held: Promise<void> } | undefined;
const previousDatabaseUrl = process.env.DATABASE_URL;
const previousManifest = process.env.CONSENT_MANIFEST_DIGEST;
const changes = new StateChanges();
const writeSchema = z.strictObject({ label: z.string(), mode: z.enum(["normal", "after-change", "outbox-error", "commit-error", "projection-error"]).default("normal") });

beforeAll(async () => {
  pgFixture = await fixture(); a = await pgFixture.owner("합성 판매자 A"); b = await pgFixture.owner("합성 판매자 B");
  api = new OwnerApi(pgFixture.db, new OwnerSessions(pgFixture.manifestDigest, base));
  process.env.DATABASE_URL = pgFixture.appUrl;
  process.env.CONSENT_MANIFEST_DIGEST = pgFixture.manifestDigest;
  server = createServer(async (incoming, outgoing) => {
    const chunks = []; for await (const chunk of incoming) chunks.push(chunk);
    const request = new Request(`${base}${incoming.url}`, { method: incoming.method, headers: incoming.headers as Record<string, string>,
      ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    const target = /^\/v1\/fixture\/([^/?]+)/.exec(new URL(request.url).pathname)?.[1];
    const response = target && request.method === "POST" ? await api.command(request, {
      operationId: "fixtureTransition", schema: writeSchema,
      semanticQuery: new URL(request.url).searchParams.get("scope"),
      authorize: async context => {
        const row = await context.tx.selectFrom("channel_connections").select("id").where("seller_id", "=", context.sellerId).where("id", "=", target).executeTakeFirst();
        if (!row) throw new ApiError("NOT_FOUND");
      },
      effect: async (context, input, commandId) => {
        executions++;
        if (effectGate) { effectGate.enter(); await effectGate.held; }
        if (input.mode === "commit-error") {
          await context.tx.updateTable("channel_connections").set({ state: "확인중", version: "1" }).where("id", "=", target).execute();
        } else {
          await changes.transition(context, { targetId: target, expectedRevision: expectedRevision(request.headers.get("x-expected-revision")),
            transitionId: "TRN-CON-01", policyRevision: "r7", correlationId: commandId,
            outbox: [{ topic: "fixture.changed", payloadVersion: "1", payload: { connectionId: target } }] });
        }
        if (input.mode === "after-change") throw new Error("합성 비밀·수취인 원문");
        if (input.mode === "outbox-error") await sql`insert into outbox_events (seller_id,event_id,topic,payload_version,payload_redacted)
          values (${context.sellerId}::uuid, ${randomUUID()}::uuid, null, '1', '{}')`.execute(context.tx);
        return { httpStatus: 202, state: "accepted", resourceId: target, jobIds: [], errors: [] };
      },
      project: async (_context, ref, input) => {
        if (input.mode === "projection-error") throw new Error("응답 투영 실패");
        return { resourceId: ref.resourceId, visible: projection };
      },
    }) : await webGet(request);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  api = new OwnerApi(pgFixture.db, new OwnerSessions(pgFixture.manifestDigest, base));
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  const services = globalThis as typeof globalThis & { sellerOrderOwnerApi?: OwnerApi };
  await services.sellerOrderOwnerApi?.db.destroy(); delete services.sellerOrderOwnerApi;
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousDatabaseUrl;
  if (previousManifest === undefined) delete process.env.CONSENT_MANIFEST_DIGEST; else process.env.CONSENT_MANIFEST_DIGEST = previousManifest;
  await pgFixture?.close();
});

async function newTarget(owner = a): Promise<string> {
  const source = (await pgFixture.setup.query("INSERT INTO sales_sources(seller_id,kind,label) VALUES($1,'toss','합성 경로') RETURNING id", [owner.sellerId])).rows[0].id;
  return (await pgFixture.setup.query("INSERT INTO channel_connections(seller_id,sales_source_id,provider,external_account_id,credential_generation,state) VALUES($1,$2,'toss',$3,1,'미연결') RETURNING id", [owner.sellerId, source, randomUUID()])).rows[0].id;
}
function write(target: string, key: string, owner = a, mode = "normal", extra: { body?: object; headers?: Record<string, string>; query?: string } = {}) {
  return fetch(`${base}/v1/fixture/${target}${extra.query ?? ""}`, { method: "POST", headers: {
    cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf,
    "idempotency-key": key, "x-expected-revision": '0', "content-type": "application/json", ...extra.headers,
  }, body: JSON.stringify(extra.body ?? { label: "합성 입력", mode }) });
}
function get(id: string, owner = a) { return fetch(`${base}/v1/commands/${id}`, { headers: { cookie: `so_session=${owner.token}` } }); }
async function snapshot(target: string) {
  return (await pgFixture.setup.query(`SELECT c.state,c.version,
    (SELECT count(*)::int FROM state_events e WHERE e.connection_id=c.id) events,
    (SELECT count(*)::int FROM outbox_events o JOIN state_events e ON e.id=o.event_id WHERE e.connection_id=c.id) outbox,
    (SELECT count(*)::int FROM command_receipts r WHERE r.response_ref->>'resourceId'=c.id::text) receipts
    FROM channel_connections c WHERE c.id=$1`, [target])).rows[0];
}

describe("PG17·실제 제한 앱 역할·HTTP 공통 기반", () => {
  it("실제 접속 역할은 NOBYPASSRLS·NOSUPERUSER이며 업무 중 sellerorder_app이다", async () => {
    const role = await sql<{ rolsuper: boolean; rolbypassrls: boolean }>`select rolsuper,rolbypassrls from pg_roles where rolname=session_user`.execute(pgFixture.db);
    expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const current = await new TenantTransactions(pgFixture.db).run({ sellerId: a.sellerId, actor: { type: "owner", id: a.userId } }, context => sql<{ role: string }>`select current_user as role`.execute(context.tx));
    expect(current.rows[0]?.role).toBe("sellerorder_app");
  });
  it("같은 키 순차 재생은 최초 버전을 재검사하지 않고 결과 참조를 현재 권한으로 투영한다", async () => {
    const target = await newTarget(), key = randomUUID(), before = executions;
    const first = await write(target, key); expect(first.status).toBe(202);
    const location = first.headers.get("location")!;
    projection = "현재 권한으로 가림 갱신";
    const replay = await write(target, key);
    expect(replay.status).toBe(202); expect(replay.headers.get("location")).toBe(location);
    expect(replay.headers.get("idempotency-replayed")).toBe("true");
    expect(await replay.json()).toEqual({ resourceId: target, visible: projection });
    expect(executions - before).toBe(1);
    expect(await snapshot(target)).toEqual({ state: "확인중", version: "1", events: 1, outbox: 1, receipts: 1 });
    const command = await get(location.split("/").at(-1)!);
    expect(command.status).toBe(200);
    expect(commandSchema.parse(await command.json())).toMatchObject({ state: "accepted", resourceId: target, jobIds: [], completedAt: null, errors: [] });
    expect(command.headers.get("cache-control")).toBe("no-store");
    const stored = await pgFixture.setup.query("SELECT response_ref,expires_at FROM command_receipts WHERE id=$1", [location.split("/").at(-1)]);
    expect(stored.rows[0].response_ref).toEqual({ httpStatus: 202, resourceId: target, jobIds: [], errors: [] });
    expect(stored.rows[0].expires_at).toBeNull();
  });
  it("동일 키 동시 재시도는 효과·receipt·사건·outbox를 한 번만 만든다", async () => {
    const target = await newTarget(), key = randomUUID(), before = executions;
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    effectGate = { enter, held: new Promise<void>(resolve => { release = resolve; }) };
    const first = write(target, key); await entered;
    const second = write(target, key);
    try {
      let waiting = false;
      for (let attempt = 0; attempt < 200; attempt++) {
        waiting = (await pgFixture.setup.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename=$1 AND wait_event_type='Lock') waiting", [pgFixture.login])).rows[0].waiting;
        if (waiting) break;
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      expect(waiting).toBe(true);
    } finally { effectGate = undefined; release(); }
    const [one, two] = await Promise.all([first, second]);
    expect([one.status, two.status]).toEqual([202, 202]);
    expect(one.headers.get("location")).toBe(two.headers.get("location"));
    expect([one.headers.get("idempotency-replayed"), two.headers.get("idempotency-replayed")].sort()).toEqual(["false", "true"]);
    expect(executions - before).toBe(1);
    expect(await snapshot(target)).toMatchObject({ events: 1, outbox: 1, receipts: 1 });
  });
  it("동일 키의 입력·최초 버전·의미 쿼리·대상 변경은 각각 409다", async () => {
    const target = await newTarget(), other = await newTarget(), key = randomUUID();
    expect((await write(target, key)).status).toBe(202);
    for (const [id, extra] of [[target, { body: { label: "다른 입력" } }], [target, { headers: { "x-expected-revision": '1' } }], [target, { query: "?scope=other" }], [other, {}]] as const) {
      const response = await write(id, key, a, "normal", extra);
      expect(response.status).toBe(409); expect(problemSchema.parse(await response.json()).code).toBe("IDEMPOTENCY_KEY_REUSED");
    }
    expect(await snapshot(other)).toMatchObject({ version: "0", receipts: 0 });
  });
  it("최초 예상 판의 재생·다른 예상 판409·새 키 오래된 판412를 실제 저장 효과로 구별한다", async () => {
    const target = await newTarget(), key = randomUUID();
    const first = await write(target, key); expect(first.status).toBe(202);
    const replay = await write(target, key, a, "normal", { headers: { "if-match": '"999"' } });
    expect(replay.status).toBe(202); expect(replay.headers.get("idempotency-replayed")).toBe("true");
    expect(replay.headers.get("location")).toBe(first.headers.get("location"));
    const different = await write(target, key, a, "normal", { headers: { "x-expected-revision": "1" } });
    expect(different.status).toBe(409); expect((await different.json()).code).toBe("IDEMPOTENCY_KEY_REUSED");
    const stale = await write(target, randomUUID());
    expect(stale.status).toBe(412); expect(await stale.json()).toMatchObject({ code: "VERSION_CONFLICT", currentRevision: 1 });
    expect(await snapshot(target)).toEqual({ state: "확인중", version: "1", events: 1, outbox: 1, receipts: 1 });
  });
  it("같은 키도 tenant마다 독립 접수되고 다른 tenant 명령·행은 보이지 않는다", async () => {
    const targetA = await newTarget(), targetB = await newTarget(b), key = randomUUID();
    const [one, two] = await Promise.all([write(targetA, key), write(targetB, key, b)]);
    expect([one.status, two.status]).toEqual([202, 202]); expect(one.headers.get("location")).not.toBe(two.headers.get("location"));
    const command = one.headers.get("location")!.split("/").at(-1)!;
    expect((await get(command, b)).status).toBe(404);
    expect((await write(targetA, randomUUID(), b)).status).toBe(404);
    const hidden = await new TenantTransactions(pgFixture.db).run({ sellerId: b.sellerId, actor: { type: "owner", id: b.userId } }, async context => ({
      rows: await context.tx.selectFrom("channel_connections").select("id").where("id", "=", targetA).execute(),
      writes: await context.tx.updateTable("channel_connections").set({ external_account_id: "변조" }).where("id", "=", targetA).returning("id").execute(),
    }));
    expect(hidden).toEqual({ rows: [], writes: [] });
  });
  it("같은 행에 서로 다른 키의 CAS 경합은 한 건만 적용하고 나머지는 412다", async () => {
    const target = await newTarget();
    const results = await Promise.all([write(target, randomUUID()), write(target, randomUUID())]);
    expect(results.map(result => result.status).sort()).toEqual([202, 412]);
    const conflict = results.find(result => result.status === 412)!;
    expect(await conflict.json()).toMatchObject({ code: "VERSION_CONFLICT", currentRevision: 1 });
    expect(await snapshot(target)).toMatchObject({ version: "1", events: 1, outbox: 1, receipts: 1 });
  });
  for (const mode of ["after-change", "outbox-error", "commit-error", "projection-error"]) {
    it(`${mode}: 실패 시 CAS·이력·outbox·receipt 전체가 롤백된다`, async () => {
      const target = await newTarget(), key = randomUUID();
      const response = await write(target, key, a, mode);
      expect(response.status).toBe(503);
      expect(await response.text()).not.toMatch(/수취인|비밀|INSERT|constraint|transaction/);
      expect(await snapshot(target)).toEqual({ state: "미연결", version: "0", events: 0, outbox: 0, receipts: 0 });
      // No abandoned receipt prevents a valid retry with the same user action key.
      expect((await write(target, key)).status).toBe(202);
    });
  }
  it("미제출 X-Expected-Revision는 428, 알 수 없는 필드는 원문 없는 422이며 접수하지 않는다", async () => {
    const target = await newTarget();
    expect((await write(target, randomUUID(), a, "normal", { headers: { "x-expected-revision": "" } })).status).toBe(400);
    const missing = new Request(`${base}/v1/fixture/${target}`, { method: "POST", headers: { cookie: `so_session=${a.token}`, origin: base, "x-csrf-token": a.csrf, "idempotency-key": randomUUID() }, body: JSON.stringify({ label: "합성" }) });
    const response = await fetch(missing); expect(response.status).toBe(428);
    const invalid = await write(target, randomUUID(), a, "normal", { body: { label: "합성", injectedSeller: b.sellerId } });
    expect(invalid.status).toBe(422); expect(await invalid.text()).not.toContain(b.sellerId);
    expect(await snapshot(target)).toMatchObject({ version: "0", receipts: 0 });
  });
  it("요청 본문과 헤더는 전이 행위자를 system으로 위조하지 못한다", async () => {
    const invalidTarget = await newTarget(), target = await newTarget();
    const invalid = await write(invalidTarget, randomUUID(), a, "normal", { body: { label: "합성", actor: { type: "system", id: null } } });
    expect(invalid.status).toBe(422);
    expect(await snapshot(invalidTarget)).toMatchObject({ version: "0", receipts: 0 });
    const response = await write(target, randomUUID(), a, "normal", { headers: { "x-actor-type": "system", "x-actor-id": "", "x-seller-id": b.sellerId } });
    expect(response.status).toBe(202);
    const event = await pgFixture.setup.query("SELECT actor_type,actor_id,seller_id FROM state_events WHERE connection_id=$1", [target]);
    expect(event.rows).toEqual([{ actor_type: "owner", actor_id: a.userId, seller_id: a.sellerId }]);
    const receipt = await pgFixture.setup.query("SELECT actor_type,actor_id,seller_id FROM command_receipts WHERE response_ref->>'resourceId'=$1", [target]);
    expect(receipt.rows).toEqual([{ actor_type: "owner", actor_id: a.userId, seller_id: a.sellerId }]);
  });
  it("동일 풀 연결을 커밋·롤백·다른 tenant에 재사용해도 seller/user/role이 잔류하지 않는다", async () => {
    const pool = new pg.Pool({ connectionString: pgFixture.appUrl, max: 1 });
    const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
    const tenants = new TenantTransactions(db);
    const probe = async () => (await sql<{ seller: string | null; user_id: string | null; role: string; pid: number }>`select nullif(current_setting('app.seller_id',true),'') seller, nullif(current_setting('app.user_id',true),'') user_id, current_user as role, pg_backend_pid() pid`.execute(db)).rows[0]!;
    try {
      const before = await probe();
      for (const owner of [a, b]) {
        await tenants.run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
          expect((await sql<{ seller: string; pid: number }>`select so_seller_id() seller,pg_backend_pid() pid`.execute(context.tx)).rows[0]).toEqual({ seller: owner.sellerId, pid: before.pid });
        });
        expect(await probe()).toEqual({ seller: null, user_id: null, role: pgFixture.login, pid: before.pid });
        await expect(tenants.run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async () => { throw new Error("롤백"); })).rejects.toThrow("롤백");
        expect(await probe()).toEqual({ seller: null, user_id: null, role: pgFixture.login, pid: before.pid });
      }
      const ownerApi = new OwnerApi(db, new OwnerSessions(pgFixture.manifestDigest, base));
      expect((await ownerApi.getCommand(new Request(`${base}/v1/commands/${randomUUID()}`, { headers: { cookie: `so_session=${a.token}` } }), randomUUID())).status).toBe(404);
      expect(await probe()).toEqual({ seller: null, user_id: null, role: pgFixture.login, pid: before.pid });
      expect((await ownerApi.getCommand(new Request(`${base}/v1/commands/x`, { headers: { cookie: `so_session=${a.userId}.${"x".repeat(43)}` } }), "x")).status).toBe(401);
      expect(await probe()).toEqual({ seller: null, user_id: null, role: pgFixture.login, pid: before.pid });
    } finally { await db.destroy(); }
  });
  it("세션 selector·seller 헤더는 권한을 만들지 않고 CSRF/Origin/회수는 매번 재검사된다", async () => {
    const target = await newTarget(), key = randomUUID();
    const accepted = await write(target, key); expect(accepted.status).toBe(202);
    expect((await write(target, key, a, "normal", { headers: { origin: "https://attacker.invalid" } })).status).toBe(403);
    expect((await write(target, key, a, "normal", { headers: { "x-csrf-token": "invalid" } })).status).toBe(403);
    expect((await write(target, key, a, "normal", { headers: { cookie: `so_session=${b.userId}.${a.token.split(".")[1]}`, "x-seller-id": a.sellerId } })).status).toBe(401);
    await pgFixture.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [a.sessionId]);
    expect((await write(target, key)).status).toBe(401);
    expect((await get(accepted.headers.get("location")!.split("/").at(-1)!)).status).toBe(401);
  });
  it("account_leases는 계정당 같은 행을 재사용하고 generation만 증가시킨다", async () => {
    const tenants = new TenantTransactions(pgFixture.db), leases = new AccountLeases();
    const target = await newTarget(b);
    const job = await tenants.run({ sellerId: b.sellerId, actor: { type: "owner", id: b.userId } }, async context => {
      const created = (await sql<{ id: string }>`INSERT INTO jobs
        (seller_id,kind,read_write,method,execution_location,connection_id,scheduled_at,available_at,idempotency_key,policy_revision,state,input_revision)
        VALUES (${context.sellerId}::uuid,'order.collect','read','api','server',${target}::uuid,clock_timestamp(),clock_timestamp(),${randomUUID()},'r7','예약됨',0)
        RETURNING id`.execute(context.tx)).rows[0]!.id;
      await sql`INSERT INTO job_input_snapshots
        (seller_id,job_id,input_revision,kind,policy_revision,initial_scheduled_at,read_deadline_at,enqueue_cause,query_start,query_end,status_policy_revision)
        SELECT seller_id,id,input_revision,kind,policy_revision,scheduled_at,scheduled_at+interval '30 minutes',
          'scheduled',scheduled_at-interval '1 hour',scheduled_at,policy_revision
        FROM jobs WHERE seller_id=${context.sellerId}::uuid AND id=${created}::uuid`.execute(context.tx);
      return created;
    });
    const acquire = (expiresAt: Date) => tenants.run({ sellerId: b.sellerId, actor: { type: "owner", id: b.userId } }, context => leases.reuse(context, { account: { kind: "connection", id: target }, jobId: job, recoveryEpoch: "1", expiresAt, tokenHash: null }));
    const first = await acquire(new Date(Date.now() - 1000)), second = await acquire(new Date(Date.now() + 60_000));
    expect(second).toEqual({ id: first.id, generation: "2" });
    await expect(acquire(new Date(Date.now() + 60_000))).rejects.toThrow("ROW_LOCKED");
    await pgFixture.setup.query("UPDATE account_leases SET expires_at=clock_timestamp()-interval '1 second',external_write_uncertain=true WHERE id=$1", [first.id]);
    await expect(acquire(new Date(Date.now() + 60_000))).rejects.toThrow("ROW_LOCKED");
    expect((await pgFixture.setup.query("SELECT count(*)::int count FROM account_leases WHERE connection_id=$1", [target])).rows[0].count).toBe(1);
  });
  it("기본 접수 응답도 계약 형식과 최초 상태 코드를 유지한다", async () => {
    // The common controller supports feature-specific projections; the default is CommandReceipt.
    const request = () => new Request(`${base}/v1/fixture`, { method: "POST", headers: { cookie: `so_session=${b.token}`, origin: base, "x-csrf-token": b.csrf, "idempotency-key": key }, body: "{}" });
    const key = randomUUID();
    const operation = { operationId: "fixtureAccept", schema: z.strictObject({}), authorize: async () => {}, effect: async () => ({ httpStatus: 202 as const, state: "accepted" as const, resourceId: null, jobIds: [], errors: [] }) };
    const first = await api.command(request(), operation), second = await api.command(request(), operation);
    expect([first.status, second.status]).toEqual([202, 202]);
    expect(commandReceiptSchema.parse(await first.json())).toEqual(commandReceiptSchema.parse(await second.json()));
    const otherOperation = await api.command(request(), { ...operation, operationId: "fixtureOtherOperation" });
    expect(otherOperation.status).toBe(202);
    expect(otherOperation.headers.get("location")).not.toBe(first.headers.get("location"));
  });
  it("동기 200·201·204 접수도 최초 상태 코드로 재생한다", async () => {
    for (const status of [200, 201, 204] as const) {
      const key = randomUUID();
      const request = () => new Request(`${base}/v1/fixture`, { method: "POST", headers: { cookie: `so_session=${b.token}`, origin: base, "x-csrf-token": b.csrf, "idempotency-key": key }, body: "{}" });
      const operation = { operationId: `fixture${status}`, schema: z.strictObject({}), authorize: async () => {},
        effect: async () => ({ httpStatus: status, state: "succeeded" as const, resourceId: null, jobIds: [], errors: [] }) };
      const first = await api.command(request(), operation), second = await api.command(request(), operation);
      expect([first.status, second.status]).toEqual([status, status]);
      expect(second.headers.get("idempotency-replayed")).toBe("true");
      if (status === 204) expect(await second.text()).toBe("");
    }
  });
});
