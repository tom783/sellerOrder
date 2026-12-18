import type { components, operations } from "../../../../apps/web/app/_shell/api.generated.ts";
import { asOf, legacyPage } from "./work-read.ts";

type Schema = components["schemas"];
export const connectionSummary = { totalCount: 3, asOf, snapshot: "connection-snapshot-one" } satisfies Schema["ListingConnectionSummary"];
export const connectionRows = [
  { id: "connection-row-one", salesSourceId: "source-a", salesChannel: "동일 표시 이름", identity: { kind: "external_product_id", externalProductId: "external-1", productNameRaw: null, optionText: "블랙/L" },
    displayProductName: "합성 상품", memberCount: 3, mappingStates: ["발견됨", "연결됨", "재확인필요"], waitingOrderCount: 4 },
  { id: "connection-row-two", salesSourceId: "source-a", salesChannel: "동일 표시 이름", identity: { kind: "product_name", externalProductId: null, productNameRaw: "합성 직접 상품", optionText: "" },
    displayProductName: "합성 직접 상품", memberCount: 2, mappingStates: ["제안있음"], waitingOrderCount: 1 },
  { id: "connection-row-three", salesSourceId: "source-b", salesChannel: "동일 표시 이름", identity: { kind: "external_product_id", externalProductId: "external-1", productNameRaw: null, optionText: "블랙/L" },
    displayProductName: "다른 판매처 상품", memberCount: 1, mappingStates: ["발견됨"], waitingOrderCount: 0 },
] satisfies Schema["ListingConnectionRow"][];
export const connectionPage = { items: connectionRows.slice(0, 2), nextCursor: "connection-next-page", hasMore: true, asOf, connectionSummary } satisfies Schema["ListingConnectionRowPage"];
export const connectionLastPage = { ...connectionPage, items: connectionRows.slice(2), nextCursor: null, hasMore: false } satisfies Schema["ListingConnectionRowPage"];
export const connectionProductPage = { ...legacyPage, connectionSummary } satisfies Schema["ProductPage"];
export const emptyConnectionPage = { items: [], nextCursor: null, hasMore: false, asOf, connectionSummary: { ...connectionSummary, totalCount: 0 } } satisfies Schema["ListingConnectionRowPage"];
export const connectionQuery = { limit: 2, snapshot: connectionSummary.snapshot } satisfies NonNullable<operations["listListingConnectionRows"]["parameters"]["query"]>;

// R153의 독립 수명 계약 입력이며 실제 저장/정리 구현이 아니다. 시간은 최초 DB asOf부터 센다.
export const connectionRetention = {
  review: "R153", basis: "initial_db_asOf", lifetimeSeconds: 900,
  extendsOnRead: false, extendsOnPage: false, extendsOnReplay: false,
  tombstoneSecondsAfterExpiry: 86400,
  homeShared: ["initial_db_asOf", "initial_mvcc"],
  lifetimeIndependent: true, expirationEvidenceIndependent: true, cleanupIndependent: true,
  scopeMismatch: { status: 400, code: "INVALID_CURSOR" },
  knownExpired: { status: 410, code: "CURSOR_EXPIRED" },
  unknownAfterTombstone: { status: 400, code: "INVALID_CURSOR" },
};
export const connectionRetentionCases = [
  { name: "만료 직전 읽기", elapsedMs: 899_999, issued: true, expected: { status: 200 } },
  { name: "최초 asOf+900초 경계", elapsedMs: 900_000, issued: true, expected: { status: 410, code: "CURSOR_EXPIRED" } },
  { name: "판별 기록 마지막 밀리초", elapsedMs: 87_299_999, issued: true, expected: { status: 410, code: "CURSOR_EXPIRED" } },
  { name: "expires_at+24시간 경계", elapsedMs: 87_300_000, issued: true, expected: { status: 400, code: "INVALID_CURSOR" } },
  { name: "판별 기록 종료 이후", elapsedMs: 87_300_001, issued: true, expected: { status: 400, code: "INVALID_CURSOR" } },
  { name: "발급 근거 없는 token", elapsedMs: 900_000, issued: false, expected: { status: 400, code: "INVALID_CURSOR" } },
];

