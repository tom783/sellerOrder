// R221: local-only end-to-end measurement; not part of any CI test configuration.
import { randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { cpus, platform, release, arch } from "node:os";
import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import { fixture } from "./pg-fixture.ts";
import { styles } from "./fixtures/template-workbook.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";
import { templateUploadLimits } from "../src/supplier-template-upload.ts";
import { templateDraftJsonBytes, type Draft } from "../src/supplier-template.ts";

type Mode = "sheet" | "shared" | "boundary";
const mode = process.argv[2];
const targetBytes = process.argv.includes("--smoke") ? 1_000_000 : templateUploadLimits.uncompressedBytes - 16_384;
const common = {
  "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
  "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  "xl/workbook.xml": '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="합성" sheetId="1" r:id="r1"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  "xl/styles.xml": styles,
};
const sheetStart = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:A7000"/><sheetFormatPr defaultRowHeight="15"/><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row>';
const sheetEnd = '</sheetData></worksheet>';
const stringsStart = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>수취인</t></si><si><t>합성 표본</t></si>';
const stringsEnd = '</sst>';
async function makeWorkbook(kind: Mode) {
  const archive = new ZipFile(), chunks: Buffer[] = [];
  archive.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const output = new Promise<Buffer>((resolve, reject) => { archive.outputStream.on("end", () => resolve(Buffer.concat(chunks))); archive.outputStream.on("error", reject); });
  for (const [name, value] of Object.entries(common)) archive.addBuffer(Buffer.from(value), name);
  if (kind === "boundary") {
    function col(index: number) { let result = ""; while (index) { index--; result = String.fromCharCode(65 + index % 26) + result; index = Math.floor(index / 26); } return result; }
    const header = Array.from({ length: 700 }, (_, i) => `<c r="${col(i + 1)}1" t="inlineStr"><is><t>H${i + 1}${i < 2 ? "X".repeat(20000) : ""}</t></is></c>`).join("");
    archive.addBuffer(Buffer.from(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetFormatPr defaultRowHeight="15"/><sheetData><row r="1">${header}</row></sheetData></worksheet>`), "xl/worksheets/sheet1.xml");
    archive.end(); return output;
  }
  const other = kind === "sheet" ? stringsStart + stringsEnd : sheetStart + sheetEnd;
  archive.addBuffer(Buffer.from(other), kind === "sheet" ? "xl/sharedStrings.xml" : "xl/worksheets/sheet1.xml");
  const start = kind === "sheet" ? sheetStart : stringsStart, end = kind === "sheet" ? sheetEnd : stringsEnd;
  const fixed = Object.values(common).reduce((sum, text) => sum + Buffer.byteLength(text), 0) + Buffer.byteLength(other) + Buffer.byteLength(start) + Buffer.byteLength(end);
  async function* large() {
    yield Buffer.from(start); let remaining = targetBytes - fixed, row = 3;
    while (remaining > 256) {
      const prefix = kind === "sheet" ? `<row r="${row}"><c r="A${row}" t="inlineStr"><is><t>` : '<si><t>';
      const suffix = kind === "sheet" ? '</t></is></c></row>' : '</t></si>';
      const amount = Math.min(16000, remaining - Buffer.byteLength(prefix) - Buffer.byteLength(suffix));
      if (amount < 1) break;
      const text = prefix + "A".repeat(amount) + suffix; yield Buffer.from(text); remaining -= Buffer.byteLength(text); row++;
    }
    if (remaining > 0) yield Buffer.alloc(remaining, 32);
    yield Buffer.from(end);
  }
  archive.addReadStream(Readable.from(large()), kind === "sheet" ? "xl/worksheets/sheet1.xml" : "xl/sharedStrings.xml");
  archive.end(); return output;
}
async function worker(kind: Mode) {
  const pg = await fixture(), owner = await pg.owner(`R221 ${kind}`), supplier = randomUUID();
  await pg.setup.query("BEGIN"); await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
  await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
  await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'R221 합성','supplier','합성','manual','manual','합성')", [supplier, owner.sellerId]); await pg.setup.query("COMMIT");
  const data = await makeWorkbook(kind); if (data.length > templateUploadLimits.fileBytes) throw new Error("합성 파일 압축 크기 초과");
  let base = "";
  const server = createServer((incoming, outgoing) => { void (async () => {
    const init: RequestInit & { duplex?: "half" } = { method: incoming.method, headers: incoming.headers as Record<string, string> };
    if (incoming.method !== "GET") { init.body = Readable.toWeb(incoming) as ReadableStream; init.duplex = "half"; }
    const response = await routeWebApi(new Request(`${base}${incoming.url}`, init), () => new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, base)));
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  })().catch(() => { outgoing.statusCode = 500; outgoing.end(); }); });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.send?.({ kind: "ready", base, supplier, token: owner.token });
  await once(process, "message");
  global.gc?.(); const baseline = process.memoryUsage().rss, cpuStart = process.cpuUsage(); let peak = baseline;
  const sample = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 2);
  const form = new FormData(); form.set("file", new Blob([Uint8Array.from(data)]), "합성.xlsx"); form.set("sheetIndex", "1"); form.set("headerRowNumber", "1");
  const started = performance.now(), response = await fetch(`${base}/v1/suppliers/${supplier}/template/inspect`, { method: "POST", headers: { cookie: `so_session=${owner.token}`, origin: base, "x-csrf-token": owner.csrf }, body: form });
  const body = await response.text(), elapsedMs = Math.round(performance.now() - started); clearInterval(sample);
  peak = Math.max(peak, process.memoryUsage().rss, process.resourceUsage().maxRSS * 1024);
  const cpu = process.cpuUsage(cpuStart);
  const draftBytes = response.status === 200 ? templateDraftJsonBytes((JSON.parse(body) as { draft: Draft }).draft) : null;
  process.send?.({ kind: "result", mode: kind, status: response.status, body: response.status === 200 ? "ok" : body, compressedBytes: data.length, uncompressedBytes: kind === "boundary" ? null : targetBytes, draftBytes, baselineRss: baseline, peakRss: peak, extraRss: peak - baseline, elapsedMs, cpuUserMs: cpu.user / 1000, cpuSystemMs: cpu.system / 1000 });
  await once(process, "message");
  await new Promise<void>(resolve => server.close(() => resolve())); await pg.close();
}
interface Ready { kind: "ready"; base: string; supplier: string; token: string }
interface Result { kind: "result"; mode: Mode; status: number; baselineRss: number; peakRss: number; extraRss: number; elapsedMs: number }
async function measure(kind: Mode) {
  const child = fork(import.meta.filename, [kind, ...(process.argv.includes("--smoke") ? ["--smoke"] : [])], { execArgv: ["--expose-gc"], stdio: ["ignore", "inherit", "inherit", "ipc"], env: process.env });
  const ready = await new Promise<Ready>((resolve, reject) => { child.on("message", message => { if ((message as Ready).kind === "ready") resolve(message as Ready); }); child.once("exit", code => reject(new Error(`worker 종료 ${code}`))); });
  const address = `${ready.base}/v1/suppliers/${ready.supplier}/template`, headers = { cookie: `so_session=${ready.token}` };
  const baselineStart = performance.now(); if ((await fetch(address, { headers })).status !== 200) throw new Error("기준 조회 실패");
  const baselineLatencyMs = performance.now() - baselineStart;
  let result: Result | undefined;
  child.on("message", message => { if ((message as Result).kind === "result") result = message as Result; }); child.send("start");
  const latency: number[] = [];
  while (!result) {
    await new Promise(resolve => setTimeout(resolve, 10)); const start = performance.now();
    const response = await fetch(address, { headers }); await response.arrayBuffer();
    if (response.status !== 200) throw new Error(`동시 조회 실패 ${response.status}`);
    latency.push(performance.now() - start);
  }
  if (result.status !== 200) throw new Error(JSON.stringify(result));
  console.log(JSON.stringify({ ...result, baselineLatencyMs: +baselineLatencyMs.toFixed(2), otherRequests: latency.length, otherRequestMaxMs: +Math.max(...latency).toFixed(2), os: `${platform()} ${release()} ${arch()}`, cpu: cpus()[0]?.model }));
  child.send("stop");
  await once(child, "exit");
  if (result.extraRss > 512 * 1024 * 1024) throw new Error("R217 추가 RSS 상한 초과");
}
if (mode === "sheet" || mode === "shared" || mode === "boundary") await worker(mode);
else { await measure("sheet"); await measure("shared"); await measure("boundary"); }
