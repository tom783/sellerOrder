import { describe, expect, it } from "vitest";
import { HomeReadModel, type HomeReadInput } from "./home-read-model.ts";
import { orderCollectionDelayed, claimReadDelayed } from "../test/fixtures/home-task-target-scope.ts";
import { asOf } from "../test/fixtures/work-read.ts";
import { connectionSummary, dispatchFacts, dispatchPage, partialSummary, snapshot, summary, taskFacts, urgentTasks } from "../test/fixtures/home-filter.ts";

// The source authorization/DB/snapshot provider is deliberately outside this pure projection test.
const input = (): HomeReadInput => ({ snapshot, asOf, taskCoverage: "complete", dispatchCoverage: "complete", taskAsOf: asOf, dispatchAsOf: asOf, taskStale: false, dispatchStale: false, connectionSummary,
  tasks: taskFacts.filter(fact => fact.seller === "current" && fact.permitted && fact.active && fact.actionable).map(fact => ({ task: fact.task, affectedIds: Array.from({ length: fact.task.affectedCount }, (_, i) => `${fact.task.id}-affected-${i}`) })),
  dispatches: dispatchFacts.filter(fact => fact.seller === "current" && fact.permitted).map(fact => ({ batch: fact.row.batch, sendMode: fact.row.sendMode!, deliveryMethod: "unknown", orders: fact.orders })),
});
describe("홈 전체 모집단 순수 집계 · 승인 #95 fixture 재사용", () => {
  it("처리 줄 중복·긴급 배타 귀속·종류 합계를 전체125상품 근거에서 계산한다", () => {
    const model = new HomeReadModel(input());
    expect(model.summary()).toEqual(summary);
    expect(model.tasks).toHaveLength(255);
    expect(model.taskRows("urgent")).toHaveLength(127);
    expect(model.taskRows("remaining_todos")).toHaveLength(128);
    expect(model.tasks.find(row => row.id === urgentTasks[0]!.id)?.affectedCount).toBe(5);
    for (const filter of ["urgent", "remaining_todos", "today_dispatch"] as const) expect(model.productMembership(filter).size).toBe(125);
    expect(model.productMembership("urgent").has("p000")).toBe(true);
    expect(model.productMembership("remaining_todos").has("p000")).toBe(true);
  });
  it("같은 연결과 동작도 승인 read 범위가 다르면 서로 다른 처리 줄이다", () => {
    const data = input();
    data.tasks = [orderCollectionDelayed, claimReadDelayed].map(task => ({ task, affectedIds: [task.id] }));
    const model = new HomeReadModel(data);
    expect(model.summary().unrelatedRemaining.value).toBe(2);
    expect(model.taskRows("remaining_todos", "unrelated")).toHaveLength(2);
  });
  it("상품 옵션별 연관은 각각 보존하고 같은 옵션의 반복 근거만 합친다", () => {
    const data = input(); const first = data.tasks.find(row => row.task.id === urgentTasks[0]!.id)!;
    const option = { ...first.task.products[0]!, salesOptionId: "different-option", optionName: "5kg" };
    data.tasks = [...data.tasks, { ...first, task: { ...first.task, products: [option] } }];
    const model = new HomeReadModel(data);
    expect(model.taskRows("urgent").find(row => row.id === first.task.id)!.products).toHaveLength(2);
    expect(model.summary().urgent.value).toBe(127);
  });
  it("KST 경계·취소/이월/제외·SKU 중복·실제 전달 성공으로 차수를 만든다", () => {
    const data = input();
    const model = new HomeReadModel(data);
    expect(model.dispatches.map(fact => fact.row)).toEqual([...dispatchPage().items, ...dispatchPage(100).items]);
    expect(model.summary().todayDispatch).toEqual(summary.todayDispatch);
    expect(model.productMembership("today_dispatch").has("excluded")).toBe(false);
    expect(model.productMembership("today_dispatch").has("moved")).toBe(false);
    const sent = data.dispatches.find(fact => fact.batch.deliveredAt !== null)!;
    sent.batch = { ...sent.batch, state: "전달실패" };
    expect(new HomeReadModel(data).summary().todayDispatch.sent).toBe(62);
  });
  it("부분 확인에서 관측한 수를 전체0으로 쓰지 않고 dispatch 확인과 분리한다", () => {
    const data = input(); data.taskCoverage = "partial";
    expect(new HomeReadModel(data).summary()).toEqual(partialSummary);
    const empty = input(); empty.tasks = []; empty.dispatches = [];
    expect(new HomeReadModel(empty).summary().urgent.value).toBe(0);
    empty.taskCoverage = "uncollected";
    expect(new HomeReadModel(empty).summary().urgent).toMatchObject({ state: "uncollected", value: null });
  });
  it("검토 시스템 발송과 미확인 상품주문을 각각 전체에서 센다", () => {
    const data = input(), base = data.dispatches[0]!;
    const make = (id: string, count: number, sendMode: "review" | "automatic" | "unknown", deliveryMethod: "system" | "manual_file" | "self" | "unknown") => ({
      ...base, batch: { ...base.batch, id, state: "검토대기" as const, deliveredAt: null }, sendMode, deliveryMethod,
      orders: Array.from({ length: count }, (_, index) => ({ id: `${id}-${index}`, productId: "p000", included: true, moved: false })),
    });
    data.dispatches = [make("review-a", 7, "review", "system"), make("review-b", 7, "review", "system"), make("automatic", 6, "automatic", "system")];
    expect(new HomeReadModel(data).summary().todayDispatch).toMatchObject({ total: 20, toSend: 20 });
    expect(new HomeReadModel(data).reviewSendOrderCount()).toMatchObject({ state: "known", value: 14 });
    data.dispatches = [...data.dispatches, make("file", 4, "review", "manual_file")];
    expect(new HomeReadModel(data).reviewSendOrderCount()).toMatchObject({ state: "known", value: 14 });
    data.dispatches = [...data.dispatches, { ...make("sending", 9, "review", "system"), batch: { ...base.batch, id: "sending", state: "전송중", deliveredAt: null } }];
    expect(new HomeReadModel(data).reviewSendOrderCount()).toMatchObject({ state: "known", value: 14 });
    data.dispatches = [...data.dispatches, make("unknown", 1, "review", "unknown")];
    expect(new HomeReadModel(data).reviewSendOrderCount()).toMatchObject({ state: "known", value: 14 });
    expect(new HomeReadModel(data).unknownSendOrderCount()).toMatchObject({ state: "known", value: 1 });
    const duplicate = { ...make("unknown-again", 1, "unknown", "system"), orders: make("unknown", 1, "review", "unknown").orders };
    data.dispatches = [...data.dispatches, duplicate];
    expect(new HomeReadModel(data).unknownSendOrderCount()).toMatchObject({ state: "known", value: 1 });
    data.dispatches = [make("self", 1, "review", "self")];
    expect(new HomeReadModel(data).reviewSendOrderCount()).toMatchObject({ state: "known", value: 0 });
    expect(new HomeReadModel(data).unknownSendOrderCount()).toMatchObject({ state: "known", value: 0 });
    data.dispatches = [make("automatic-unknown", 3, "automatic", "unknown"), make("empty-unknown", 0, "unknown", "unknown")];
    expect(new HomeReadModel(data).reviewSendOrderCount()).toMatchObject({ state: "known", value: 0 });
    data.dispatchCoverage = "partial";
    expect(new HomeReadModel(data).reviewSendOrderCount()).toMatchObject({ state: "uncollected", value: null });
    expect(new HomeReadModel(data).unknownSendOrderCount()).toMatchObject({ state: "uncollected", value: null });
  });
  it("다른 정본 대상에 같은 읽기 ID나 다른 종류가 섞이면 공급자 오류로 닫는다", () => {
    const data = input(); const first = data.tasks[0]!;
    expect(() => new HomeReadModel({ ...data, tasks: [first, { ...first, task: { ...first.task, target: { ...first.task.target, id: "another-target" } } }] })).toThrow();
    expect(() => new HomeReadModel({ ...data, tasks: [first, { ...first, task: { ...first.task, category: "송장" } }] })).toThrow();
    expect(() => new HomeReadModel({ ...data, connectionSummary: { ...connectionSummary, asOf: "2020-01-01T00:00:00Z" } })).toThrow();
  });
});
