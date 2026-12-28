import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { fixture } from "./pg-fixture.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";

let pg: Awaited<ReturnType<typeof fixture>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let other: typeof owner;
let server: Server, base: string;
let option: string, supplier: string, otherOption: string, otherSupplier: string;

async function seed(who: typeof owner) {
  const product = randomUUID(), opt = randomUUID(), sup = randomUUID(), sku = randomUUID();
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.sellerId, who.userId]);
    await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성 공급처','supplier','합성','manual','manual','합성')", [sup, who.sellerId]);
    await pg.setup.query("INSERT INTO products(id,seller_id,name,default_supplier_id) VALUES($1,$2,'합성 상품',$3)", [product, who.sellerId, sup]);
    await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) VALUES($1,$2,$3,'합성 옵션')", [opt, who.sellerId, product]);
    await pg.setup.query("INSERT INTO skus(id,seller_id,code,name,supplier_id) VALUES($1,$2,$4,'합성 SKU',$3)", [sku, who.sellerId, sup, sku]);
    await pg.setup.query("INSERT INTO option_components(seller_id,sale_option_id,sku_id,units) VALUES($1,$2,$3,1)", [who.sellerId, opt, sku]);
    await pg.setup.query("COMMIT");
    return { option: opt, supplier: sup };
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}

beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("품목명 판매자"); other = await pg.owner("품목명 다른 판매자");
  ({ option, supplier } = await seed(owner)); ({ option: otherOption, supplier: otherSupplier } = await seed(other));
  server = createServer((incoming, outgoing) => { void (async () => {
    const init: RequestInit & { duplex?: "half" } = { method: incoming.method, headers: incoming.headers as Record<string, string> };
    if (incoming.method !== "GET" && incoming.method !== "HEAD") { init.body = incoming as unknown as BodyInit; init.duplex = "half"; }
    const request = new Request(`${base}${incoming.url}`, init);
    const api = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, base));
    const response = incoming.url === "/v1/test-legacy-command" ? await api.command(request, {
      operationId: "testLegacyCommand", schema: z.strictObject({}), authorize: async () => {},
      effect: async () => ({ httpStatus: 200, resourceId: null, jobIds: [], errors: [], state: "succeeded" }),
    }) : await routeWebApi(request, () => api);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  })().catch(error => { outgoing.statusCode = 500; outgoing.end(String(error)); }); });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); await pg?.close(); });
const path = (opt = option, sup = supplier) => `/v1/sales-options/${opt}/supplier-item-names/${sup}`;
async function get(who = owner, opt = option, sup = supplier) { return fetch(base + path(opt, sup), { headers: { cookie: `so_session=${who.token}` } }); }
async function put(name: string, revision: number, key = randomUUID(), who = owner, opt = option, sup = supplier) {
  return fetch(base + path(opt, sup), { method: "PUT", headers: { cookie: `so_session=${who.token}`, origin: base, "x-csrf-token": who.csrf,
    "idempotency-key": key, "x-expected-revision": String(revision), "content-type": "application/json" }, body: JSON.stringify({ itemName: name }) });
}

function startDeadlineReads(sessions: OwnerSessions) {
  const api = new OwnerApi(pg.db, sessions);
  const paths = [`/v1/commands/${randomUUID()}`, "/v1/home/away-notice", `/v1/suppliers/${supplier}/template`, path()];
  return paths.map(url => routeWebApi(new Request(base + url, { headers: { cookie: `so_session=${owner.token}` } }), () => api));
}

async function expectReadDeadlines(reads: Promise<Response>[]) {
  const responses = await Promise.race([Promise.all(reads), delay(11_000, undefined, { ref: false }).then(() => {
    throw new Error("11초가 지나도 네 조회의 응답을 모두 받지 못했습니다.");
  })]);
  for (const response of responses) {
    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
  }
}

