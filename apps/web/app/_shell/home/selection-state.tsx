"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { workHref } from "../navigation.ts";
import { useHomeFilter } from "./filter-state.ts";
import { useStacked } from "./use-stacked.ts";

/**
 * 고른 칸을 열었을 때 목록이 저절로 고른 것(SCR-01, R393). product·batch·task·unrelated는 한 번 정하면 목록이 바뀌어도 그대로 둔다.
 * nothing은 줄은 있지만 홈 안에서 열 것이 없음, empty는 보일 줄이 하나도 없음이다. null이면 아직 목록을 읽는 중이다.
 */
export type AutoSelection = { kind: "product"; productId: string; row: string } | { kind: "batch"; batchId: string; row: string } | { kind: "task"; key: string } | { kind: "unrelated" } | { kind: "nothing" } | { kind: "empty" };
type Place = { home: boolean; homeFilter: string | null };
/** 주소만으로는 어느 줄인지 정해지지 않을 때(줄을 적지 않았거나 그 줄이 없어짐) 목록이 고른 줄. asked는 그때 고른 것이라 다른 것을 고르면 쓰지 않는다. */
type SettledRow = { asked: string; row: string };
type State = Place & { unrelated: boolean; auto: AutoSelection | null; settledRow: SettledRow | null; /** 확인해 보니 없어진 할 일과 그때의 기준. 같은 기준에서는 저절로 다시 고르지 않고, 새로 확인한 목록에 다시 있으면 고른다. */ gone: { key: string; snapshot: string } | null; /** 접힌 보낼 발주를 펼쳤는가. 칸을 바꿔도 남고 홈을 떠나면 접힌다. */ expanded: boolean;
  /** 보던 할 일이 다시 읽었더니 없어졌으면 그 할 일(taskIdentity). 다시 생기거나 다른 줄을 고르거나 홈을 떠날 때까지 목록 위에 알린다(R422). */ missed: string | null };
const SelectionContext = createContext<{ state: State; setUnrelated: (value: boolean) => void; suggest: (choice: AutoSelection, snapshot: string | null) => void; forget: (key: string, snapshot: string) => void; setSettledRow: (value: SettledRow) => void; setExpanded: (value: boolean) => void; miss: (key: string | null) => void; dropAuto: () => void } | null>(null);
/** 주소에 두지 않는 선택: "상품과 무관한 할 일"과 저절로 고른 것. 고른 칸이 바뀌거나 홈을 떠나면 풀린다. */
export function HomeSelectionProvider({ children }: { children: ReactNode }) {
  const home = usePathname() === "/", { homeFilter } = useHomeFilter();
  const [state, setState] = useState<State>({ home, homeFilter, unrelated: false, auto: null, settledRow: null, gone: null, expanded: false, missed: null });
  if (state.home !== home || state.homeFilter !== homeFilter) setState({ home, homeFilter, unrelated: false, auto: null, settledRow: null, gone: null, expanded: home && state.expanded, missed: home ? state.missed : null });
  const setUnrelated = useCallback((unrelated: boolean) => setState(value => ({ ...value, unrelated, missed: null })), []);
  const suggest = useCallback((choice: AutoSelection, snapshot: string | null) => setState(value => {
    const auto: AutoSelection = choice.kind === "task" && choice.key === value.gone?.key && snapshot === value.gone.snapshot ? { kind: "nothing" } : choice;
    return value.auto && ["product", "batch", "task", "unrelated", auto.kind].includes(value.auto.kind) ? value : { ...value, auto };
  }), []);
  const forget = useCallback((key: string, snapshot: string) => setState(value => ({ ...value, gone: { key, snapshot }, auto: value.auto?.kind === "task" && value.auto.key === key ? null : value.auto })), []);
  const setSettledRow = useCallback((settledRow: SettledRow) => setState(value => ({ ...value, settledRow })), []);
  const setExpanded = useCallback((expanded: boolean) => setState(value => ({ ...value, expanded })), []);
  const miss = useCallback((missed: string | null) => setState(value => ({ ...value, missed })), []);
  const dropAuto = useCallback(() => setState(value => ({ ...value, auto: null })), []);
  return <SelectionContext.Provider value={{ state, setUnrelated, suggest, forget, setSettledRow, setExpanded, miss, dropAuto }}>{children}</SelectionContext.Provider>;
}
/**
 * 가운데 목록에서 고른 것. 직접 누른 상품과 발주서, 할 일은 주소의 product·batch·task와 row에 두어 새로고침·뒤로 가기·새 탭에서 다시 열린다.
 * 저절로 고른 것은 적지 않는다. 적으면 뒤로 가기 이력이 늘고 다른 메뉴의 링크에도 누르지 않은 상품이 따라간다.
 */
