// 앞뒤 캡처와 화면 검사가 함께 쓰는 장면. 자료는 모두 합성이다(tests/e2e/empty-states-data.ts, 지금은 2026-12-24 14:20).
import { automatic, future, unknownCounts } from "../../../../tests/e2e/dispatch-fixture.ts";
import { quietCounts, salesRows, sentBatches } from "../../../../tests/e2e/empty-states-data.ts";
import { allRows, lowStockRow } from "../../../../tests/e2e/task-list-data.ts";

const long = "아주긴이름이한줄에다들어가지않는농업회사법인".repeat(2);
const night = { ...quietCounts, automaticBatchCount: 0, automaticOrderCount: 0 };
export const scenes = {
  zero: {},
  "zero-plain": { sent: [], auto: [], count: { ...night, sentTodayOrderCount: 0 } },
  "zero-two-times": { auto: [automatic[0], { ...automatic[1], scheduledAt: "2026-12-24T09:00:00Z" }] },
  "zero-dispatch-unread": { dispatch: "fail" },
  "zero-long": { sent: sentBatches.map(row => ({ ...row, supplierName: long, includedOrderCount: 12345 })),
    sales: salesRows().map(row => ({ ...row, productName: long, salesOptionCount: 1234, salesChannels: ["토스쇼핑", "인스타그램", long].map((name, index) => ({ salesSourceId: `${index}`, name })), revenue: { ...row.revenue, unknownAmountCount: 12345, salesAmount: { currency: "KRW", amount: 9_876_543_210 }, cancelCount: 12345 } })) },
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
