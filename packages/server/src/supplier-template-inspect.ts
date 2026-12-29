import type { Draft } from "./supplier-template.ts";
import { checkDraft, templateDraftJsonLimit } from "./supplier-template.ts";
import { dateCandidate, parseXml, selectedWorksheet, validateDrawings } from "./supplier-template-workbook.ts";
import { cellHasValue, readSheet, resolveColumnRanges, resolveSharedStrings, sharedIds, sharedReferenceCounts, textValue, validateSheetRange } from "./supplier-template-sheet.ts";
import { readStyles } from "./supplier-template-styles.ts";
import { invalidWorkbook, scanWorkbook } from "./supplier-template-zip.ts";
import { ApiError } from "./problem.ts";
import { TemplateDraftTooLargeError, TemplateValidationError } from "./supplier-template-errors.ts";
import { checkInspectionDeadline, inspectionDeadline, inspectionLimits } from "./supplier-template-budget.ts";
import { hasVisibleText } from "./xml-text.ts";

type Binding = Draft["columns"][number]["binding"];
type Candidate = { position: number; binding: Binding; constantValue: string | null; dateDisplay: Draft["columns"][number]["dateDisplay"]; needsConfirmation: true; origin: "header" | "same_header" | "first_data_constant" | "unresolved" };
const rules: Record<string, Binding> = {
  받는사람: "recipient_name", 수령인: "recipient_name", 수취인: "recipient_name", 수취인명: "recipient_name", 받는분: "recipient_name",
  받는사람전화: "recipient_phone", 수령인연락처: "recipient_phone", 수취인연락처: "recipient_phone", 수취인전화: "recipient_phone", 연락처: "recipient_phone", 전화번호: "recipient_phone",
  우편번호: "recipient_postal_code", 수취인우편번호: "recipient_postal_code", 주소: "recipient_address", 배송지: "recipient_address", 배송주소: "recipient_address", 수취인주소: "recipient_address",
  배송메모: "delivery_memo", 배송요청사항: "delivery_memo", 품목명: "supplier_item_name", 공급처품목명: "supplier_item_name", 상품명: "supplier_item_name",
  수량: "order_quantity", 주문수량: "order_quantity", 낱개수량: "unit_quantity", 상품주문번호: "order_item_number", 발주날짜: "purchase_order_date", 발주일: "purchase_order_date", 발주일자: "purchase_order_date",
  보내는사람: "constant", 보내는분: "constant", 발송인: "constant", 보내는사람전화: "constant", 보내는분전화: "constant", 발송인전화: "constant",
};
const normalized = (value: string) => value.replace(/\s+/gu, "").toLowerCase();
const suggested = (value: string): Binding | undefined => {
  const key = normalized(value);
  return Object.hasOwn(rules, key) ? rules[key] : undefined;
};
export async function inspectWorkbook(file: Buffer, sheetIndex: number, headerRowNumber: number, previous: Draft | null,
  requestExpiresAt = Number.POSITIVE_INFINITY) {
  const deadline = Math.min(inspectionDeadline(), requestExpiresAt);
  const workbook = await scanWorkbook(file, deadline);
  try {
    let validWorkbookType = false;
    await parseXml(workbook, "[Content_Types].xml", tag => {
      if (tag.name === "Override" && /macroEnabled/i.test(tag.attributes.ContentType ?? "")) throw new ApiError("FILE_TYPE_UNSUPPORTED");
      if (tag.name === "Override" && tag.attributes.PartName === "/xl/workbook.xml" && tag.attributes.ContentType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml") validWorkbookType = true;
    });
    if (!validWorkbookType) throw new ApiError("FILE_TYPE_UNSUPPORTED");
    const part = await selectedWorksheet(workbook, sheetIndex), styles = await readStyles(workbook), sheet = await readSheet(workbook, part, headerRowNumber);
    await validateDrawings(workbook, part, sheet.drawings, sheet.legacyDrawings);
    const headerReferences = sharedReferenceCounts(sheet.header.values()), sampleReferences = sharedReferenceCounts(sheet.sample.values());
    const strings = await resolveSharedStrings(workbook, new Set(headerReferences.keys()), new Set(sampleReferences.keys()), { header: headerReferences, sample: sampleReferences, headerBudget: sheet.headerBudget, sampleBudget: sheet.sampleBudget });
    if (![...sheet.header.values()].some(cell => cellHasValue(cell, strings))) throw invalidWorkbook("HEADER_REQUIRED");
    const maxColumn = Math.max(0, ...[...sheet.header.values(), ...sheet.sample.values()].filter(cell => cellHasValue(cell, strings)).map(cell => cell.column));
    validateSheetRange(sheet, maxColumn, strings);
    const headerErrors = [...sheet.header.values()].flatMap(cell => {
      if (cell.column > maxColumn) return [];
      const message = cell.formula ? "머리글이 수식이에요. 엑셀에서 값으로 바꿔 다시 올려 주세요"
        : cell.kind === "e" ? "머리글이 오류값이에요. 글자로 바꿔 다시 올려 주세요"
        : cell.hasValue && (cell.kind === "n" || cell.kind === "d" || (cell.kind === "b" && !["0", "1"].includes(cell.value)))
          ? "머리글의 표시 형식을 확인할 수 없어요. 글자로 바꿔 다시 올려 주세요" : null;
      return message ? [{ path: `/definition/columns/${cell.column - 1}/header`, code: "HEADER_REQUIRED", message }] : [];
    });
    if (headerErrors.length) throw new TemplateValidationError(headerErrors);
    let headerBytes = 0;
    for (const cell of sheet.header.values()) {
      headerBytes += Buffer.byteLength(textValue(cell, strings.text), "utf8");
      if (headerBytes > templateDraftJsonLimit) throw new TemplateDraftTooLargeError();
    }
    const headers = Array.from({ length: maxColumn }, (_, i) => textValue(sheet.header.get(i + 1), strings.text));
    const senderColumns = new Set(headers.flatMap((header, index) => suggested(header) === "constant" ? [index + 1] : []));
    const senderValues = new Map<number, string>();
    if (senderColumns.size) {
      const senderSheet = await readSheet(workbook, part, headerRowNumber, senderColumns);
      const senderCells = [...senderColumns].flatMap(position => { const cell = senderSheet.sample.get(position); return cell && !cell.formula && cell.kind !== "e" ? [cell] : []; });
      const senderStrings = await resolveSharedStrings(workbook, sharedIds(senderCells));
      for (const cell of senderCells) {
        if (cell.kind === "n" && cell.value !== "") {
          const style = cell.style ?? 0;
          const format = styles.numFormat(style);
          senderValues.set(cell.column, format && /^0+$/.test(format) && /^\d+$/.test(cell.value) ? cell.value.padStart(format.length, "0") : cell.value);
        } else senderValues.set(cell.column, textValue(cell, senderStrings.text));
      }
    }
    const previousCounts = new Map<string, number>(), nextCounts = new Map<string, number>(), previousByHeader = new Map<string, Draft["columns"][number]>();
    for (const c of previous?.columns ?? []) { previousCounts.set(c.header, (previousCounts.get(c.header) ?? 0) + 1); previousByHeader.set(c.header, c); }
    for (const name of headers) nextCounts.set(name, (nextCounts.get(name) ?? 0) + 1);
    const candidates: Candidate[] = [], columns: Draft["columns"] = [], columnRanges = resolveColumnRanges(sheet.columns, maxColumn);
    let candidateBytes = 0; const valueStats = new Map<string, { visible: boolean; bytes: number }>();
    for (let index = 0; index < headers.length; index++) {
      checkInspectionDeadline(deadline);
      if (index && index % 64 === 0) { await new Promise<void>(resolve => setImmediate(resolve)); checkInspectionDeadline(deadline); }
      const position = index + 1, header = headers[index]!, col = columnRanges[position];
      const headerCell = sheet.header.get(position), sampleCell = sheet.sample.get(position);
      const headerStyleIndex = headerCell ? headerCell.style ?? 0 : sheet.headerRowStyle ?? col?.style ?? 0;
      const bodyStyleIndex = sampleCell ? sampleCell.style ?? 0 : sheet.sampleRowStyle ?? col?.style ?? 0;
      const inherited = previousCounts.get(header) === 1 && nextCounts.get(header) === 1 ? previousByHeader.get(header) : undefined;
      const proposed = inherited?.binding ?? suggested(header) ?? "blank";
      let value = proposed === "constant" ? inherited?.constantValue ?? senderValues.get(position) ?? null : null;
      if (value !== null) {
        let stats = valueStats.get(value); if (!stats) { stats = { visible: hasVisibleText(value), bytes: Buffer.byteLength(value, "utf8") }; valueStats.set(value, stats); }
        if (!stats.visible || candidateBytes + stats.bytes > inspectionLimits.candidateBytes) value = null;
        else candidateBytes += stats.bytes;
      }
      const dateDisplay = proposed === "purchase_order_date" ? dateCandidate(styles.numFormat(bodyStyleIndex)) : null;
      const origin = inherited ? "same_header" : proposed === "constant" && senderColumns.has(position) && value ? "first_data_constant" : suggested(header) ? "header" : "unresolved";
      candidates.push({ position, binding: proposed, constantValue: value, dateDisplay, needsConfirmation: true, origin });
      columns.push({ position, header, hidden: col?.hidden ?? false, widthChars: col?.width ?? sheet.defaultWidth,
        style: { header: styles.style(headerStyleIndex), body: styles.style(bodyStyleIndex) },
        binding: inherited?.binding ?? "blank", required: inherited?.required ?? false,
        constantValue: inherited?.constantValue ?? null, dateDisplay: inherited?.dateDisplay ?? null });
    }
    let draft: Draft;
    try { draft = checkDraft({ ruleFormatVersion: 1, layout: { headerHeightPt: sheet.headerHeight, bodyHeightPt: sheet.sampleHeight }, columns }); }
    catch { throw invalidWorkbook("TEMPLATE_STYLE_UNSUPPORTED"); }
    checkInspectionDeadline(deadline);
    return { draft, candidates };
  } finally { workbook.zip.close(); }
}
