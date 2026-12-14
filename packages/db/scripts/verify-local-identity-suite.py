"""T277-44 전용 Unix socket PG17 검증. 운영 접속/기존 클러스터 재사용 금지."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("label")
parser.add_argument("--task", default="T277-44", choices=["T277-44", "T277-58"])
parser.add_argument("--v2", action="store_true")
parser.add_argument("--mutations", action="store_true")
parser.add_argument("--record", action="store_true")
parser.add_argument("--upgrade-only", action="store_true")
parser.add_argument("--main-integration", action="store_true")
parser.add_argument("--ci-paths", action="store_true")
args = parser.parse_args()
assert not (args.ci_paths and args.v2), "CI 경로 V1을 전체 로컬 V2로 실행하지 않는다"
repo = Path(__file__).resolve().parents[3]
assert all(c.isalnum() or c == "-" for c in args.label)
root = Path(tempfile.mkdtemp(prefix="sellerorder-t27726-t27744-", dir="/tmp"))
(root / "socket").mkdir()
url = f"postgresql:///sellerorder_verify_local?host={root}/socket&sslmode=disable"
env = {**os.environ, "DATABASE_URL": url, "DB_VERIFY_DATABASE_URL": url,
       "DB_VERIFY_ISOLATED": "1", "EXTERNAL_SERVICES_MODE": "mock",
       "PGHOST": str(root / "socket"), "PGDATABASE": "sellerorder_verify_local"}
evidence = repo / "docs/db/evidence"
log = evidence / f"{args.task}-{args.label}.log"
record = log.with_suffix(".json")
assert not log.exists(), "기존 검증 근거 덮어쓰기 금지"
head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()
branch = subprocess.check_output(["git", "branch", "--show-current"], cwd=repo, text=True).strip()
dirty = bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=repo, text=True).strip())
if args.v2:
    assert not subprocess.check_output(["git", "status", "--porcelain"], cwd=repo, text=True).strip(), "V2는 clean source만 허용"
files = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "packages", "apps", "scripts/ci", "package.json", "pnpm-lock.yaml"], cwd=repo, text=True).splitlines()
source = [{"file": p, "sha256": hashlib.sha256((repo / p).read_bytes()).hexdigest()} for p in files if (repo / p).is_file()]
records = []
log.write_text(f"출처: {repo}@{branch}:{head}({'dirty' if dirty else 'clean'}) · 분류 {args.label} · 전용 PG17 {root} · 운영/외부 미실행\n")


def run(command, cwd=repo, mutation=None, expected_failure=None, classification=None):
    command_env = {**env, "DB_VERIFY_LOCAL_IDENTITY_MUTATION": mutation} if mutation else env
    result = subprocess.run(command, cwd=cwd, env=command_env, capture_output=True, text=True)
    # URL은 격리된 로컬 socket 전용이어도 출력하지 않는다.
    output = (result.stdout + result.stderr).replace(url, "[격리 DB 연결]")
    entry = {"command": command, "exit": result.returncode, "output": output}
    if mutation:
        entry.update(mutation=mutation, expected_failure=expected_failure, classification="검증 실패·미검출")
    records.append(entry)
    record.write_text(json.dumps({"workspace": str(repo), "branch": branch, "head": head, "dirty": dirty, "source": source, "commands": records}, ensure_ascii=False, indent=2) + "\n")
    with log.open("a") as stream:
        stream.write("$ " + " ".join(command) + "\n" + output + f"\nexit={result.returncode}\n")
    print("$ " + " ".join(command) + (f" [변이 {mutation}]" if mutation else "") + f" => {result.returncode}", flush=True)
    if expected_failure:
        failures = [json.loads(line.removeprefix("LOCAL_IDENTITY_FAILURE ")) for line in output.splitlines() if line.startswith("LOCAL_IDENTITY_FAILURE ")]
        assert result.returncode != 0, "변이가 실제 CI 명령 경로에서 생존함"
        assert failures == [expected_failure], f"준비 실패/다른 원인을 검출로 합산하지 않음: {failures}"
        if expected_failure["stage"] == "behavior":
            assert "CI_MUTATION_RESTORED " in output, "원 함수/ACL/제약 복원 미확인"
        entry["classification"] = classification
        record.write_text(json.dumps({"workspace": str(repo), "branch": branch, "head": head, "dirty": dirty, "source": source, "commands": records}, ensure_ascii=False, indent=2) + "\n")
        with log.open("a") as stream:
            stream.write(f"변이={mutation} · 분류={classification} · 정확한 실패={json.dumps(expected_failure, ensure_ascii=False)}\n")
        print(f"확인 {classification}: {mutation} / {expected_failure}", flush=True)
        return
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
    fresh("sellerorder_verify_local")
    run(["node", "--version"])
    run(["pnpm", "--version"])
    run(["psql", "-X", "-Atc", "SELECT version()"])
    run(["pnpm", "--filter", "@sellerorder/db", "exec", "dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock", "migrate", "--strict"])
    if args.record:
        run(["pnpm", "--filter", "@sellerorder/db", "db:schema:record"])
        run(["pnpm", "--filter", "@sellerorder/db", "db:types"])
    scripts = [] if args.ci_paths else (["verify-r58-upgrade.ts", "verify-r59-upgrade.ts", "verify-supply-cost-upgrade.ts", "verify-public-order-upgrade.ts", "verify-local-identity-upgrade.ts"] if args.upgrade_only else (["verify-local-identity-mutations.ts"] if args.v2 and args.mutations else ([] if args.v2 else ["verify-local-identity.ts", "verify-local-identity-followup.ts", "verify-local-identity-concurrency.ts", "verify-local-identity-upgrade.ts"])))
    for script in scripts:
        if (repo / "packages/db/scripts" / script).exists():
            command = ["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/" + script]
            if args.v2 and script == "verify-local-identity-mutations.ts":
                command = ["pnpm", "--filter", "@sellerorder/db", "db:verify:local-identity:mutations"]
            if args.mutations and script == "verify-local-identity.ts":
                command.append("--mutations")
            run(command)
    if args.ci_paths:
        commands = {"constraints": "db:verify", "migrations": "db:verify:migrations"}
        for path, command in commands.items():
            fresh(f"sellerorder_verify_rninetyfive_{path}")
            if path == "constraints":
                run(["pnpm", "--filter", "@sellerorder/db", "exec", "dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock", "migrate", "--strict"])
            run(["pnpm", "--filter", "@sellerorder/db", command])
        cases = [
            ("xid", "constraints", "LOCAL-XID", "23514"),
            ("oid-register", "constraints", "OID-REGISTER-template", "42501"),
            ("oid-lock", "constraints", "OID-LOCK-template", "42501"),
            ("unregister-auth", "constraints", "UNREGISTER-GRANT-sellerorder_auth", "42501"),
            ("oid-register", "migrations", "OID-REGISTER-restore", "42501"),
            ("oid-lock", "migrations", "OID-LOCK-restore", "42501"),
            ("proof-unique", "constraints", "LOCAL-PROOF-UNIQUE", "23505"),
        ]
        for index, (mutation, path, probe, code) in enumerate(cases):
            fresh("sellerorder_verify_rninetyfive_mutant_" + chr(97 + index))
            if path == "constraints":
                run(["pnpm", "--filter", "@sellerorder/db", "exec", "dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock", "migrate", "--strict"])
            run(["pnpm", "--filter", "@sellerorder/db", commands[path]], mutation=mutation,
                expected_failure={"stage": "behavior", "probe": probe, "reason": "allowed", "expectedCode": code}, classification="CI 경로 변이 검출")
        for mutation, failure in [
            ("prepare-error", {"stage": "prepare", "probe": "prepare-error", "reason": "mutation_setup", "actualCode": "22012"}),
            ("unexpected-sqlstate", {"stage": "behavior", "probe": "LOCAL-XID", "reason": "unexpected_sqlstate", "expectedCode": "23514", "actualCode": "22023"}),
        ]:
            run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/verify-local-identity-followup.ts", "--constraints"], mutation=mutation, expected_failure=failure, classification="음성 대조 검증 실패·검출 수 제외")
        # 변이 환경을 지운 정상 명령도 다시 성공해야 한다.
        for path, command in commands.items():
            fresh(f"sellerorder_verify_rninetyfive_restored_{path}")
            if path == "constraints":
                run(["pnpm", "--filter", "@sellerorder/db", "exec", "dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock", "migrate", "--strict"])
            run(["pnpm", "--filter", "@sellerorder/db", command])
        if args.mutations:
            run(["pnpm", "--filter", "@sellerorder/db", "db:verify:local-identity:mutations"])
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
