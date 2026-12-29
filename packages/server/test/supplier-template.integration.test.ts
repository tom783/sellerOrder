import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { Kysely, PostgresDialect } from "kysely";
import pgDriver from "pg";
import type { Database } from "@sellerorder/db";
import { fixture } from "./pg-fixture.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";
import { sampleSheet, styles, workbook, workbookWithInflatedBytes } from "./fixtures/template-workbook.ts";
import { templateUploadLimits } from "../src/supplier-template-upload.ts";
import { draftSchema, templateDraftJsonBytes, templateDraftJsonLimit, type Draft } from "../src/supplier-template.ts";
import { bodyLimits } from "../src/request-body.ts";

let pg: Awaited<ReturnType<typeof fixture>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let other: typeof owner;
let server: Server, base: string, supplier: string, foreign: string;
const apiContract = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const definition = apiContract.paths["/suppliers/{supplierId}/template"].put.requestBody.content["application/json"].example.definition;
async function seed(who: typeof owner) {
  const id = randomUUID();
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.sellerId, who.userId]);
    await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성 공급처','supplier','합성','manual','manual','합성')", [id, who.sellerId]);
    await pg.setup.query("COMMIT"); return id;
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("양식 판매자"); other = await pg.owner("다른 양식 판매자");
  supplier = await seed(owner); foreign = await seed(other);
  server = createServer((incoming, outgoing) => { void (async () => {
    const init: RequestInit & { duplex?: "half" } = { method: incoming.method, headers: incoming.headers as Record<string, string> };
    if (incoming.method !== "GET" && incoming.method !== "HEAD") { init.body = incoming as unknown as BodyInit; init.duplex = "half"; }
    const request = new Request(`${base}${incoming.url}`, init);
    const response = await routeWebApi(request, () => new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, base)));
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  })().catch(() => { outgoing.statusCode = 500; outgoing.end(); }); });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); await pg?.close(); });
function request(method: string, endpoint: string, body?: unknown, revision?: number, key = randomUUID()) {
  const headers: Record<string, string> = { cookie: `so_session=${owner.token}` };
  if (method !== "GET") Object.assign(headers, { origin: base, "x-csrf-token": owner.csrf, "content-type": "application/json", "idempotency-key": key });
  if (revision !== undefined) headers["x-expected-revision"] = String(revision);
  return fetch(`${base}/v1/suppliers/${endpoint}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function inspect(bytes: Buffer, target = supplier, sheetIndex = "1") {
  const form = new FormData(); form.set("file", new Blob([Uint8Array.from(bytes)]), "합성.xlsx"); form.set("sheetIndex", sheetIndex); form.set("headerRowNumber", "1");
  return fetch(`${base}/v1/suppliers/${target}/template/inspect`, { method: "POST", headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf }, body: form });
}

function streamInspection() {
  const boundary = `inspection-${randomUUID()}`;
  const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.xlsx"\r\n\r\n`);
  const suffix = Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="sheetIndex"\r\n\r\n1\r\n--${boundary}\r\nContent-Disposition: form-data; name="headerRowNumber"\r\n\r\n1\r\n--${boundary}--\r\n`);
  const { promise: receiving, resolve: markReceiving } = Promise.withResolvers<void>();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; }, pull() { markReceiving(); } }, { highWaterMark: 0 });
  const init: RequestInit & { duplex: "half" } = { method: "POST", duplex: "half", body,
    headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf, "content-type": `multipart/form-data; boundary=${boundary}` } };
  const incoming = new Request(`${base}/v1/suppliers/${supplier}/template/inspect`, init);
  return {
    incoming, receiving,
    begin: () => controller.enqueue(prefix),
    send: (chunk: Uint8Array) => controller.enqueue(chunk),
    finish: () => { controller.enqueue(suffix); controller.close(); },
  };
}

async function expectTemplateDeadline(response: Promise<Response>, withinMs: number) {
  const result = await Promise.race([response, delay(withinMs, undefined, { ref: false }).then(() => {
    throw new Error(`${withinMs}ms 안에 양식 요청의 응답이 없습니다.`);
  })]);
  expect(result.status).toBe(503);
  expect(await result.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
}

describe("양식 검사와 미리보기의 조회 시간 한도", () => {
  it("본문이 10초 넘게 정상적으로 도착하는 양식 검사도 성공한다", async () => {
    const bytes = await workbook(), stream = streamInspection();
    const api = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, base));
    const pending = routeWebApi(stream.incoming, () => api);
    await stream.receiving;
    stream.begin();
    stream.send(bytes.subarray(0, 64));
    await delay(5_250);
    stream.send(bytes.subarray(64, 128));
    await delay(5_250);
    stream.send(bytes.subarray(128));
    stream.finish();
    const result = await pending;
    expect(result.status).toBe(200);
    expect((await result.json()).draft.columns).toHaveLength(3);
  }, 20_000);

  it("양식 검사 수신 뒤 연결이 포화되면 수신 전 대기를 뺀 시간에 503을 내고 연결을 반환한다", async () => {
    const bytes = await workbook(), stream = streamInspection();
    const sessions = new OwnerSessions(pg.manifestDigest, base), api = new OwnerApi(pg.db, sessions);
    const authenticate = vi.spyOn(sessions, "authenticate");
    const holdPool = () => Promise.all(Array.from({ length: pg.pool.options.max! }, () => pg.pool.connect()));
    const beforeUpload = await holdPool();
    const pending = routeWebApi(stream.incoming, () => api);
    try { await delay(4_000); }
    finally { for (const client of beforeUpload) client.release(); }
    await stream.receiving;
    const afterUpload = await holdPool();
    try {
      stream.begin();
      stream.send(bytes);
      stream.finish();
      await expectTemplateDeadline(pending, 7_500);
    } finally {
      for (const client of afterUpload) client.release();
      await Promise.allSettled([pending]);
    }
    await expect.poll(() => [pg.pool.waitingCount, pg.pool.idleCount]).toEqual([0, afterUpload.length]);
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect((await inspect(bytes)).status).toBe(200);
  }, 20_000);

  it("풀이 포화되면 양식 미리보기는 503을 반환하고 만료 뒤 인증하지 않는다", async () => {
    const sessions = new OwnerSessions(pg.manifestDigest, base), api = new OwnerApi(pg.db, sessions);
    const authenticate = vi.spyOn(sessions, "authenticate");
    const held = await Promise.all(Array.from({ length: pg.pool.options.max! }, () => pg.pool.connect()));
    const incoming = new Request(`${base}/v1/suppliers/${supplier}/template/preview`, { method: "POST",
      headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf, "content-type": "application/json" }, body: JSON.stringify(definition) });
    const pending = routeWebApi(incoming, () => api);
    try { await expectTemplateDeadline(pending, 11_000); }
    finally {
      for (const client of held) client.release();
      await Promise.allSettled([pending]);
    }
    await expect.poll(() => [pg.pool.waitingCount, pg.pool.idleCount]).toEqual([0, held.length]);
    expect(authenticate).not.toHaveBeenCalled();
    expect((await request("POST", `${supplier}/template/preview`, definition)).status).toBe(200);
  }, 20_000);
});

describe("양식 조회·저장·미리보기 실제 HTTP와 PG17", () => {
  it.each([
    ["libreoffice-7.4-synthetic.xlsx", "1", 3],
  ])("실제 프로그램이 저장한 %s 파일을 HTTP로 검사한다", async (name, sheetIndex, columns) => {
    const bytes = readFileSync(new URL(`./fixtures/real-export/${name}`, import.meta.url));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await inspect(bytes, supplier, sheetIndex); expect(response.status).toBe(200);
      const body = await response.json(); expect(body.draft.columns).toHaveLength(columns);
      expect(JSON.stringify(log.mock.calls)).not.toContain("Synthetic Recipient");
      expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [supplier])).rows[0].n).toBe(0);
    } finally { log.mockRestore(); }
  });
  it("빈 drawing과 글꼴 상속을 가진 합성 양식을 검사한다", async () => {
    const sheet = sampleSheet({ extra: '<drawing r:id="rDraw"/>' }).replace('<worksheet xmlns=', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns=');
    const styleXml = styles.replace('<fonts count="1">', '<fonts count="2">').replace('</fonts>', '<font><name val="Arial"/></font></fonts>').replace('numFmtId="0" fontId="0" fillId="1"', 'numFmtId="0" fontId="1" fillId="1"');
    const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rDraw" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>';
    const bytes = await workbook(sheet, { "xl/styles.xml": styleXml, "xl/worksheets/_rels/sheet1.xml.rels": rels, "xl/drawings/drawing1.xml": '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>' });
    const response = await inspect(bytes); expect(response.status).toBe(200);
    expect((await response.json()).draft.columns[0].style.body.font).toMatchObject({ name: "Arial", sizePt: 11 });
  });
  it("양식 검사 초입에서 인증과 CSRF를 검증한다", async () => {
    const form = new FormData(); form.set("file", new Blob([Uint8Array.from(await workbook())]), "합성.xlsx"); form.set("sheetIndex", "1"); form.set("headerRowNumber", "1");
    const endpoint = `${base}/v1/suppliers/${supplier}/template/inspect`;
    expect((await fetch(endpoint, { method: "POST", body: form })).status).toBe(401);
    expect((await fetch(endpoint, { method: "POST", headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": "invalid" }, body: form })).status).toBe(403);
  });
  it("검사 완료 직전 세션이 회수되면 결과를 반환하지 않는다", async () => {
    const who = await pg.owner("검사 완료 재인가"), target = await seed(who), original = OwnerSessions.prototype.authenticate;
    let calls = 0, mark!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { mark = resolve; }), barrier = new Promise<void>(resolve => { release = resolve; });
    const spy = vi.spyOn(OwnerSessions.prototype, "authenticate").mockImplementation(async function (this: OwnerSessions, tx, credential) {
      if (++calls === 3) { mark(); await barrier; }
      return original.call(this, tx, credential);
    });
    try {
      const form = new FormData(); form.set("file", new Blob([Uint8Array.from(await workbook())]), "합성.xlsx"); form.set("sheetIndex", "1"); form.set("headerRowNumber", "1");
      const pending = fetch(`${base}/v1/suppliers/${target}/template/inspect`, { method: "POST", headers: { cookie: `so_session=${who.token}`, origin: base, "x-csrf-token": who.csrf }, body: form });
      await entered; await pg.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [who.sessionId]); release();
      expect((await pending).status).toBe(401);
      expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(0);
    } finally { release(); spy.mockRestore(); }
  });
  it("머리글과 고정값의 XML 금지 문자는 저장과 미리보기에서 위치별 422다", async () => {
    const target = await seed(owner), current = await (await request("GET", `${target}/template`)).json();
    for (const [field, invalid] of [["header", "합성\u0000"], ["header", "\ud800"], ["constantValue", "고정\u001b"], ["constantValue", "\udc00"]] as const) {
      const draft = structuredClone(definition); draft.columns[0].binding = "constant"; draft.columns[0].constantValue = "합성"; draft.columns[0][field] = invalid;
      const saved = await request("PUT", `${target}/template`, { definition: draft, confirmed: true }, current.supplierRevision);
      const viewed = await request("POST", `${target}/template/preview`, draft);
      expect(saved.status).toBe(422); expect(viewed.status).toBe(422);
      expect((await saved.json()).errors).toEqual(expect.arrayContaining([expect.objectContaining({ path: `/definition/columns/0/${field}` })]));
    }
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(0);
  });
  it("표시 내용 없는 고정값은 미완성으로 검사한다", async () => {
    const target = await seed(owner), current = await (await request("GET", `${target}/template`)).json(), draft = structuredClone(definition);
    draft.columns[0].binding = "constant"; draft.columns[0].constantValue = "\u0085\u200b";
    const saved = await request("PUT", `${target}/template`, { definition: draft, confirmed: true }, current.supplierRevision);
    const viewed = await request("POST", `${target}/template/preview`, draft);
    expect(saved.status).toBe(422); expect(viewed.status).toBe(200);
    expect((await viewed.json()).errors).toEqual(expect.arrayContaining([expect.objectContaining({ path: "/definition/columns/0/constantValue", code: "CONSTANT_VALUE_REQUIRED" })]));
  });
  it("형식상 유효해도 1MiB를 초과한 1000열 JSON은 저장과 미리보기 모두413이다", async () => {
    const target = await seed(owner), initial = await (await request("GET", `${target}/template`)).json();
    const draft = structuredClone(definition), prototype = draft.columns[0];
    draft.columns = Array.from({ length: 1000 }, (_, i) => ({ ...structuredClone(prototype), position: i + 1, header: `합성${i + 1}` }));
    expect(draftSchema.safeParse(draft).success).toBe(true);
    const response = await request("PUT", `${target}/template`, { definition: draft, confirmed: true }, initial.supplierRevision);
    const viewed = await request("POST", `${target}/template/preview`, draft);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(0);
    expect([response.status, viewed.status]).toEqual([413, 413]);
  });
  it("저장과 미리보기 JSON은 정확히 1MiB까지 허용하고 길이 헤더 없는 1바이트 초과는413이다", async () => {
    function sized(kind: "save" | "preview", limit: number) {
      const draft = structuredClone(definition); draft.columns = [draft.columns[0]];
      Object.assign(draft.columns[0], { position: 1, binding: "constant", required: true, constantValue: "x", dateDisplay: null });
      const body = kind === "save" ? { definition: draft, confirmed: true } : draft;
      const baseSize = Buffer.byteLength(JSON.stringify(body)); draft.columns[0].constantValue += "x".repeat(limit - baseSize);
      const text = JSON.stringify(body); expect(Buffer.byteLength(text)).toBe(limit); return text;
    }
    const target = await seed(owner), initial = await (await request("GET", `${target}/template`)).json();
    async function stream(kind: "save" | "preview", size: number, revision: number) {
      const value = Buffer.from(sized(kind, size)), body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(value.subarray(0, 4096)); controller.enqueue(value.subarray(4096)); controller.close(); } });
      const init: RequestInit & { duplex: "half" } = { method: kind === "save" ? "PUT" : "POST", headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf, "content-type": "application/json", "idempotency-key": randomUUID(), "x-expected-revision": String(revision) }, body, duplex: "half" };
      return fetch(`${base}/v1/suppliers/${target}/template${kind === "preview" ? "/preview" : ""}`, init);
    }
    expect((await stream("preview", bodyLimits.maxBytes, initial.supplierRevision)).status).toBe(200);
    expect((await stream("preview", bodyLimits.maxBytes + 1, initial.supplierRevision)).status).toBe(413);
    expect((await stream("save", bodyLimits.maxBytes + 1, initial.supplierRevision)).status).toBe(413);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(0);
    expect((await stream("save", bodyLimits.maxBytes, initial.supplierRevision)).status).toBe(200);
  }, 30000);
  it("초과 JSON은 실제 PG 풀에서 연결을 열기 전에413을 반환한다", async () => {
    const pool = new pgDriver.Pool({ connectionString: pg.appUrl, max: 1 }), db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
    let isolatedBase = "";
    const isolated = createServer((incoming, outgoing) => { void (async () => {
      const init: RequestInit & { duplex?: "half" } = { method: incoming.method, headers: incoming.headers as Record<string, string>, body: incoming as unknown as BodyInit, duplex: "half" };
      const response = await routeWebApi(new Request(`${isolatedBase}${incoming.url}`, init), () => new OwnerApi(db, new OwnerSessions(pg.manifestDigest, isolatedBase)));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
    })(); });
    isolated.listen(0, "127.0.0.1"); await once(isolated, "listening"); isolatedBase = `http://127.0.0.1:${(isolated.address() as AddressInfo).port}`;
    try {
      for (const method of ["PUT", "POST"] as const) {
        const bytes = Buffer.alloc(bodyLimits.maxBytes + 1, 32), body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } });
        const init: RequestInit & { duplex: "half" } = { method, headers: { cookie: `so_session=${owner.token}`, origin: isolatedBase, "x-csrf-token": owner.csrf, "content-type": "application/json", "idempotency-key": randomUUID(), "x-expected-revision": "0" }, body, duplex: "half" };
        expect((await fetch(`${isolatedBase}/v1/suppliers/${supplier}/template${method === "POST" ? "/preview" : ""}`, init)).status).toBe(413);
        expect(pool.totalCount).toBe(0);
      }
    } finally { await new Promise<void>(resolve => isolated.close(() => resolve())); await db.destroy(); }
  });
  it("896KiB 이하의 양식은 저장할 수 있고 1바이트를 넘는 검사 결과는413이다", async () => {
    const target = await seed(owner);
    const one = sampleSheet({ header: '<c r="A1" t="inlineStr"><is><t>H1</t></is></c>', sample: "" });
    const baseline = await inspect(await workbook(one), target); expect(baseline.status).toBe(200); const source = (await baseline.json()).draft as Draft;
    function candidate(count: number): Draft { return { ...source, columns: Array.from({ length: count }, (_, i) => ({ ...structuredClone(source.columns[0]!), position: i + 1, header: `H${i + 1}` })) }; }
    let low = 3, high = 1500;
    while (low + 1 < high) { const mid = Math.floor((low + high) / 2); if (templateDraftJsonBytes(candidate(mid)) <= templateDraftJsonLimit) low = mid; else high = mid; }
    const targetDraft = candidate(low), fill = templateDraftJsonLimit - templateDraftJsonBytes(targetDraft);
    expect(fill).toBeLessThan(32767);
    const labels = targetDraft.columns.map(c => c.header); labels[labels.length - 1] += "X".repeat(fill);
    function col(index: number) { let value = index, text = ""; while (value) { value--; text = String.fromCharCode(65 + value % 26) + text; value = Math.floor(value / 26); } return text; }
    const headers = (extra = "") => labels.map((label, index) => `<c r="${col(index + 1)}1" t="inlineStr"><is><t>${label}${index === labels.length - 1 ? extra : ""}</t></is></c>`).join("");
    const allowed = await inspect(await workbook(sampleSheet({ header: headers(), sample: "" })), target);
    expect(allowed.status).toBe(200); const value = await allowed.json(); expect(templateDraftJsonBytes(value.draft)).toBe(templateDraftJsonLimit);
    expect(templateDraftJsonBytes(value.draft)).toBe(Buffer.byteLength(JSON.stringify({ definition: value.draft, confirmed: true })));
    const current = await (await request("GET", `${target}/template`)).json();
    expect((await request("PUT", `${target}/template`, { definition: value.draft, confirmed: true }, current.supplierRevision)).status).toBe(200);
    const denied = await inspect(await workbook(sampleSheet({ header: headers("X"), sample: "" })), target);
    expect(denied.status).toBe(413); expect(await denied.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE", detail: expect.stringContaining("저장할 수 없는") });
  }, 30000);
  it("시트 전체에 서식만 적용해도 실제 값이 있는 A열만 포함한다", async () => {
    const sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:XFD1048576"/><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="16384" style="1" width="8.43" customWidth="1"/></cols><sheetData><row r="1" s="1" customFormat="1"><c r="A1" t="inlineStr"><is><t>수취인</t></is></c></row></sheetData></worksheet>';
    const response = await inspect(await workbook(sheet)); expect(response.status).toBe(200); expect((await response.json()).draft.columns).toHaveLength(1);
  }, 30000);
  it("가운데 빈 머리글과 숨긴 열은 보존하고 마지막 값 뒤의 서식과 공백은 제외한다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>수취인</t></is></c><c r="C1" t="inlineStr"><is><t>수량</t></is></c><c r="G1" s="1"/><c r="H1" t="inlineStr"><is><t>   </t></is></c>';
    const cols = '<cols><col min="2" max="2" hidden="1"/><col min="7" max="16384" style="1"/></cols>';
    const response = await inspect(await workbook(sampleSheet({ header, cols, sample: "" })));
    expect(response.status).toBe(200); const value = await response.json(); expect(value.draft.columns).toHaveLength(3);
    expect(value.draft.columns[1]).toMatchObject({ position: 2, header: "", hidden: true });
  });
  it("예약 객체 속성과 같은 머리글도 값 없이 미확정 후보로 반환한다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>constructor</t></is></c><c r="B1" t="inlineStr"><is><t>__proto__</t></is></c>';
    const response = await inspect(await workbook(sampleSheet({ header, sample: "" })));
    expect(response.status).toBe(200); const value = await response.json();
    expect(value.candidates).toEqual([expect.objectContaining({ origin: "unresolved", binding: "blank" }), expect.objectContaining({ origin: "unresolved", binding: "blank" })]);
  });
  it("표본의 값과 빈 결과 수식은 오른쪽 열 범위를 늘리되 표본 값은 반환하지 않는다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>수취인</t></is></c><c r="C1" t="inlineStr"><is><t>수량</t></is></c>';
    const sample = '<c r="E2" t="inlineStr"><is><t>표본 비밀</t></is></c><c r="G2"><f>IF(1=1,&quot;&quot;,&quot;x&quot;)</f><v></v></c>';
    const response = await inspect(await workbook(sampleSheet({ header, sample })));
    expect(response.status).toBe(200); const value = await response.json(); expect(value.draft.columns).toHaveLength(7);
    expect(value.draft.columns[4].header).toBe(""); expect(value.draft.columns[6].header).toBe("");
    expect(JSON.stringify(value)).not.toContain("표본 비밀"); expect(JSON.stringify(value)).not.toContain("IF(1=1");
  });
  it("숫자 0과 참거짓은 값이고 공유 문자열의 공백은 값이 아니다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>문자</t></is></c><c r="B1" t="b"><v>0</v></c>';
    const sample = '<c r="C2"><v>0</v></c><c r="D2" t="s"><v>0</v></c>';
    const shared = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>  </t></si></sst>';
    const response = await inspect(await workbook(sampleSheet({ header, sample }), { "xl/sharedStrings.xml": shared }));
    expect(response.status).toBe(200); const value = await response.json(); expect(value.draft.columns).toHaveLength(3);
    expect(value.draft.columns[0].header).toBe("문자"); expect(value.draft.columns[1].header).toBe("FALSE");
  });
  it("머리글 줄에 값이 없으면 표본에 값이 있어도 HEADER_REQUIRED다", async () => {
    const response = await inspect(await workbook(sampleSheet({ header: '<c r="A1" t="inlineStr"><is><t>   </t></is></c>', sample: '<c r="B2" t="inlineStr"><is><t>합성</t></is></c>' })));
    expect(response.status).toBe(422); expect(await response.json()).toMatchObject({ errors: [expect.objectContaining({ code: "HEADER_REQUIRED" })] });
  });
  it("열 범위 밖 병합·조건부 서식·그룹은 허용하고 범위에 닿으면 거절한다", async () => {
    const outside = '<mergeCells count="1"><mergeCell ref="D1:E1"/></mergeCells><conditionalFormatting sqref="D1:XFD2"><cfRule type="expression" priority="1"/></conditionalFormatting>';
    const cols = '<cols><col min="4" max="16384" outlineLevel="1"/></cols>';
    expect((await inspect(await workbook(sampleSheet({ extra: outside, cols })))).status).toBe(200);
    const overlap = '<mergeCells count="1"><mergeCell ref="C1:D1"/></mergeCells>';
    expect((await inspect(await workbook(sampleSheet({ extra: overlap })))).status).toBe(422);
  });
  it.each([100, 101])("오류 %i개에서 저장은 100개 상한을 지키고 미리보기는 전부 표시한다", async count => {
    const target = await seed(owner), initial = await (await request("GET", `${target}/template`)).json();
    const draft = structuredClone(definition), prototype = draft.columns[0];
    draft.columns = Array.from({ length: count + 1 }, (_, i) => ({ ...structuredClone(prototype), position: i + 1, header: i === 0 ? "파일 원문 비밀" : `합성${i + 1}`, binding: i === 0 ? "constant" : "blank", required: true, constantValue: i === 0 ? "고정값 비밀" : null, dateDisplay: null }));
    const response = await request("PUT", `${target}/template`, { definition: draft, confirmed: true }, initial.supplierRevision);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(0);
    expect(response.status).toBe(422); const result = await response.json(); expect(result.errors).toHaveLength(100);
    if (count === 101) expect(result.detail).toContain("101"); else expect(result.detail).toBeUndefined();
    const viewResponse = await request("POST", `${target}/template/preview`, draft); expect(viewResponse.status).toBe(200); const view = await viewResponse.json();
    expect(view.errors).toHaveLength(count); expect(result.errors).toEqual(view.errors.slice(0, 100));
    expect(view.errors.findIndex((error: { path: string }) => error.path.includes("/columns/2/"))).toBeLessThan(view.errors.findIndex((error: { path: string }) => error.path.includes("/columns/10/")));
    const repeated = await request("PUT", `${target}/template`, { definition: draft, confirmed: true }, initial.supplierRevision);
    expect(repeated.status).toBe(422); expect((await repeated.json()).errors).toEqual(result.errors);
    expect(JSON.stringify(result.errors)).not.toContain("파일 원문 비밀"); expect(JSON.stringify(result)).not.toContain("고정값 비밀");
  });
  it("구조 오류가 101개면 저장과 미리보기 모두 앞 100개와 전체 수를 반환한다", async () => {
    const target = await seed(owner), initial = await (await request("GET", `${target}/template`)).json();
    const draft = structuredClone(definition), prototype = draft.columns[0];
    draft.columns = Array.from({ length: 101 }, (_, i) => ({ ...structuredClone(prototype), position: i + 1, header: `합성${i + 1}`, widthChars: -1 }));
    const saved = await request("PUT", `${target}/template`, { definition: draft, confirmed: true }, initial.supplierRevision);
    const viewed = await request("POST", `${target}/template/preview`, draft);
    expect(saved.status).toBe(422); expect(viewed.status).toBe(422);
    const saveError = await saved.json(), viewError = await viewed.json();
    expect(saveError.errors).toHaveLength(100); expect(saveError.detail).toContain("101");
    expect(viewError.errors).toEqual(saveError.errors); expect(viewError.detail).toEqual(saveError.detail);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(0);
  });
  it("R224 첫 자료 줄의 서식을 표본으로 쓰고 아래 합계 병합과 수취인 값을 보존하지 않는다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await inspect(await workbook());
      expect(response.status).toBe(200); const result = await response.json();
      expect(result.draft.columns).toHaveLength(3);
      expect(result.draft.columns[0].style.body.fill.foregroundArgb).toBe("FFFFFF00");
      expect(result.candidates[1]).toMatchObject({ binding: "purchase_order_date", dateDisplay: "yyyy.MM.dd", needsConfirmation: true });
      expect(result.candidates[2]).toMatchObject({ binding: "constant", constantValue: "합성 발신인" });
      expect(JSON.stringify(result)).not.toContain("수취인 비밀");
      expect(JSON.stringify(log.mock.calls)).not.toContain("수취인 비밀");
      expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [supplier])).rows[0].n).toBe(0);
    } finally { log.mockRestore(); }
  });
  it("떨어진 여러 발신인 열의 첫 자료만 확인이 필요한 고정값 후보로 제안한다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>보내는 사람</t></is></c><c r="B1" t="inlineStr"><is><t>수취인</t></is></c><c r="C1" t="inlineStr"><is><t>보내는 사람 전화</t></is></c><c r="D1" t="inlineStr"><is><t>발송인</t></is></c>';
    const sample = '<c r="A2" t="inlineStr"><is><t>합성 발신인</t></is></c><c r="B2" t="inlineStr"><is><t>수취인 비밀</t></is></c><c r="C2" t="s"><v>0</v></c><c r="D2"><f>비공개수식</f><v>비공개캐시</v></c>';
    const shared = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>01012345678</t></si></sst>';
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await inspect(await workbook(sampleSheet({ header, sample }), { "xl/sharedStrings.xml": shared }));
      expect(response.status).toBe(200); const result = await response.json();
      expect(result.candidates[0]).toMatchObject({ binding: "constant", constantValue: "합성 발신인", needsConfirmation: true, origin: "first_data_constant" });
      expect(result.candidates[2]).toMatchObject({ binding: "constant", constantValue: "01012345678", needsConfirmation: true, origin: "first_data_constant" });
      expect(result.candidates[3]).toMatchObject({ binding: "constant", constantValue: null, needsConfirmation: true });
      for (const secret of ["수취인 비밀", "비공개수식", "비공개캐시"]) { expect(JSON.stringify(result)).not.toContain(secret); expect(JSON.stringify(log.mock.calls)).not.toContain(secret); }
      expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [supplier])).rows[0].n).toBe(0);
    } finally { log.mockRestore(); }
  });
  it("발신인 후보 누적 UTF-8 한도를 넘는 값과 오류 셀만 비운다", async () => {
    const columns = ["A", "B", "C", "D", "E", "F"], text = "가".repeat(10000);
    const header = columns.map(column => `<c r="${column}1" t="inlineStr"><is><t>발송인</t></is></c>`).join("");
    const sample = columns.map((column, index) => index === 5 ? `<c r="${column}2" t="e"><v>#N/A</v></c>` : `<c r="${column}2" t="inlineStr"><is><t>${text}</t></is></c>`).join("");
    const response = await inspect(await workbook(sampleSheet({ header, sample })));
    expect(response.status).toBe(200); const result = await response.json();
    for (const candidate of result.candidates.slice(0, 4)) expect(candidate).toMatchObject({ constantValue: text, needsConfirmation: true });
    expect(result.candidates[4]).toMatchObject({ constantValue: null, needsConfirmation: true });
    expect(result.candidates[5]).toMatchObject({ constantValue: null, needsConfirmation: true });
  });
  it("표본 셀이 없으면 행 기본 다음 열 기본 서식을 사용한다", async () => {
    const input = sampleSheet({ sample: '<c r="B2" s="2"/>', cols: '<cols><col min="1" max="1" style="1" width="19" customWidth="1"/></cols>' });
    const response = await inspect(await workbook(input)); expect(response.status).toBe(200);
    const result = await response.json(); expect(result.draft.columns[0]).toMatchObject({ widthChars: 19, style: { body: { fill: { foregroundArgb: "FFFFFF00" } } } });
  });
  it("머리글은 셀 서식이 행 기본보다, 행 기본은 열 기본보다 우선한다", async () => {
    const header = '<c r="A1" s="0" t="inlineStr"><is><t>제목</t></is></c>', sample = '<c r="B2"><v>1</v></c>';
    const cols = '<cols><col min="2" max="2" style="0"/></cols>';
    const sheet = sampleSheet({ header, sample, cols }).replace('<row r="1">', '<row r="1" s="1" customFormat="1">');
    const response = await inspect(await workbook(sheet)); expect(response.status).toBe(200); const body = await response.json();
    expect(body.draft.columns[0].style.header.fill.pattern).toBe("none");
    expect(body.draft.columns[1].style.header.fill.foregroundArgb).toBe("FFFFFF00");
    const columnStyle = sampleSheet({ header, sample, cols: '<cols><col min="2" max="2" style="1"/></cols>' });
    const fallback = await inspect(await workbook(columnStyle)); expect(fallback.status).toBe(200);
    expect((await fallback.json()).draft.columns[1].style.header.fill.foregroundArgb).toBe("FFFFFF00");
  });
  it("표본 행 서식은 열 서식보다 우선하고 빈 셀의 서식도 유지한다", async () => {
    const input = sampleSheet({ sample: '<c r="B2" s="2"/>', rowAttrs: 's="1" customFormat="1" ht="24"', cols: '<cols><col min="1" max="1" style="0"/></cols>' });
    const response = await inspect(await workbook(input)); expect(response.status).toBe(200); const result = await response.json();
    expect(result.draft.layout.bodyHeightPt).toBe(24);
    expect(result.draft.columns[0].style.body.fill.foregroundArgb).toBe("FFFFFF00");
  });
  it("표본의 빈 셀도 명시된 셀 서식을 행 기본보다 우선한다", async () => {
    const input = sampleSheet({ sample: '<c r="A2" s="0"/><c r="B2" s="2"/>', rowAttrs: 's="1" customFormat="1"' });
    const response = await inspect(await workbook(input)); expect(response.status).toBe(200);
    expect((await response.json()).draft.columns[0].style.body.fill.pattern).toBe("none");
  });
  it("표본의 공유 문자열은 서식 검사에만 사용하고 수취인 값을 반환하지 않는다", async () => {
    const input = sampleSheet({ sample: '<c r="A2" t="s"><v>1</v></c><c r="B2" s="2"/>' });
    const shared = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>머리글</t></si><si><t>공유 문자열 수취인 비밀</t></si></sst>';
    const response = await inspect(await workbook(input, { "xl/sharedStrings.xml": shared }));
    expect(response.status).toBe(200); expect(JSON.stringify(await response.json())).not.toContain("공유 문자열 수취인 비밀");
    const rich = shared.replace('<si><t>공유 문자열 수취인 비밀</t></si>', '<si><r><t>합성</t></r></si>');
    expect((await inspect(await workbook(input, { "xl/sharedStrings.xml": rich }))).status).toBe(422);
  });
  it("숨긴 탭은 제외하고 보이는 차트는422로 구분한다", async () => {
    const wb = '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="숨김" sheetId="1" r:id="r0" state="hidden"/><sheet name="보임" sheetId="2" r:id="r1"/><sheet name="차트" sheetId="3" r:id="r2"/></sheets></workbook>';
    const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chartsheet" Target="chartsheets/sheet2.xml"/></Relationships>';
    const bytes = await workbook(sampleSheet(), { "xl/workbook.xml": wb, "xl/_rels/workbook.xml.rels": rels, "xl/chartsheets/sheet2.xml": "<chartsheet/>" });
    expect((await inspect(bytes, supplier, "1")).status).toBe(200);
    const chart = await inspect(bytes, supplier, "2"); expect(chart.status).toBe(422); expect(await chart.json()).toMatchObject({ errors: [expect.objectContaining({ path: "/sheetIndex", code: "SHEET_NOT_WORKSHEET" })] });
    const missing = await inspect(bytes, supplier, "3"); expect(missing.status).toBe(422); expect(await missing.json()).toMatchObject({ errors: [expect.objectContaining({ path: "/sheetIndex", code: "SHEET_NOT_FOUND" })] });
  });
  it.each([[styles.replace('numFmtId="164" fontId="0"', 'numFmtId="14" fontId="0"'), "yyyy-MM-dd"], [styles.replace("yyyy.mm.dd", "yyyy-mm-dd hh:mm"), "yyyy-MM-dd"]])("내장 날짜와 시각 포함 형식은 기본 후보", async (styleXml, expected) => {
    const response = await inspect(await workbook(sampleSheet(), { "xl/styles.xml": styleXml })); expect(response.status).toBe(200);
    expect((await response.json()).candidates[1].dateDisplay).toBe(expected);
  });
  it.each(['<mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells>', '<mergeCells count="1"><mergeCell ref="A2:B2"/></mergeCells>', '<conditionalFormatting sqref="A1:A1048576"><cfRule type="expression" priority="1"/></conditionalFormatting>', '<conditionalFormatting sqref="A2:A2"><cfRule type="expression" priority="1"/></conditionalFormatting>'])("머리글 또는 표본에 닿는 병합·조건부 서식은422", async extra => {
    const response = await inspect(await workbook(sampleSheet({ extra })));
    expect(response.status).toBe(422); expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED", errors: [expect.objectContaining({ code: "TEMPLATE_STYLE_UNSUPPORTED" })] });
  });
  it("인쇄 배치와 드롭다운은 응답에 옮기지 않고 허용한다", async () => {
    const normal = '<pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.5" footer="0.5"/><pageSetup paperSize="9"/><headerFooter/>';
    expect((await inspect(await workbook(sampleSheet({ extra: normal })))).status).toBe(200);
    const breaks = '<rowBreaks count="1" manualBreakCount="1"><brk id="4" man="1"/></rowBreaks>';
    const extra = `${breaks}<headerFooter><oddHeader>비공개 인쇄 제목</oddHeader></headerFooter><dataValidations count="1"><dataValidation sqref="A2"><formula1>'다른 시트'!A1:A2</formula1></dataValidation></dataValidations><tableParts count="0"/>`;
    const response = await inspect(await workbook(sampleSheet({ extra })));
    expect(response.status).toBe(200); const body = JSON.stringify(await response.json());
    expect(body).not.toContain("비공개 인쇄 제목"); expect(body).not.toContain("다른 시트");
  });
  it("빈 drawing은 허용하고 실제 그림은 거절한다", async () => {
    const sheet = sampleSheet({ extra: '<drawing r:id="rDraw"/>' }).replace('<worksheet xmlns=', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns=');
    const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rDraw" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>';
    const extras = { "xl/worksheets/_rels/sheet1.xml.rels": rels, "xl/drawings/drawing1.xml": '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>' };
    expect((await inspect(await workbook(sheet, extras))).status).toBe(200);
    expect((await inspect(await workbook(sheet, { ...extras, "xl/drawings/drawing1.xml": '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:twoCellAnchor><xdr:pic/></xdr:twoCellAnchor></xdr:wsDr>' }))).status).toBe(422);
  });
  it("VML 메모를 허용하되 일반 VML 도형은 거절한다", async () => {
    const sheet = sampleSheet({ extra: '<legacyDrawing r:id="rNote"/>' }).replace('<worksheet xmlns=', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns=');
    const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rNote" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/comments.vml"/></Relationships>';
    const note = '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shape><x:ClientData ObjectType="Note"/></v:shape></xml>';
    const extras = { "xl/worksheets/_rels/sheet1.xml.rels": rels, "xl/drawings/comments.vml": note };
    expect((await inspect(await workbook(sheet, extras))).status).toBe(200);
    expect((await inspect(await workbook(sheet, { ...extras, "xl/drawings/comments.vml": note.replace('ObjectType="Note"', 'ObjectType="Button"') }))).status).toBe(422);
  });
  it("이름과 크기가 없는 기본 글꼴과 비활성 효과를 허용한다", async () => {
    const reduced = styles.replace('<name val="Calibri"/><sz val="11"/>', '<vertAlign val="baseline"/><outline val="0"/><shadow val="false"/>');
    const response = await inspect(await workbook(sampleSheet(), { "xl/styles.xml": reduced }));
    expect(response.status).toBe(200); const body = await response.json();
    expect(body.draft.columns[0].style.header.font).toMatchObject({ name: "Calibri", sizePt: 11 });
  });
  it("표본 아래 조건부 서식은 허용하고 표본 아래의 XML 손상은 거절한다", async () => {
    const extra = '<conditionalFormatting sqref="A3:A5"><cfRule type="expression" priority="1"/></conditionalFormatting>';
    expect((await inspect(await workbook(sampleSheet({ extra })))).status).toBe(200);
    const malformed = sampleSheet().replace('</sheetData>', '</notSheetData>');
    expect((await inspect(await workbook(malformed))).status).toBe(422);
  });
  it("확장 조건부 서식과 스파크라인은 머리글·표본에 닿을 때 거절한다", async () => {
    const make = (range: string) => sampleSheet({ extra: `<extLst><ext><x14:conditionalFormatting><x14:cfRule type="expression"/><xm:sqref>${range}</xm:sqref></x14:conditionalFormatting></ext></extLst>` }).replace('<worksheet xmlns=', '<worksheet xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" xmlns=');
    expect((await inspect(await workbook(make("A3:A5")))).status).toBe(200);
    for (const range of ["A1:A1", "A2:A2"]) expect((await inspect(await workbook(make(range)))).status).toBe(422);
    const spark = (cell: string) => sampleSheet({ extra: `<extLst><ext><x14:sparklineGroups><x14:sparklineGroup><x14:sparklines><x14:sparkline><xm:f>Sheet1!A3:A4</xm:f><xm:sqref>${cell}</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>` }).replace('<worksheet xmlns=', '<worksheet xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" xmlns=');
    expect((await inspect(await workbook(spark("A3")))).status).toBe(200);
    for (const cell of ["A1", "A2"]) expect((await inspect(await workbook(spark(cell)))).status).toBe(422);
  });
  it("표본 아래 행 그룹은 허용하고 사용하는 열 그룹과 그림은 거절한다", async () => {
    const below = sampleSheet().replace('<row r="3">', '<row r="3" outlineLevel="1">');
    expect((await inspect(await workbook(below))).status).toBe(200);
    for (const row of [1, 2]) {
      const groupedRow = sampleSheet().replace(`<row r="${row}"`, `<row r="${row}" outlineLevel="1"`);
      expect((await inspect(await workbook(groupedRow))).status).toBe(422);
    }
    const grouped = sampleSheet({ cols: '<cols><col min="1" max="1" outlineLevel="1"/></cols>' });
    expect((await inspect(await workbook(grouped))).status).toBe(422);
    expect((await inspect(await workbook(sampleSheet({ extra: '<drawing/>' })))).status).toBe(422);
  });
  it("표본의 gradient·대각선·rich text·위아래첨자를 거절한다", async () => {
    const gradient = styles.replace('<patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill>', '<gradientFill><stop position="0"><color rgb="FFFFFF00"/></stop></gradientFill>');
    const diagonal = styles.replace('<diagonal/>', '<diagonal style="thin"><color rgb="FF000000"/></diagonal>');
    const superscript = styles.replace('<sz val="11"/>', '<sz val="11"/><vertAlign val="superscript"/>');
    const rich = sampleSheet({ header: '<c r="A1" t="inlineStr"><is><r><t>수취인</t></r></is></c>' });
    for (const bytes of [await workbook(sampleSheet(), { "xl/styles.xml": gradient }), await workbook(sampleSheet(), { "xl/styles.xml": diagonal }), await workbook(sampleSheet(), { "xl/styles.xml": superscript }), await workbook(rich)]) {
      const response = await inspect(bytes); expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ errors: [expect.objectContaining({ code: "TEMPLATE_STYLE_UNSUPPORTED" })] });
    }
  });
  it("머리글 수식과 오류값은 위치를 반환하고 원문과 캐시를 응답·로그에 넣지 않는다", async () => {
    const input = sampleSheet({ sample: '<c r="A2"/><c r="B2" s="2"/><c r="C2"><f>CONCAT(1,2)</f><v>비공개 수식 캐시</v></c>' });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await inspect(await workbook(input)); expect(response.status).toBe(200); const result = await response.json();
      expect(result.candidates[2].constantValue).toBeNull(); expect(JSON.stringify(result)).not.toContain("비공개 수식 캐시"); expect(JSON.stringify(log.mock.calls)).not.toContain("비공개 수식 캐시");
      const cases = [
        ['<c r="A1"><f>비공개수식</f><v></v></c>', 0, "머리글이 수식이에요. 엑셀에서 값으로 바꿔 다시 올려 주세요"],
        ['<c r="A1" t="inlineStr"><is><t>정상</t></is></c><c r="B1"><f>비공개수식</f><v>비공개캐시</v></c>', 1, "머리글이 수식이에요. 엑셀에서 값으로 바꿔 다시 올려 주세요"],
        ['<c r="A1" t="e"><v>#DIV/0!</v></c>', 0, "머리글이 오류값이에요. 글자로 바꿔 다시 올려 주세요"],
        ['<c r="A1" s="2"><v>45123</v></c>', 0, "머리글의 표시 형식을 확인할 수 없어요. 글자로 바꿔 다시 올려 주세요"],
      ] as const;
      for (const [header, index, message] of cases) {
        const rejected = await inspect(await workbook(sampleSheet({ header, sample: "" })));
        expect(rejected.status).toBe(422); const body = await rejected.json();
        expect(body).toMatchObject({ code: "VALIDATION_FAILED", errors: [{ path: `/definition/columns/${index}/header`, code: "HEADER_REQUIRED", message }] });
        expect(JSON.stringify(body)).not.toContain("비공개수식"); expect(JSON.stringify(body)).not.toContain("비공개캐시"); expect(JSON.stringify(body)).not.toContain("#DIV/0!");
      }
      expect(JSON.stringify(log.mock.calls)).not.toContain("비공개수식"); expect(JSON.stringify(log.mock.calls)).not.toContain("비공개캐시");
    } finally { log.mockRestore(); }
  });
  it("다른 판매자의 양식 검사 요청을404로 거절한다", async () => { expect((await inspect(await workbook(), foreign)).status).toBe(404); });
  it("머리글 수식 오류 101건은 위치순 100건과 전체 건수를 표시한다", async () => {
    const col = (value: number) => { let name = ""; while (value) { value--; name = String.fromCharCode(65 + value % 26) + name; value = Math.floor(value / 26); } return name; };
    const header = Array.from({ length: 101 }, (_, index) => `<c r="${col(index + 1)}1"><f>1+1</f><v>2</v></c>`).join("");
    const response = await inspect(await workbook(sampleSheet({ header, sample: "" })));
    expect(response.status).toBe(422); const body = await response.json(); expect(body.errors).toHaveLength(100);
    expect(body.detail).toContain("101"); expect(body.errors[2].path).toBe("/definition/columns/2/header"); expect(body.errors[10].path).toBe("/definition/columns/10/header");
  });
  it("표본의 보내는 사람 수식은 열 범위에 세되 고정값 후보로 만들지 않는다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>보내는 사람</t></is></c>';
    const sample = '<c r="A2"><f>비공개수식</f><v>비공개캐시</v></c>';
    const response = await inspect(await workbook(sampleSheet({ header, sample })));
    expect(response.status).toBe(200); const body = await response.json();
    expect(body.candidates[0]).toMatchObject({ binding: "constant", constantValue: null });
    expect(JSON.stringify(body)).not.toContain("비공개수식"); expect(JSON.stringify(body)).not.toContain("비공개캐시");
  });
  it("지원하지 않는 형식과 손상된 파일은 영속 효과 없이 거절한다", async () => {
    expect((await inspect(Buffer.from("합성 CSV 파일"))).status).toBe(415);
    const broken = await workbook(); broken[broken.length - 8] = broken[broken.length - 8]! ^ 0xff;
    expect((await inspect(broken)).status).toBe(422);
    const macro = await workbook(sampleSheet(), { "xl/vbaProject.bin": "합성 매크로" });
    expect((await inspect(macro)).status).toBe(415);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [supplier])).rows[0].n).toBe(0);
  });
  it("실제 HTTP 업로드에서 10MiB 이하는 검사하고 1바이트 초과는413이다", async () => {
    const baseZip = await workbook(sampleSheet(), { "docProps/synthetic.xml": Buffer.alloc(0) });
    for (const size of [templateUploadLimits.fileBytes - 1, templateUploadLimits.fileBytes, templateUploadLimits.fileBytes + 1]) {
      const padding = Buffer.alloc(size - baseZip.length, 32); padding.write("<p>"); padding.write("</p>", padding.length - 4);
      const bytes = await workbook(sampleSheet(), { "docProps/synthetic.xml": padding }); expect(bytes.length).toBe(size);
      expect((await inspect(bytes)).status).toBe(size <= templateUploadLimits.fileBytes ? 200 : 413);
    }
  }, 30000);
  it("실제 HTTP에서 실제 압축 해제량 100MiB까지 허용하고 1바이트 초과는413이다", async () => {
    const accepted = await workbookWithInflatedBytes(templateUploadLimits.uncompressedBytes);
    const excessive = await workbookWithInflatedBytes(templateUploadLimits.uncompressedBytes + 1);
    expect((await inspect(accepted)).status).toBe(200); expect((await inspect(excessive)).status).toBe(413);
  }, 30000);
  it("실제 HTTP에서 검사 중인 업로드가 있으면 다른 검사는 대기 없이503이다", async () => {
    const bytes = await workbook(), boundary = `r217-${randomUUID()}`;
    const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`);
    const suffix = Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="sheetIndex"\r\n\r\n1\r\n--${boundary}\r\nContent-Disposition: form-data; name="headerRowNumber"\r\n\r\n1\r\n--${boundary}--\r\n`);
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; c.enqueue(prefix); c.enqueue(bytes.subarray(0, 64)); } });
    const init: RequestInit & { duplex: "half" } = { method: "POST", headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf, "content-type": `multipart/form-data; boundary=${boundary}` }, body: stream, duplex: "half" };
    const first = fetch(`${base}/v1/suppliers/${supplier}/template/inspect`, init);
    try {
      await new Promise(resolve => setTimeout(resolve, 150));
      expect((await inspect(await workbook())).status).toBe(503);
    } finally { controller.enqueue(bytes.subarray(64)); controller.enqueue(suffix); controller.close(); }
    expect((await first).status).toBe(200);
  });
  it("같은 머리글만 이전 연결을 이어받고 중복된 머리글은 확인이 필요하다", async () => {
    const target = await seed(owner), firstInspect = await inspect(await workbook(), target);
    expect(firstInspect.status).toBe(200); const initial = await firstInspect.json();
    initial.draft.columns[0].binding = "recipient_name"; initial.draft.columns[0].required = true;
    const saved = await request("PUT", `${target}/template`, { definition: initial.draft, confirmed: true }, initial.supplierRevision);
    expect(saved.status).toBe(200);
    const changedHeader = '<c r="A1" t="inlineStr"><is><t>발주일자</t></is></c><c r="B1" t="inlineStr"><is><t>수취인</t></is></c><c r="C1" t="inlineStr"><is><t>새 머리글</t></is></c>';
    const inspected = await inspect(await workbook(sampleSheet({ header: changedHeader })), target);
    expect(inspected.status).toBe(200); const next = await inspected.json();
    expect(next.candidates[1]).toMatchObject({ origin: "same_header", binding: "recipient_name", needsConfirmation: true });
    expect(next.draft.columns[1]).toMatchObject({ binding: "recipient_name", required: true });
    expect(next.candidates[2].origin).toBe("unresolved");
    const duplicate = '<c r="A1" t="inlineStr"><is><t>수취인</t></is></c><c r="B1" t="inlineStr"><is><t>수취인</t></is></c>';
    const repeated = await (await inspect(await workbook(sampleSheet({ header: duplicate })), target)).json();
    expect(repeated.candidates[0].origin).not.toBe("same_header"); expect(repeated.candidates[1].origin).not.toBe("same_header");
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(1);
  });
  it("같은 공급처 판으로 동시에 저장하면 한 건만 성공하고 나머지는 판 충돌이다", async () => {
    const target = await seed(owner), before = await (await request("GET", `${target}/template`)).json();
    const results = await Promise.all([request("PUT", `${target}/template`, { definition, confirmed: true }, before.supplierRevision), request("PUT", `${target}/template`, { definition, confirmed: true }, before.supplierRevision)]);
    expect(results.map(response => response.status).sort()).toEqual([200, 412]);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [target])).rows[0].n).toBe(1);
  });
  it("명시 저장, 결함 거절, 판 변경 후 최초 결과 재생과 다른 판매자 차단", async () => {
    const empty = await (await request("GET", `${supplier}/template`)).json();
    expect(empty.currentVersion).toBeNull();
    const draft = structuredClone(definition); draft.columns[0].binding = "blank"; draft.columns[0].required = true; draft.columns[0].constantValue = null; draft.columns[0].dateDisplay = null;
    const before = await (await request("POST", `${supplier}/template/preview`, draft)).json();
    expect(before.errors).toEqual(expect.arrayContaining([expect.objectContaining({ code: "REQUIRED_BINDING_MISSING" })]));
    const rejected = await request("PUT", `${supplier}/template`, { definition: draft, confirmed: true }, empty.supplierRevision);
    expect(rejected.status).toBe(422);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [supplier])).rows[0].n).toBe(0);
    const key = randomUUID(), first = await request("PUT", `${supplier}/template`, { definition, confirmed: true }, empty.supplierRevision, key);
    expect(first.status).toBe(200); const saved = await first.json();
    expect(saved.version.definition).toEqual(definition);
    expect(saved.preview.synthetic).toBe(true);
    const next = await request("PUT", `${supplier}/template`, { definition, confirmed: true }, saved.supplierRevision);
    expect(next.status).toBe(200); const newer = await next.json();
    expect(newer.version.id).not.toBe(saved.version.id);
    const replay = await request("PUT", `${supplier}/template`, { definition, confirmed: true }, empty.supplierRevision, key);
    expect(replay.status).toBe(200); expect(replay.headers.get("idempotency-replayed")).toBe("true"); expect(await replay.json()).toEqual(saved);
    expect((await request("GET", `${supplier}/template`)).status).toBe(200);
    expect((await request("GET", `${foreign}/template`)).status).toBe(404);
    expect((await request("POST", `${foreign}/template/preview`, definition)).status).toBe(404);
    expect((await request("PUT", `${foreign}/template`, { definition, confirmed: true }, 0)).status).toBe(404);
    expect((await pg.setup.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [supplier])).rows[0].n).toBe(2);
  });
});
