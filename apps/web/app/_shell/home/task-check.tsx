"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

/**
 * 목록이 웹이 모르는 종류의 할 일을 받았는지. 받았으면 요약 띠와 메뉴의 할 일 수를 "확인 못 함"으로 바꾼다.
 * 메뉴는 홈을 떠난 뒤 새 기준으로 요약을 읽으므로, 다음 기준의 목록에서 모르는 종류가 없는 것을 볼 때까지 남긴다.
 */
const TaskCheckContext = createContext<{ unknownTasks: boolean; reportTasks: (snapshot: string, unknown: boolean) => void; listNews: ListNews; setListNews: (news: ListNews) => void } | null>(null);
/**
 * 가운데 목록이 이번에 읽고 나서 확인하지 못했다고 소리로 알렸는지. reading은 아직 읽는 중, said는 알렸음, quiet는 알릴 것이 없었음이다.
 * 상세는 같은 읽기의 실패를 두 번 들려주지 않게 이 값을 본다(R470). 목록이 늘 함께 보일 때의 규칙이라, 상세가 목록을 가리는 창이 되면(T277-234) 다시 본다.
 */
export type ListNews = "reading" | "said" | "quiet";
export function HomeTaskCheckProvider({ children }: { children: ReactNode }) {
  const [unknownSnapshot, setUnknownSnapshot] = useState<string | null>(null);
  const [listNews, setListNews] = useState<ListNews>("quiet");
  const reportTasks = useCallback((snapshot: string, unknown: boolean) => setUnknownSnapshot(previous => unknown ? snapshot : previous === snapshot ? previous : null), []);
  return <TaskCheckContext.Provider value={{ unknownTasks: unknownSnapshot !== null, reportTasks, listNews, setListNews }}>{children}</TaskCheckContext.Provider>;
}
export function useHomeTaskCheck() {
  const context = useContext(TaskCheckContext);
  if (!context) throw new Error("할 일 확인 상태가 필요합니다.");
  return context;
}
/** 목록이 자기 형편을 알린다. 목록이 없어지면 알린 것도 없다. */
export function useListNews(news: ListNews) {
  const { setListNews } = useHomeTaskCheck();
  useEffect(() => { setListNews(news); }, [news, setListNews]);
  useEffect(() => () => setListNews("quiet"), [setListNews]);
}
