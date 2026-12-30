import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { homeDispatchPageSchema, homeProductSalesPageSchema, homeSummarySchema, homeTaskPageSchema, homeTaskRowPageSchema } from "../../../../apps/web/app/_shell/home-api.ts";
import { productPageSchema } from "../../../../apps/web/app/_shell/api.ts";

const root = "https://sellerorder.invalid/openapi", ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...parse(readFileSync(new URL("../../../../docs/contracts/openapi.yaml", import.meta.url), "utf8")), $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
/** 계약(openapi.yaml)의 스키마에 맞지 않는 까닭. 빈 목록이면 맞다. */
export function schemaErrors(name: string, value: unknown): string[] {
  return errorsAt(`#/components/schemas/${name}`, value);
}

export function problemResponseErrors(name: string, value: unknown): string[] {
  return errorsAt(`#/components/responses/${name}/content/application~1problem+json/schema`, value);
}

function errorsAt(pointer: string, value: unknown): string[] {
  const validate = validators.get(pointer) ?? ajv.compile({ $ref: `${root}${pointer}` });
  validators.set(pointer, validate);
  return validate(value) ? [] : validate.errors!.map(error => `${error.instancePath} ${error.message}`);
}

const web = { HomeSummary: homeSummarySchema, HomeTaskPage: homeTaskPageSchema, HomeTaskRowPage: homeTaskRowPageSchema, HomeDispatchPage: homeDispatchPageSchema, HomeProductSalesPage: homeProductSalesPageSchema, ProductPage: productPageSchema };
/** 지금 웹이 이 응답을 거부하거나 모르는 줄로 숨기는 까닭. 빈 목록이면 모두 읽는다. */
export function webErrors(name: string, value: unknown): string[] {
  const schema = web[name as keyof typeof web];
  if (!schema) return [`웹 스키마 없음: ${name}`];
  const read = schema.safeParse(value);
  if (!read.success) return read.error.issues.map(issue => `${issue.path.join(".")} ${issue.message}`);
  return "items" in read.data ? read.data.items.flatMap((item, index) => "unsupported" in item && item.unsupported ? [`items.${index} 모르는 줄`] : []) : [];
}
