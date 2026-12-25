"use client";
import { useEffect, useState } from "react";
import type { ReadFailure } from "../api.ts";

/** 다음 쪽을 끝까지 저절로 이어 읽는다. 따라간 cursor가 다시 오면 끝없이 읽지 않게 멈추고 true를 돌려준다. page가 null이면 처음부터 센다. */
export function useAllPages(page: { hasMore: boolean; nextCursor: string | null } | null, { loadMore, pageStatus }: { loadMore: () => Promise<void>; pageStatus: { loading: boolean; error?: ReadFailure } }) {
  const [followed, setFollowed] = useState<string[]>([]);
  if (!page && followed.length > 0) setFollowed([]);
  const cursor = page?.hasMore && !pageStatus.loading && !pageStatus.error ? page.nextCursor : null, repeated = cursor !== null && followed.includes(cursor);
  useEffect(() => { if (cursor !== null && !repeated) { setFollowed(cursors => [...cursors, cursor]); void loadMore(); } }, [cursor, repeated, loadMore]);
  return repeated;
}
