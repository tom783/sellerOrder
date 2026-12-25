"""T277-89 전용 PG17 socket. 공유 DB·기존 클러스터 재사용/삭제 금지."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import shutil

parser = argparse.ArgumentParser()
parser.add_argument("label")
parser.add_argument("--record", action="store_true")
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--v2", action="store_true")
mode.add_argument("--identity-only", action="store_true", help="T277-96 수정 확인용 DB 회귀만 실행")
mode.add_argument("--product-list-only", action="store_true", help="T277-99 수정 확인용 DB 회귀만 실행")
mode.add_argument("--migrations-only", action="store_true", help="수정 확인용 빈 DB 이관/보안 down 검사만 실행")
parser.add_argument("--pg-source", help="깨진 전역 경로 대신 이 PG17 설치의 task 전용 사본 사용")
parser.add_argument("--task", choices=["T277-89", "T277-94", "T277-96", "T277-99"], default="T277-89")
args = parser.parse_args()
assert not args.identity_only or (args.task == "T277-96" and not args.v2)
assert not args.product_list_only or args.task == "T277-99"
repo = Path(__file__).resolve().parents[3]
assert all(c.isalnum() or c == "-" for c in args.label)
if args.v2:
    assert not subprocess.check_output(["git", "status", "--porcelain"], cwd=repo, text=True).strip(), "V2는 clean source만 허용"
root = Path(tempfile.mkdtemp(prefix="sellerorder-t27726-" + args.task.lower() + "-", dir="/tmp"))
(root / "socket").mkdir()
env = {**os.environ, "DB_VERIFY_ISOLATED": "1", "EXTERNAL_SERVICES_MODE": "mock", "PGHOST": str(root / "socket")}
env["GITHUB_STEP_SUMMARY"] = str(root / "static-summary.md")
if args.pg_source:
    source_pg = Path(args.pg_source).resolve()
    config = source_pg / "bin/pg_config"
    paths = [Path(subprocess.check_output([str(config), flag], text=True).strip()) for flag in ["--bindir", "--sharedir", "--pkglibdir"]]
    common = Path(os.path.commonpath(paths))
    tools = root / "pgtools"
    target_bin = tools / paths[0].relative_to(common)
    target_bin.parent.mkdir(parents=True)
    shutil.copytree(source_pg / "bin", target_bin)
    for target, source_dir in zip(paths[1:], [source_pg / "share/postgresql", source_pg / "lib/postgresql"]):
        link = tools / target.relative_to(common)
        link.parent.mkdir(parents=True, exist_ok=True)
        link.symlink_to(source_dir)
    actual_share = subprocess.check_output([str(target_bin / "pg_config"), "--sharedir"], text=True).strip()
    assert Path(actual_share, "postgres.bki").exists(), "task 전용 PG 재배치 실패"
    env["PATH"] = str(target_bin) + os.pathsep + env["PATH"]
log = repo / f"docs/db/evidence/{args.task}-{args.label}.log"
record = log.with_suffix(".json")
assert not log.exists(), "기존 증거 덮어쓰기 금지"
head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()
files = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "packages", "apps", "scripts", "docs/contracts", "package.json", "pnpm-lock.yaml"], cwd=repo, text=True).splitlines()
source = [{"file": p, "sha256": hashlib.sha256((repo / p).read_bytes()).hexdigest()} for p in files if (repo / p).is_file()]
records = []
url = ""
log.write_text(f"출처: {repo} · head {head} · 전용 PG17 {root} · 운영/외부 미실행\n")


def run(command):
    result = subprocess.run(command, cwd=repo, env=env, capture_output=True, text=True)
    output = result.stdout + result.stderr
    if url:
        output = output.replace(url, "[격리 DB 연결]")
    records.append({"command": command, "exit": result.returncode, "output": output})
    record.write_text(json.dumps({"head": head, "source": source, "commands": records}, ensure_ascii=False, indent=2) + "\n")
    with log.open("a") as stream:
        stream.write("$ " + " ".join(command) + "\n" + output + f"\nexit={result.returncode}\n")
    print("$ " + " ".join(command) + f" => {result.returncode}", flush=True)
    if result.returncode:
        print(output[-8000:], flush=True)
        raise RuntimeError("검증 실패, 원인 확인 전 반복 실행 금지")


def fresh(name):
    global url
    run(["createdb", name])
    url = f"postgresql:///{name}?host={root}/socket&sslmode=disable"
    env.update(DATABASE_URL=url, DB_VERIFY_DATABASE_URL=url, PGDATABASE=name)
    run(["pnpm", "--filter", "@sellerorder/db", "db:prepare:isolated"])


started = False
try:
    run(["initdb", "-D", str(root / "data"), "--auth-local=trust", "--auth-host=reject", "--no-locale", "--encoding=UTF8"] + (["-L", env["PG_VERIFY_SHAREDIR"]] if env.get("PG_VERIFY_SHAREDIR") else []))
    with (root / "data/postgresql.conf").open("a") as stream:
        stream.write(f"\nlisten_addresses = ''\nunix_socket_directories = '{root}/socket'\n")
    run(["pg_ctl", "-D", str(root / "data"), "-l", str(root / "postgres.log"), "start"])
    started = True
    fresh("sellerorder_verify_read")
    primary_url = url
    run(["psql", "-X", "-Atc", "SELECT version()"])
    run(["pnpm", "--filter", "@sellerorder/db", "exec", "dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock", "migrate", "--strict"])
    if args.record:
        run(["pnpm", "--filter", "@sellerorder/db", "db:schema:record"])
        run(["pnpm", "--filter", "@sellerorder/db", "db:types"])
    if args.migrations_only:
        fresh("sellerorder_verify_migrations")
        run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/verify-migrations.ts"])
    elif args.v2:
        run(["pnpm", "--filter", "@sellerorder/db", "db:verify"])
    else:
        scripts = ["verify-read-snapshots.ts", "verify-read-snapshot-upgrade.ts"] + (["verify-read-snapshot-salt.ts", "verify-supplier-template-upgrade.ts"] if args.task in ["T277-94", "T277-96", "T277-99"] else []) + (["verify-read-snapshot-identity.ts"] if args.task in ["T277-96", "T277-99"] else [])
        scripts += (["verify-product-list-snapshot.ts"] if args.task == "T277-99" else [])
        for script in (["verify-product-list-snapshot.ts"] if args.product_list_only else ["verify-read-snapshot-identity.ts"] if args.identity_only else scripts):
            run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/" + script])
    run(["pnpm", "--filter", "@sellerorder/db", "db:schema:check"])
    run(["pnpm", "--filter", "@sellerorder/db", "db:types:check"])
    if args.v2:
        fresh("sellerorder_verify_migrations")
        run(["pnpm", "--filter", "@sellerorder/db", "db:verify:migrations"])
        fresh("sellerorder_verify_initial")
        run(["pnpm", "--filter", "@sellerorder/db", "exec", "node", "scripts/verify-migrations.ts", "--from-initial"])
        fresh("sellerorder_verify_retention")
        run(["pnpm", "--filter", "@sellerorder/db", "db:verify:retention:suite"])
        url = primary_url
        env.update(DATABASE_URL=url, DB_VERIFY_DATABASE_URL=url, PGDATABASE="sellerorder_verify_read")
        for command in [["pnpm", "lint"], ["pnpm", "typecheck"], ["pnpm", "tokens:check"], ["pnpm", "api:web-types:check"], ["pnpm", "audit", "--audit-level", "high"], ["bash", "scripts/ci/static.sh"], ["pnpm", "unit"], ["pnpm", "ci:integration"], ["pnpm", "ci:contract"], ["pnpm", "build"], ["python3", "scripts/ci/check-planning.py"], ["python3", "-m", "unittest", "discover", "-s", "scripts/ci", "-p", "test_*.py"], ["git", "diff", "--check"]]:
            run(command)
finally:
    if started:
        run(["pg_ctl", "-D", str(root / "data"), "stop", "-m", "fast"])
        if args.task in ["T277-96", "T277-99"]:
            server_log = (root / "postgres.log").read_bytes()
            observed = {"sha256": hashlib.sha256(server_log).hexdigest(), "bytes": len(server_log),
                        "identity_marker_occurrences": server_log.count("IDENTITY-원문-검증".encode())}
            result = json.loads(record.read_text())
            result["postgres_log_check"] = observed
            record.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
            with log.open("a") as stream:
                stream.write("PG 서버 로그 원문 표식 검사: " + json.dumps(observed, ensure_ascii=False) + "\n")
            assert observed["identity_marker_occurrences"] == 0, "PG 서버 로그에 원문 유출 발견"
    print(log, flush=True)
