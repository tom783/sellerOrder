"""DB 시험 명령을 CI 묶음으로 나누고 선택된 묶음을 실행한다."""
import json
import re
import shlex
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GROUPS = ROOT / 'scripts/ci/db-verify-groups.json'
DB = ROOT / 'packages/db'
# 묶음 하나가 DB 시험 잡 하나다. 어느 잡이 돌리는지는 test_integration_workflow.py가 ci.yml과 대조한다.
NAMES = ('a', 'b', 'c', 'd')
MIGRATION_NAMES = ('migrations_a', 'migrations_b')
# T277-324: 기존 실행 로그의 누적 시험 시간을 기준으로 여기서 두 잡을 나눈다.
MIGRATION_SPLIT = ('node', 'scripts/verify-return-exchange-upgrade.ts')


def commands(script):
    parts = [shlex.split(command) for command in script.split(' && ')]
    if any(len(part) < 2 or part[0] != 'node' or not re.fullmatch(r'scripts/verify-[a-z0-9-]+\.ts', part[1]) for part in parts):
        raise ValueError('package.json의 DB 시험 명령을 해석할 수 없습니다')
    return [tuple(part) for part in parts]


def validate(groups, expected, available):
    unknown, lacking = sorted(set(groups) - set(NAMES)), sorted(set(NAMES) - set(groups))
    if unknown or lacking:
        raise ValueError(f'없는 묶음 이름={unknown}, 빠진 묶음={lacking}')
    empty = [k for k in NAMES if not isinstance(groups[k], list) or not groups[k]]
    if empty:
        raise ValueError(f'빈 묶음={empty}')
    assigned = [tuple(command) for k in NAMES for command in groups[k]]
    count = Counter(assigned)
    duplicate = sorted(c for c, n in count.items() if n > 1)
    missing = sorted(set(expected) - set(assigned))
    stale = sorted(set(assigned) - set(expected))
    absent = sorted(c for c in assigned if len(c) < 2 or c[1] not in available)
    if duplicate or missing or stale or absent or len(expected) != len(set(expected)):
        raise ValueError(f'미등록={missing}, 중복={duplicate}, 원본에 없음={stale}, 파일 없음={absent}, 원본 중복={len(expected) != len(set(expected))}')
    return assigned


def check():
    groups = json.loads(GROUPS.read_text())
    scripts = json.loads((DB / 'package.json').read_text())['scripts']
    expected = commands(scripts['db:verify'])
    all_files = {str(p.relative_to(DB)) for p in (DB / 'scripts').glob('verify-*.ts')}
    assigned = validate(groups, expected, all_files)
    migrations = commands(scripts['db:verify:migrations'])
    upgrade_groups = split_migrations(migrations, all_files)
    retention = commands(scripts['db:verify:retention:suite'])
    # 실행 진입점 외의 verify 파일은 CI 진입점에서 참조하는 하위 시험이어야 한다.
    roots = [c[1] for c in (*expected, *migrations, *retention)]
    reachable, pending = set(), list(roots)
    while pending:
        path = pending.pop()
        if path in reachable or path not in all_files:
            continue
        reachable.add(path)
        content = (DB / path).read_text()
        pending.extend('scripts/' + name for name in re.findall(r'verify-[a-z0-9-]+\.ts', content))
    unregistered = sorted(all_files - reachable)
    if unregistered:
        raise ValueError(f'CI에서 참조하지 않는 시험 파일={unregistered}')
    print(f'DB 제약 명령 대조: 기존 {len(expected)}개, {" + ".join(f"{k.upper()} {len(groups[k])}개" for k in NAMES)} = {len(assigned)}개, 빠짐 0, 겹침 0, 없는 시험 0', flush=True)
    print(f'DB 마이그레이션 명령 대조: 기존 {len(migrations)}개, '
          f'{" + ".join(f"{k} {len(v)}개" for k, v in upgrade_groups.items())}, 빠짐 0, 겹침 0, 없는 시험 0', flush=True)
    return {**groups, **upgrade_groups}


def split_migrations(expected, available):
    duplicate = sorted(command for command, count in Counter(expected).items() if count > 1)
    absent = sorted(command for command in expected if command[1] not in available)
    if duplicate or absent:
        raise ValueError(f'마이그레이션 시험 중복={duplicate}, 파일 없음={absent}')
    if MIGRATION_SPLIT not in expected[1:]:
        raise ValueError(f'마이그레이션 시험 분할 시작 명령={MIGRATION_SPLIT}')
    boundary = expected.index(MIGRATION_SPLIT)
    return {MIGRATION_NAMES[0]: expected[:boundary], MIGRATION_NAMES[1]: expected[boundary:]}


def main():
    try:
        groups = check()
        if len(sys.argv) == 3 and sys.argv[1] == 'run' and sys.argv[2] in groups:
            group = sys.argv[2]
            for index, command in enumerate(groups[group], 1):
                print(f'[{group.upper()} {index}/{len(groups[group])}] 실행: {shlex.join(command)}', flush=True)
                subprocess.run(command, cwd=DB, check=True)
            print(f'[{group.upper()}] 실행 완료: {len(groups[group])}개', flush=True)
        elif sys.argv[1:] != ['check']:
            raise ValueError(f'사용법: db_groups.py check | run <{" | ".join(groups)}>')
    except (ValueError, OSError, subprocess.CalledProcessError, KeyError, TypeError) as error:
        print(f'::error::DB 시험 목록 오류: {error}. packages/db/package.json과 scripts/ci/db-verify-groups.json을 확인하세요.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
