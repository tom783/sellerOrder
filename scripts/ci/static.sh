#!/usr/bin/env bash
set -euo pipefail
snapshot=$(mktemp -d)
trap 'rm -rf "$snapshot"' EXIT
git archive HEAD | tar -x -C "$snapshot"
# 파일 이름 변경·추가 때 검사 목록이 뒤처지지 않도록 전체 워크플로를 자동 탐색한다.
docker run --rm -v "$PWD:/repo:ro" -w /repo rhysd/actionlint:1.7.12 -shellcheck=
docker run --rm -v "$snapshot:/repo:ro" zricethezav/gitleaks:v8.30.1 dir /repo --redact --no-banner
if [[ -f Dockerfile ]]; then
  docker run --rm -i hadolint/hadolint:v2.16.1 < Dockerfile
else
  echo '- 미구현: Dockerfile — Dockerfile lint 보류.' >> "$GITHUB_STEP_SUMMARY"
fi
