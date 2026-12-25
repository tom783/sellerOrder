import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

type Value = string | number | Value[] | { [key: string]: Value };
type Token = { $type: string; $value: Value };
export function tokenCss(source: object): string {
  const tokens = new Map<string, Token>();
  function visit(node: object, path: string[]) {
    if (!node || typeof node !== "object" || Array.isArray(node)) throw new Error(`토큰 그룹 형식 오류: ${path.join(".")}`);
    if ("$value" in node) {
      const key = path.join(".");
      if (Object.keys(node).some(name => !name.startsWith("$") || name === "$root")) throw new Error(`토큰과 그룹 경로 중복: ${key}`);
      if (!key || tokens.has(key)) throw new Error(`토큰 경로 중복: ${key}`);
      if (!("$type" in node) || typeof node.$type !== "string") throw new Error(`토큰 형식 없음: ${key}`);
      tokens.set(key, node as Token);
      return;
    }
    // 자식이 없는데 $value도 없으면 값을 빠뜨린 토큰이다. 조용히 건너뛰면 CSS에서 변수가 사라진다.
    if (!Object.keys(node).some(name => name === "$root" || !name.startsWith("$"))) throw new Error(`토큰 값 없음: ${path.join(".")}`);
    for (const [name, child] of Object.entries(node)) {
      if (name === "$root") {
        if (!child || typeof child !== "object" || !("$value" in child)) throw new Error(`$root 토큰 형식 오류: ${path.join(".")}`);
        visit(child, path);
      } else if (!name.startsWith("$")) visit(child, [...path, name]);
    }
  }
  visit(source, []);
  const variable = (path: string) => `--${path.replaceAll(".", "-")}`;
  function validateReferences(value: Value, chain: string[]) {
    if (typeof value === "string" && /^\{[^}]+\}$/.test(value)) {
      const path = value.slice(1, -1);
      const token = tokens.get(path);
      if (!token) throw new Error(`토큰 참조 없음: ${value}`);
      if (chain.includes(path)) throw new Error(`토큰 순환 참조: ${[...chain, path].join(" → ")}`);
      validateReferences(token.$value, [...chain, path]);
    } else if (value && typeof value === "object") {
      for (const field of Object.values(value)) validateReferences(field, chain);
    }
  }
  for (const [path, token] of tokens) validateReferences(token.$value, [path]);
  function resolve(value: Value): Value {
    if (typeof value === "string" && /^\{[^}]+\}$/.test(value)) {
      const token = tokens.get(value.slice(1, -1));
      if (!token) throw new Error(`토큰 참조 없음: ${value}`);
      return resolve(token.$value);
    }
    return value;
  }
  function css(value: Value): string {
    if (typeof value === "string" && /^\{[^}]+\}$/.test(value)) return `var(${variable(value.slice(1, -1))})`;
    if (typeof value === "string" || typeof value === "number") return String(value);
    if (Array.isArray(value)) throw new Error("복합 토큰은 형식별 변환이 필요합니다.");
    if ("unit" in value) return `${value.value}${value.unit}`;
    if ("hex" in value) {
      const alpha = typeof value.alpha === "number" ? value.alpha : 1;
      return alpha === 1 ? String(value.hex) : `color-mix(in srgb, ${value.hex} ${alpha * 100}%, transparent)`;
    }
    throw new Error(`지원하지 않는 토큰: ${JSON.stringify(value)}`);
  }
  const lines: string[] = [];
  const emitted = new Set<string>();
  function emit(name: string, value: string) {
    if (emitted.has(name)) throw new Error(`CSS 변수 이름 중복: ${name}`);
    emitted.add(name);
    lines.push(`  ${name}: ${value};`);
  }
  for (const [path, token] of tokens) {
    const name = variable(path);
    const value = resolve(token.$value);
    if (token.$type === "typography") {
      for (const [property, field] of Object.entries(value as Record<string, Value>)) {
        const suffix = property.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
        const size = resolve((value as Record<string, Value>).fontSize!) as { value: number };
        if (property !== "lineHeight") { emit(`${name}-${suffix}`, css(field)); continue; }
        const ratio = resolve(field);
        if (typeof ratio !== "number" || !Number.isFinite(ratio)) throw new Error(`줄 높이는 글자 크기에 곱하는 수여야 합니다: ${path}`);
        emit(`${name}-${suffix}`, `${Number((ratio * size.value).toFixed(6))}px`);
      }
    } else if (token.$type === "duration") {
      const duration = value as Record<string, Value>;
      if (!duration || Array.isArray(duration) || !["ms", "s"].includes(String(duration.unit)) || typeof duration.value !== "number" || !Number.isFinite(duration.value) || duration.value < 0) throw new Error(`duration 형식 오류: ${path}`);
      emit(name, css(token.$value));
    } else if (token.$type === "cubicBezier") {
      if (!Array.isArray(value) || value.length !== 4 || !value.every(field => typeof field === "number" && Number.isFinite(field)) || [value[0], value[2]].some(field => Number(field) < 0 || Number(field) > 1)) throw new Error(`cubicBezier 형식 오류: ${path}`);
      emit(name, typeof token.$value === "string" ? css(token.$value) : `cubic-bezier(${value.join(", ")})`);
    } else if (token.$type === "fontFamily") {
      emit(name, (value as string[]).map(font => font === "sans-serif" ? font : JSON.stringify(font)).join(", "));
    } else if (token.$type === "shadow") {
      const shadows = (Array.isArray(value) ? value : [value]) as Record<string, Value>[];
      if (shadows.some(shadow => "inset" in (resolve(shadow) as Record<string, Value>))) throw new Error(`안쪽 그림자(inset)는 지원하지 않습니다: ${path}`);
      emit(name, shadows.map(shadow => ["offsetX", "offsetY", "blur", "spread", "color"].map(key => css(shadow[key]!)).join(" ")).join(", "));
    } else if (token.$type === "gradient") {
      const stops = value as Record<string, Value>[];
      emit(name, `linear-gradient(90deg, ${stops.map(stop => `${css(stop.color!)} ${Number(stop.position) * 100}%`).join(", ")})`);
    } else emit(name, css(token.$value));
  }
  return `/* design/base.tokens.json에서 생성. 손으로 고치지 말고 pnpm tokens:generate로 갱신합니다. */\n:root {\n${lines.join("\n")}\n}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL("../", import.meta.url);
  const generated = tokenCss(JSON.parse(await readFile(new URL("design/base.tokens.json", root), "utf8")));
  const target = new URL("apps/web/app/tokens.css", root);
  if (process.argv.includes("--check")) {
    if (await readFile(target, "utf8") !== generated) throw new Error("웹 토큰이 원본과 다릅니다. pnpm tokens:generate를 실행하세요.");
  } else await writeFile(target, generated);
}
