import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

const protectedResponses = [
  "HomeSummary", "HomeTaskPage", "HomeTaskRowPage", "HomeDispatchPage", "HomeProductDispatches",
  "ProductPage", "HomeProductSalesPage", "ListingConnectionRowPage",
];
const allowed = JSON.parse(readFileSync(new URL("./fixtures/read-mask-response-fields.json", import.meta.url), "utf8")) as Record<string, string[]>;
const { components: { schemas } } = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8")) as {
  components: { schemas: Record<string, unknown> };
};

type Schema = {
  $ref?: string;
  properties?: Record<string, unknown>;
  patternProperties?: Record<string, unknown>;
  required?: string[];
  [key: string]: unknown;
};

it("토큰 응답에 명시적으로 검토한 칸만 포함한다", () => {
  const fields = new Map<string, Set<string>>(), visited = new Set<string>();
  function visit(name: string, node: unknown, path = "") {
    if (Array.isArray(node)) { for (const part of node) visit(name, part, path); return; }
    if (typeof node !== "object" || node === null) return;
    const schema = node as Schema, found = fields.get(name)!;
    if (schema.$ref?.startsWith("#/components/schemas/")) visitSchema(schema.$ref);
    for (const key of schema.required ?? []) found.add(path + encodeURIComponent(key));
    for (const [key, child] of Object.entries(schema.properties ?? {})) {
      const field = path + encodeURIComponent(key);
      found.add(field);
      visit(name, child, field + "/");
    }
    for (const [pattern, child] of Object.entries(schema.patternProperties ?? {})) {
      const key = path + `[${encodeURIComponent(pattern)}]`;
      found.add(key);
      visit(name, child, key + "/");
    }
    for (const [key, child] of Object.entries(schema)) {
      if (["properties", "patternProperties", "required", "examples", "example"].includes(key) || key.startsWith("x-")) continue;
      visit(name, child, key === "items" || key === "prefixItems" ? path + "[]/" : path);
    }
  }
  function visitSchema(ref: string) {
    if (visited.has(ref)) return;
    visited.add(ref);
    const [name = "", ...pointer] = ref.split("/").slice(3).map(part => part.replaceAll("~1", "/").replaceAll("~0", "~"));
    let node = schemas[name], path = "";
    for (const [index, part] of pointer.entries()) {
      node = (node as Record<string, unknown> | undefined)?.[part];
      if (pointer[index - 1] === "properties") path += encodeURIComponent(part) + "/";
      else if (part === "items" || part === "prefixItems") path += "[]/";
    }
    expect(node, ref).toBeDefined();
    if (!fields.has(name)) fields.set(name, new Set());
    visit(name, node, path);
  }
  for (const name of protectedResponses) visitSchema(`#/components/schemas/${name}`);
  const actual = Object.fromEntries([...fields.keys()].sort().map(name => [name, [...fields.get(name)!].sort()]));
  expect(actual).toEqual(allowed);
});
