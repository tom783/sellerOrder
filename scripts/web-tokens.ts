import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

type Value = string | number | Value[] | { [key: string]: Value };
type Token = { $type: string; $value: Value };
export function tokenCss(source: object): string {
  const tokens = new Map<string, Token>();
  function visit(node: object, path: string[]) {
    if ("$value" in node) { tokens.set(path.join("."), node as Token); return; }
    for (const [name, child] of Object.entries(node)) if (!name.startsWith("$")) visit(child, [...path, name]);
  }
  visit(source, []);
  const variable = (path: string) => `--${path.replaceAll(".", "-")}`;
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
  for (const [path, token] of tokens) {
    const name = variable(path);
    const value = resolve(token.$value);
    if (token.$type === "typography") {
      for (const [property, field] of Object.entries(value as Record<string, Value>)) {
        const suffix = property.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
        const size = resolve((value as Record<string, Value>).fontSize!) as { value: number };
        lines.push(`  ${name}-${suffix}: ${property === "lineHeight" ? `${Number((Number(field) * size.value).toFixed(6))}px` : css(field)};`);
      }
    } else if (token.$type === "fontFamily") {
      lines.push(`  ${name}: ${(value as string[]).map(font => font === "sans-serif" ? font : JSON.stringify(font)).join(", ")};`);
    } else if (token.$type === "shadow") {
      const shadows = (Array.isArray(value) ? value : [value]) as Record<string, Value>[];
      lines.push(`  ${name}: ${shadows.map(shadow => ["offsetX", "offsetY", "blur", "spread", "color"].map(key => css(shadow[key]!)).join(" ")).join(", ")};`);
    } else if (token.$type === "gradient") {
      const stops = value as Record<string, Value>[];
      lines.push(`  ${name}: linear-gradient(90deg, ${stops.map(stop => `${css(stop.color!)} ${Number(stop.position) * 100}%`).join(", ")});`);
    } else lines.push(`  ${name}: ${css(token.$value)};`);
  }
  return `/* design/base.tokens.json에서 생성. pnpm tokens:generate로 갱신합니다. */\n:root {\n${lines.join("\n")}\n}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL("../", import.meta.url);
  const generated = tokenCss(JSON.parse(await readFile(new URL("design/base.tokens.json", root), "utf8")));
  const target = new URL("apps/web/app/tokens.css", root);
  if (process.argv.includes("--check")) {
    if (await readFile(target, "utf8") !== generated) throw new Error("웹 토큰이 원본과 다릅니다. pnpm tokens:generate를 실행하세요.");
  } else await writeFile(target, generated);
}
