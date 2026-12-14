/** Shared by the launcher and app; no I/O or environment reads. */
export function parseLocalTestLoginFlag(value: string | undefined): boolean {
  if (value === undefined || value === "" || value === "false") return false;
  if (value === "true") return true;
  throw new Error("LOCAL_TEST_LOGIN_ENABLED는 빈 값·true·false 중 하나여야 합니다.");
}
