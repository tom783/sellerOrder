"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { TaskRow } from "../home-api.ts";
import { workHref } from "../navigation.ts";
import { ClaimDeliveryProvider, useClaimDelivery } from "./claim-delivery-state.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { useStacked } from "./use-stacked.ts";

/**
 * 고른 칸을 열었을 때 목록이 저절로 고른 것(SCR-01, R393). product·batch·task·unrelated는 한 번 정하면 목록이 바뀌어도 그대로 둔다.
 * nothing은 줄은 있지만 홈 안에서 열 것이 없음, none은 고른 칸에만 줄이 없음, empty는 읽은 할 일이 0건(최근 값이 아닌 때도 같음), unread는 할 일을 하나도 확인하지 못함이다.
 * reading은 목록을 읽는 중, checking은 읽었지만 서버가 아직 확인하고 있어 보일 줄이 없음이다. old는 줄을 주지 않는 옛 서버라 할 일이 있는데도 고를 줄이 없음이다. null이면 목록이 아직 말하지 않았다.
 */
export type AutoSelection = { kind: "product"; productId: string; row: string } | { kind: "batch"; batchId: string; row: string } | { kind: "task"; key: string } | { kind: "unrelated" } | { kind: "nothing" | "none" | "empty" | "unread" | "reading" | "checking" | "old" };
/** 한 번 정하면 그대로 두는 것. */
const fixed = ["product", "batch", "task", "unrelated"];
/** 검색어만 바꿔 목록을 다시 읽는 동안에는 상세 자리를 비우지 않는다. 비우면 보던 목록과 넘긴 자리가 사라진다. */
const steady = [...fixed, "nothing", "none", "empty", "old"];
type Place = { home: boolean; homeFilter: string | null };
type DetailReturn = { from: string | null; to: string; chosen: boolean };
function detailReturnAt(value: DetailReturn | null, address: string, home: boolean, search: ReturnType<typeof useSearchParams>) {
  if (value === null || address === value.from) return value;
  if (address === value.to) return value.from === null ? value : { ...value, from: null };
  // 상품 선택을 풀거나 홈의 칸을 바꿔도 다음 줄을 직접 고르기 전에는 안내를 남긴다(R493).
  const picking = ["product", "row", "batch", "task", "taskDetail"].some(key => search.has(key));
  return home && !picking && !value.chosen && value.from === null ? { ...value, to: address } : null;
}
/** 주소만으로는 어느 줄인지 정해지지 않을 때(줄을 적지 않았거나 그 줄이 없어짐) 목록이 고른 줄. asked는 그때 고른 것이라 다른 것을 고르면 쓰지 않는다. */
type SettledRow = { asked: string; row: string; state: TaskRow["state"]; name?: string };
type MissedTask = { key: string | null; asOf: string; snapshot: string };
type State = Place & { unrelated: boolean; unrelatedTask: string | null; auto: AutoSelection | null; settledRow: SettledRow | null; /** 확인해 보니 없어진 할 일과 그때의 기준. 같은 기준에서는 저절로 다시 고르지 않고, 새로 확인한 목록에 다시 있으면 고른다. */ gone: { key: string; snapshot: string } | null; /** 접힌 보낼 발주를 펼쳤는가. 칸을 바꿔도 남고 홈을 떠나면 접힌다. */ expanded: boolean;
  /** 보던 할 일이 다시 읽었더니 없어졌으면 그 할 일(taskIdentity). 다시 생기거나 다른 줄을 고르거나 홈을 떠날 때까지 목록 위에 알린다(R422). */ missed: MissedTask | null;
  /** 주소로 연 할 일이 없어 사용자가 다음 일을 고르기를 기다린다(R493). */ detailReturn: DetailReturn | null };
