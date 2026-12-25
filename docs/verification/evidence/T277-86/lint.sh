#!/usr/bin/env bash
# node docs/verification/evidence/T277-118/serve.mjs -- bash docs/verification/evidence/T277-86/lint.sh {url} <결과 폴더>
# 바뀐 화면을 함께 검사하고 마지막 줄만 모은다.
set -u
url=$1; out=$2; mkdir -p "$out"
lint="$HOME/.claude/skills/design-charter/scripts/screen-lint/lint.mjs"
check() { node "$lint" --work --tokens design/base.tokens.json --max-lines 0 --url "$url$2" --json "$out/$1.json" > "$out/$1.log" 2>&1; }
check home "/" & check home-urgent "/?homeFilter=urgent" & check home-dispatch "/?homeFilter=today_dispatch" & wait
check home-remaining "/?homeFilter=remaining_todos" & check home-product "/?homeFilter=urgent&product=product-1" & check products "/products" & wait
for name in home home-urgent home-dispatch home-remaining home-product products; do echo "$name · $(grep -h '검사: FAIL' "$out/$name.log" | tail -1)"; done
