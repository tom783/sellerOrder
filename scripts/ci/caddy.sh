#!/usr/bin/env bash
set -euo pipefail
caddy_image=caddy:2.11.9-alpine
python_image=python:3.14.2-alpine
network="sellerorder-ci-${GITHUB_RUN_ID:-local}-${GITHUB_JOB:-caddy}"
containers=()
roles=()
network_created=false
cleanup() {
  result=$?
  if (( result != 0 )); then
    for i in "${!containers[@]}"; do
      container=${containers[$i]}
      echo "--- ${roles[$i]} 컨테이너 상태·로그 ---" >&2
      docker inspect --format '상태={{.State.Status}} 종료코드={{.State.ExitCode}} 오류={{.State.Error}}' "$container" >&2 || true
      docker logs "$container" 2>&1 || true
    done
  fi
  if (( ${#containers[@]} )); then docker rm -f "${containers[@]}" >/dev/null 2>&1 || true; fi
  if [[ $network_created == true ]]; then docker network rm "$network" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
docker run --rm -e SITE_ADDRESS=:8080 -e WEB_UPSTREAM=web:8080 -e WORKER_UPSTREAM=worker:8080 \
  -v "$PWD/infra/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$caddy_image" \
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker network create "$network" >/dev/null
network_created=true
for role in web worker; do
  container=$(docker run -d --network "$network" --network-alias "$role" \
    -v "$PWD/scripts/ci/caddy-fixture.py:/fixture.py:ro" "$python_image" python /fixture.py serve "$role")
  containers+=("$container")
  roles+=("$role")
done
proxy=$(docker run -d --network "$network" -p 127.0.0.1::8080 -e SITE_ADDRESS=:8080 \
  -e WEB_UPSTREAM=web:8080 -e WORKER_UPSTREAM=worker:8080 \
  -v "$PWD/infra/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$caddy_image" \
  caddy run --config /etc/caddy/Caddyfile --adapter caddyfile)
containers+=("$proxy")
roles+=("caddy")
port=$(docker inspect "$proxy" --format '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}')
python3 scripts/ci/caddy-fixture.py wait "$port"
python3 scripts/ci/caddy-fixture.py test "$port"
docker stop "${containers[0]}" >/dev/null
marker='synthetic-listing-name-caddy'
for uri in "/v1/home/tasks?taskSelection=$marker&limit=1" "/?task=sale%3A$marker"; do
  status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$port$uri")
  [[ $status == 502 ]] || exit 1
done
referer_path="http://127.0.0.1:$port/home"
status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
  --referer "$referer_path?task=sale%3A$marker" "http://127.0.0.1:$port/v1/home/tasks?limit=1")
[[ $status == 502 ]] || exit 1
proxy_log=$(docker logs "$proxy" 2>&1)
if [[ $proxy_log != *'"uri":"/v1/home/tasks"'* || $proxy_log != *'"uri":"/"'* ||
      $proxy_log != *"\"Referer\":[\"$referer_path\"]"* || $proxy_log == *'"uri":"/v1/home/tasks?'* ||
      $proxy_log == *'"uri":"/?'* || $proxy_log == *"$marker"* ]]; then
  echo 'Caddy 502 로그의 URI 또는 Referer 쿼리가 가려지지 않았습니다.' >&2
  exit 1
fi
echo 'Caddy validate·업스트림 URI와 Referer 보존·내부 경로 404·WebSocket 왕복·502 오류 로그의 URI와 Referer 쿼리 가림 통과(합성 서버).' >> "$GITHUB_STEP_SUMMARY"
