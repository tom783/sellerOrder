// 화면 검사가 볼 장면. 검사는 눌러서 만드는 장면을 누르지 않은 모습으로 보고, 답이 끝내 오지 않는 장면은 끝나기를 기다리다 멈춰서 뺀다.
import { attach, scenes as all } from "./scenes.mjs";
export { attach };
export const scenes = Object.fromEntries(Object.entries(all).filter(([, { act, ready }]) => !act && !ready));