const SelectionContext = createContext<{ state: State; setUnrelated: (value: boolean) => void; setUnrelatedTask: (key: string, unrelated: boolean) => void; suggest: (choice: AutoSelection, snapshot: string | null) => void; forget: (key: string, snapshot: string) => void; setSettledRow: (value: SettledRow) => void; setExpanded: (value: boolean) => void; miss: (missed: MissedTask | null) => void; dropAuto: () => void; setDetailReturn: (value: DetailReturn) => void; chooseAfterDetailReturn: () => void } | null>(null);
/** 주소에 두지 않는 선택: "상품과 무관한 할 일"과 저절로 고른 것. 고른 칸이 바뀌거나 홈을 떠나면 풀린다. */
export function HomeSelectionProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname(), search = useSearchParams(), home = pathname === "/", { homeFilter } = useHomeFilter();
  const address = search.size ? `${pathname}?${search}` : pathname;
  const [state, setState] = useState<State>({ home, homeFilter, unrelated: false, unrelatedTask: null, auto: null, settledRow: null, gone: null, expanded: false, missed: null, detailReturn: null });
  const returning = detailReturnAt(state.detailReturn, address, home, search);
  if (state.home !== home || state.homeFilter !== homeFilter) setState({ home, homeFilter, unrelated: false, unrelatedTask: null, auto: null, settledRow: null, gone: null, expanded: home && state.expanded, missed: home ? state.missed : null, detailReturn: returning });
  else if (returning !== state.detailReturn) setState({ ...state, detailReturn: returning });
  const setUnrelated = useCallback((unrelated: boolean) => setState(value => ({ ...value, unrelated, missed: null, detailReturn: null })), []);
  const setUnrelatedTask = useCallback((key: string, unrelated: boolean) => setState(value => {
    const unrelatedTask = unrelated ? key : null;
    return unrelatedTask === value.unrelatedTask ? value : { ...value, unrelatedTask };
  }), []);
  const suggest = useCallback((choice: AutoSelection, snapshot: string | null) => setState(value => {
    const auto: AutoSelection = choice.kind === "task" && choice.key === value.gone?.key && snapshot === value.gone.snapshot ? { kind: "nothing" } : choice;
    return value.auto && (value.auto.kind === auto.kind || (auto.kind === "reading" ? steady : fixed).includes(value.auto.kind)) ? value : { ...value, auto };
  }), []);
  const forget = useCallback((key: string, snapshot: string) => setState(value => ({ ...value, gone: { key, snapshot }, auto: value.auto?.kind === "task" && value.auto.key === key ? null : value.auto })), []);
  const setSettledRow = useCallback((settledRow: SettledRow) => setState(value => ({ ...value, settledRow })), []);
  const setExpanded = useCallback((expanded: boolean) => setState(value => ({ ...value, expanded })), []);
  const miss = useCallback((missed: MissedTask | null) => setState(value => ({ ...value, missed })), []);
  const dropAuto = useCallback(() => setState(value => ({ ...value, auto: null })), []);
  const setDetailReturn = useCallback((detailReturn: DetailReturn) => setState(value => ({ ...value, detailReturn, missed: null })), []);
  const chooseAfterDetailReturn = useCallback(() => setState(value => value.detailReturn ? { ...value, detailReturn: { ...value.detailReturn, chosen: true } } : value), []);
  return <SelectionContext.Provider value={{ state, setUnrelated, setUnrelatedTask, suggest, forget, setSettledRow, setExpanded, miss, dropAuto, setDetailReturn, chooseAfterDetailReturn }}><ClaimDeliveryProvider>{children}</ClaimDeliveryProvider></SelectionContext.Provider>;
}
/**
 * 가운데 목록에서 고른 것. 직접 누른 상품과 발주서, 할 일은 주소의 product·batch·task와 row에 두어 새로고침·뒤로 가기·새 탭에서 다시 열린다.
 * 저절로 고른 것은 적지 않는다. 적으면 뒤로 가기 이력이 늘고 다른 메뉴의 링크에도 누르지 않은 상품이 따라간다.
 */
