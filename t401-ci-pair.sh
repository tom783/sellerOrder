#!/usr/bin/env bash
# T277-401 재기 전용. ci-pair.sh <있음|없음> <주문 수> <횟수> <main 폴더> <이 판 폴더> <socket 폴더>: 두 판의 자료를 따로 만들어 두고 한 번씩 번갈아 저장한다(main 먼저).
set -euo pipefail
stat=$1 size=$2 runs=$3 main=$4 new=$5 sock=$6; export PGUSER=sellerorder DB_VERIFY_ISOLATED=1
[ "$stat" = 없음 ] && export NOSTAT=1; rm -f /tmp/t401-ci-*
for v in main new; do
  [ $v = main ] && dir=$main || dir=$new
  (cd "$dir/packages/db" && DATABASE_URL="postgresql:///sellerorder_verify_ci$v?host=$sock&sslmode=disable" node scripts/prepare-isolated.ts)
done
printf main > /tmp/t401-ci-turn; pids=()
for v in main new; do
  [ $v = main ] && dir=$main || dir=$new
  (cd "$dir/packages/db" && export PATH="$PWD/node_modules/.bin:$PATH" TURN=$v DB_VERIFY_DATABASE_URL="postgresql:///sellerorder_verify_ci$v?host=$sock&sslmode=disable" && export DATABASE_URL="$DB_VERIFY_DATABASE_URL" && exec node scripts/t401-measure-ci.ts "$size" "$runs" 1 지금) & pids+=($!)
done
# 하나가 실패하면 다른 하나를 기다리지 않는다.
for _ in 1 2; do if ! wait -n; then kill "${pids[@]}" 2>/dev/null || true; exit 1; fi; done
