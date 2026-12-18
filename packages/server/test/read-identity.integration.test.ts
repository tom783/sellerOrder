import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { ReadProvider } from "../src/read-provider.ts";
import type { S } from "../src/read-model.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>, data: Awaited<ReturnType<typeof seedReadProvider>>;
const representative = "11111111-0000-4000-8000-000000000001", member = "22222222-0000-4000-8000-000000000002";
const originalId = " 원문 e\u0301 ", invalidId = "변조 SQL 원문 e\u0301 ";
let rejectedRoot: string | undefined, rejectedCode: string | undefined;
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("SCR 원문 합성 판매자"); data = await seedReadProvider(pg, owner);
  for (const [id, external, name, option] of [[representative, originalId, "첫 표시 이름", ""], [member, originalId, "다른 표시 이름", ""],
    [randomUUID(), null, originalId, ""], [randomUUID(), "X", "빈 옵션", ""], [randomUUID(), "X", "공백 옵션", " "],
    [randomUUID(), null, "가", ""], [randomUUID(), null, "가", ""]] as const) {
    await pg.setup.query("INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1::uuid,$2,$3,$1::text,$4,$5,$6,'발견됨')", [id, owner.sellerId, data.sourceId, external, name, option]);
  }
  http = await readProviderHttp(pg, new ReadProvider(), async (request, api) => {
    if (new URL(request.url).pathname !== "/v1/invalid-writer-probe") return undefined;
    // Real authenticated transaction and actual invalid SQL input, never an HTTP stub.
    return api.read(request, "listListingConnectionRows", async (context, query) => {
      const { facts } = await api.reads.current(context), root = await api.reads.snapshots.createRoot(context, facts, "connection_rows");
      rejectedRoot = root.id;
      const current = facts.listings.find(l => l.id === representative)!;
      const members = facts.listings.filter(l => l.sales_source_id === current.sales_source_id && l.external_product_id === current.external_product_id && l.option_text_raw === current.option_text_raw)
        .map(l => ({ listing_id: l.id, mapping_state: l.mapping_state }));
      try {
        await sql`insert into read_snapshot_connection_rows(seller_id,snapshot_id,sales_source_id,key_domain,external_product_id,representative_listing_id,display_product_name,option_text,position,waiting_order_count,members)
          values(${owner.sellerId}::uuid,${root.id}::uuid,${data.sourceId}::uuid,'external_id',${invalidId},${representative}::uuid,${current.product_name_raw},${current.option_text_raw},1,0,
            ${JSON.stringify(members)}::jsonb)`.execute(context.tx);
      } catch (error) { rejectedCode = (error as { code: string }).code; throw error; }
      await api.reads.snapshots.coverage(context, root, "connection_rows", { state: "complete", asOf: facts.asOf, stale: false });
      const token = await api.reads.snapshots.namespace(context, root);
      return api.reads.listConnectionRows(context, { ...query, snapshot: token });
    });
  });
});
afterAll(async () => { await http?.close(); await pg?.close(); });
const get = (query: string) => http.get(`/listing-connection-rows?${query}`, owner.token);
async function body(query: string): Promise<S["ListingConnectionRowPage"]> {
  const response = await get(query); expect(response.status, await response.clone().text()).toBe(200); return response.json();
}
describe("T277-96 실제 HTTP의 원 외부 ID/옵션 보존", () => {
  it("원문 영역·빈 옵션·공백·NFC를 구별하고 현재 원천 변경 뒤에도 기존 identity/순서/전체 수를 유지한다", async () => {
    const first = await body("limit=1"), token = first.connectionSummary.snapshot;
    const before = await body(`snapshot=${token}&limit=100`);
    expect(before.connectionSummary.totalCount).toBe(6);
    expect(before.items.find(r => r.identity.externalProductId === originalId)).toMatchObject({ memberCount: 2, displayProductName: "첫 표시 이름", identity: { optionText: "" } });
    expect(before.items.some(r => r.identity.kind === "product_name" && r.identity.productNameRaw === originalId)).toBe(true);
    expect(before.items.filter(r => r.identity.externalProductId === "X").map(r => r.identity.optionText)).toEqual(["", " "]);
    await pg.setup.query("UPDATE sales_listings SET external_product_id='새 상품 ID',product_name_raw='현재 표시 이름',option_text_raw=' 새 옵션 ' WHERE id=ANY($1::uuid[])", [[representative, member]]);
    const after = await body(`snapshot=${token}&limit=100`);
    expect(after).toEqual(before);
    const next = await body(`snapshot=${token}&cursor=${first.nextCursor}&limit=100`);
    expect(next.items).toEqual(before.items.slice(1)); expect(next.connectionSummary).toEqual(before.connectionSummary);
    const fresh = await body("limit=100");
    expect(fresh.connectionSummary.snapshot).not.toBe(token);
    expect(fresh.items.find(r => r.identity.externalProductId === "새 상품 ID")).toMatchObject({ memberCount: 2, displayProductName: "현재 표시 이름", identity: { optionText: " 새 옵션 " } });
    for (const value of [token, first.nextCursor!]) expect(value).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("C3 실제 잘못된 writer는 SQLSTATE23514로 전체 rollback하며 원문·SQL 상세를 응답/로그에 넣지 않는다", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await http.get("/invalid-writer-probe", owner.token); expect(response.status).toBe(503);
      const text = await response.text(); expect(JSON.parse(text)).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
      expect(rejectedCode).toBe("23514");
      expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [rejectedRoot])).rows[0].n).toBe(0);
      for (const value of [text, JSON.stringify(errors.mock.calls)]) {
        expect(value).not.toContain(invalidId); expect(value).not.toContain(originalId); expect(value).not.toContain("INSERT"); expect(value).not.toContain("request_fingerprint");
      }
    } finally { errors.mockRestore(); }
  });
  it("C2 활성 legacy 원문 NULL은 기존503으로 차단하며 현재 listing이나 빈 값으로 복구하지 않는다", async () => {
    const first = await body("limit=100"), token = first.connectionSummary.snapshot;
    const root = (await pg.setup.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [token])).rows[0].snapshot_id;
    const before = (await pg.setup.query("SELECT expires_at FROM read_snapshots WHERE id=$1", [root])).rows[0];
    // Synthetic post-upgrade legacy shape only. Production uses the documented drain;
    // the actual no-backfill upgrade is separately verified by the DB author's suite.
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("ALTER TABLE read_snapshot_connection_rows DISABLE TRIGGER read_snapshot_guard");
      await pg.setup.query("UPDATE read_snapshot_connection_rows SET external_product_id=NULL WHERE snapshot_id=$1 AND key_domain='external_id'", [root]);
      await pg.setup.query("ALTER TABLE read_snapshot_connection_rows ENABLE TRIGGER read_snapshot_guard"); await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await get(`snapshot=${token}&limit=100`); expect(response.status).toBe(503);
      const text = await response.text(); expect(JSON.parse(text)).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
      expect(text).not.toContain("새 상품 ID"); expect(text).not.toContain(originalId); expect(JSON.stringify(errors.mock.calls)).not.toContain(originalId);
      expect((await pg.setup.query("SELECT expires_at FROM read_snapshots WHERE id=$1", [root])).rows[0]).toEqual(before);
    } finally { errors.mockRestore(); }
  });
});
