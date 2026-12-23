import { crc32 } from "node:zlib";
import yauzl, { type Entry, type ZipFile } from "yauzl";
import { ApiError } from "./problem.ts";
import { templateUploadLimits } from "./supplier-template-upload.ts";
import { checkInspectionDeadline } from "./supplier-template-budget.ts";

function invalid(code = "TEMPLATE_UNREADABLE") { return new ApiError("VALIDATION_FAILED", { errors: [{ path: "/file", code, message: "양식 파일을 확인해 주세요." }] }); }
function validateDirectory(file: Buffer) {
  const marker = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  let end = file.lastIndexOf(marker);
  while (end >= Math.max(0, file.length - 65_557)) {
    if (end + 22 <= file.length && end + 22 + file.readUInt16LE(end + 20) === file.length) break;
    end = file.lastIndexOf(marker, end - 1);
  }
  if (end < 0 || end + 22 > file.length || file.readUInt16LE(end + 4) !== 0 || file.readUInt16LE(end + 6) !== 0) throw invalid();
  let diskEntries = BigInt(file.readUInt16LE(end + 8)), entries = BigInt(file.readUInt16LE(end + 10));
  let size = BigInt(file.readUInt32LE(end + 12)), offset = BigInt(file.readUInt32LE(end + 16)), directoryEnd = BigInt(end);
  if (entries === 65535n || size === 4294967295n || offset === 4294967295n) {
    const locator = end - 20;
    if (locator < 0 || file.readUInt32LE(locator) !== 0x07064b50 || file.readUInt32LE(locator + 4) !== 0 || file.readUInt32LE(locator + 16) !== 1) throw invalid();
    const recordOffset = file.readBigUInt64LE(locator + 8);
    if (recordOffset > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid();
    const record = Number(recordOffset);
    if (record < 0 || record + 56 > locator || file.readUInt32LE(record) !== 0x06064b50 || recordOffset + 12n + file.readBigUInt64LE(record + 4) !== BigInt(locator) || file.readUInt32LE(record + 16) !== 0 || file.readUInt32LE(record + 20) !== 0) throw invalid();
    diskEntries = file.readBigUInt64LE(record + 24); entries = file.readBigUInt64LE(record + 32);
    size = file.readBigUInt64LE(record + 40); offset = file.readBigUInt64LE(record + 48); directoryEnd = recordOffset;
  }
  if (diskEntries !== entries || entries > BigInt(templateUploadLimits.zipEntries) || offset + size !== directoryEnd) throw invalid();
}
function openZip(buffer: Buffer): Promise<ZipFile> {
  return new Promise((resolve, reject) => yauzl.fromBuffer(buffer, { lazyEntries: true, autoClose: false, validateEntrySizes: false, strictFileNames: true }, (error, zip) => error || !zip ? reject(invalid()) : resolve(zip)));
}
function streamEntry(zip: ZipFile, entry: Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => zip.openReadStream(entry, (error, stream) => error || !stream ? reject(invalid()) : resolve(stream)));
}
export interface WorkbookZip { zip: ZipFile; entries: Map<string, Entry>; deadline: number }
export function validateZipEntry(name: string, flags: number, method: number, seen: { readonly size: number; has(name: string): boolean }): void {
  if (seen.size >= templateUploadLimits.zipEntries || seen.has(name) || yauzl.validateFileName(name) || (flags & 1) || ![0, 8].includes(method)) throw invalid();
}
export function validateEntryPrefix(prefix: Buffer): void {
  if (prefix.length === 4 && prefix.readUInt32LE() === 0x04034b50) throw invalid();
}
export async function scanWorkbook(file: Buffer, deadline = Number.POSITIVE_INFINITY): Promise<WorkbookZip> {
  checkInspectionDeadline(deadline);
  if (file.length < 4 || file.readUInt32LE(0) !== 0x04034b50) {
    if (file.includes(Buffer.from("EncryptedPackage", "utf16le"))) throw invalid("TEMPLATE_ENCRYPTED");
    throw new ApiError("FILE_TYPE_UNSUPPORTED");
  }
  validateDirectory(file);
  const zip = await openZip(file);
  try {
    const entries = new Map<string, Entry>();
    await new Promise<void>((resolve, reject) => {
      zip.on("error", () => reject(invalid()));
      zip.on("entry", entry => {
        try { checkInspectionDeadline(deadline); } catch (error) { return reject(error); }
        const name = entry.fileName;
        try { validateZipEntry(name, entry.generalPurposeBitFlag, entry.compressionMethod, entries); } catch (error) { return reject(error); }
        entries.set(name, entry); zip.readEntry();
      });
      zip.once("end", resolve); zip.readEntry();
    });
    if (!entries.has("[Content_Types].xml") || !entries.has("xl/workbook.xml") || !entries.has("xl/_rels/workbook.xml.rels")) throw invalid();
    if ([...entries.keys()].some(name => /(?:^|\/)vbaProject\.bin$/i.test(name))) throw new ApiError("FILE_TYPE_UNSUPPORTED");
    let total = 0;
    for (const entry of entries.values()) {
      checkInspectionDeadline(deadline);
      if (entry.fileName.endsWith("/")) continue;
      const stream = await streamEntry(zip, entry);
      let size = 0, checksum = 0, prefix = Buffer.alloc(0);
      for await (const raw of stream as AsyncIterable<Buffer>) {
        checkInspectionDeadline(deadline);
        const chunk = Buffer.from(raw); size += chunk.length; total += chunk.length;
        if (total > templateUploadLimits.uncompressedBytes) { (stream as NodeJS.ReadableStream & { destroy(): void }).destroy(); throw new ApiError("PAYLOAD_TOO_LARGE"); }
        checksum = crc32(chunk, checksum);
        if (prefix.length < 4) prefix = Buffer.concat([prefix, chunk.subarray(0, 4 - prefix.length)]);
      }
      if (size !== entry.uncompressedSize || (checksum >>> 0) !== (entry.crc32 >>> 0)) throw invalid();
      validateEntryPrefix(prefix);
    }
    return { zip, entries, deadline };
  } catch (error) { zip.close(); if (error instanceof ApiError) throw error; throw invalid(); }
}
export async function readPart(workbook: WorkbookZip, name: string): Promise<Buffer> {
  const entry = workbook.entries.get(name); if (!entry) throw invalid();
  const stream = await streamEntry(workbook.zip, entry), chunks: Buffer[] = [];
  let size = 0;
  for await (const raw of stream as AsyncIterable<Buffer>) { const chunk = Buffer.from(raw); chunks.push(chunk); size += chunk.length; }
  return Buffer.concat(chunks, size);
}
export { invalid as invalidWorkbook };

export async function partStream(workbook: WorkbookZip, name: string): Promise<NodeJS.ReadableStream> {
  const entry = workbook.entries.get(name); if (!entry) throw invalid();
  return streamEntry(workbook.zip, entry);
}
