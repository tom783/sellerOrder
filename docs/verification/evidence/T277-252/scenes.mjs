// 캡처와 화면 검사가 함께 쓰는 장면. 자료는 모두 합성이고 값은 확정 그림과 같다(tests/e2e/task-kind-data.ts).
import { detailProduct, kst, others, shipping } from "../../../../tests/e2e/task-detail-data.ts";
import * as data from "../../../../tests/e2e/task-kind-data.ts";
const named = task => ({ product: detailProduct({ name: task.products[0].productName, thumbnailUrl: null }) });
const one = (task, more = {}) => ({ tasks: [task, others], ...named(task), ...more });
const when = at => ({ deadline: { kind: "shipping", when: { precision: at ? "datetime" : "date", date: "2026-12-24", at } } });
const claim = { claim: { reason: "상품이 상했어요" } };
export const scenes = {
  "sold-out": one(data.soldOutTask),
  "sold-out-custom": one({ ...data.soldOutTask, detail: { ...data.soldOutTask.detail, supplierAnswer: { ...data.soldOutTask.detail.supplierAnswer, reasonCode: "custom", reasonText: "이번 주 비가 많이 와서 수확을 못 했습니다. 다음 주 수요일부터 다시 보낼 수 있을 것 같은데 확실하지 않아서 그때 다시 연락드릴게요" } } }),
  "cancel-stopped": one(data.cancelStopped),
  "cancel-self-ship": one(data.cancelSelfShip),
  "cancel-self-ship-kept": one(data.cancelSelfShipKept),
  "cancel-unanswered": one(data.cancelUnanswered),
  "cancel-unanswered-shipping": one({ ...data.cancelUnanswered, deadline: { kind: "shipping", when: { precision: "date", date: "2026-12-26", at: null } } }),
  "cancel-undelivered": one(data.cancelUndelivered, { message: data.claimMessage }),
  "cancel-undelivered-late": one(data.cancelUndeliveredLate),
  "return-checked": one(data.returnChecked, claim),
  "return-no-photo": one({ ...data.returnChecked, detail: { ...data.returnChecked.detail, inspection: { ...data.returnChecked.detail.inspection, photoCount: 0 } } }, claim),
  "return-photo-unknown": one({ ...data.returnChecked, detail: { ...data.returnChecked.detail, inspection: { ...data.returnChecked.detail.inspection, photoCount: null } } }, claim),
  "missing-supplier": one(data.missingSupplier),
  "tracking-input": one(data.trackingInput),
  "sheet-blank": one(data.sheetBlank),
  "no-response": one(data.noResponse, { batch: data.batch }),
  "no-response-seven": one(data.noResponseSeven, { batch: data.batch }),
  "no-response-seven-open": { ...one(data.noResponseSeven, { batch: data.batch }), open: ".affected-products button" },
  "shipping-time": one({ ...shipping, ...when(kst(24, "15:00")) }),
  "shipping-date": one({ ...shipping, ...when(null) }),
  "unreadable": one({ ...data.returnChecked, deadline: null, salesChannels: null, detail: { ...data.returnChecked.detail, inspection: { state: "checked", result: "정상", photoCount: null, checkedAt: null } } }),
  "several": { tasks: [data.soldOutTask, data.cancelStopped, data.returnChecked], ...named(data.soldOutTask), ...claim, open: ".task-fold:not([data-open]) h2 button" },
  "unrelated": { tasks: [], unrelated: [data.orderDelay, data.claimDelay, data.productDelay], path: "/", open: "button.unrelated-tasks" },
  "unrelated-partial": { tasks: [], unrelated: [data.orderDelay, data.neverRead, data.claimNeverRead], unrelatedCoverage: "partial", path: "/", open: "button.unrelated-tasks" },
};
/** 제품 화면에 아직 길이 없는 부품(tests/e2e/task-fields-mount.ts). */
export const parts = ["tracking", "blank", "connection", "time-missing", "time-missing-undated"];
