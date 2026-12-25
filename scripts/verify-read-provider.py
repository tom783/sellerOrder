"""T277-88 전용 PG17. 기존 포트/DB/출력은 재사용하지 않는다."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("label")
parser.add_argument("--v2", action="store_true")
parser.add_argument("--pg-source")
parser.add_argument("--file", action="append", help="국소 검증 파일. 생략하면 실제 원천/HTTP 시험")
parser.add_argument("--test-name", help="국소 검증 이름. 전체 V2에서는 허용하지 않음")
args = parser.parse_args()
repo = Path(__file__).resolve().parents[1]
assert args.label and all(c.isalnum() or c == "-" for c in args.label)
if args.v2:
    assert not args.file and not args.test_name
    assert not subprocess.check_output(["git", "status", "--porcelain"], cwd=repo, text=True).strip(), "V2는 clean source만 허용"
# The approved retention suite requires its historical safety prefix. Keep the
# task marker and a fresh random suffix; do not loosen the DB-owned guard.
root = Path(tempfile.mkdtemp(prefix="sellerorder-t27726-t27788-" if args.v2 else "sellerorder-t27788-", dir="/tmp"))
(root / "socket").mkdir()
env = {**os.environ, "DB_VERIFY_ISOLATED": "1", "EXTERNAL_SERVICES_MODE": "mock", "PGHOST": str(root / "socket"), "GITHUB_STEP_SUMMARY": str(root / "static-summary.md")}
if args.pg_source:
    pg_source = Path(args.pg_source).resolve()
    paths = [Path(subprocess.check_output([str(pg_source / "bin/pg_config"), flag], text=True).strip()) for flag in ["--bindir", "--sharedir", "--pkglibdir"]]
    common = Path(os.path.commonpath(paths))
    tools = root / "pgtools"
    target_bin = tools / paths[0].relative_to(common)
    target_bin.parent.mkdir(parents=True)
    shutil.copytree(pg_source / "bin", target_bin)
    for target, source in zip(paths[1:], [pg_source / "share/postgresql", pg_source / "lib/postgresql"]):
        link = tools / target.relative_to(common)
        link.parent.mkdir(parents=True, exist_ok=True)
        link.symlink_to(source)
    assert Path(subprocess.check_output([str(target_bin / "pg_config"), "--sharedir"], text=True).strip(), "postgres.bki").exists()
    env["PATH"] = str(target_bin) + os.pathsep + env["PATH"]
evidence = repo / "docs/verification/evidence"
log = evidence / f"T277-88-{args.label}.log"
record = log.with_suffix(".json")
assert not log.exists() and not record.exists(), "기존 증거를 덮어쓰지 않는다"
head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()
files = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "packages", "apps", "scripts", "docs/contracts", "package.json", "pnpm-lock.yaml"], cwd=repo, text=True).splitlines()
source = [{"file": p, "sha256": hashlib.sha256((repo / p).read_bytes()).hexdigest()} for p in files if (repo / p).is_file()]
records = []
url = ""
log.write_text(f"출처: {repo} · head {head} · 전용 PG17 {root} · 외부/운영 데이터 미사용 · HTTP 응답 mock 없음\n")


def run(command, without_database=False):
    command_env = dict(env)
    if without_database:
        for key in ["DATABASE_URL", "DB_VERIFY_DATABASE_URL"]:
            command_env.pop(key, None)
    result = subprocess.run(command, cwd=repo, env=command_env, capture_output=True, text=True)
    output = (result.stdout + result.stderr).replace(url, "[작업 전용 DB]") if url else result.stdout + result.stderr
    records.append({"command": command, "exit": result.returncode, "output": output})
    record.write_text(json.dumps({"head": head, "source": source, "commands": records}, ensure_ascii=False, indent=2) + "\n")
    with log.open("a") as stream:
        # JSON keeps the original stdout/stderr; the display log normalizes line endings.
        display = "\n".join(line.rstrip() for line in output.splitlines()) + "\n"
        stream.write("$ " + " ".join(command) + "\n" + display + f"\nexit={result.returncode}\n")
    print("$ " + " ".join(command) + f" => {result.returncode}", flush=True)
    if result.returncode:
        print(output[-7000:], flush=True)
        raise RuntimeError("검증 실패. 원인 확인 전 반복 실행 금지")


def fresh(name):
    global url
    run(["createdb", name])
    url = f"postgresql:///{name}?host={root}/socket&sslmode=disable"
    env.update(DATABASE_URL=url, DB_VERIFY_DATABASE_URL=url, PGDATABASE=name)
    run(["pnpm", "--filter", "@sellerorder/db", "db:prepare:isolated"])


started = False
try:
    run(["initdb", "-D", str(root / "data"), "--auth-local=trust", "--auth-host=reject", "--no-locale", "--encoding=UTF8"])
    with (root / "data/postgresql.conf").open("a") as stream:
        stream.write(f"\nlisten_addresses = ''\nunix_socket_directories = '{root}/socket'\n")
    run(["pg_ctl", "-D", str(root / "data"), "-l", str(root / "postgres.log"), "start"])
    started = True
    fresh("sellerorder_verify_readprovider")
    primary = url
    if args.v2:
        run(["pnpm", "--filter", "@sellerorder/db", "exec", "dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock", "migrate", "--strict"])
        for command in [["pnpm", "--filter", "@sellerorder/db", "db:verify"], ["pnpm", "--filter", "@sellerorder/db", "db:schema:check"], ["pnpm", "--filter", "@sellerorder/db", "db:types:check"]]:
            run(command)
        for name, command in [("migrations", ["pnpm", "--filter", "@sellerorder/db", "db:verify:migrations"]), ("initial", ["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/verify-migrations.ts", "--from-initial"]), ("retention", ["pnpm", "--filter", "@sellerorder/db", "db:verify:retention:suite"])]:
            fresh(f"sellerorder_verify_{name}")
            run(command)
        url = primary
        env.update(DATABASE_URL=url, DB_VERIFY_DATABASE_URL=url, PGDATABASE="sellerorder_verify_readprovider")
        for command in [["pnpm", "lint"], ["pnpm", "typecheck"], ["pnpm", "tokens:check"], ["pnpm", "api:web-types:check"], ["pnpm", "audit", "--audit-level", "high"], ["bash", "scripts/ci/static.sh"], ["pnpm", "unit"], ["pnpm", "ci:integration"], ["pnpm", "ci:contract"], ["npx", "--yes", "@redocly/cli@2.91.0", "lint", "docs/contracts/openapi.yaml", "--extends", "minimal"], ["pnpm", "build"], ["pnpm", "ci:web-build-smoke"], ["pnpm", "--filter", "@sellerorder/server", "runtime:smoke"], ["python3", "scripts/ci/check-planning.py"], ["python3", "-m", "unittest", "discover", "-s", "scripts/ci", "-p", "test_*.py"], ["git", "diff", "--check"]]:
            run(command)
        run(["pnpm", "ci:e2e-smoke"], without_database=True)
    else:
        run(["pnpm", "--filter", "@sellerorder/server", "exec", "vitest", "run", "--config", "vitest.integration.config.ts", *(args.file or ["test/read-provider.integration.test.ts"]), *(["--testNamePattern", args.test_name] if args.test_name else [])])
finally:
    if started:
        run(["pg_ctl", "-D", str(root / "data"), "stop", "-m", "fast"])
    print(log, flush=True)
