import { describe, expect, it } from "vitest";
import type { components } from "./api.generated.ts";
import { homeTaskPageSchema, homeTaskRowPageSchema } from "./home-api.ts";
import { snapshot, taskPage } from "../../../../packages/server/test/fixtures/home-filter.ts";
import { resumeNotice, sendBack } from "../../../../packages/server/test/fixtures/claim-followup.ts";
import { asOf, known } from "../../../../packages/server/test/fixtures/work-read.ts";

type S = components["schemas"];
// T277-168: 클레임이 끝난 뒤의 할 일을 내는 서버가 먼저 켜져도 지금 홈이 목록을 거부하지 않는지 본다.
describe("클레임이 끝난 뒤의 두 할 일", () => {
  it("할 일 페이지가 두 줄을 그대로 읽고 나머지 줄도 남긴다", () => {
    const before = taskPage("all"), added = [resumeNotice, sendBack, { ...sendBack, id: "task-masked", detail: { ...sendBack.detail, recipientMasked: null } }] satisfies S["HomeTask"][];
    const page: S["HomeTaskPage"] = { ...before, items: [...added, ...before.items.slice(added.length)] };
    const parsed = homeTaskPageSchema.parse(page);
    expect(parsed.items).toHaveLength(before.items.length);
    expect(parsed.items.slice(added.length)).toEqual(homeTaskPageSchema.parse(before).items.slice(added.length));
    expect(parsed.items.slice(0, 3)).toMatchObject([{ id: "task-resume", unsupported: false, badgeKind: "cancel_check", deadline: { kind: "shipping" } }, { id: "task-send-back", unsupported: false, badgeKind: "return_check", deadline: null }, { id: "task-masked", unsupported: false }]);
  });
  it("앱으로 알릴 수 없는 까닭과 앞 물건의 값이 와도 줄을 그대로 읽는다 (T277-285)", () => {
    const before = taskPage("all"), outside = { ...resumeNotice, detail: { ...resumeNotice.detail, sentOutsideConnection: true } } satisfies S["HomeTask"];
    const { recipientMasked: _, ...rest } = sendBack.detail!; void _;
    const collection = { ...sendBack, id: "task-collection", processingAction: "claim_confirmation", target: { ...sendBack.target, kind: "claim", id: "claim-2" }, badgeKind: "return_check",
      detail: { ...rest, claimTask: "collection_notice", claimState: "판매자회수안내대기", sentOutsideConnection: true, priorReturn: { claimType: "return", supplier: rest.supplier! } } } satisfies S["HomeTask"];
    const parsed = homeTaskPageSchema.parse({ ...before, items: [outside, collection, ...before.items.slice(2)] } satisfies S["HomeTaskPage"]);
    expect(parsed.items).toHaveLength(before.items.length);
    expect(parsed.items.slice(0, 2)).toMatchObject([{ id: "task-resume", unsupported: false }, { id: "task-collection", unsupported: false }]);
  });
  it("표시줄 페이지도 두 할 일의 배지를 읽는다", () => {
    const row = (id: string, badge: S["HomeTaskBadge"]) => ({ id, kind: "product", group: "stock_claim", displayName: "사과", representativeProductId: id, productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, badge }) satisfies S["HomeTaskRow"];
    const page: S["HomeTaskRowPage"] = { items: [row("p1", { kind: "cancel_check", multipleKinds: false, deadline: resumeNotice.deadline!, claim: resumeNotice.claim! }), row("p2", { kind: "return_check", multipleKinds: false, deadline: null, claim: sendBack.claim! })],
      asOf, nextCursor: null, hasMore: false, snapshot, view: "rows", filter: "all", coverage: "complete", total: known(2), groupCounts: { stock_claim: known(2) }, dispatchFold: null };
    expect(homeTaskRowPageSchema.parse(page).items).toMatchObject([{ unsupported: false, badge: { kind: "cancel_check" } }, { unsupported: false, badge: { kind: "return_check" } }]);
  });
});
