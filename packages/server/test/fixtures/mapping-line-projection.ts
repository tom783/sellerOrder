import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";

export const mappingLinePaths = { getMappingLine: "/mapping-line", confirmMappingLine: "/mapping-line/confirm", previewMappingLineChange: "/mapping-line/change-preview", connectMappingLine: "/mapping-line/connect", unlinkMappingLine: "/mapping-line/unlink" };
export const mappingLineSchemas = ["MappingLineKey", "MappingLineName", "MappingLineConfirmedNames", "MappingLineConnection", "MappingLinePreviousConnection", "MappingLine", "MappingLineShownNames", "MappingLineConfirm", "MappingLineTarget",
  "MappingLineImpactToken", "MappingLineChange", "MappingLineChangePreview", "MappingLineConnect", "MappingLineUnlink", "MappingLineConfirmResult", "MappingLineConnectResult", "MappingLineUnlinkResult",
  "MappingLineConflict", "MappingLineOptionSetup", "MappingLineSetupConflict", "MappingLineChanged"];
export const replacedOperations = [["/listings/{listingId}/mapping", "put", "updateMapping"], ["/listings/{listingId}/mapping", "delete", "unlinkMapping"], ["/mappings/bulk", "post", "savePreparationRows"]] as const;

/** T277-265의 추가분만 확인하고 뗀 계약. 현재 모양은 mapping-line.contract.test.ts가 검증한다. */
export function withoutMappingLine(api: ReturnType<typeof parse>) {
  deepStrictEqual(typeof api["x-mapping-line-contract"], "object");
  delete api["x-mapping-line-contract"];
  for (const path of Object.values(mappingLinePaths)) { deepStrictEqual(typeof api.paths[path], "object", path); delete api.paths[path]; }
  for (const name of mappingLineSchemas) { deepStrictEqual(typeof api.components.schemas[name], "object", name); delete api.components.schemas[name]; }
  for (const screen of ["SCR-01", "SCR-05"]) api["x-screen-operations"][screen] = api["x-screen-operations"][screen].filter((name: string) => !(name in mappingLinePaths));
  for (const [path, method, name] of replacedOperations) {
    deepStrictEqual(api.paths[path][method]["x-mapping-line-replacement"], `x-mapping-line-contract.legacy.${name}`);
    delete api.paths[path][method]["x-mapping-line-replacement"];
  }
  return api;
}
