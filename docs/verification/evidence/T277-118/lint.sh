#!/usr/bin/env bash
# node serve.mjs -- bash lint.sh {url} <결과 폴더>: 화면 여섯 개를 함께 검사하고 마지막 줄만 모은다.
set -u
url=$1; out=$2; mkdir -p "$out"
lint="$HOME/.claude/skills/design-charter/scripts/screen-lint/lint.mjs"
check() { node "$lint" --work --tokens design/base.tokens.json --max-lines 0 --url "$url$2" --json "$out/$1.json" > "$out/$1.log" 2>&1; }
check home "/" & check home-product "/?product=product-1" & check products "/products" & wait
check product-detail "/products/product-1" & check sales-orders "/sales/orders" & check settings-connections "/settings/connections" & wait
for name in home home-product products product-detail sales-orders settings-connections; do echo "$name · $(grep -h '검사: FAIL' "$out/$name.log" | tail -1)"; done
