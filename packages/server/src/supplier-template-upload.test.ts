import { describe, expect, it } from "vitest";
import { readTemplateUpload, templateUploadLimits, withInspection } from "./supplier-template-upload.ts";

function upload(bytes: number, declared?: string) {
  const form = new FormData(); form.set("file", new Blob([new Uint8Array(bytes)]), "합성.xlsx"); form.set("sheetIndex", "1"); form.set("headerRowNumber", "1");
  const request = new Request("http://example.invalid", { method: "POST", body: form });
  if (declared !== undefined) request.headers.set("content-length", declared);
  return request;
}
describe("R217 양식 업로드 수신 경계", () => {
  it.each([templateUploadLimits.fileBytes - 1, templateUploadLimits.fileBytes])("실제 파일 %i바이트를 수용하고 선언 길이에 의존하지 않는다", async bytes => {
    const received = await readTemplateUpload(upload(bytes, "1"));
    expect(received.file.length).toBe(bytes); expect(received).toMatchObject({ sheetIndex: 1, headerRowNumber: 1 });
  });
  it("실제 파일이 상한을 넘는 순간 413으로 중단한다", async () => {
    await expect(readTemplateUpload(upload(templateUploadLimits.fileBytes + 1, "1"))).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });
  it("검사 중 두 번째 요청은 기다리지 않고 거절하며 실패 뒤 잠금을 해제한다", async () => {
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const active = withInspection(async () => { await barrier; throw new Error("합성 실패"); });
    await expect(withInspection(async () => true)).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
    release(); await expect(active).rejects.toThrow("합성 실패");
    expect(await withInspection(async () => true)).toBe(true);
  });
  it("입력이 멈추면 제한 시간에 수신을 취소하고 검사 잠금을 해제한다", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } });
    const request = new Request("http://example.invalid", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=synthetic" }, body, duplex: "half" } as RequestInit);
    await expect(withInspection(() => readTemplateUpload(request, 20))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(cancelled).toBe(true);
    expect(await withInspection(async () => true)).toBe(true);
  });
});
