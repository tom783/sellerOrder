// 앞뒤 캡처와 화면 검사가 함께 쓰는 장면. 자료는 모두 합성이다(tests/e2e/empty-states-data.ts, 지금은 2026-12-24 14:20).
import { automatic, future, unknownCounts } from "../../../../tests/e2e/dispatch-fixture.ts";
import { quietCounts, salesRows, sentBatches } from "../../../../tests/e2e/empty-states-data.ts";
import { dashboard } from "../../../../tests/e2e/fixtures.ts";
import { allRows, lowStockRow } from "../../../../tests/e2e/task-list-data.ts";

const long = "아주긴이름이한줄에다들어가지않는농업회사법인".repeat(2);
const shop = { ...dashboard.connections[0], name: "토스쇼핑", lastSuccessAt: "2026-12-24T05:15:00Z" };
const shopOf = (id, name, state, patch = {}) => ({ ...shop, id, name, state, ...patch });
const night = { ...quietCounts, automaticBatchCount: 0, automaticOrderCount: 0 };
const channels = rows => rows.map((row, index) => index < 2 ? { ...row, salesChannels: index ? null : [] } : row);
export const scenes = {
  zero: {},
  "zero-plain": { sent: [], auto: [], count: { ...night, sentTodayOrderCount: 0 } },
  "zero-two-times": { auto: [automatic[0], { ...automatic[1], scheduledAt: "2026-12-24T09:00:00Z" }] },
  "zero-dispatch-unread": { dispatch: "fail" },
  "zero-dispatch-part": { dispatch: "part" },
  "zero-status-unread": { sales: "fail", shops: "fail" },
  // 판매처의 상태 일곱 가지와, 다 모이지 않은 값·최근이 아닌 값.
  "zero-shops": { shops: [shop, shopOf("2", "인스타그램", "확인중", { lastSuccessAt: null }), shopOf("3", "카카오톡 채널", "만료임박", { credentialExpiresAt: "2026-12-27T15:00:00Z" }), shopOf("4", "네이버 밴드", "재인증필요"), shopOf("5", "자사몰", "연결실패", { lastSuccessAt: null }), shopOf("6", "옛 판매처", "해제됨"), shopOf("7", "새 판매처", "미연결")],
    sales: salesRows().map((row, index) => index === 0 ? { ...row, coverage: "partial", revenue: { ...row.revenue, stale: true } } : index === 1 ? { ...row, revenue: { ...row.revenue, stale: true } } : row) },
  "zero-empty": { shops: [], sales: [], sent: [], auto: [], count: { ...night, sentTodayOrderCount: 0 } },
  "zero-long": { shops: [long, "토스쇼핑"].flatMap((name, index) => [shopOf(`a${index}`, name, "재인증필요", { lastSuccessAt: "2026-12-22T14:15:00Z" }), shopOf(`b${index}`, name, "만료임박", { credentialExpiresAt: "2026-12-29T15:00:00Z", lastSuccessAt: null })]),
    sent: sentBatches.map(row => ({ ...row, supplierName: long, includedOrderCount: 12345 })),
    sales: salesRows().map(row => ({ ...row, productName: long, salesOptionCount: 1234, salesChannels: ["토스쇼핑", "인스타그램", long].map((name, index) => ({ salesSourceId: `${index}`, name })), revenue: { ...row.revenue, unknownAmountCount: 12345, salesAmount: { currency: "KRW", amount: 9_876_543_210 }, cancelCount: 12345 } })) },
  // 상품을 스무 개만 읽음 · 네 개만 읽음(R431). 첫 상품은 파는 판매처가 없다고 확인됐고 둘째 상품은 모른다.
  "sales-part": { salesPart: "fail", salesSize: 20, sales: channels(salesRows()) },
  "sales-part-few": { summary: "fail", salesPart: "fail", salesSize: 4, sales: channels(salesRows()) },
  cell: { items: [lowStockRow], path: "/?homeFilter=urgent" },
  unread: { summary: "fail" },
  "unread-partial": { partial: true },
  "unread-all": { summary: "fail", sales: "fail", shops: "fail" },
  checking: { partial: true, check: "checking" },
  "dispatch-unread": { count: unknownCounts, sent: [], auto: [], path: "/?homeFilter=today_dispatch" },
  "dispatch-unread-all": { count: unknownCounts, sent: [], auto: [] },
  "tasks-day": { items: allRows, unrelated: [1, 1] },
  // 23:59:30에 연 뒤 00:01까지 켜 둔다. 새로 읽은 답도 아직 어제다. 좁은 폭의 발주 요약은 접혀 있어 넓은 폭만 찍는다.
  midnight: { count: night, auto: future, path: "/?homeFilter=today_dispatch", midnight: true, least: 960 },
};
