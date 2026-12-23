import { z } from "zod";
import { orderTemplateErrors, templateIssues } from "./supplier-template-errors.ts";
import { hasVisibleText, isXmlText } from "./xml-text.ts";

const color = z.string().regex(/^[0-9A-F]{8}$/).nullable();
const side = z.strictObject({ line: z.enum(["none", "thin", "medium", "dashed", "dotted", "thick", "double", "hair", "mediumDashed", "dashDot", "mediumDashDot", "dashDotDot", "mediumDashDotDot", "slantDashDot"]), colorArgb: color })
  .refine(v => v.line !== "none" || v.colorArgb === null);
const style = z.strictObject({
  font: z.strictObject({ name: z.string().regex(/\S/u).refine(value => !/[<>/\\:]/u.test(value) && Array.from(value).every(char => { const code = char.codePointAt(0)!; return code >= 32 && (code < 127 || code > 159); })), sizePt: z.number().positive(), bold: z.boolean(), italic: z.boolean(), strike: z.boolean(), underline: z.enum(["none", "single", "double", "singleAccounting", "doubleAccounting"]), colorArgb: color }),
  fill: z.strictObject({ pattern: z.enum(["none", "solid", "mediumGray", "darkGray", "lightGray", "darkHorizontal", "darkVertical", "darkDown", "darkUp", "darkGrid", "darkTrellis", "lightHorizontal", "lightVertical", "lightDown", "lightUp", "lightGrid", "lightTrellis", "gray125", "gray0625"]), foregroundArgb: color, backgroundArgb: color })
    .refine(v => v.pattern === "none" ? v.foregroundArgb === null && v.backgroundArgb === null : v.pattern === "solid" ? v.foregroundArgb !== null && v.backgroundArgb === null : v.foregroundArgb !== null && v.backgroundArgb !== null),
  border: z.strictObject({ left: side, right: side, top: side, bottom: side }),
  alignment: z.strictObject({ horizontal: z.enum(["general", "left", "center", "right", "fill", "justify", "centerContinuous", "distributed"]), vertical: z.enum(["top", "center", "bottom", "justify", "distributed"]), wrapText: z.boolean(), shrinkToFit: z.boolean(), justifyLastLine: z.boolean(), indent: z.number().int().min(0).max(4294967295), textRotation: z.number().int().min(0).max(180), readingOrder: z.number().int().min(0).max(2) })
    .refine(v => v.indent === 0 || ["left", "right", "distributed"].includes(v.horizontal)),
});
const binding = z.enum(["recipient_name", "recipient_phone", "recipient_postal_code", "recipient_address", "delivery_memo", "supplier_item_name", "order_quantity", "unit_quantity", "order_item_number", "purchase_order_date", "constant", "blank"]);
const dateDisplay = z.enum(["yyyy-MM-dd", "yyyy.MM.dd", "yyyyMMdd", "yyyy/MM/dd"]);
const column = z.strictObject({ position: z.number().int().min(1), header: z.string().refine(isXmlText), hidden: z.boolean(), widthChars: z.number().min(0), style: z.strictObject({ header: style, body: style }), binding, required: z.boolean(), constantValue: z.string().refine(isXmlText).nullable(), dateDisplay: dateDisplay.nullable() });
export const draftSchema = z.strictObject({ ruleFormatVersion: z.literal(1), layout: z.strictObject({ headerHeightPt: z.number().positive(), bodyHeightPt: z.number().positive() }), columns: z.array(column).min(1).max(16384) })
  .refine(v => v.columns.some(c => hasVisibleText(c.header)) && v.columns.every((c, i) => c.position === i + 1));
export type Draft = z.infer<typeof draftSchema>;
export const templateDraftJsonLimit = 917_504;
export function templateDraftJsonBytes(draft: Draft): number {
  let bytes = Buffer.byteLength(JSON.stringify({ definition: { ...draft, columns: [] }, confirmed: true }), "utf8");
  for (const [index, column] of draft.columns.entries()) {
    if (index) bytes++;
    bytes += Buffer.byteLength(JSON.stringify({ ...column, constantValue: null }), "utf8");
  }
  return bytes;
}
export const saveSchema = z.strictObject({ definition: draftSchema, confirmed: z.literal(true) });
export function columnErrors(draft: Draft) {
  return orderTemplateErrors(draft.columns.flatMap((column, index) => {
    const path = `/definition/columns/${index}`;
    const errors = [];
    if (column.required && column.binding === "blank") errors.push({ path: `${path}/binding`, code: "REQUIRED_BINDING_MISSING", message: "필수 칸 연결을 확인해 주세요." });
    if (column.binding === "constant" && (!column.constantValue || !hasVisibleText(column.constantValue))) errors.push({ path: `${path}/constantValue`, code: "CONSTANT_VALUE_REQUIRED", message: "고정값을 확인해 주세요." });
    if (column.binding !== "constant" && column.constantValue !== null) errors.push({ path: `${path}/constantValue`, code: "VALIDATION_FAILED", message: "칸 연결을 확인해 주세요." });
    if (column.binding === "purchase_order_date" && column.dateDisplay === null) errors.push({ path: `${path}/dateDisplay`, code: "DATE_DISPLAY_REQUIRED", message: "날짜 형식을 확인해 주세요." });
    if (column.binding !== "purchase_order_date" && column.dateDisplay !== null) errors.push({ path: `${path}/dateDisplay`, code: "VALIDATION_FAILED", message: "칸 연결을 확인해 주세요." });
    return errors;
  }));
}
const sample: Record<z.infer<typeof binding>, string> = { recipient_name: "받는 사람 예시", recipient_phone: "01012345678", recipient_postal_code: "01234", recipient_address: "예시 주소", delivery_memo: "배송 메모 예시", supplier_item_name: "품목 예시", order_quantity: "2", unit_quantity: "2", order_item_number: "주문번호 예시", purchase_order_date: "2026-12-15", constant: "고정값 예시", blank: "" };
export function preview(draft: Draft) {
  return { synthetic: true, ruleFormatVersion: 1, layout: draft.layout, rowCount: 1, cells: draft.columns.map(c => ({ position: c.position, header: c.header, hidden: c.hidden, widthChars: c.widthChars, style: c.style,
    value: c.binding === "purchase_order_date" ? ({ "yyyy-MM-dd": "2026-12-15", "yyyy.MM.dd": "2026.12.15", yyyyMMdd: "20261215", "yyyy/MM/dd": "2026/12/15" } as const)[c.dateDisplay ?? "yyyy-MM-dd"] : sample[c.binding] })), errors: columnErrors(draft) };
}
export function checkDraft(value: unknown): Draft {
  const result = draftSchema.safeParse(value);
  if (!result.success) throw templateIssues(result.error.issues, "/definition");
  return result.data;
}
const snakeKey = (key: string) => key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
const camelKey = (key: string) => key.replace(/_([a-z])/g, (_whole, c: string) => c.toUpperCase());
export function mapKeys(value: unknown, convert: (key: string) => string): unknown {
  if (Array.isArray(value)) return value.map(item => mapKeys(item, convert));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [convert(key), mapKeys(item, convert)]));
  return value;
}
export const toDb = (value: unknown) => mapKeys(value, snakeKey);
export const fromDb = (value: unknown) => mapKeys(value, camelKey);
