#!/usr/bin/env bash
set -euo pipefail
if [[ ! -f Dockerfile ]]; then
  echo '::warning::서버 Dockerfile 미구현: 이미지 빌드·web/worker 기동·build-info 대조를 보류합니다.'
  echo '- 미구현: 서버 Dockerfile, 이미지 web/worker/migrate 명령, health의 SHA·빌드 시각 — 실제 이미지 검사 보류.' >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
image="sellerorder-ci:${GITHUB_SHA:?}"
contract_version=$(pnpm --filter @sellerorder/contracts exec node --input-type=module \
  -e 'import { JOB_CONTRACT_VERSION } from "./src/index.ts"; console.log(JOB_CONTRACT_VERSION)')
docker build --platform linux/amd64 --label "org.opencontainers.image.revision=$GITHUB_SHA" \
  --label "org.opencontainers.image.created=$(date -u +%FT%TZ)" \
  --label "io.sellerorder.job-contract-version=$contract_version" --tag "$image" .
test "$(docker image inspect "$image" --format '{{.Architecture}}')" = amd64
export CI_IMAGE="$image"
# 앱 명령은 같은 CI_IMAGE의 web/worker를 띄워 health SHA·Job 계약 버전을 대조해야 한다.
node scripts/ci/run-app-script.mjs ci:image-smoke
