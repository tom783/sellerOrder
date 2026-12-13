#!/usr/bin/env bash
set -euo pipefail
# Actions에는 워크플로 전체 timeout이 없으므로 모든 긴 명령이 setup의 마감을 공유한다.
remaining=$(( ${CI_DEADLINE:?공통 CI 마감이 필요합니다} - $(date +%s) ))
if (( remaining <= 0 )); then
  echo '::error::공통 15분 실행 예산을 소진했습니다.'
  exit 1
fi
exec timeout --foreground --signal=TERM --kill-after=5s "${remaining}s" "$@"