describe("네 조회 요청의 전체 10초 한도", () => {
  it("포화된 풀에서 네 조회가 503으로 끝난 뒤 같은 풀의 품목명 저장은 성공한다", async () => {
    const target = await seed(owner);
    const { optionRevision } = await (await get(owner, target.option, target.supplier)).json();
    const sessions = new OwnerSessions(pg.manifestDigest, base);
    const authenticate = vi.spyOn(sessions, "authenticate");
    const held = await Promise.all(Array.from({ length: pg.pool.options.max! }, () => pg.pool.connect()));
    const reads = startDeadlineReads(sessions);
    const checked = expectReadDeadlines(reads);
    let save: Promise<Response> | undefined;
    try {
      await checked;
      save = put("연결을 기다린 품목명", optionRevision, randomUUID(), owner, target.option, target.supplier);
      await expect.poll(() => pg.pool.waitingCount).toBe(reads.length + 1);
    } finally {
      for (const client of held) client.release();
      await Promise.allSettled([...reads, save, checked]);
    }
    const saved = await save!;
    expect(saved.status).toBe(200);
    expect((await saved.json()).itemName).toBe("연결을 기다린 품목명");
    expect((await (await get(owner, target.option, target.supplier)).json()).itemName).toBe("연결을 기다린 품목명");
    expect(authenticate).not.toHaveBeenCalled();
    expect(pg.pool.waitingCount).toBe(0);
    expect(pg.pool.idleCount).toBe(held.length);
  }, 20_000);

  it("네 조회 모두 연결을 기다린 뒤 인증 SQL을 실행하는 중에 남은 한도를 소진한다", async () => {
    const sessions = new OwnerSessions(pg.manifestDigest, base);
    const authenticate = sessions.authenticate.bind(sessions);
    const cancelled: unknown[] = [];
    vi.spyOn(sessions, "authenticate").mockImplementation(async (tx, credential) => {
      await sql`select pg_sleep(4)`.execute(tx);
      try { await sql`select pg_sleep(4)`.execute(tx); }
      catch (error) { cancelled.push(error); throw error; }
      return authenticate(tx, credential);
    });
    const poolSize = pg.pool.options.max;
    pg.pool.options.max = 4;
    try {
      const held = await Promise.all(Array.from({ length: pg.pool.options.max }, () => pg.pool.connect()));
      const reads = startDeadlineReads(sessions);
      const checked = expectReadDeadlines(reads);
      try { await delay(4_000); }
      finally { for (const client of held) client.release(); }
      try {
        await checked;
        await expect.poll(() => cancelled.map(error => (error as { code?: string }).code)).toEqual(reads.map(() => "25P04"));
      } finally { await Promise.allSettled(reads); }
    } finally { pg.pool.options.max = poolSize; }
  }, 20_000);
});

