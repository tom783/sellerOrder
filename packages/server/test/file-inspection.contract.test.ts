import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { FILE_DISPLAY_NAMES, FILE_INSPECTION_CATALOG, FILE_INSPECTION_CATALOGS, FILE_INSPECTION_MESSAGES, FILE_INSPECTION_V2_CATALOG, FILE_INSPECTION_V2_MESSAGES, FILE_INSPECTION_PATH, fileDisplayName, limitFileInspectionFindings, projectFileInspectionErrors } from "@sellerorder/contracts";
import type { components } from "../../../apps/web/app/_shell/file-api.generated.ts";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml"));
const document = read("docs/contracts/API.md");
const db = read("docs/contracts/DB.md");
const schema = read("packages/db/schema.sql");
const quoted = (value: string) => [...value.matchAll(/'([^']+)'/g)].map(match => match[1]!);
const match = (value: string, expression: RegExp) => {
  const result = expression.exec(value);
  if (!result) throw new Error(`대조 원본을 찾을 수 없음: ${expression}`);
  return result[1]!;
};
const sorted = (items: string[]) => [...items].sort();
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/file", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validate = ajv.compile({ $ref: "https://sellerorder.invalid/file#/components/schemas/File" });
const base = { id: "example", purpose: "inspection_photo", state: "검사중", name: fileDisplayName("inspection_photo"), mediaType: null, sizeBytes: null, sha256: "a".repeat(64), expiresAt: null, errors: null };
const finding = { code: "INSPECTION_MACRO", path: "/file" } as const;

