"""서버 통합 시험 파일과 CI 묶음을 대조하고 선택된 묶음을 실행한다."""
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GROUPS = ROOT / 'scripts/ci/server-test-groups.json'
SERVER = ROOT / 'packages/server'
CONFIG = 'vitest.integration.config.ts'
PATTERN = 'test/**/*.integration.test.ts'
# 묶음 하나가 서버 통합 잡 하나다. 어느 잡이 돌리는지는 test_integration_workflow.py가 ci.yml과 대조한다.
NAMES = ('a', 'b')


def validate(groups, files):
    if set(groups) != set(NAMES):
        raise ValueError(f'묶음 이름은 {list(NAMES)}이어야 합니다: {sorted(groups)}')
    empty = [k for k in NAMES if not isinstance(groups[k], list) or not groups[k]]
    if empty:
        raise ValueError(f'빈 묶음={empty}')
    assigned = [path for k in NAMES for path in groups[k]]
    missing = sorted(set(files) - set(assigned))
    duplicate = sorted(p for p, n in Counter(assigned).items() if n > 1)
    absent = sorted(set(assigned) - set(files))
    # vitest는 인자를 경로의 일부로 찾는다. 한 인자가 다른 파일까지 부르면 두 번 돈다.
    loose = sorted(p for p in set(assigned) & set(files) if sum(p in f for f in files) != 1)
    if missing or duplicate or absent or loose:
        raise ValueError(f'미등록={missing}, 중복={duplicate}, 파일 없음={absent}, 여러 파일에 걸림={loose}')
    return assigned


def check():
    # 전체 실행(pnpm integration)이 보는 파일과 여기서 세는 파일이 같아야 한다.
    script = json.loads((SERVER / 'package.json').read_text())['scripts']['integration']
    if script != f'vitest run --config {CONFIG}' or f'include: ["{PATTERN}"]' not in (SERVER / CONFIG).read_text():
        raise ValueError(f'integration 명령이나 {CONFIG}의 include가 바뀌었습니다. server_groups.py도 맞추세요')
    files = sorted(p.relative_to(SERVER).as_posix() for p in SERVER.glob(PATTERN))
    groups = json.loads(GROUPS.read_text())
    validate(groups, files)
    print(f'서버 통합 시험 대조: 파일 {len(files)}개 = {" + ".join(f"{k.upper()} {len(groups[k])}개" for k in NAMES)}, 빠짐 0, 겹침 0', flush=True)
    return groups


def main():
    try:
        groups = check()
        if len(sys.argv) == 3 and sys.argv[1] == 'run' and sys.argv[2] in groups:
            subprocess.run(['pnpm', 'exec', 'vitest', 'run', '--config', CONFIG, *groups[sys.argv[2]]], cwd=SERVER, check=True)
        elif sys.argv[1:] != ['check']:
            raise ValueError('사용법: server_groups.py check | run a | run b')
    except subprocess.CalledProcessError as error:
        return error.returncode
    except (ValueError, OSError, KeyError, TypeError) as error:
        print(f'::error::서버 통합 시험 목록 오류: {error}. scripts/ci/server-test-groups.json을 확인하세요.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
