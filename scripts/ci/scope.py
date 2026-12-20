"""PR 전체 변경 또는 main push 변경을 판정한다. 알 수 없는 경로는 전체 검사한다."""
import os
import subprocess
from pathlib import PurePosixPath

# 문서 폴더에 있지만 코드 시험(Job 계약 호환 시험)이 읽는 기계 계약 파일.
# packages/server/test/http.contract.test.ts가 이 파일을 읽어 packages/contracts와 비교한다.
CONTRACT_INPUTS = ('docs/contracts/openapi.yaml',)

# 디자인 폴더에 있지만 코드 입력인 파일. 바뀌면 문서 전용이 아니라 코드 변경으로 본다.
# 지금은 없다: 옛 design/(12-20 폐기)의 토큰 값은 apps/web/app/tokens.css에 고정했고 코드는 design/을 읽지 않는다.
# 코드가 design/의 파일을 다시 읽게 되면 여기에 더한다. test_scope.py가 코드의 design/ 참조와 이 목록을 대조한다.
CODE_INPUTS = ()


def document(path):
    if path in CODE_INPUTS:
        return False
    return (path.startswith(('docs/', 'design/', 'wiki/', '03_outputs/'))
            or PurePosixPath(path).suffix == '.md')


def classify(paths):
    """변경 경로 목록 → 잡 실행 판정. 출력 이름 순서를 고정한다."""
    code = any(not document(path) for path in paths)
    server = any(not document(path) and not path.startswith('apps/local/') for path in paths)
    local = code and (server or any(path.startswith('apps/local/') for path in paths))
    # 계약 시험은 코드 변경 또는 기계 계약 파일 변경에서 돈다. 다른 판정에는 영향을 주지 않는다.
    contract = code or any(path in CONTRACT_INPUTS for path in paths)
    return {'code': code, 'server': server, 'local': local, 'contract': contract}


def changed_paths(base):
    if base and set(base) != {'0'}:
        command = ['git', 'diff', '--name-only', '-z', f'{base}...HEAD']
    else:
        command = ['git', 'ls-files', '-z']
    return subprocess.check_output(command).decode().strip('\0').split('\0')


def main():
    scope = classify(changed_paths(os.environ.get('BASE_SHA', '')))
    with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
        for name, value in scope.items():
            output.write(f'{name}={str(value).lower()}\n')
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as summary:
        summary.write('### 변경 범위\n'
                      f"코드: {scope['code']}, 서버·공유: {scope['server']}, "
                      f"local: {scope['local']}, 계약 시험: {scope['contract']}\n")


if __name__ == '__main__':
    main()
