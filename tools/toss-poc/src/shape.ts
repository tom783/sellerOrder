// 응답을 "칸 이름·형식·건수"로만 줄인다. 값은 남기지 않는다.

export type FieldStat = { count: number; nulls: number; types: Set<string>; formats: Set<string> };
export type Shape = Map<string, FieldStat>;

const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const DATE_KEY = /(At|Dt|Ts|Date|date)$/;
const DATE_VALUE = /^[0-9:+\-TZ. ]{4,40}$/;

/** 값 대신 쓰는 키 이름. 키가 데이터(ID·이름)일 수 있는 객체는 한 칸으로 접는다. */
export function safeKey(key: string): string {
  return SAFE_KEY.test(key) ? key : "<키>";
}

/** 날짜 칸만 숫자를 9로 바꾼 모양을 남긴다(예: 9999-99-99T99:99:99+09:00 → 오프셋은 기호만 남김). */
export function dateMask(value: string): string {
  if (!DATE_VALUE.test(value)) return "형식 다름";
  const offset = /([+-]\d{2}:?\d{2}|Z)$/.exec(value)?.[1];
  const masked = value.replace(/\d/g, "9");
  // 오프셋은 값이 아니라 시간대 형식이므로 그대로 둔다(+09:00 인지 Z 인지가 P-03 판정에 필요).
  return offset ? masked.slice(0, masked.length - offset.length) + offset : masked;
}

function kind(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return "배열";
  if (typeof value === "number") return Number.isInteger(value) ? "정수" : "실수";
  if (typeof value === "string") return "문자열";
  if (typeof value === "boolean") return "참거짓";
  return "객체";
}

export function collectShape(value: unknown, shape: Shape = new Map(), path = "", key = "", depth = 0): Shape {
  if (depth > 24) return shape;
  if (path) {
    const stat = shape.get(path) ?? { count: 0, nulls: 0, types: new Set<string>(), formats: new Set<string>() };
    stat.count += 1;
    const type = kind(value);
    if (type === "null") stat.nulls += 1;
    else stat.types.add(type);
    if (typeof value === "string" && DATE_KEY.test(key) && stat.formats.size < 3) stat.formats.add(dateMask(value));
    shape.set(path, stat);
  }
  if (Array.isArray(value)) {
    for (const item of value) collectShape(item, shape, `${path}[]`, key, depth + 1);
  } else if (value && typeof value === "object") {
    for (const [child, item] of Object.entries(value)) {
      const name = safeKey(child);
      collectShape(item, shape, path ? `${path}.${name}` : name, name, depth + 1);
    }
  }
  return shape;
}

export function formatShape(shape: Shape, prefix = ""): string[] {
  return [...shape.entries()]
    .filter(([path]) => path.startsWith(prefix))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, stat]) => {
      const types = [...stat.types].sort().join("|") || "null";
      const formats = stat.formats.size ? ` 형식 ${[...stat.formats].join(", ")}` : "";
      return `${path}: ${types} · ${stat.count}건 · null ${stat.nulls}${formats}`;
    });
}

/** 문서 enum 밖 값은 개수만 센다(값 자체는 출력하지 않음). */
export function enumCounts(values: unknown[], known: readonly string[]): { counts: Record<string, number>; unknown: number } {
  const counts: Record<string, number> = {};
  let unknown = 0;
  for (const value of values) {
    if (typeof value === "string" && known.includes(value)) counts[value] = (counts[value] ?? 0) + 1;
    else unknown += 1;
  }
  return { counts, unknown };
}

const ENUM_LIKE = /^[A-Z][A-Z0-9_]*$/;
/**
 * 마지막 그물: 출력 문자열에 비밀·토큰·응답 값이 섞였으면 그 자리를 ■ 로 바꾼다.
 * 비밀·토큰은 항상 가린다. 응답 값 중 대문자 enum·5자리 이하 숫자·한 글자 값은 응답 값이 아니라 형식 설명에도 쓰이므로 제외한다.
 */
export function redact(text: string, values: { secrets: Iterable<string>; observed: Iterable<string> }): { text: string; hits: number } {
  let output = text;
  let hits = 0;
  // 비밀·토큰은 모양과 관계없이 항상 가린다.
  const secrets = [...values.secrets].filter((value) => value.length > 0);
  const observed = [...values.observed].filter((value) => value.length >= 2 && !ENUM_LIKE.test(value) && !/^\d{1,5}$/.test(value));
  const list = [...new Set([...secrets, ...observed])].sort((a, b) => b.length - a.length);
  for (const value of list) {
    if (!output.includes(value)) continue;
    const parts = output.split(value);
    hits += parts.length - 1;
    output = parts.join("■");
  }
  return { text: output, hits };
}
