import type { parse } from "yaml";

type Api = ReturnType<typeof parse>;
type Node = Record<string, unknown>;
export type QuantityUnit = "listing" | "sale_option" | "partner_option" | "as_stored" | "by_intake" | "sku" | "multiplier" | "partner_multiplier";

/** 이름에 이 말이 있으면 형이 무엇이든 수량 칸으로 본다. */
const quantityName = /quantit|qty|multiplier|stock$|units?$/i;
/** 숫자이지만 수량이 아닌 이름. 끝말과 이름으로만 거르고, 여기에 없는 새 숫자 칸은 등록부에 적거나 여기에 넣어야 한다. */
const otherSuffix = /(Count|Krw|Revision|Minutes?|Seconds|Generation|Sequence|Number|Index|Bytes|Pt|Chars|Version|Hour|Window|Items|Limit|Overdue)$/;
const otherName = new Set([
  // 건수와 발주서 수
  "sent", "shipped", "total", "toSend", "count", "value", "canceled", "marketplaceShipped", "heldReplacement", "shipCheck", "usedToday",
  // 날짜, 차례, 판, 상태 코드, 돈, 모양
  "day", "ordinal", "weekday", "position", "revision", "sequence", "status", "amount", "confidence", "sourceRow", "indent", "textRotation", "readingOrder", "limit",
]);
/** 이름은 수량 같지만 수가 아니다. */
const notNumber = new Set(["manualOutOfStock", "quantityUnit"]);

function pointer(api: Api, ref: string): Node {
  return ref.slice(2).split("/").reduce<unknown>((node, key) => (node as Node)[key.replaceAll("~1", "/").replaceAll("~0", "~")], api) as Node;
}
function numeric(api: Api, schema: unknown, depth = 0): boolean {
  if (!schema || typeof schema !== "object" || depth > 5) return false;
  const node = schema as Node;
  if (typeof node.$ref === "string") return numeric(api, pointer(api, node.$ref), depth + 1);
  if ([node.type].flat().some(type => type === "integer" || type === "number")) return true;
  return [node.anyOf, node.oneOf, node.allOf].some(list => Array.isArray(list) && list.some(item => numeric(api, item, depth + 1)));
}

/** 스키마 하나에서 수량 칸을 찾는다. 갈래(allOf, if, then)는 같은 칸으로 모은다. */
function walk(api: Api, schema: unknown, at: string, found: Set<string>): void {
  if (!schema || typeof schema !== "object") return;
  const node = schema as Node;
  for (const [name, child] of Object.entries((node.properties ?? {}) as Node)) {
    const here = `${at}.${name}`;
    if (!notNumber.has(name) && (quantityName.test(name) || (numeric(api, child) && !otherSuffix.test(name) && !otherName.has(name)))) found.add(here);
    walk(api, child, here, found);
  }
  for (const key of ["allOf", "anyOf", "oneOf"]) for (const branch of (node[key] ?? []) as unknown[]) walk(api, branch, at, found);
  for (const key of ["if", "then", "else", "not"]) walk(api, node[key], at, found);
  walk(api, node.items, `${at}[]`, found);
  for (const [name, child] of Object.entries((node.patternProperties ?? {}) as Node)) walk(api, child, `${at}.${name}`, found);
  walk(api, node.additionalProperties, `${at}.*`, found);
}

interface Media { schema?: unknown }
interface Operation { operationId: string; parameters?: Node[]; requestBody?: Node; responses?: Record<string, Node> }
const methods = ["get", "put", "post", "patch", "delete"];
export function operations(api: Api): Operation[] {
  return Object.values(api.paths as Record<string, Node>).flatMap(path => methods.flatMap(method => path[method]
    ? [{ ...(path[method] as Operation), parameters: [...(path.parameters ?? []) as Node[], ...(path[method] as Operation).parameters ?? []] }] : []));
}
const media = (api: Api, body: Node | undefined): unknown[] => {
  const node = typeof body?.$ref === "string" ? pointer(api, body.$ref) : body;
  return Object.values((node?.content ?? {}) as Record<string, Media>).map(item => item.schema);
};

/** openapi의 수량 칸 전부. 스키마의 칸은 "이름.칸", 요청이나 응답에 바로 적은 칸은 "operationId 요청.칸"이다. */
export function quantityFields(api: Api): string[] {
  const found = new Set<string>();
  for (const [name, schema] of Object.entries(api.components.schemas)) walk(api, schema, name, found);
  for (const operation of operations(api)) {
    for (const schema of media(api, operation.requestBody)) walk(api, schema, `${operation.operationId} 요청`, found);
    for (const response of Object.values(operation.responses ?? {})) for (const schema of media(api, response)) walk(api, schema, `${operation.operationId} 응답`, found);
    for (const raw of operation.parameters ?? []) {
      const parameter = typeof raw.$ref === "string" ? pointer(api, raw.$ref) : raw, name = String(parameter.name);
      if (quantityName.test(name) || (numeric(api, parameter.schema) && !otherSuffix.test(name) && !otherName.has(name) && !/^X-|^If-/.test(name))) found.add(`${operation.operationId} 조건.${name}`);
    }
  }
  return [...found].sort();
}

/** operation마다 요청이나 응답이 닿는 스키마의 이름. */
export function reachedSchemas(api: Api): Map<string, Set<string>> {
  return new Map(operations(api).map(operation => {
    const seen = new Set<string>();
    const visit = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      for (const [key, child] of Object.entries(node)) {
        if (key !== "$ref" || typeof child !== "string") visit(child);
        else if (!seen.has(child)) { seen.add(child); visit(pointer(api, child)); }
      }
    };
    visit(operation.requestBody);
    visit(operation.responses);
    return [operation.operationId, new Set([...seen].map(ref => ref.replace("#/components/schemas/", "")))];
  }));
}
/** 그 operation에 칸이 실제로 닿는지. */
export const reaches = (reached: Map<string, Set<string>>, operationId: string, field: string): boolean =>
  field.includes(" ") ? field.startsWith(`${operationId} `) : reached.get(operationId)?.has(field.split(".")[0]!) ?? false;
