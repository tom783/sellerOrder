import { readFile, writeFile } from "node:fs/promises";
import { parse } from "yaml";
import openapiTS, { astToString, type SchemaObject } from "openapi-typescript";

// Generate the shell's read operations and the seller order/tracking contract from OpenAPI.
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
const readPaths = [
  "/products", "/products/{productId}", "/dashboard", "/orders", "/batches", "/exceptions", "/listings", "/listing-connection-rows",
  "/home/summary", "/home/menu-summary", "/home/tasks", "/home/dispatches", "/home/products/{productId}/dispatches",
  "/home/product-sales", "/orders/{orderItemId}",
];
const trackingOperations = [
  ["/orders/{orderItemId}/tracking", "put"],
  ["/imports", "post"],
  ["/imports/{importId}", "get"],
  ["/imports/{importId}/rows/{rowId}", "put"],
  ["/imports/{importId}/commit", "post"],
] as const;
const shellOperations = [...readPaths.map(path => [path, "get"] as const), ...trackingOperations];
const paths = Object.fromEntries(shellOperations.map(([path, method]) => {
  const operation = source.paths[path]?.[method];
  if (!operation) throw new Error(`셸 operation 없음: ${method.toUpperCase()} ${path}`);
  include(operation);
  return [path, { [method]: operation }];
}));
const generated = `// docs/contracts/openapi.yaml의 셸 조회·송장 입력 계약. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths, components }))}`;
const target = new URL("apps/web/app/_shell/api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(target, "utf8") !== generated) throw new Error("웹 셸 조회·송장 입력 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(target, generated);

// 거래·수불 계약은 셸 계약과 별도 생성 파일로 제공한다.
const tradeComponents: Record<string, Record<string, SchemaObject>> = {};
function includeTrade(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const match = /^#\/components\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(child);
      if (!match) throw new Error(`거래 계약 외 참조: ${child}`);
      const section = match[1]!;
      const name = match[2]!;
      const target = source.components[section]?.[name];
      if (!target) throw new Error(`거래 계약 참조 없음: ${child}`);
      const group = tradeComponents[section] ??= {};
      if (!(name in group)) { group[name] = target; includeTrade(target); }
    } else includeTrade(child);
  }
}
const tradePathNames = Object.keys(source.paths as Record<string, unknown>).filter(path =>
  path.startsWith("/trade-connections") || path.startsWith("/trade-invitations/") ||
  path.includes("/trade-invitations") ||
  path === "/sessions" || path.startsWith("/sessions/") ||
  path.startsWith("/sales-options/{optionId}/inventory") || path === "/batches/{batchId}/basic-order-file" || path === "/batches/{batchId}/delivered" ||
  path === "/batches/{batchId}/handoff-file" || path === "/batches/{batchId}/handoff-resolution" ||
  path === "/claims/{claimId}/manual-message" || path === "/claims/{claimId}/manual-delivered" ||
  path === "/claims/{claimId}/resume-delivered" || path === "/claims/{claimId}/sent-back");
