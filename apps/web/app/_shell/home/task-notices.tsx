import type { DetailTask } from "./product-tasks.ts";

const claimNames = { return: "반품", exchange: "교환" };
/** 앞 반품이나 교환으로 받은 물건이 아직 있을 수 있다(R421). 이름은 지금 클레임이 아니라 앞 클레임의 것이고, 공급처가 없으면 판매자가 직접 받았다. */
export function priorReturnText({ detail }: DetailTask) {
  const prior = detail?.priorReturn;
  return prior && `앞 ${claimNames[prior.claimType]}으로 받은 물건이 ${prior.supplier ? `아직 ${prior.supplier.name}에 있을 수 있어요` : "있어요"}. 고객에게 보냈는지 확인해 주세요`;
}
/** 지금 연결된 공급처인데 그 발주는 연결로 보내지 않아 판매자가 직접 알려야 한다(BR-024). 조심할 일이 아니라 왜 직접 알리는지의 설명이라 까닭 글 바로 아래에 둔다(R448). */
export const OutsideConnection = ({ task }: { task: DetailTask }) => task.detail?.sentOutsideConnection === true && <p className="task-reason-note">연결로 보낸 발주가 아니라서 앱으로 알릴 수 없어요</p>;
