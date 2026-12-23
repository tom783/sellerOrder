import { posix } from "node:path";
import { SaxesParser, type SaxesTagNS, type SaxesTagPlain } from "saxes";
import { ApiError } from "./problem.ts";
import { invalidWorkbook, partStream, type WorkbookZip } from "./supplier-template-zip.ts";
import { checkInspectionDeadline, inspectionLimits, RecordBudget } from "./supplier-template-budget.ts";

function field(path: string, code: string) { return new ApiError("VALIDATION_FAILED", { errors: [{ path, code, message: "양식 파일을 확인해 주세요." }] }); }
/** Saxes 6 accumulates these strings across writes; reject before retaining a new value. */
export function guardXmlBuffers(target: object, limits: { xmlTagChars: number; xmlTextChars: number }, insideTag: () => boolean): void {
  const fields = target as Record<string, unknown>;
  for (const key of ["name", "text", "entity", "piTarget", "openWakaBang"]) {
    let value = fields[key];
    if (typeof value !== "string") throw invalidWorkbook();
    Object.defineProperty(target, key, { configurable: true, enumerable: true, get: () => value, set: (next: unknown) => {
      const limit = key === "text" && !insideTag() ? limits.xmlTextChars : limits.xmlTagChars;
      if (typeof next !== "string" || next.length > limit) throw invalidWorkbook();
      value = next;
    } });
  }
}
export function dateCandidate(formatCode: string | undefined): "yyyy-MM-dd" | "yyyy.MM.dd" | "yyyyMMdd" | "yyyy/MM/dd" {
  if (formatCode === undefined) return "yyyy-MM-dd";
  const normalized = formatCode.replace(/^\[\$-(?:412|409|ko-KR|en-US)\]/i, "").replace(/;@$/i, "").replace(/\\(.)/gs, "$1").replace(/"([^"]*)"/g, "$1").toLowerCase();
  return ({ "yyyy-mm-dd": "yyyy-MM-dd", "yyyy.mm.dd": "yyyy.MM.dd", "yyyymmdd": "yyyyMMdd", "yyyy/mm/dd": "yyyy/MM/dd" } as const)[normalized as "yyyy-mm-dd"] ?? "yyyy-MM-dd";
}
export async function parseXml(workbook: WorkbookZip, part: string, open: (tag: SaxesTagPlain, path: string[]) => void, text?: (value: string, path: string[]) => void, close?: (tag: SaxesTagPlain, path: string[]) => void, limits: { xmlDepth: number; xmlTagChars: number; xmlAttributes: number; xmlTextChars?: number; chunkBytes?: number } = inspectionLimits): Promise<void> {
  const input = await partStream(workbook, part), parser = new SaxesParser({ xmlns: true }), path: string[] = [];
  let tagStart: number | undefined, attributes = 0;
  guardXmlBuffers(parser, { xmlTagChars: limits.xmlTagChars, xmlTextChars: limits.xmlTextChars ?? inspectionLimits.xmlTextChars }, () => tagStart !== undefined);
  parser.on("opentagstart", tag => {
    if (path.length >= limits.xmlDepth || tag.name.length > limits.xmlTagChars) throw invalidWorkbook();
    tagStart = parser.position - tag.name.length; attributes = 0;
  });
  parser.on("attribute", () => { if (++attributes > limits.xmlAttributes) throw invalidWorkbook(); });
  const plain = (tag: SaxesTagNS): SaxesTagPlain => {
    const attributes: Record<string, string> = {};
    for (const attribute of Object.values(tag.attributes)) {
      if (attribute.prefix === "xmlns" || attribute.name === "xmlns") continue;
      const key = attribute.uri.endsWith("/relationships") && attribute.local === "id" ? "r:id" : attribute.prefix ? attribute.name : attribute.local;
      attributes[key] = attribute.value;
    }
    return { name: tag.local, attributes, isSelfClosing: tag.isSelfClosing };
  };
  parser.on("doctype", () => { throw invalidWorkbook(); });
  parser.on("opentag", tag => { if (tagStart !== undefined && parser.position - tagStart > limits.xmlTagChars) throw invalidWorkbook(); tagStart = undefined; const node = plain(tag); path.push(node.name); open(node, path); });
  parser.on("text", value => text?.(value, path));
  parser.on("cdata", value => text?.(value, path));
  parser.on("closetag", tag => { close?.(plain(tag), path); path.pop(); });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const chunk of input as AsyncIterable<Buffer>) {
      const chunkBytes = limits.chunkBytes ?? 4096;
      if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1 || chunkBytes > 4096) throw invalidWorkbook();
      for (let offset = 0; offset < chunk.length; offset += chunkBytes) {
        checkInspectionDeadline(workbook.deadline);
        parser.write(decoder.decode(chunk.subarray(offset, offset + chunkBytes), { stream: true }));
        if (tagStart !== undefined && parser.position - tagStart > limits.xmlTagChars) throw invalidWorkbook();
        // Saxes 6 buffers a name until its delimiter, before it can emit opentagstart.
        const pending = parser as unknown as { name: string; text: string };
        if (pending.name.length > limits.xmlTagChars || pending.text.length > (limits.xmlTextChars ?? inspectionLimits.xmlTextChars)) throw invalidWorkbook();
        // Stored ZIP entries can arrive as a large single chunk; yield even within it.
        if ((offset + chunkBytes) % 65_536 === 0) await new Promise<void>(resolve => setImmediate(resolve));
      }
      await new Promise<void>(resolve => setImmediate(resolve));
      checkInspectionDeadline(workbook.deadline);
    }
    parser.write(decoder.decode()).close();
  }
  catch (error) { if (error instanceof ApiError) throw error; throw invalidWorkbook(); }
}
export async function selectedWorksheet(workbook: WorkbookZip, index: number): Promise<string> {
  const tabs: { id: string; hidden: boolean }[] = [];
  const sheetBudget = new RecordBudget(inspectionLimits.sheetRecords);
  await parseXml(workbook, "xl/workbook.xml", tag => {
    if (tag.name === "sheet") {
      sheetBudget.take();
      const id = tag.attributes["r:id"];
      if (typeof id !== "string") throw invalidWorkbook();
      tabs.push({ id, hidden: tag.attributes.state === "hidden" || tag.attributes.state === "veryHidden" });
    }
  });
  const selected = tabs.filter(tab => !tab.hidden)[index - 1];
  if (!selected) throw field("/sheetIndex", "SHEET_NOT_FOUND");
  let target: string | undefined, type: string | undefined;
  await parseXml(workbook, "xl/_rels/workbook.xml.rels", tag => {
    if (tag.name !== "Relationship" || tag.attributes.Id !== selected.id) return;
    if (target !== undefined || tag.attributes.TargetMode === "External" || typeof tag.attributes.Target !== "string" || typeof tag.attributes.Type !== "string") throw invalidWorkbook();
    target = tag.attributes.Target; type = tag.attributes.Type;
  });
  if (!target || !type) throw invalidWorkbook();
  if (!type.endsWith("/worksheet")) throw field("/sheetIndex", "SHEET_NOT_WORKSHEET");
  const normalized = posix.normalize(target.startsWith("/") ? target.slice(1) : posix.join("xl", target));
  if (!normalized.startsWith("xl/") || !workbook.entries.has(normalized)) throw invalidWorkbook();
  return normalized;
}
export async function validateDrawings(workbook: WorkbookZip, sheetPart: string, drawingIds: string[], legacyIds: string[]): Promise<void> {
  drawingIds = [...drawingIds, ...legacyIds];
  if (!drawingIds.length) return;
  const rels = posix.join(posix.dirname(sheetPart), "_rels", `${posix.basename(sheetPart)}.rels`);
  if (!workbook.entries.has(rels)) throw invalidWorkbook();
  const pending = new Set(drawingIds), legacySet = new Set(legacyIds), targets: { target: string; legacy: boolean }[] = [];
  await parseXml(workbook, rels, tag => {
    if (tag.name !== "Relationship" || !pending.has(tag.attributes.Id ?? "")) return;
    const legacy = legacySet.has(tag.attributes.Id!);
    if (tag.attributes.TargetMode === "External" || !tag.attributes.Type?.endsWith(legacy ? "/vmlDrawing" : "/drawing") || !tag.attributes.Target) throw invalidWorkbook();
    const target = posix.normalize(tag.attributes.Target.startsWith("/") ? tag.attributes.Target.slice(1) : posix.join(posix.dirname(sheetPart), tag.attributes.Target));
    if (!target.startsWith("xl/") || !workbook.entries.has(target)) throw invalidWorkbook();
    pending.delete(tag.attributes.Id!); targets.push({ target, legacy });
  });
  if (pending.size) throw invalidWorkbook();
  for (const { target, legacy } of targets) {
    let shape = false, note = false;
    await parseXml(workbook, target, tag => {
      if (!legacy && ["sp", "pic", "graphicFrame", "cxnSp", "contentPart"].includes(tag.name)) throw invalidWorkbook("TEMPLATE_STYLE_UNSUPPORTED");
      if (legacy && tag.name === "shape") { if (shape) throw invalidWorkbook(); shape = true; note = false; }
      if (legacy && shape && tag.name === "ClientData" && tag.attributes.ObjectType === "Note") note = true;
      if (legacy && shape && tag.name === "imagedata") throw invalidWorkbook("TEMPLATE_STYLE_UNSUPPORTED");
    }, undefined, tag => {
      if (legacy && tag.name === "shape") { if (!note) throw invalidWorkbook("TEMPLATE_STYLE_UNSUPPORTED"); shape = false; }
    });
  }
}
