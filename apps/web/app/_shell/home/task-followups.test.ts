import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cancelUndelivered, cancelStopped } from "../../../../../tests/e2e/task-kind-data.ts";
import * as data from "../../../../../tests/e2e/task-followup-data.ts";
import { orderRead, trackingOutside, trackingPaths } from "../../../../../tests/e2e/task-check-data.ts";
import { homeTaskSchema } from "../home-api.ts";
import { orderSchema } from "./claim-check-tasks.tsx";
import { collectionRow } from "./claim-followup-tasks.tsx";
import { soldOutStockRows } from "./low-stock.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ReadRecheck } from "./read-recheck.tsx";
import { ReadFailure } from "../api.ts";
import { taskKindView } from "./task-kinds.tsx";

/** 확정 그림이 없는 일곱 종류의 상세(T277-257). 따로 읽는 값은 아직 확인 중이다. */
const now = Date.parse("2026-12-24T14:20:00+09:00"), unread = { status: "failed" } as const, unknown = "확인 못 함", checking = "확인 중";
type Detail = NonNullable<DetailTask["detail"]>;
const read = (task: object, detail: Partial<Detail> = {}, patch: Partial<DetailTask> = {}) => { const value = homeTaskSchema.parse(task) as DetailTask; return { ...value, ...patch, detail: value.detail && { ...value.detail, ...detail } }; };
const plain = (html: string) => html.replace(/<[^>]+>/g, "").trim();
function shown(task: DetailTask, single = true, product: unknown = unread) {
  const html = renderToStaticMarkup(createElement(taskKindView(task).Body, { task, productId: task.products[0]!.productId, product: product as typeof unread, recent: unread, single, now, round: 0, fresh: false }));
  const all = (pattern: RegExp) => [...html.matchAll(pattern)].map(match => plain(match[1]!));
  return { html, reason: all(/class="task-reason"[^>]*>(.*?)<\/p>/g)[0], icon: /class="task-reason"[^>]*><span class="menu-icon menu-icon-(\S+?)"/.exec(html)![1], urgent: html.includes('class="task-reason" data-urgent'),
    note: all(/class="task-reason-note">(.*?)<\/p>/g), notices: all(/menu-icon-circle-alert"[^>]*><\/span><span>(.*?)<\/span>/g), rows: [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(row => [row[1], plain(row[2]!)]) };
}
const outside = "연결로 보낸 발주가 아니라서 앱으로 알릴 수 없어요";
const from = (name: string) => `앞 반품으로 받은 물건이 아직 ${name}에 있을 수 있어요. 고객에게 보냈는지 확인해 주세요`;

describe("확정 그림이 없는 종류의 상세(T277-257)", () => {
  it("까닭과 정보 줄이 정한 글과 순서대로이고, 서버가 없는 버튼은 없다", () => {
    const order = (name: string, option: string, number: string) => [["처리할 일", `${name} · 1건`], ["판매 옵션", option], ["판매채널", "토스쇼핑"], ["주문번호", number]];
    const supplier = (name: string) => [["공급처", name], ["연락처", unknown]];
    const option = ["판매 옵션", "오미자청 / 1L"], stock = [["지금 재고", checking], ["안전재고", checking], ["추천 발주", checking], ["추천 근거", checking], ["최근 30일 판매", unknown]];
    const waiting = [["처리할 일", "품절 · 1건"], ["판매 옵션", "찰옥수수 / 10개"], ["거래처", "강원예시식품"], ["기다리는 주문", "2건"], ["가장 이른 발송 기한", "오늘 17:00"]];
    const own = "재고가 없어요. 들어온 물건이 있으면 입고를 넣어 주세요", partner = "거래처 상품이 품절이에요. 풀리면 기다리던 주문이 다음 발주에 들어가요";
    const cases: [object, string, string, boolean, string[][]][] = [
      [data.stockSoldOut, own, "inventory", false, [option, ...stock]],
      [data.partnerSoldOut, partner, "products", true, waiting],
      [data.bothSoldOut, `${partner} 내 재고도 없어요. 들어온 물건이 있으면 입고를 넣어 주세요`, "products", true, [...waiting, ["지금 재고", checking], ["추천 발주", checking]]],
      [data.resumeNotice, "취소가 없어졌어요. 공급처에 다시 보내 달라고 알려 주세요", "sales", true, [...order("취소 확인", "한라봉 / 2kg", "TS-100281"), ...supplier("통영예시수산"), ["발송 기한", "오늘 17:00"]]],
      [data.collectionNotice, "반품 요청이 왔어요. 공급처에 회수를 안내해 주세요", "sales", false, [...order("반품 확인", "곶감 / 1kg", "TS-100219"), ...supplier("상주예시농원"), ["회수 송장", checking], ["처리 기한", "12월 26일(토) 18:00"]]],
      [data.collectionDelayed, "회수가 늦어지고 있어요. 판매처에서 처리 기한을 확인해 주세요", "sales", true, [...order("교환 확인", "곶감 / 1kg", "TS-100222"), ...supplier("상주예시농원"), ["회수 송장", checking], ["처리 기한", "오늘 18:00"]]],
      [data.sendBack, "고객이 철회했어요. 공급처에 있는 물건을 고객에게 돌려보내 주세요", "sales", false, [...order("반품 확인", "굴비 / 10마리", "TS-100284"), ...supplier("통영예시수산")]],
      [data.sendBackOwn, "판매처에서 거부됐어요. 받은 물건을 고객에게 돌려보내 주세요", "sales", false, order("교환 확인", "굴비 / 10마리", "TS-100285")],
      [data.exchangeStopped, "판매처에서 교환이 끝난 것으로 보여요. 판매처에서 확인해 주세요재발송을 멈췄어요", "sales", false, [...order("교환 확인", "굴비 / 10마리", "TS-100277"), ["판매처 상태", checking]]],
      [data.exchangeNone, "판매처에서 교환이 끝난 것으로 보여요. 판매처에서 확인해 주세요", "sales", false, [...order("교환 확인", "굴비 / 10마리", "TS-100277"), ["판매처 상태", checking]]],
    ];
    for (const [task, reason, icon, urgent, rows] of cases) {
      const value = shown(read(task)), name = (task as { id: string }).id;
      expect([value.reason, value.icon, value.urgent, value.rows], name).toEqual([reason, icon, urgent, rows]);
      expect(value.html, name).not.toMatch(/<(button|a|input|select)\b|전달함|돌려보냈어요/);
      expect(value.html.includes("보낼 문구"), name).toBe(name === "resume-notice" || name === "collection-notice");
      // 할 일이 여럿이면 상자의 이름 줄이 처리할 일을 말한다.
      expect(shown(read(task), false).rows, name).toEqual(rows.filter(([label]) => label !== "처리할 일"));
    }
  });
  it("재고 품절은 읽은 값대로 적고, 정하지 않은 안전재고와 목표는 모르는 것으로 적지 않는다", () => {
    const rows = (inventory: typeof data.emptyInventory) => Object.fromEntries(soldOutStockRows({ status: "ready", data: inventory }, unread).flatMap(row => row ? [row] : []).slice(0, -1));
    expect(rows(data.emptyInventory)).toEqual({ "지금 재고": "0개", "안전재고": "10개", "추천 발주": "30개", "추천 근거": "목표 30개 − 지금 재고 0개" });
    expect(rows(data.emptyOrdered)).toEqual({ "지금 재고": "0개", "안전재고": "10개", "추천 발주": "발주 진행 중(30개)", "추천 근거": "목표 30개 − 지금 재고 0개 · 발주 진행 중(30개)" });
    expect(rows(data.emptyUnset)).toEqual({ "지금 재고": "0개" });
    // 추천이 0인데 넣어 둔 발주가 없으면 정한 목표가 없는 것이고, 안전재고 0개는 정한 값이다.
    expect(rows({ ...data.emptyInventory, safetyStock: 0, targetStock: null, recommendation: { ...data.emptyInventory.recommendation!, quantity: 0, safetyStock: 0, targetStock: null, effectiveTarget: 0 } })).toMatchObject({ "안전재고": "0개", "추천 발주": "목표 재고를 정하면 추천 수량을 알려 드려요" });
    expect(rows({ ...data.emptyInventory, recommendation: null })).toMatchObject({ "추천 발주": "아직 알 수 없어요", "추천 근거": unknown });
    expect(soldOutStockRows(unread, unread).map(row => row && row[1])).toEqual([unknown, unknown, unknown, unknown, unknown]);
  });
  it("재고 품절에 안전재고 없이 목표만 정했으면 안전재고 줄만 없고 추천은 그대로 적는다", () => {
    const only = { ...data.emptyInventory, safetyStock: null, targetStock: 30 }, labels = (inventory: typeof only) => soldOutStockRows({ status: "ready", data: inventory }, unread).map(row => row && row[0]);
    expect(labels(only)).toEqual(["지금 재고", false, "추천 발주", "추천 근거", "최근 30일 판매"]);
    // 목표는 있는데 추천을 받지 못했으면 줄을 없애지 않고 모른다고 적는다.
    expect(labels({ ...only, recommendation: null })).toEqual(["지금 재고", false, "추천 발주", "추천 근거", "최근 30일 판매"]);
  });
  it("재고 품절의 추천이 없으면 추천 발주는 아직 알 수 없고 근거는 확인하지 못한 것이다", () => {
    for (const patch of [{}, { safetyStock: null, targetStock: 30 }, { targetStock: null }]) {
      const rows = soldOutStockRows({ status: "ready", data: { ...data.emptyInventory, recommendation: null, ...patch } }, unread);
      expect(rows.slice(2, 4), JSON.stringify(patch)).toEqual([["추천 발주", "아직 알 수 없어요"], ["추천 근거", unknown]]);
    }
  });
  it("재고 품절의 판매 옵션은 옵션이 둘 이상인 상품에만 있다", () => {
    const labels = (optionCount: number) => shown(read(data.stockSoldOut), true, { status: "ready", data: { optionCount } }).rows.map(([label]) => label);
    expect([labels(1)[0], labels(2)[0]]).toEqual(["지금 재고", "판매 옵션"]);
  });
  it("거래처 재고 품절은 기다리는 주문이 0건이면 0건이고, 모르면 모른다고 하며, 두 원인이 겹쳐도 같은 줄이 두 번 나오지 않는다", () => {
    expect(shown(read(data.partnerSoldOutIdle)).rows.slice(-1)).toEqual([["기다리는 주문", "0건"]]);
    expect(shown(read(data.partnerSoldOut, { waitingOrderCount: null, supplier: null, earliestShippingDeadline: null })).rows.slice(-2)).toEqual([["거래처", unknown], ["기다리는 주문", unknown]]);
    const labels = shown(read(data.bothSoldOut)).rows.map(([label]) => label);
    expect(new Set(labels).size).toBe(labels.length);
  });
  it("다시 보내 달라고 알리기의 기한은 발송 기한이고, 교환 재발송이면 교환 처리 기한이며, 모르면 줄이 없다(R422)", () => {
    const last = (deadline: DetailTask["deadline"]) => shown(read(data.resumeNotice, {}, { deadline })).rows.at(-1);
    const when = { precision: "date", date: "2026-12-26", at: null } as const;
    expect([last({ kind: "shipping", when }), last({ kind: "exchange_claim", when }), last(null)]).toEqual([["발송 기한", "12월 26일(토)"], ["교환 처리 기한", "12월 26일(토)"], ["연락처", unknown]]);
    // 회수의 처리 기한은 클레임의 것만이다. 발송 기한으로 채우지 않는다.
    for (const deadline of [null, { kind: "shipping", when }] as const) for (const task of [data.collectionNotice, data.collectionDelayed]) expect(shown(read(task, {}, { deadline })).rows.at(-1), task.id).toEqual(["회수 송장", checking]);
  });
  it("회수 송장은 읽었는데 없으면 줄이 없고, 읽지 못했으면 모른다고 적는다", () => {
    expect(collectionRow({ status: "ready", data: data.collecting })).toEqual(["회수 송장", "예시택배 123456789057"]);
    expect([collectionRow({ status: "ready", data: { collectionTracking: null } }), collectionRow({ status: "loading" }), collectionRow(unread)]).toEqual([false, ["회수 송장", checking], ["회수 송장", unknown]]);
  });
  it("앱으로 알릴 수 없다는 설명은 서버가 그렇다고 한 때만 까닭 바로 아래에 있고, 조심하라는 글이 아니다(R448)", () => {
    for (const task of [data.resumeNotice, data.collectionNotice, cancelUndelivered, cancelStopped, trackingOutside]) {
      const value = shown(read(task, { sentOutsideConnection: true }));
      expect([value.note, value.notices], task.id).toEqual([[outside], []]);
      expect(value.html, task.id).toMatch(/<\/p><p class="task-reason-note">[^<]*<\/p><dl/);
      for (const sentOutsideConnection of [false, null, undefined]) expect(shown(read(task, { sentOutsideConnection })).html, `${task.id} ${sentOutsideConnection}`).not.toContain(outside);
    }
    // 송장 확인은 무엇이 틀렸는지 몰라 서버의 까닭만 보일 때도 같고, 앱이 요청했거나 모르거나 직접 보낸 주문이면 없다(T277-289).
    for (const [name, task, noted] of trackingPaths) expect(shown(read(task)).note, name).toEqual(noted ? [outside] : []);
    // 회수 지연에는 계약이 이 값을 주지 않는다.
    expect(shown(read(data.collectionDelayed, { sentOutsideConnection: true })).html).not.toContain(outside);
  });
  it("앞 반품·교환의 물건은 앞 클레임의 종류와 공급처로 적고, 없거나 모르면 글이 없다(R421)", () => {
    expect(shown(read(data.collectionNoticeAgain))).toMatchObject({ note: [outside], notices: [from("강원예시식품")] });
    // 지금은 교환이어도 앞이 반품이면 반품이고, 공급처가 없으면 판매자가 직접 받은 것이다.
    expect(shown(read(data.collectionDelayed, { priorReturn: { claimType: "return", supplier: { name: "강원예시식품" } } })).notices).toEqual([from("강원예시식품")]);
    expect(shown(read(data.collectionDelayed)).notices).toEqual(["앞 교환으로 받은 물건이 있어요. 고객에게 보냈는지 확인해 주세요"]);
    for (const priorReturn of [null, undefined]) for (const task of [data.collectionNotice, data.collectionDelayed]) expect(shown(read(task, { priorReturn })).notices).toEqual([]);
  });
  it("돌려보내기는 왜 돌려보내는지 모르면 서버의 까닭을 보이고, 공급처를 모르는 것과 공급처가 없는 것을 가른다", () => {
    for (const claimState of [null, undefined, "재발송대기", "constructor"]) expect(shown(read(data.sendBack, { claimState })).reason, String(claimState)).toBe(data.sendBack.reason);
    const own = shown(read(data.sendBack, { supplier: undefined })), lost = shown(read(data.sendBack, { supplier: null }));
    expect([own.reason, own.rows.length]).toEqual(["고객이 철회했어요. 받은 물건을 고객에게 돌려보내 주세요", 4]);
    expect([lost.reason, lost.rows.slice(-2)]).toEqual(["고객이 철회했어요. 공급처에 있는 물건을 고객에게 돌려보내 주세요", [["공급처", unknown], ["연락처", unknown]]]);
    expect(shown(read(data.sendBack)).notices).toEqual(["받는 사람 정보를 가렸어요. 주소는 판매처에서 확인해 주세요"]);
    for (const recipientMasked of [false, null, undefined]) expect(shown(read(data.sendBack, { recipientMasked })).notices, String(recipientMasked)).toEqual([]);
  });
  it("주문에서 꺼낸 값에는 받는 사람이 남지 않는다", () => {
    expect(orderSchema.parse(orderRead("COMPLETED_EXCHANGE"))).toEqual({ rawState: "COMPLETED_EXCHANGE", stateRecognized: true, lastCheckedAt: "2026-12-24T04:50:00.000Z" });
  });
  it("다시 확인하기는 다시 읽을 수 있는 실패가 있을 때만 하나이고, 읽을 주소를 모르거나 권한이 없으면 없다", () => {
    const failed = (retryable: boolean, seconds = 0) => ({ value: unread, error: new ReadFailure("읽지 못함", retryable, seconds), retry: () => {} }), ready = { value: { status: "ready", data: 1 } as const, retry: () => {} };
    const buttons = (...reads: Parameters<typeof ReadRecheck>[0]["reads"]) => [...renderToStaticMarkup(createElement(ReadRecheck, { target: "stock", reads })).matchAll(/<button.*?>(.*?)<\/button>/g)].map(match => match[1]);
    expect([buttons(failed(true)), buttons(failed(true), failed(true), ready), buttons(failed(false)), buttons({ value: unread, retry: () => {} }), buttons(ready)]).toEqual([["다시 확인하기"], ["다시 확인하기"], [], [], []]);
    // 서버가 기다리라고 한 시간은 가장 긴 것을 따른다.
    expect(buttons(failed(true, 5), failed(true, 30))).toEqual(["30초 뒤 다시 확인"]);
  });
});
