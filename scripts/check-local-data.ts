import { formatChecks, inspectLocalData } from "../apps/worker/src/local-safety.ts";

try {
  const checks = await inspectLocalData(process.env);
  console.log(formatChecks(checks));
  if (checks.some((check) => !check.ok)) {
    console.error("[LOCAL_REAL_DATA_REFUSED] 실데이터 모드 시작을 거부합니다.");
    process.exitCode = 1;
  }
} catch {
  console.error("[LOCAL_REAL_DATA_REFUSED] 점검을 완료하지 못해 실데이터 모드 시작을 거부합니다.");
  process.exitCode = 1;
}
