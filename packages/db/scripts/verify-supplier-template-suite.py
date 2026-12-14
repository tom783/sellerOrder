"""T277-46 전용 Unix socket PG17 검증. 운영 접속/기존 클러스터 재사용 금지."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("label")
parser.add_argument("--v2", action="store_true")
parser.add_argument("--mutations", action="store_true")
parser.add_argument("--record", action="store_true")
parser.add_argument("--upgrade-only", action="store_true")
parser.add_argument("--main-integration", action="store_true")
parser.add_argument("--schema-only", action="store_true")
args = parser.parse_args()
repo = Path(__file__).resolve().parents[3]
assert all(c.isalnum() or c == "-" for c in args.label)
root = Path(tempfile.mkdtemp(prefix="sellerorder-t27726-t27746-", dir="/tmp"))
(root / "socket").mkdir()
# AUTH-1의 local-consents 시험이 만드는 sellerorder_verify_local과 겹치지 않는다.
primary_database = "sellerorder_verify_templates"
url = f"postgresql:///{primary_database}?host={root}/socket&sslmode=disable"
env = {**os.environ, "DATABASE_URL": url, "DB_VERIFY_DATABASE_URL": url,
       "DB_VERIFY_ISOLATED": "1", "EXTERNAL_SERVICES_MODE": "mock",
       "PGHOST": str(root / "socket"), "PGDATABASE": primary_database}
evidence = repo / "docs/db/evidence"
log = evidence / f"T277-46-{args.label}.log"
record = log.with_suffix(".json")
assert not log.exists(), "기존 검증 근거 덮어쓰기 금지"
head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()
if args.v2:
    assert not subprocess.check_output(["git", "status", "--porcelain"], cwd=repo, text=True).strip(), "V2는 clean source만 허용"
files = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "packages", "apps", "scripts/ci", "package.json", "pnpm-lock.yaml"], cwd=repo, text=True).splitlines()
source = [{"file": p, "sha256": hashlib.sha256((repo / p).read_bytes()).hexdigest()} for p in files if (repo / p).is_file()]
records = []
log.write_text(f"출처: {repo}@{head} · 분류 {args.label} · 전용 PG17 {root} · 운영/외부 미실행\n")


def run(command, cwd=repo):
    result = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True)
    # URL은 격리된 로컬 socket 전용이어도 출력하지 않는다.
    output = (result.stdout + result.stderr).replace(url, "[격리 DB 연결]")
    records.append({"command": command, "exit": result.returncode, "output": output})
    record.write_text(json.dumps({"head": head, "source": source, "commands": records}, ensure_ascii=False, indent=2) + "\n")
    with log.open("a") as stream:
        stream.write("$ " + " ".join(command) + "\n" + output + f"\nexit={result.returncode}\n")
    print("$ " + " ".join(command) + f" => {result.returncode}", flush=True)
    if result.returncode:
        print(output[-7000:], flush=True)
        raise RuntimeError("검증 실패, 원인 확인 전 반복 실행 금지")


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
    fresh(primary_database)
    run(["node", "--version"])
    run(["pnpm", "--version"])
    run(["psql", "-X", "-Atc", "SELECT version()"])
    run(["pnpm", "--filter", "@sellerorder/db", "exec", "dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock", "migrate", "--strict"])
    if args.record:
        run(["pnpm", "--filter", "@sellerorder/db", "db:schema:record"])
        run(["pnpm", "--filter", "@sellerorder/db", "db:types"])
    scripts = ([] if args.schema_only else (["verify-local-identity-upgrade.ts", "verify-supplier-template-upgrade.ts"] if args.upgrade_only else (["verify-supplier-template.ts", "verify-supplier-template-policy.ts", "verify-supplier-template-concurrency.ts", "verify-supplier-template-upgrade.ts"] if not args.v2 else (["verify-local-identity-mutations.ts"] if args.mutations else []))))
    if args.mutations and not args.v2: scripts.append("verify-supplier-template-mutations.ts")
    for script in scripts:
        if True:
            assert (repo / "packages/db/scripts" / script).exists(), "필수 DB 시험 파일 누락"
            command = ["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/" + script]
            if args.mutations and script == "verify-supplier-template.ts":
                command.append("--mutations")
            run(command)
    if args.upgrade_only:
        fresh("sellerorder_verify_initial")
        run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/verify-migrations.ts", "--from-initial"])
    if args.main_integration:
        run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/verify-local-identity-consumer.ts"])
        for script in ["verify-g11-security.ts", "verify-g11-concurrency.ts"]:
            run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/"+script])
        for command in [["pnpm", "--filter", "@sellerorder/db", "db:schema:check"], ["pnpm", "--filter", "@sellerorder/db", "db:types:check"], ["pnpm", "--filter", "@sellerorder/db", "typecheck"], ["pnpm", "--filter", "@sellerorder/server", "typecheck"], ["pnpm", "--filter", "@sellerorder/server", "unit"], ["pnpm", "ci:integration"], ["pnpm", "ci:contract"], ["git", "diff", "--check"]]:
            run(command)
    if args.v2:
        run(["pnpm", "--filter", "@sellerorder/db", "db:verify"])
        run(["pnpm", "--filter", "@sellerorder/db", "db:schema:check"])
        run(["pnpm", "--filter", "@sellerorder/db", "db:types:check"])
        fresh("sellerorder_verify_migrations")
        run(["pnpm", "--filter", "@sellerorder/db", "db:verify:migrations"])
        fresh("sellerorder_verify_initial")
        run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/verify-migrations.ts", "--from-initial"])
        fresh("sellerorder_verify_retention")
        run(["pnpm", "--filter", "@sellerorder/db", "db:verify:retention:suite"])
        for command in [["pnpm", "lint"], ["pnpm", "typecheck"], ["pnpm", "unit"], ["pnpm", "ci:integration"], ["pnpm", "ci:contract"], ["pnpm", "build"], ["python3", "scripts/ci/check-planning.py"], ["python3", "-m", "unittest", "discover", "-s", "scripts/ci", "-p", "test_*.py"], ["git", "diff", "--check"]]:
            run(command)
finally:
    if started:
        run(["pg_ctl", "-D", str(root / "data"), "stop", "-m", "fast"])
    print(log, flush=True)
