import type { DetailTask } from "./product-tasks.ts";

const delays: Record<string, { name: string; last: string; rest: string; never: string }> = {
  "order.collect": { name: "주문 수집 지연", last: "마지막으로 가져온 시각", rest: "그 뒤 주문은 아직 안 보일 수 있어요", never: "아직 한 번도 가져오지 못했어요" },
  "claim.read": { name: "클레임 확인 지연", last: "마지막으로 확인한 시각", rest: "그 뒤 취소·반품은 아직 안 보일 수 있어요", never: "아직 한 번도 확인하지 못했어요" },
  "product.list": { name: "상품 목록 확인 지연", last: "마지막으로 가져온 시각", rest: "그 뒤 바뀐 상품은 아직 안 보일 수 있어요", never: "아직 한 번도 가져오지 못했어요" },
};

export const unrelatedDelay = (target: DetailTask["target"]) => target?.scope?.kind === "read" ? delays[target.scope.readKind] : undefined;

/** 상세에서도 목록에서 본 COPY의 이름을 그대로 표시한다. */
export function unrelatedTaskTitle({ target, salesChannels, reason }: Pick<DetailTask, "target" | "salesChannels" | "reason">) {
  const delay = unrelatedDelay(target);
  if (!delay) return reason;
  const seller = salesChannels?.map(channel => channel.name).join(" · ");
  return seller ? `${seller} ${delay.name}` : delay.name;
}
