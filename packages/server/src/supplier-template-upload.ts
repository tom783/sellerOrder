import Busboy from "busboy";
import { Readable, Transform } from "node:stream";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { ApiError } from "./problem.ts";

export const templateUploadLimits = Object.freeze({ fileBytes: 10_485_760, multipartBytes: 10_485_760 + 65_536, uncompressedBytes: 104_857_600, zipEntries: 4096, timeoutMs: 60_000, idleMs: 10_000 });
let inspecting = false;
export async function withInspection<T>(work: () => Promise<T>): Promise<T> {
  if (inspecting) throw new ApiError("TEMPORARILY_UNAVAILABLE");
  inspecting = true;
  try { return await work(); } finally { inspecting = false; }
}
const fieldError = (path: string, code: string) => new ApiError("VALIDATION_FAILED", { errors: [{ path, code, message: "양식 파일을 확인해 주세요." }] });
export async function readTemplateUpload(request: Request, idleMs: number = templateUploadLimits.idleMs) {
  if (!request.body) throw fieldError("/file", "TEMPLATE_UNREADABLE");
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(contentType)) throw fieldError("/file", "TEMPLATE_UNREADABLE");
  let parser: ReturnType<typeof Busboy>;
  try { parser = Busboy({ headers: { "content-type": contentType }, limits: { files: 1, fields: 2, parts: 4, fileSize: templateUploadLimits.fileBytes + 1, fieldSize: 32 } }); }
  catch { throw fieldError("/file", "TEMPLATE_UNREADABLE"); }
  const input = Readable.fromWeb(request.body as NodeWebReadableStream);
  let total = 0;
  const bound = new Transform({ transform(chunk: Buffer, _encoding, done) {
    total += chunk.length;
    done(total > templateUploadLimits.multipartBytes ? new ApiError("PAYLOAD_TOO_LARGE") : null, chunk);
  } });
  const chunks: Buffer[] = [];
  let length = 0, fileCount = 0;
  const fields = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined, idleTimer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<{ file: Buffer; sheetIndex: number; headerRowNumber: number }>((resolve, reject) => {
    let done = false;
    const fail = (error: unknown) => {
      if (done) return; done = true; clearTimeout(timer); clearTimeout(idleTimer); input.unpipe(bound); bound.unpipe(parser); input.destroy(); bound.destroy(); parser.destroy();
      reject(error instanceof ApiError ? error : fieldError("/file", "TEMPLATE_UNREADABLE"));
    };
    timer = setTimeout(() => fail(fieldError("/file", "TEMPLATE_UNREADABLE")), templateUploadLimits.timeoutMs);
    const resetIdle = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => fail(fieldError("/file", "TEMPLATE_UNREADABLE")), idleMs); };
    resetIdle(); input.on("data", resetIdle);
    input.on("error", fail); bound.on("error", fail); parser.on("error", fail);
    parser.on("partsLimit", () => fail(fieldError("/file", "TEMPLATE_UNREADABLE")));
    parser.on("filesLimit", () => fail(fieldError("/file", "TEMPLATE_UNREADABLE")));
    parser.on("fieldsLimit", () => fail(fieldError("/file", "TEMPLATE_UNREADABLE")));
    parser.on("field", (name, value, info) => {
      if (!["sheetIndex", "headerRowNumber"].includes(name) || fields.has(name) || info.valueTruncated) return fail(fieldError(`/${name}`, "VALIDATION_FAILED"));
      fields.set(name, value);
    });
    parser.on("file", (name, stream) => {
      fileCount++;
      if (name !== "file") { stream.resume(); return fail(fieldError("/file", "TEMPLATE_UNREADABLE")); }
      stream.on("error", fail); stream.on("limit", () => fail(new ApiError("PAYLOAD_TOO_LARGE")));
      stream.on("data", (chunk: Buffer) => {
        length += chunk.length;
        if (length > templateUploadLimits.fileBytes) return fail(new ApiError("PAYLOAD_TOO_LARGE"));
        chunks.push(chunk);
      });
    });
    parser.on("close", () => {
      if (done) return;
      const sheet = fields.get("sheetIndex"), header = fields.get("headerRowNumber");
      if (fileCount !== 1 || !sheet || !header || !/^[1-9]\d*$/.test(sheet) || !/^[1-9]\d*$/.test(header) || !Number.isSafeInteger(Number(sheet)) || Number(header) > 1_048_576) return fail(fieldError(!sheet ? "/sheetIndex" : !header ? "/headerRowNumber" : "/file", "VALIDATION_FAILED"));
      done = true; clearTimeout(timer); clearTimeout(idleTimer); resolve({ file: Buffer.concat(chunks, length), sheetIndex: Number(sheet), headerRowNumber: Number(header) });
    });
    input.pipe(bound).pipe(parser);
  });
}