if (tradePathNames.length !== 59) throw new Error(`거래 계약 경로 수를 확인하세요: ${tradePathNames.length}`);
const tradePaths = Object.fromEntries(tradePathNames.map(path => {
  const entry = source.paths[path];
  includeTrade(entry);
  return [path, entry];
}));
const generatedTrade = `// docs/contracts/openapi.yaml의 거래·수불 계약. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths: tradePaths, components: tradeComponents }))}`;
const tradeTarget = new URL("apps/web/app/_shell/trade-api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(tradeTarget, "utf8") !== generatedTrade) throw new Error("웹 거래 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(tradeTarget, generatedTrade);

// 알림 구독과 BR-022·023의 별도 계약 초안. 생성 타입은 서버 구현이나 개방을 의미하지 않는다.
const policyComponents: Record<string, Record<string, SchemaObject>> = {};
function includePolicy(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const match = /^#\/components\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(child);
      if (!match) throw new Error(`정책 계약 외 참조: ${child}`);
      const section = match[1]!;
      const name = match[2]!;
      const target = source.components[section]?.[name];
      if (!target) throw new Error(`정책 계약 참조 없음: ${child}`);
      const group = policyComponents[section] ??= {};
      if (!(name in group)) { group[name] = target; includePolicy(target); }
    } else includePolicy(child);
  }
}
const policyNames = [
  "/desktop-subscriptions", "/desktop-subscriptions/{subscriptionId}",
  "/suppliers/{supplierId}/auto-send-history", "/suppliers/{supplierId}/payout-account",
  "/suppliers/{supplierId}/payout-account/reveal", "/suppliers/{supplierId}/payout-summary",
  "/suppliers/{supplierId}/payout-completions", "/suppliers/{supplierId}/payout-completions/{completionId}",
  "/suppliers/{supplierId}/payout-completions/{completionId}/void",
];
const policyPaths = Object.fromEntries(policyNames.map(path => {
  const entry = source.paths[path];
  if (!entry) throw new Error(`정책 계약 경로 없음: ${path}`);
  includePolicy(entry);
  return [path, entry];
}));
const generatedPolicy = `// docs/contracts/openapi.yaml의 알림·송금·전환 계약 초안. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths: policyPaths, components: policyComponents }))}`;
const policyTarget = new URL("apps/web/app/_shell/policy-api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(policyTarget, "utf8") !== generatedPolicy) throw new Error("웹 정책 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(policyTarget, generatedPolicy);

// 판매자 설정의 읽기와 쓰기는 같은 계약에서 생성한다.
const sellerComponents: Record<string, Record<string, SchemaObject>> = {};
function includeSeller(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const match = /^#\/components\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(child);
      if (!match) throw new Error(`판매자 계약 외 참조: ${child}`);
      const section = match[1]!, name = match[2]!, target = source.components[section]?.[name];
      if (!target) throw new Error(`판매자 계약 참조 없음: ${child}`);
      const group = sellerComponents[section] ??= {};
      if (!(name in group)) { group[name] = target; includeSeller(target); }
    } else includeSeller(child);
  }
}
const sellerPath = source.paths["/seller/business-name"];
if (!sellerPath) throw new Error("판매자 사업자명 경로 없음");
includeSeller(sellerPath);
const generatedSeller = `// docs/contracts/openapi.yaml의 판매자 설정 계약. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths: { "/seller/business-name": sellerPath }, components: sellerComponents }))}`;
const sellerTarget = new URL("apps/web/app/_shell/seller-api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(sellerTarget, "utf8") !== generatedSeller) throw new Error("웹 판매자 설정 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(sellerTarget, generatedSeller);

// 영속 파일 계약의 타입만 생성한다. 파일 경로 구현이나 개방을 뜻하지 않는다.
const fileComponents: Record<string, Record<string, SchemaObject>> = {};
function includeFile(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const match = /^#\/components\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(child);
      if (!match) throw new Error(`파일 계약 외 참조: ${child}`);
      const section = match[1]!, name = match[2]!, target = source.components[section]?.[name];
      if (!target) throw new Error(`파일 계약 참조 없음: ${child}`);
      const group = fileComponents[section] ??= {};
      if (!(name in group)) { group[name] = target; includeFile(target); }
    } else includeFile(child);
  }
}
const filePaths = Object.fromEntries(["/files", "/files/{fileId}", "/files/{fileId}/content", "/runner/files", "/runner/files/{fileId}", "/runner/files/{fileId}/content"].map(path => {
  const entry = source.paths[path];
  if (!entry) throw new Error(`파일 계약 경로 없음: ${path}`);
  includeFile(entry);
  return [path, entry];
}));
const generatedFile = `// docs/contracts/openapi.yaml의 파일 계약. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths: filePaths, components: fileComponents }))}`;
const fileTarget = new URL("apps/web/app/_shell/file-api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(fileTarget, "utf8") !== generatedFile) throw new Error("웹 파일 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(fileTarget, generatedFile);

// 발주 일정의 공개 계약 타입. 생성은 실제 서버 경로 개방을 뜻하지 않는다.
const dispatchComponents: Record<string, Record<string, SchemaObject>> = {};
function includeDispatch(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const match = /^#\/components\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(child);
      if (!match) throw new Error(`발주 일정 계약 외 참조: ${child}`);
      const section = match[1]!, name = match[2]!, target = source.components[section]?.[name];
      if (!target) throw new Error(`발주 일정 계약 참조 없음: ${child}`);
      const group = dispatchComponents[section] ??= {};
      if (!(name in group)) { group[name] = target; includeDispatch(target); }
    } else includeDispatch(child);
  }
}
const dispatchPathNames = ["/dispatch-calendar", "/dispatch-calendar/preview", "/dispatch-calendar/save",
  "/dispatch-supplier-change/preview", "/batches/{batchId}/dispatch-wait", "/batches/{batchId}/advance",
  "/batches/{batchId}", "/batches/{batchId}/dispatch", "/batches/dispatch", "/batches/{batchId}/cancel", "/commands/{commandId}/dispatch-results",
  "/products/{productId}/fulfillment", "/sales-options/{salesOptionId}/fulfillment", "/listings/{listingId}/mapping", "/mappings/bulk",
  "/mapping-line", "/mapping-line/confirm", "/mapping-line/change-preview", "/mapping-line/connect", "/mapping-line/unlink",
  "/products/{productId}/order-settings", "/products/{productId}/order-settings/supplier-candidates",
  "/products/{productId}/order-settings/supplier-change/preview", "/products/{productId}/order-settings/supplier-change",
  "/products/{productId}/order-settings/schedule/preview", "/products/{productId}/order-settings/schedule",
  "/products/{productId}/order-settings/option-details", "/sales-options/{salesOptionId}/supply-cost/{supplierId}"];