// DB Q03의 문서 수용 사례 입력. 실제 저장행/SQL/연결 명령을 실행하지 않는다.
export type ListingFact = {
  id: string; seller: string; source: string; label: string; active: boolean; permitted: boolean;
  externalId: string | null; name: string; option: string; state: Schema["MapState"]; orderIds: string[];
};
export function listingFact(overrides: Partial<ListingFact> = {}): ListingFact {
  return { id: "listing-1", seller: "seller-current", source: "source-a", label: "같은 이름", active: true, permitted: true,
    externalId: "external-1", name: "감귤", option: "", state: "발견됨", orderIds: [], ...overrides };
}
export const groupCases: { name: string; facts: ListingFact[]; total: number; members: number[] }[] = [
  { name: "같은 외부ID/옵션의 서로 다른 저장 UUID", facts: [listingFact(), listingFact({ id: "listing-2", name: "변경된 이름" })], total: 1, members: [2] },
  { name: "직접/SNS/엑셀의 외부ID 없는 동일 원문", facts: [listingFact({ externalId: null }), listingFact({ id: "listing-2", externalId: null })], total: 1, members: [2] },
  { name: "상품명 띄어쓰기 보존", facts: [listingFact({ externalId: null }), listingFact({ externalId: null, name: "감 귤" })], total: 2, members: [1, 1] },
  { name: "상품명 대소문자 보존", facts: [listingFact({ externalId: null, name: "ABC" }), listingFact({ externalId: null, name: "abc" })], total: 2, members: [1, 1] },
  { name: "상품명 NFC 정규화 안 함", facts: [listingFact({ externalId: null, name: "가" }), listingFact({ externalId: null, name: "가" })], total: 2, members: [1, 1] },
  { name: "옵션 띄어쓰기 보존", facts: [listingFact({ option: "블랙/L" }), listingFact({ option: "블랙 / L" })], total: 2, members: [1, 1] },
  { name: "옵션 대소문자 보존", facts: [listingFact({ option: "L" }), listingFact({ option: "l" })], total: 2, members: [1, 1] },
  { name: "빈 옵션 정확값", facts: [listingFact(), listingFact({ id: "listing-2" })], total: 1, members: [2] },
  { name: "발견됨/제안있음/연결됨/재확인필요 구성행 모두 보존", facts: [listingFact(), listingFact({ id: "listing-2", state: "제안있음" }), listingFact({ id: "listing-3", state: "연결됨" }), listingFact({ id: "listing-4", state: "재확인필요" })], total: 1, members: [4] },
  { name: "재확인필요만인 그룹 제외", facts: [listingFact({ state: "재확인필요" })], total: 0, members: [] },
  { name: "연결됨/재확인필요만인 그룹 제외", facts: [listingFact({ state: "연결됨" }), listingFact({ state: "재확인필요" })], total: 0, members: [] },
  { name: "같은 표시 이름의 다른 source 분리", facts: [listingFact(), listingFact({ source: "source-b" })], total: 2, members: [1, 1] },
  { name: "다른 seller 먼저 제외", facts: [listingFact(), listingFact({ seller: "seller-other" })], total: 1, members: [1] },
  { name: "외부ID 문자열과 상품명 문자열의 영역 분리", facts: [listingFact({ externalId: "감귤" }), listingFact({ externalId: null })], total: 2, members: [1, 1] },
  { name: "활성 밖 발견됨을 먼저 제외", facts: [listingFact({ active: false }), listingFact({ state: "재확인필요" })], total: 0, members: [] },
  { name: "권한 밖 제안있음을 먼저 제외", facts: [listingFact({ state: "제안있음", permitted: false }), listingFact({ state: "연결됨" })], total: 0, members: [] },
];
