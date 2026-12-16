import { readFile, writeFile } from "node:fs/promises";
import { parse } from "yaml";
import openapiTS, { astToString, type SchemaObject } from "openapi-typescript";

// Consume only these read models; the public OpenAPI contract is never changed.
const root = new URL("../", import.meta.url);
const source = parse(await readFile(new URL("docs/contracts/openapi.yaml", root), "utf8"));
const schemas: Record<string, SchemaObject> = {};
function include(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const name = child.replace("#/components/schemas/", "");
      if (name === child) throw new Error(`읽기 모델 외 참조: ${child}`);
      if (!(name in schemas)) { schemas[name] = source.components.schemas[name]; include(schemas[name]); }
    } else include(child);
  }
}
include({ $ref: "#/components/schemas/ProductPage" });
include({ $ref: "#/components/schemas/Dashboard" });
const generated = `// docs/contracts/openapi.yaml의 읽기 모델. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths: {}, components: { schemas } }))}`;
const target = new URL("apps/web/app/_shell/api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(target, "utf8") !== generated) throw new Error("웹 읽기 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(target, generated);