export function useHomeSelection() {
  const context = useContext(SelectionContext);
  if (!context) throw new Error("홈에서 고른 줄의 상태가 필요합니다.");
  const search = useSearchParams(), router = useRouter(), stacked = useStacked();
  const { state, setUnrelated, suggest, forget, setSettledRow, dropAuto } = context;
  const product = search.get("product"), batch = product === null && state.home ? search.get("batch") : null;
  const task = product === null && batch === null && state.home ? search.get("task") : null, picked = product !== null || batch !== null || task !== null;
  const open = !stacked && !picked && !state.unrelated && state.homeFilter !== "today_dispatch", auto = open ? state.auto : null;
  const productId = product ?? (auto?.kind === "product" ? auto.productId : null), batchId = batch ?? (auto?.kind === "batch" ? auto.batchId : null), taskKey = task ?? (auto?.kind === "task" ? auto.key : null);
  const row = taskKey !== null ? taskKey : picked ? search.get("row") : auto?.kind === "product" || auto?.kind === "batch" ? auto.row : null;
  const asked = JSON.stringify([productId, batchId, taskKey, row]), settled = state.settledRow?.asked === asked ? state.settledRow.row : null;
  const close = useCallback(() => router.replace(workHref("/", new URLSearchParams(search), null), { scroll: false }), [router, search]);
  return {
    productId, batchId, taskKey,
    /** 고른 줄(rowKey). 목록의 고른 표시와 상세에서 펼치는 일이 이 값 하나를 쓴다. */
    row: settled ?? row,
    /** 목록이 고른 줄을 정했거나 정할 수 없음을 안다. 그 전에는 row가 바뀔 수 있다. */
    rowSettled: settled !== null || state.auto !== null,
    settleRow: useCallback((value: string) => setSettledRow({ asked, row: value }), [asked, setSettledRow]),
    unrelated: !picked && (state.unrelated || auto?.kind === "unrelated"),
    /** 상세가 옆에 있는 폭에서 아직 열 것을 정하지 않았거나 열 것이 없다. 다른 것으로 채우지 않고 비워 둔다. */
    blank: open && (state.auto === null || state.auto.kind === "nothing"),
    /** 고른 것을 풀면 처음 화면으로 돌아가는 때. 상세가 옆에 있고 열 줄이 있으면 늘 한 줄이 열려 있어 풀 것이 없다. */
    clearable: stacked || state.auto?.kind === "empty",
    /** 상품과 무관한 할 일을 닫으면 다른 것이 열리는 때. 저절로 열린 것이 그 목록이면 닫아도 그대로다. */
    unrelatedClosable: state.unrelated && (stacked || state.auto?.kind !== "unrelated"),
    /** 고른 칸에서 아직 저절로 고른 적이 없거나 고른 것이 없어졌다. */
    undecided: state.auto === null,
    /** 고른 할 일이 없어졌으면 고르지 않은 것으로 되돌린다. 상세가 옆에 있으면 목록이 다시 첫 줄을 연다. */
    dropTask: useCallback((key: string, snapshot: string) => { forget(key, snapshot); if (task === key) close(); }, [forget, task, close]),
    /** 고른 상품에 할 일이 하나도 남지 않았을 때. 상세가 옆에 있으면 목록이 첫 줄을 열고, 아니면 상세를 닫는다. */
    dropProduct: useCallback(() => { dropAuto(); if (product !== null) close(); }, [dropAuto, product, close]),
    missed: state.missed, miss: context.miss,
    suggest, expanded: state.expanded, setExpanded: context.setExpanded,
    selectUnrelated: () => { setUnrelated(true); if (picked) close(); },
    /** 목록의 줄을 골랐다. */
    clearUnrelated: () => setUnrelated(false),
  };
}
