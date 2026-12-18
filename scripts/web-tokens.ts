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
        emit(`${name}-${suffix}`, property === "lineHeight" ? `${Number((Number(resolve(field)) * size.value).toFixed(6))}px` : css(field));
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
      emit(name, shadows.map(shadow => ["offsetX", "offsetY", "blur", "spread", "color"].map(key => css(shadow[key]!)).join(" ")).join(", "));
    } else if (token.$type === "gradient") {
      const stops = value as Record<string, Value>[];
      emit(name, `linear-gradient(90deg, ${stops.map(stop => `${css(stop.color!)} ${Number(stop.position) * 100}%`).join(", ")})`);
    } else emit(name, css(token.$value));
  }
  // CSS 미디어 조건에는 var()를 쓸 수 없으므로 승인된 경계 별칭을 여기서 해석한다.
  const boundary = tokens.get("layout.menu-collapse-below");
  const responsive = boundary ? `@media (width < ${css(resolve(boundary.$value))}) {\n  .work-shell {\n    --work-menu-reserved-width: var(--layout-menu-collapsed-width);\n    --work-menu-label-opacity: 0;\n    --work-menu-label-shift: -6px;\n    --work-menu-link-margin: var(--space-related);\n    --work-menu-link-padding: 18px;\n    --work-menu-submenu-visibility: hidden;\n    --work-menu-shadow: var(--effect-menu-overlay);\n    --work-menu-duration: var(--motion-menu-transition);\n    --work-menu-short-opacity: 1;\n  }\n}\n` : "";
  return `/* design/base.tokens.json에서 생성. pnpm tokens:generate로 갱신합니다. */\n:root {\n${lines.join("\n")}\n}\n${responsive}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL("../", import.meta.url);
  const generated = tokenCss(JSON.parse(await readFile(new URL("design/base.tokens.json", root), "utf8")));
  const target = new URL("apps/web/app/tokens.css", root);
  if (process.argv.includes("--check")) {
    if (await readFile(target, "utf8") !== generated) throw new Error("웹 토큰이 원본과 다릅니다. pnpm tokens:generate를 실행하세요.");
  } else await writeFile(target, generated);
}