describe("파일 검사 계약과 DB 실제 제약", () => {
  it("DB CHECK의 코드와 catalog 및 OpenAPI·문서·공용 모듈을 대조한다", () => {
    const sqlCodes = quoted(match(schema, /CONSTRAINT file_inspection_error_code CHECK \(\(code = ANY \(ARRAY\[([^\]]+)\]/));
    const catalogCheck = match(schema, /CONSTRAINT file_inspection_catalog CHECK ([^\n]+)/);
    const sqlCatalogs = quoted(catalogCheck);
    expect(sorted(sqlCatalogs)).toEqual(sorted(Object.keys(FILE_INSPECTION_CATALOGS)));
    expect(sorted(sqlCodes)).toEqual(sorted(Object.keys(FILE_INSPECTION_V2_MESSAGES)));
    expect(sorted(sqlCodes.filter(code => code !== "INSPECTION_IMAGE_TOO_LARGE"))).toEqual(sorted(Object.keys(FILE_INSPECTION_MESSAGES)));
    expect(sorted(api.components.schemas.FileInspectionError.properties.code.enum)).toEqual(sorted(sqlCodes));
    for (const [code, message] of Object.entries(FILE_INSPECTION_V2_MESSAGES)) expect(document).toContain(`| ${code} | ${message} |`);
    const errorTable = match(schema, /CREATE TABLE public\.file_inspection_errors \(([\s\S]*?)\n\);/);
    const pixelCheck = errorTable.split("\n").find(line => line.includes("CHECK") && line.includes("INSPECTION_IMAGE_TOO_LARGE") && line.includes("path"));
    expect(pixelCheck).toMatch(/code <> 'INSPECTION_IMAGE_TOO_LARGE'::text/);
    expect(pixelCheck).toMatch(/path = '\/file'::text/);
  });
  it("DB CHECK의 경로 정규식과 길이를 OpenAPI·공용 모듈과 대조한다", () => {
    const sql = match(schema, /CONSTRAINT file_inspection_error_path CHECK \(\(\(char_length\(path\) <= ([\s\S]*?)\),\n/);
    const length = Number(match(sql, /^(\d+)/));
    const pattern = match(sql, /path ~ '([^']+)'/);
    expect(FILE_INSPECTION_PATH.source).toBe(pattern.replaceAll("/", "\\/"));
    expect(api.components.schemas.FileInspectionError.properties.path).toMatchObject({ maxLength: length, pattern });
    for (const path of ["/file", "/file/sheets/1/rows/4", "/file/sheets/12/rows/34/columns/56"]) expect(projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [{ ...finding, path }])).toHaveLength(1);
    for (const path of ["/file\n", "/file/sheets/0/rows/1", "/file/sheets/01/rows/1", "/file/sheets/1", "/file/sheets/1/rows/1/columns/0", "/file/비밀"]) expect(() => projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [{ ...finding, path }])).toThrow();
  });
  it("등록 함수 6종·업로드 enum·표시명과 DB 문서·응답 enum 7종을 양방향 대조한다", () => {
    const register = match(schema, /CREATE FUNCTION public\.so_register_quarantined_file\([\s\S]*?AS \$_\$([\s\S]*?)\$_\$;/);
    const allowed = quoted(match(register, /p_purpose NOT IN \(([^)]*)\)/));
    const names = Object.keys(FILE_DISPLAY_NAMES);
    const upload = api.paths["/files"].post.requestBody.content["multipart/form-data"].schema.properties.purpose.enum;
    expect(sorted(allowed)).toEqual(sorted(upload));
    expect(sorted(allowed)).toEqual(sorted(names.filter(name => name !== "supplier_template")));
    const table = match(db, /\| purpose \| 이름 \|\n\|---\|---\|\n([\s\S]*?)\n\n/);
    const documented = [...table.matchAll(/^\| `([^`]+)` \| ([^|]+) \|$/gm)];
    expect(sorted(documented.map(row => row[1]!))).toEqual(sorted(names));
    expect(sorted(api.components.schemas.File.properties.purpose.enum)).toEqual(sorted(names));
    for (const row of documented) {
      const purpose = row[1] as keyof typeof FILE_DISPLAY_NAMES;
      expect(fileDisplayName(purpose)).toBe(row[2]!.trim());
      expect(document).toContain(`| ${purpose} | ${fileDisplayName(purpose)} |`);
      expect(validate({ ...base, purpose, name: fileDisplayName(purpose) }), JSON.stringify(validate.errors)).toBe(true);
    }
    expect(fileDisplayName("supplier_template")).toBe("공급처 양식");
    expect(() => fileDisplayName("toString" as never)).toThrow();
  });
  it("검사중·기록된 결과·옛 결과를 필수 errors 키와 상태별로 검증한다", () => {
    const rejected = projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [finding]);
    const usable = { ...base, state: "사용가능", mediaType: "image/jpeg", sizeBytes: 1 };
    const cases = [base, { ...usable, errors: [] }, usable, { ...base, state: "거절됨", errors: rejected }, { ...base, state: "거절됨", errors: null }];
    for (const sample of cases) expect(validate(sample), JSON.stringify(validate.errors)).toBe(true);
    const missing: Partial<typeof base> = { ...base };
    delete missing.errors;
    for (const sample of [missing, { ...base, errors: [] }, { ...usable, errors: rejected }, { ...base, state: "거절됨", errors: [] }, { ...base, state: "거절됨", errors: [{ ...finding, message: "임의 문구" }] }, { ...base, name: "원본 파일명" }]) expect(validate(sample)).toBe(false);
    expect(projectFileInspectionErrors(null, [])).toBeNull();
    expect(projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [])).toEqual([]);
    expect(rejected).toEqual([{ ...finding, message: FILE_INSPECTION_MESSAGES.INSPECTION_MACRO }]);
    expect(() => projectFileInspectionErrors("unknown", [])).toThrow();
    expect(() => projectFileInspectionErrors(null, [finding])).toThrow();
    expect(() => projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [{ ...finding, code: "UNKNOWN" as never }])).toThrow();
    const typed: components["schemas"]["File"] = { ...base, purpose: "inspection_photo", state: "검사중" };
    expect(typed.errors).toBeNull();
  });
  it("각 코드의 고정 문구와 발주 파일 표시명을 OpenAPI가 강제한다", () => {
    for (const [code, message] of Object.entries(FILE_INSPECTION_V2_MESSAGES)) {
      const error = { code, path: "/file", message };
      const sample = { ...base, state: "거절됨", errors: [error] };
      expect(validate(sample), JSON.stringify(validate.errors)).toBe(true);
      expect(validate({ ...sample, errors: [{ ...error, message: "틀린 문구" }] })).toBe(false);
    }
    const exported = { ...base, purpose: "batch_export", name: fileDisplayName("batch_export") };
    expect(validate(exported)).toBe(true);
    expect(validate({ ...exported, name: "다른 발주 파일" })).toBe(false);
  });
  it("목록별 기존 결과와 화소 코드의 제한·투영 및 과거 파일을 검증한다", () => {
    const pixel = { code: "INSPECTION_IMAGE_TOO_LARGE", path: "/file" } as const;
    for (const catalog of [FILE_INSPECTION_CATALOG, FILE_INSPECTION_V2_CATALOG]) {
      for (const [code, message] of Object.entries(FILE_INSPECTION_MESSAGES)) {
        const item = { code: code as keyof typeof FILE_INSPECTION_MESSAGES, path: "/file" };
        const items = code === "INSPECTION_MORE_ERRORS" ? [...Array(99).fill(finding), item] : [item];
        expect(projectFileInspectionErrors(catalog, items)?.at(-1)).toEqual({ ...item, message });
      }
      expect(projectFileInspectionErrors(catalog, [])).toEqual([]);
      const limited = limitFileInspectionFindings(Array(101).fill(finding), catalog);
      expect(limited).toEqual([...Array(99).fill(finding), { code: "INSPECTION_MORE_ERRORS", path: "/file" }]);
      expect(projectFileInspectionErrors(catalog, limited)).toHaveLength(100);
    }
    expect(projectFileInspectionErrors(null, [])).toBeNull();
    expect(() => projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [pixel])).toThrow();
    expect(() => limitFileInspectionFindings([pixel])).toThrow();
    expect(() => limitFileInspectionFindings([pixel], FILE_INSPECTION_CATALOG)).toThrow();
    expect(limitFileInspectionFindings([pixel], FILE_INSPECTION_V2_CATALOG)).toEqual([pixel]);
    const projected = projectFileInspectionErrors(FILE_INSPECTION_V2_CATALOG, [pixel]);
    expect(projected).toEqual([{ ...pixel, message: FILE_INSPECTION_V2_MESSAGES.INSPECTION_IMAGE_TOO_LARGE }]);
    expect(validate({ ...base, state: "거절됨", errors: projected })).toBe(true);
    const wrongPath = { ...pixel, path: "/file/sheets/1/rows/1" };
    expect(() => projectFileInspectionErrors(FILE_INSPECTION_V2_CATALOG, [wrongPath])).toThrow();
    expect(() => limitFileInspectionFindings([wrongPath], FILE_INSPECTION_V2_CATALOG)).toThrow();
    expect(validate({ ...base, state: "거절됨", errors: [{ ...wrongPath, message: FILE_INSPECTION_V2_MESSAGES.INSPECTION_IMAGE_TOO_LARGE }] })).toBe(false);
    expect(() => limitFileInspectionFindings([], "unknown" as never)).toThrow();
  });
  it("입력의 원문 등 추가 속성을 검사 결과에 전파하지 않는다", () => {
    const input = { ...finding, sheetName: "민감 시트", rawMessage: "원문", position: 1 };
    expect(limitFileInspectionFindings([input])).toEqual([finding]);
    expect(projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [input])).toEqual([{ ...finding, message: FILE_INSPECTION_MESSAGES.INSPECTION_MACRO }]);
    expect(limitFileInspectionFindings(Array(101).fill(input))[0]).toEqual(finding);
  });
  it("순서와 중복을 보존하고 100개 경계와 나머지 표기를 검증한다", () => {
    const diagnostics = Array.from({ length: 101 }, (_, i) => ({ ...finding, path: `/file/sheets/1/rows/${i + 1}` }));
    expect(limitFileInspectionFindings([finding, finding])).toEqual([finding, finding]);
    expect(limitFileInspectionFindings(diagnostics.slice(0, 100))).toEqual(diagnostics.slice(0, 100));
    const limited = limitFileInspectionFindings(diagnostics);
    expect(limited).toEqual([...diagnostics.slice(0, 99), { code: "INSPECTION_MORE_ERRORS", path: "/file" }]);
    const projected = projectFileInspectionErrors(FILE_INSPECTION_CATALOG, limited)!;
    expect(projected).toHaveLength(100);
    expect(validate({ ...base, state: "거절됨", errors: projected })).toBe(true);
    expect(validate({ ...base, state: "거절됨", errors: [...projected, projected[0]] })).toBe(false);
    const wrongPath = { code: "INSPECTION_MORE_ERRORS", path: "/file/sheets/1/rows/1", message: FILE_INSPECTION_MESSAGES.INSPECTION_MORE_ERRORS } as const;
    expect(validate({ ...base, state: "거절됨", errors: [wrongPath] })).toBe(false);
    expect(() => projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [...limited.slice(0, 99), wrongPath])).toThrow();
    expect(() => projectFileInspectionErrors(FILE_INSPECTION_CATALOG, [{ code: "INSPECTION_MORE_ERRORS", path: "/file" }])).toThrow();
    expect(() => limitFileInspectionFindings([{ code: "INSPECTION_MORE_ERRORS", path: "/file" }])).toThrow();
  });
});
