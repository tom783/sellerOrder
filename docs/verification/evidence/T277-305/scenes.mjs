// T277-305의 장면. 자료는 모두 합성이다(tests/e2e/empty-states-data.ts, 지금은 2026-12-24 14:20). 찍는 법은 README.md에 있다.
import { unknownCounts } from "../../../../tests/e2e/dispatch-fixture.ts";
import { quietCounts, salesRows } from "../../../../tests/e2e/empty-states-data.ts";
import { dashboard } from "../../../../tests/e2e/fixtures.ts";
import { lowStockRow, soldOutRow } from "../../../../tests/e2e/task-list-data.ts";

const stopped = [{ ...dashboard.connections[0], name: "토스쇼핑", lastSuccessAt: "2026-12-24T04:50:00Z" }];
const sales = salesRows().map((row, index) => index < 2 ? { ...row, salesChannels: index ? [] : null } : row);
export const scenes = {
  "stale-zero": { stale: true, shops: stopped, sales },
  "stale-zero-plain": { stale: true, shops: stopped, sales, sent: [], auto: [], count: { ...quietCounts, automaticBatchCount: 0, automaticOrderCount: 0, sentTodayOrderCount: 0 } },
  "stale-zero-search": { stale: true, shops: stopped, sales, search: "수박" },
  "stale-zero-record": { stale: true, shops: stopped, sales, dispatch: "part" },
  "stale-zero-dispatch-unread": { stale: true, shops: stopped, sales, count: unknownCounts, sent: [], auto: [] },
  "stale-tasks": { stale: true, items: [soldOutRow, lowStockRow] },
  zero: { sales },
};
