"use client";
import { useTaskCheck } from "./product-tasks.ts";
import { processingTaskRead } from "./task-selection.ts";

/** 부재와 재등장은 보던 정본 대상 하나만 새 홈 기준에서 확인한다. */
export function useTaskEvidence(key: string | null, active: boolean) {
  const read = active ? processingTaskRead(key) : null;
  const { check, failed, error } = useTaskCheck({ selection: read?.selection, active: read !== null });
  const state = !active ? "idle" : check ? "ready" : failed || !read ? "failed" : "checking";
  return { check, state, error } as const;
}