export function useHomeSelection() {
  const context = useContext(SelectionContext);
  if (!context) throw new Error("홈에서 고른 줄의 상태가 필요합니다.");
  const search = useSearchParams(), router = useRouter(), stacked = useStacked();
  const { clear: clearDelivery } = useClaimDelivery();
  const { state, setUnrelated, suggest, forget, setSettledRow, dropAuto, setDetailReturn, chooseAfterDetailReturn } = context;
  const product = search.get("product"), batch = product === null && state.home ? search.get("batch") : null;
  const task = product === null && batch === null && state.home ? search.get("task") : null, picked = product !== null || batch !== null || task !== null;
  const address = search.size ? `/?${search}` : "/";
  const returnedFromDetail = state.home && state.detailReturn?.to === address;
  const awaitingTaskChoice = returnedFromDetail && !state.detailReturn?.chosen;
  const addressedTask = search.get("taskDetail");
  const open = !stacked && !picked && !returnedFromDetail && !state.unrelated && state.homeFilter !== "today_dispatch", auto = open ? state.auto : null;
  const productId = product ?? (auto?.kind === "product" ? auto.productId : null), batchId = batch ?? (auto?.kind === "batch" ? auto.batchId : null), taskKey = task ?? (auto?.kind === "task" ? auto.key : null);
  const unrelated = !picked && (state.unrelated || auto?.kind === "unrelated");
  const row = taskKey !== null ? taskKey : picked ? search.get("row") : auto?.kind === "product" || auto?.kind === "batch" ? auto.row : null;
  const asked = JSON.stringify([productId, batchId, taskKey, row, addressedTask]), settled = state.settledRow?.asked === asked ? state.settledRow : null;
  const close = useCallback(() => router.replace(workHref("/", new URLSearchParams(search), null), { scroll: false }), [router, search]);
  const returnFromMissingDetail = useCallback((remainingProduct: string | null) => {
    if (state.detailReturn?.from === address) return;
    const params = new URLSearchParams(search);
    params.delete("homeFilter");
    const to = workHref("/", params, remainingProduct);
    setDetailReturn({ from: address, to, chosen: false });
    router.replace(to, { scroll: false });
  }, [address, router, search, setDetailReturn, state.detailReturn]);
  return {
    productId, batchId, taskKey, addressedTask,
    returnedFromDetail, awaitingTaskChoice, returnFromMissingDetail, chooseAfterDetailReturn,
    /** 고른 줄(rowKey). 목록의 고른 표시와 상세에서 펼치는 일이 이 값 하나를 쓴다. */
    row: settled?.row ?? row,
    rowState: settled?.state,
    selectedRowName: settled?.name,
    /** 목록이 고른 줄을 정했거나 정할 수 없음을 안다. 그 전에는 row가 바뀔 수 있다. */
    rowSettled: settled !== null || state.auto !== null && state.auto.kind !== "reading",
    settleRow: useCallback((value: string, state: TaskRow["state"], name?: string) => setSettledRow({ asked, row: value, state, name }), [asked, setSettledRow]),
    unrelated,
    /** 무관한 할 일의 상세에서도 목록으로 돌아가는 줄에 고른 표시를 둔다. */
    unrelatedSelected: unrelated || taskKey !== null && taskKey === state.unrelatedTask,
    setUnrelatedTask: context.setUnrelatedTask,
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
    /** 고른 칸에서 아직 저절로 고른 적이 없거나 고른 것이 없어졌다. */
    undecided: state.auto === null,
    /** 고른 할 일이 없어졌으면 고르지 않은 것으로 되돌린다. 상세가 옆에 있으면 목록이 다시 첫 줄을 연다. */
    dropTask: useCallback((key: string, snapshot: string) => { forget(key, snapshot); if (task === key) close(); }, [forget, task, close]),
    /** 고른 상품에 할 일이 하나도 남지 않았을 때. 상세가 옆에 있으면 목록이 첫 줄을 열고, 아니면 상세를 닫는다. */
    dropProduct: useCallback(() => { dropAuto(); if (product !== null) close(); }, [dropAuto, product, close]),
    missed: state.missed, miss: context.miss,
    suggest, expanded: state.expanded, setExpanded: context.setExpanded,
    selectUnrelated: () => { clearDelivery(); setUnrelated(true); if (picked) close(); },
    /** 목록의 줄을 골랐다. */
    clearUnrelated: () => { clearDelivery(); setUnrelated(false); },
  };
}
