import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";

const root = "https://sellerorder.invalid/openapi", ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...parse(readFileSync(new URL("../../../../docs/contracts/openapi.yaml", import.meta.url), "utf8")), $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
/** 계약(openapi.yaml)의 스키마에 맞지 않는 까닭. 빈 목록이면 맞다. */
export function schemaErrors(name: string, value: unknown): string[] {
  const validate = validators.get(name) ?? ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  validators.set(name, validate);
  return validate(value) ? [] : validate.errors!.map(error => `${error.instancePath} ${error.message}`);
}
