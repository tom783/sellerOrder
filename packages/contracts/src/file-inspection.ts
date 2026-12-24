/** 영속 파일의 최초 검사 결과만 다룬다. 비영속 양식 검사에는 사용하지 않는다. */
export const FILE_INSPECTION_CATALOG = "file-inspection-v1" as const;
export const FILE_INSPECTION_MESSAGES = {
  INSPECTION_CONTENT_TYPE_UNSUPPORTED: "이 파일의 형식은 지원하지 않아요.",
  INSPECTION_UNREADABLE: "파일을 읽을 수 없어요.",
  INSPECTION_EXPANDED_LIMIT: "압축을 푼 파일이 허용 범위를 넘었어요.",
  INSPECTION_MACRO: "파일에 허용되지 않는 매크로가 있어요.",
  INSPECTION_FORMULA: "파일에 허용되지 않는 수식이 있어요.",
  INSPECTION_UNSAFE: "파일의 안전을 확인할 수 없어요.",
  INSPECTION_IMAGE_METADATA: "허용되지 않는 이미지 정보가 있어요.",
  INSPECTION_MORE_ERRORS: "표시할 수 있는 오류 수를 넘었어요.",
} as const;
export const FILE_INSPECTION_V2_CATALOG = "file-inspection-v2" as const;
export const FILE_INSPECTION_V2_MESSAGES = {
  ...FILE_INSPECTION_MESSAGES,
  INSPECTION_IMAGE_TOO_LARGE: "사진이 너무 커서 올릴 수 없어요. 카메라 설정에서 사진 크기를 줄여 다시 찍거나, 사진을 화면에 띄우고 캡처해서 올려 주세요",
} as const;
export const FILE_INSPECTION_CATALOGS = {
  [FILE_INSPECTION_CATALOG]: FILE_INSPECTION_MESSAGES,
  [FILE_INSPECTION_V2_CATALOG]: FILE_INSPECTION_V2_MESSAGES,
} as const;
export type FileInspectionCatalog = keyof typeof FILE_INSPECTION_CATALOGS;
export type FileInspectionCode = keyof typeof FILE_INSPECTION_V2_MESSAGES;
export type FileInspectionFinding = { code: FileInspectionCode; path: string };
export const FILE_INSPECTION_PATH = /^\/file(\/sheets\/[1-9][0-9]*\/rows\/[1-9][0-9]*(\/columns\/[1-9][0-9]*)?)?$/;
export const FILE_DISPLAY_NAMES = {
  order_import: "주문 업로드 파일",
  product_import: "상품 업로드 파일",
  tracking_import: "송장 업로드 파일",
  supplier_template: "공급처 양식",
  inspection_photo: "검수 사진",
  redacted_evidence: "가린 증거",
  batch_export: "발주 파일",
} as const;
export type FilePurpose = keyof typeof FILE_DISPLAY_NAMES;
export function fileDisplayName(purpose: FilePurpose): string {
  const name = FILE_DISPLAY_NAMES[purpose];
  if (!Object.hasOwn(FILE_DISPLAY_NAMES, purpose) || typeof name !== "string") throw new Error("알 수 없는 파일 용도");
  return name;
}
function validFinding(catalog: FileInspectionCatalog, finding: FileInspectionFinding): boolean {
  return Object.hasOwn(FILE_INSPECTION_CATALOGS[catalog], finding.code)
    && finding.path.length <= 200 && FILE_INSPECTION_PATH.exec(finding.path)?.[0] === finding.path
    && (finding.code !== "INSPECTION_IMAGE_TOO_LARGE" || finding.path === "/file");
}
/** 생산자가 검사 단계와 좌표 순서로 전달한 진단을 중복 제거하지 않고 제한한다. */
export function limitFileInspectionFindings(findings: readonly FileInspectionFinding[], catalog: FileInspectionCatalog = FILE_INSPECTION_CATALOG): FileInspectionFinding[] {
  if (!Object.hasOwn(FILE_INSPECTION_CATALOGS, catalog) || findings.some(f => !validFinding(catalog, f) || f.code === "INSPECTION_MORE_ERRORS")) throw new Error("잘못된 파일 검사 진단");
  const selected = (findings.length <= 100 ? findings : findings.slice(0, 99)).map(({ code, path }) => ({ code, path }));
  return findings.length <= 100 ? selected : [...selected, { code: "INSPECTION_MORE_ERRORS", path: "/file" }];
}
/** DB의 position 순으로 읽은 결과를 당시 고정 문구로 투영한다. */
export function projectFileInspectionErrors(catalog: string | null, findings: readonly FileInspectionFinding[]): { code: FileInspectionCode; path: string; message: string }[] | null {
  if (catalog === null && findings.length === 0) return null;
  if (catalog === null || !Object.hasOwn(FILE_INSPECTION_CATALOGS, catalog) || findings.length > 100 || findings.some((f, i) => !validFinding(catalog as FileInspectionCatalog, f) || (f.code === "INSPECTION_MORE_ERRORS" && (i !== 99 || findings.length !== 100 || f.path !== "/file")))) throw new Error("알 수 없거나 잘못된 파일 검사 결과");
  const messages: Partial<Record<FileInspectionCode, string>> = FILE_INSPECTION_CATALOGS[catalog as FileInspectionCatalog];
  return findings.map(({ code, path }) => ({ code, path, message: messages[code]! }));
}
