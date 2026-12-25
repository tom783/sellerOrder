#!/usr/bin/env bash
set -euo pipefail
# Actions에는 워크플로 전체 timeout이 없으므로 모든 긴 명령이 setup의 마감을 공유한다.
# CI_DEADLINE은 `마감 시각` 또는 `마감 시각@setup이 돈 시도 번호`다.
# 실패한 잡만 다시 돌리면 setup이 돌지 않아 옛 마감이 남는다. 그때만 이 잡의 첫 호출 시각에서 다시 계산한다.
BUDGET_SECONDS=870
now=$(date +%s)
deadline=${CI_DEADLINE:?공통 CI 마감이 필요합니다}
if [[ $deadline == *@* ]]; then
  setup_attempt=${deadline#*@}
  deadline=${deadline%@*}
  if [[ $setup_attempt != "${GITHUB_RUN_ATTEMPT:?시도 번호가 필요합니다}" ]]; then
    # 같은 잡의 다음 호출도 같은 마감을 쓴다. RUNNER_TEMP는 잡마다 비어 있다.
    saved="${RUNNER_TEMP:?}/ci-retry-deadline-$GITHUB_RUN_ATTEMPT"
    if [[ ! -s $saved ]]; then
      echo $(( now + BUDGET_SECONDS )) > "$saved"
      echo "재시도 마감: setup은 ${setup_attempt}번째, 이 잡은 ${GITHUB_RUN_ATTEMPT}번째 시도라 옛 마감 $deadline 대신 $(cat "$saved")을 쓴다." >&2
    fi
    deadline=$(cat "$saved")
  fi
fi
remaining=$(( deadline - now ))
echo "실행 마감 $deadline, 남은 ${remaining}초" >&2
if (( remaining <= 0 )); then
  echo '::error::공통 15분 실행 예산을 소진했습니다.'
  exit 1
fi
exec timeout --foreground --signal=TERM --kill-after=5s "${remaining}s" "$@"
