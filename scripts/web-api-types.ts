import { readFile, writeFile } from "node:fs/promises";
import { parse } from "yaml";
import openapiTS, { astToString, type SchemaObject } from "openapi-typescript";

// Generate the shell's read operations and their transitive components from OpenAPI.
const root = new URL("../", import.meta.url);
const source = parse(await readFile(new URL("docs/contracts/openapi.yaml", root), "utf8"));
const components: Record<string, Record<string, SchemaObject>> = {};
function include(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const match = /^#\/components\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(child);
      if (!match) throw new Error(`읽기 계약 외 참조: ${child}`);
      const section = match[1]!;
      const name = match[2]!;
      const target = source.components[section]?.[name];
      if (!target) throw new Error(`읽기 계약 참조 없음: ${child}`);
      const group = components[section] ??= {};
      if (!(name in group)) { group[name] = target; include(target); }
    } else include(child);
  }
}
const paths = Object.fromEntries([
  "/products", "/products/{productId}", "/dashboard", "/orders", "/batches", "/exceptions", "/listings", "/listing-connection-rows",
  "/home/summary", "/home/tasks", "/home/dispatches",
  "/home/product-sales",
].map(path => {
  const get = source.paths[path]?.get;
  if (!get) throw new Error(`읽기 operation 없음: GET ${path}`);
  include(get);
  return [path, { get }];
}));
const generated = `// docs/contracts/openapi.yaml의 읽기 계약. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths, components }))}`;
const target = new URL("apps/web/app/_shell/api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(target, "utf8") !== generated) throw new Error("웹 읽기 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(target, generated);
