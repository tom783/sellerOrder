#!/usr/bin/env bash
# node docs/verification/evidence/T277-118/serve.mjs -- bash docs/verification/evidence/T277-229/lint.sh {url} <결과 폴더>
# 바뀐 화면을 함께 검사하고 마지막 줄만 모은다.
set -u
url=$1; out=$2; mkdir -p "$out"
lint="$HOME/.claude/skills/design-charter/scripts/screen-lint/lint.mjs"
check() { node "$lint" --work --tokens design/base.tokens.json --max-lines 0 --url "$url$2" --json "$out/$1.json" > "$out/$1.log" 2>&1; }
check home "/" & check home-product "/?product=product-1" & check products "/products" & wait
check product-detail "/products/product-1" & check products-mapping "/products/mapping" & check sales-orders "/sales/orders" & wait
check sales-batches "/sales/batches" & check settings-connections "/settings/connections" & check settings-collection "/settings/collection" & wait
for name in home home-product products product-detail products-mapping sales-orders sales-batches settings-connections settings-collection; do echo "$name · $(grep -h '검사: FAIL' "$out/$name.log" | tail -1)"; done