describe("공급처 품목명 실제 HTTP·격리 PG17", () => {
  it("XML에서 허용되지 않는 문자와 공백만 있는 값은422이고 정상 Unicode는 원문 그대로 저장한다", async () => {
    const target = await seed(owner), initial = await (await get(owner, target.option, target.supplier)).json();
    for (const value of ["\u0000", "\u0085", " \u0085\t", "\u200b", "\ud800", "\udc00", "이름\u001b", "\uffff"]) {
      expect((await put(value, initial.optionRevision, randomUUID(), owner, target.option, target.supplier)).status).toBe(422);
    }
    expect((await pg.setup.query("SELECT count(*)::int n FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [owner.sellerId, target.option])).rows[0].n).toBe(0);
    const value = " 품목\t\n\r\u0085😀한글 ", result = await put(value, initial.optionRevision, randomUUID(), owner, target.option, target.supplier);
    expect(result.status).toBe(200); expect((await result.json()).itemName).toBe(value);
    expect((await (await get(owner, target.option, target.supplier)).json()).itemName).toBe(value);
    expect((await pg.setup.query("SELECT item_name FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [owner.sellerId, target.option])).rows[0].item_name).toBe(value);
  });
  it("대문자 UUID 조회·저장과 다른 대소문자 경로의 재생은 같은 자원이다", async () => {
    const target = await seed(owner), upperOption = target.option.toUpperCase(), upperSupplier = target.supplier.toUpperCase();
    const initial = await (await get(owner, upperOption, upperSupplier)).json(), key = randomUUID();
    const saved = await put("대문자 경로", initial.optionRevision, key, owner, upperOption, upperSupplier);
    expect(saved.status).toBe(200); const value = await saved.json();
    expect(value).toMatchObject({ salesOptionId: target.option, supplierId: target.supplier, itemName: "대문자 경로" });
    expect(await (await get(owner, target.option, target.supplier)).json()).toEqual(value);
    const replay = await put("대문자 경로", initial.optionRevision, key, owner, target.option, target.supplier);
    expect(replay.status).toBe(200); expect(replay.headers.get("idempotency-replayed")).toBe("true"); expect(await replay.json()).toEqual(value);
  });
  it("옵션 재정의 공급처만 저장하고 A와 B의 품목명을 독립 보존한다", async () => {
    const a = await seed(owner), b = await seed(owner);
    const initial = await (await get(owner, a.option, a.supplier)).json();
    expect((await put("공급처 A 품목", initial.optionRevision, randomUUID(), owner, a.option, a.supplier)).status).toBe(200);
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
      await pg.setup.query("UPDATE sale_options SET supplier_override_id=$1 WHERE seller_id=$2 AND id=$3", [b.supplier, owner.sellerId, a.option]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    const switched = await (await get(owner, a.option, b.supplier)).json(); expect(switched.itemName).toBeNull();
    expect((await put("기본 공급처 거절", switched.optionRevision, randomUUID(), owner, a.option, a.supplier)).status).toBe(409);
    const stored = await put("공급처 B 품목", switched.optionRevision, randomUUID(), owner, a.option, b.supplier);
    expect(stored.status).toBe(200); expect((await stored.json()).itemName).toBe("공급처 B 품목");
    expect((await (await get(owner, a.option, a.supplier)).json()).itemName).toBe("공급처 A 품목");
    expect((await (await get(owner, a.option, b.supplier)).json()).itemName).toBe("공급처 B 품목");
    expect((await pg.setup.query("SELECT supplier_id,item_name FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2 ORDER BY item_name", [owner.sellerId, a.option])).rows).toHaveLength(2);
  });
  it("최초 결과 재생, 동일 값, 충돌, 테넌트와 접수 원문 제외", async () => {
    const initial = await (await get()).json() as { optionRevision: number; itemName: string | null; confirmedAt: string | null };
    expect(initial).toMatchObject({ itemName: null, confirmedAt: null });
    const keyA = randomUUID(), first = await put("합성 품목 A", initial.optionRevision, keyA);
    expect(first.status).toBe(200); expect(first.headers.get("idempotency-replayed")).toBe("false");
    const a = await first.json();
    const keyB = randomUUID(), second = await put("합성 품목 B", a.optionRevision, keyB);
    expect(second.status).toBe(200); const b = await second.json();
    expect(b.itemName).toBe("합성 품목 B"); expect(b.optionRevision).toBe(a.optionRevision + 1);
    const beforeReplay = (await pg.setup.query("SELECT item_name,confirmed_at FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [owner.sellerId, option])).rows;
    const receiptCount = (await pg.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1", [owner.sellerId])).rows[0].n;
    const replay = await put("합성 품목 A", initial.optionRevision, keyA);
    expect(replay.status).toBe(200); expect(replay.headers.get("idempotency-replayed")).toBe("true"); expect(await replay.json()).toEqual(a);
    expect((await pg.setup.query("SELECT item_name,confirmed_at FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [owner.sellerId, option])).rows).toEqual(beforeReplay);
    expect((await pg.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1", [owner.sellerId])).rows[0].n).toBe(receiptCount);
    const unchangedKey = randomUUID(), unchanged = await put("합성 품목 B", b.optionRevision, unchangedKey);
    expect(unchanged.status).toBe(200); expect(await unchanged.json()).toEqual(b);
    expect(await (await put("합성 품목 B", b.optionRevision, unchangedKey)).json()).toEqual(b);
    expect((await put("다른 이름", initial.optionRevision, keyA)).status).toBe(409);
    expect((await put("합성 품목 B", a.optionRevision)).status).toBe(412);
    expect((await put("  ", b.optionRevision)).status).toBe(422);
    for (const [opt, sup] of [[otherOption, supplier], [option, otherSupplier], [otherOption, otherSupplier]]) {
      expect((await get(owner, opt, sup)).status).toBe(404);
      expect((await put("접근 금지", b.optionRevision, randomUUID(), owner, opt, sup)).status).toBe(404);
    }
    expect(await (await get()).json()).toEqual(b);
    const receipts = (await pg.setup.query("SELECT response_ref::text ref FROM command_receipts WHERE seller_id=$1 AND idempotency_key=ANY($2::uuid[])", [owner.sellerId, [keyA, keyB, unchangedKey]])).rows.map(row => row.ref as string);
    expect(receipts).toHaveLength(3);
    expect(receipts.join(" ")).not.toContain("합성 품목");
    expect(receipts.every(ref => JSON.parse(ref).resultRevision !== undefined && JSON.parse(ref).confirmedAt)).toBe(true);
  });
  it("같은 판매자의 다른 실효 공급처는409이며 접수와 품목명을 저장하지 않는다", async () => {
    const first = await seed(owner), second = await seed(owner);
    const revision = (await (await get(owner, first.option, second.supplier)).json()).optionRevision;
    const result = await put("공급처 불일치", revision, randomUUID(), owner, first.option, second.supplier);
    expect(result.status).toBe(409); expect(await result.json()).toMatchObject({ code: "PREFLIGHT_FAILED" });
    expect((await pg.setup.query("SELECT count(*)::int n FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [owner.sellerId, first.option])).rows[0].n).toBe(0);
  });
  it("세션 회수 뒤 같은 요청을 재생하지 않으며 품목명은 서버 오류 로그에 남지 않는다", async () => {
    const who = await pg.owner("회수 시험 판매자"), target = await seed(who), key = randomUUID(), name = "합성 품목명 로그 비밀";
    const revision = (await (await get(who, target.option, target.supplier)).json()).optionRevision;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await put(name, revision, key, who, target.option, target.supplier)).status).toBe(200);
      const before = (await pg.setup.query("SELECT item_name,confirmed_at FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [who.sellerId, target.option])).rows;
      await pg.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [who.sessionId]);
      expect((await put(name, revision, key, who, target.option, target.supplier)).status).toBe(401);
      expect((await pg.setup.query("SELECT item_name,confirmed_at FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [who.sellerId, target.option])).rows).toEqual(before);
      expect((await pg.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1", [who.sellerId])).rows[0].n).toBe(1);
      const fault = vi.spyOn(pg.db, "connection").mockImplementationOnce(() => { throw new Error(name); });
      try { expect((await get(who, target.option, target.supplier)).status).toBe(503); } finally { fault.mockRestore(); }
      expect(log).toHaveBeenCalled();
      expect(JSON.stringify(log.mock.calls)).not.toContain(name);
    } finally { log.mockRestore(); }
  });
  it("같은 판의 동시 변경은 한 건만 저장하고 다른 요청은412다", async () => {
    const target = await seed(owner);
    const revision = (await (await get(owner, target.option, target.supplier)).json()).optionRevision;
    const keyA = randomUUID(), keyB = randomUUID();
    const responses = await Promise.all([put("동시 A", revision, keyA, owner, target.option, target.supplier), put("동시 B", revision, keyB, owner, target.option, target.supplier)]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 412]);
    expect((await pg.setup.query("SELECT count(*)::int n FROM sale_option_supplier_items WHERE seller_id=$1 AND sale_option_id=$2", [owner.sellerId, target.option])).rows[0].n).toBe(1);
    expect((await pg.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1 AND idempotency_key=ANY($2::uuid[])", [owner.sellerId, [keyA, keyB]])).rows[0].n).toBe(1);
  });
  it("확장 필드가 없는 기존 접수 참조를 HTTP 명령 조회와 재생에서 읽는다", async () => {
    const key = randomUUID();
    const send = () => fetch(`${base}/v1/test-legacy-command`, { method: "POST", headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf, "idempotency-key": key, "content-type": "application/json" }, body: "{}" });
    const first = await send(); expect(first.status).toBe(200); const receipt = await first.json();
    const stored = (await pg.setup.query("SELECT response_ref FROM command_receipts WHERE seller_id=$1 AND idempotency_key=$2", [owner.sellerId, key])).rows[0].response_ref;
    expect(stored).not.toHaveProperty("resultRevision"); expect(stored).not.toHaveProperty("confirmedAt");
    const replay = await send(); expect(replay.status).toBe(200); expect(replay.headers.get("idempotency-replayed")).toBe("true"); expect(await replay.json()).toEqual(receipt);
    const read = await fetch(`${base}/v1/commands/${receipt.commandId}`, { headers: { cookie: `so_session=${owner.token}` } });
    expect(read.status).toBe(200); expect((await read.json()).id).toBe(receipt.commandId);
  });
});