const dispatchPaths = Object.fromEntries(dispatchPathNames.map(path => {
  const entry = source.paths[path];
  if (!entry) throw new Error(`발주 일정 계약 경로 없음: ${path}`);
  includeDispatch(entry);
  return [path, entry];
}));
const generatedDispatch = `// docs/contracts/openapi.yaml의 발주 일정 계약. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths: dispatchPaths, components: dispatchComponents }))}`;
const dispatchTarget = new URL("apps/web/app/_shell/dispatch-api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(dispatchTarget, "utf8") !== generatedDispatch) throw new Error("웹 발주 일정 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(dispatchTarget, generatedDispatch);

// 홈 열기·안내 계약은 기존 셸 읽기와 별도로 생성한다.
const awayComponents: Record<string, Record<string, SchemaObject>> = {};
function includeAway(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "$ref" && typeof child === "string") {
      const match = /^#\/components\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(child);
      if (!match) throw new Error(`홈 안내 계약 외 참조: ${child}`);
      const section = match[1]!, name = match[2]!, target = source.components[section]?.[name];
      if (!target) throw new Error(`홈 안내 계약 참조 없음: ${child}`);
      const group = awayComponents[section] ??= {};
      if (!(name in group)) { group[name] = target; includeAway(target); }
    } else includeAway(child);
  }
}
const awayPaths = Object.fromEntries(["/home/open", "/home/away-notice", "/home/away-notice/confirm"].map(path => {
  const entry = source.paths[path];
  if (!entry) throw new Error(`홈 안내 경로 없음: ${path}`);
  includeAway(entry);
  return [path, entry];
}));
const generatedAway = `// docs/contracts/openapi.yaml의 홈 안내 계약. pnpm api:web-types로 재생성합니다.\n${astToString(await openapiTS({ openapi: source.openapi, info: source.info, paths: awayPaths, components: awayComponents }))}`;
const awayTarget = new URL("apps/web/app/_shell/away-api.generated.ts", root);
if (process.argv.includes("--check")) {
  if (await readFile(awayTarget, "utf8") !== generatedAway) throw new Error("웹 홈 안내 타입이 OpenAPI 원본과 다릅니다.");
} else await writeFile(awayTarget, generatedAway);
