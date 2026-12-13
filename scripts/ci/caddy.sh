#!/usr/bin/env bash
set -euo pipefail
caddy_image=caddy:2.11.9-alpine
python_image=python:3.14.2-alpine
network="sellerorder-ci-${GITHUB_RUN_ID:-local}-${GITHUB_JOB:-caddy}"
containers=()
cleanup() {
  result=$?
  if (( result != 0 )); then
    for container in "${containers[@]}"; do docker logs "$container" 2>&1 || true; done
  fi
  if (( ${#containers[@]} )); then docker rm -f "${containers[@]}" >/dev/null 2>&1 || true; fi
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker run --rm -e SITE_ADDRESS=:8080 -e WEB_UPSTREAM=web:8080 -e WORKER_UPSTREAM=worker:8080 \
  -v "$PWD/infra/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$caddy_image" \
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker network create "$network" >/dev/null
for role in web worker; do
  container=$(docker run -d --network "$network" --network-alias "$role" \
    -v "$PWD/scripts/ci/caddy-fixture.py:/fixture.py:ro" "$python_image" python /fixture.py serve "$role")
  containers+=("$container")
done
proxy=$(docker run -d --network "$network" -p 127.0.0.1::8080 -e SITE_ADDRESS=:8080 \
  -e WEB_UPSTREAM=web:8080 -e WORKER_UPSTREAM=worker:8080 \
  -v "$PWD/infra/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$caddy_image" \
  caddy run --config /etc/caddy/Caddyfile --adapter caddyfile)
containers+=("$proxy")
port=$(docker inspect "$proxy" --format '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}')
curl --fail --silent --show-error --retry 20 --retry-all-errors --retry-delay 1 \
  --retry-max-time 45 --max-time 3 "http://127.0.0.1:$port/health" >/dev/null
python3 scripts/ci/caddy-fixture.py test "$port"
echo 'Caddy validate·경로/쿼리 보존·내부 경로 404·WebSocket 101/프레임 왕복 통과(합성 서버).' >> "$GITHUB_STEP_SUMMARY"
