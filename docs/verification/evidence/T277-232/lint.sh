#!/usr/bin/env bash
# SCENE=<장면> node docs/verification/evidence/T277-232/serve.mjs -- bash docs/verification/evidence/T277-232/lint.sh {url} <결과 폴더> <이름>=<경로>…
# 바뀐 화면을 함께 검사하고 마지막 줄만 모은다.
set -u
url=$1; out=$2; shift 2; mkdir -p "$out"
lint="$HOME/.claude/skills/design-charter/scripts/screen-lint/lint.mjs"
for item in "$@"; do node "$lint" --work --tokens design/base.tokens.json --url "$url${item#*=}" --json "$out/${item%%=*}.json" > "$out/${item%%=*}.log" 2>&1 & done; wait
for item in "$@"; do echo "${item%%=*} · $(grep -h '검사: FAIL' "$out/${item%%=*}.log" | tail -1)"; done
