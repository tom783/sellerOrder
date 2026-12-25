"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { workHref } from "../navigation.ts";
import { useHomeFilter } from "./filter-state.ts";
import { useStacked } from "./use-stacked.ts";

/**
 * 고른 칸을 열었을 때 목록이 저절로 고른 것(SCR-01, R393). product·batch·unrelated는 한 번 정하면 목록이 바뀌어도 그대로 둔다.
 * nothing은 줄은 있지만 홈 안에서 열 것이 없음, none은 고른 칸에만 줄이 없음, empty는 할 일이 정말 0건, unread는 할 일을 하나도 확인하지 못함이다.
 * reading은 목록을 읽는 중, checking은 읽었지만 서버가 아직 확인하고 있어 보일 줄이 없음이다. old는 줄을 주지 않는 옛 서버라 할 일이 있는데도 고를 줄이 없음이다. null이면 목록이 아직 말하지 않았다.
 */
export type AutoSelection = { kind: "product"; productId: string; row: string } | { kind: "batch"; batchId: string; row: string } | { kind: "unrelated" } | { kind: "nothing" | "none" | "empty" | "unread" | "reading" | "checking" | "old" };
/** 한 번 정하면 그대로 두는 것. */
const fixed = ["product", "batch", "unrelated"];
/** 검색어만 바꿔 목록을 다시 읽는 동안에는 상세 자리를 비우지 않는다. 비우면 보던 목록과 넘긴 자리가 사라진다. */
const steady = [...fixed, "nothing", "none", "empty", "old"];
type Place = { home: boolean; homeFilter: string | null };
/** 주소만으로는 어느 줄인지 정해지지 않을 때(줄을 적지 않았거나 그 줄이 없어짐) 목록이 고른 줄. asked는 그때 고른 것이라 다른 것을 고르면 쓰지 않는다. */
type SettledRow = { asked: string; row: string };
type State = Place & { unrelated: boolean; auto: AutoSelection | null; settledRow: SettledRow | null; /** 접힌 보낼 발주를 펼쳤는가. 칸을 바꿔도 남고 홈을 떠나면 접힌다. */ expanded: boolean };
const SelectionContext = createContext<{ state: State; setUnrelated: (value: boolean) => void; suggest: (choice: AutoSelection) => void; setSettledRow: (value: SettledRow) => void; setExpanded: (value: boolean) => void } | null>(null);
/** 주소에 두지 않는 선택: "상품과 무관한 할 일"과 저절로 고른 것. 고른 칸이 바뀌거나 홈을 떠나면 풀린다. */
export function HomeSelectionProvider({ children }: { children: ReactNode }) {
  const home = usePathname() === "/", { homeFilter } = useHomeFilter();
  const [state, setState] = useState<State>({ home, homeFilter, unrelated: false, auto: null, settledRow: null, expanded: false });
  if (state.home !== home || state.homeFilter !== homeFilter) setState({ home, homeFilter, unrelated: false, auto: null, settledRow: null, expanded: home && state.expanded });
  const setUnrelated = useCallback((unrelated: boolean) => setState(value => ({ ...value, unrelated })), []);
  const suggest = useCallback((choice: AutoSelection) => setState(value => value.auto && (value.auto.kind === choice.kind || (choice.kind === "reading" ? steady : fixed).includes(value.auto.kind)) ? value : { ...value, auto: choice }), []);
  const setSettledRow = useCallback((settledRow: SettledRow) => setState(value => ({ ...value, settledRow })), []);
  const setExpanded = useCallback((expanded: boolean) => setState(value => ({ ...value, expanded })), []);
  return <SelectionContext.Provider value={{ state, setUnrelated, suggest, setSettledRow, setExpanded }}>{children}</SelectionContext.Provider>;
}
/**
 * 가운데 목록에서 고른 것. 직접 누른 상품과 발주서는 주소의 product·batch와 row에 두어 새로고침·뒤로 가기·새 탭에서 다시 열린다.
 * 저절로 고른 것은 적지 않는다. 적으면 뒤로 가기 이력이 늘고 다른 메뉴의 링크에도 누르지 않은 상품이 따라간다.
 */
export function useHomeSelection() {
  const context = useContext(SelectionContext);
  if (!context) throw new Error("홈에서 고른 줄의 상태가 필요합니다.");
  const search = useSearchParams(), router = useRouter(), stacked = useStacked();
  const { state, setUnrelated, suggest, setSettledRow } = context;
  const product = search.get("product"), batch = product === null && state.home ? search.get("batch") : null, picked = product !== null || batch !== null;
  const open = !stacked && !picked && !state.unrelated && state.homeFilter !== "today_dispatch", auto = open ? state.auto : null;
  const productId = product ?? (auto?.kind === "product" ? auto.productId : null), batchId = batch ?? (auto?.kind === "batch" ? auto.batchId : null);
  const row = picked ? search.get("row") : auto?.kind === "product" || auto?.kind === "batch" ? auto.row : null;
  const asked = JSON.stringify([productId, batchId, row]), settled = state.settledRow?.asked === asked ? state.settledRow.row : null;
  return {
    productId, batchId,
    /** 고른 줄(rowKey). 목록의 고른 표시와 상세에서 펼치는 일이 이 값 하나를 쓴다. */
    row: settled ?? row,
    /** 목록이 고른 줄을 정했거나 정할 수 없음을 안다. 그 전에는 row가 바뀔 수 있다. */
    rowSettled: settled !== null || state.auto !== null && state.auto.kind !== "reading",
    settleRow: useCallback((value: string) => setSettledRow({ asked, row: value }), [asked, setSettledRow]),
    unrelated: !picked && (state.unrelated || auto?.kind === "unrelated"),
    /** 상세가 옆에 있는 폭에서 아직 열 것을 정하지 않았거나 열 것이 없다. 다른 것으로 채우지 않고 비워 둔다. */
    blank: open && (state.auto === null || ["nothing", "none", "reading", "checking"].includes(state.auto.kind)),
    /** 목록을 읽거나 확인하고 있어 아직 무엇을 열지 모른다. */
    waiting: state.auto === null || state.auto.kind === "reading" || state.auto.kind === "checking",
    /** 가운데 목록의 형편. 상세 자리에 판매처 상태와 판매 현황을 보일지 이 값으로 정한다. */
    listed: state.auto?.kind ?? null,
    /** 고른 것을 풀면 처음 화면으로 돌아가는 때. 상세가 옆에 있고 열 줄이 있으면 늘 한 줄이 열려 있어 풀 것이 없다. */
    clearable: stacked || state.auto !== null && ["empty", "unread", "none", "old"].includes(state.auto.kind),
    /** 상품과 무관한 할 일을 닫으면 다른 것이 열리는 때. 저절로 열린 것이 그 목록이면 닫아도 그대로다. */
    unrelatedClosable: state.unrelated && (stacked || state.auto?.kind !== "unrelated"),
    suggest, expanded: state.expanded, setExpanded: context.setExpanded,
    selectUnrelated: () => { setUnrelated(true); if (picked) router.replace(workHref("/", new URLSearchParams(search), null), { scroll: false }); },
    clearUnrelated: () => setUnrelated(false),
  };
}
