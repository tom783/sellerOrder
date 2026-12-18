import { readFileSync } from "node:fs";

const before = JSON.parse(readFileSync(new URL("./home-snapshot-description-baseline.json", import.meta.url), "utf8")) as {
  sourceCommit: string;
  productPage: { description: string; asOf: string };
};
type Schema = { description?: string; properties?: Record<string, { description?: string }>; [key: string]: unknown };

// R146이 승인한 시각 설명만 되돌려 이전 고정 지문으로 나머지 계약을 대조한다.
export function beforeSnapshotDescription(name: string, schema: Schema) {
  const copy = structuredClone(schema);
  if (name === "ProductPage") {
    copy.description = before.productPage.description;
    copy.properties!.asOf!.description = before.productPage.asOf;
  }
  return copy;
}
// R147은 이 두 응답의 재동기화 설명만 보강했다. 공통 오류·필드·코드는 비교에서 그대로 둔다.
export function beforeSnapshotResponses<T extends Record<string, { description?: string }>>(responses: T): T {
  const copy = structuredClone(responses);
  for (const status of ["400", "410"]) if (copy[status]) delete copy[status].description;
  return copy;
}
