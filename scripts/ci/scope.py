"""PR 전체 변경 또는 main push 변경을 판정한다. 알 수 없는 경로는 전체 검사한다."""
import os
import subprocess
from pathlib import PurePosixPath

# 계약 시험과 웹 API 타입 재현 검사가 읽는 문서 입력. 다른 잡의 범위는 바꾸지 않는다.
CONTRACT_INPUTS = ('docs/contracts/openapi.yaml', 'docs/contracts/API.md', 'docs/contracts/DB.md', 'docs/COPY.md')

# integration의 각 DB 검증이 읽는 문서. 서버 코드 판정과 별도로 필요한 검증만 켠다.
DB_VERIFY_INPUTS = (
    'docs/contracts/DB.md', 'docs/planning/index.json',
    'docs/db/evidence/T277-94-inputs.json', 'docs/db/evidence/T277-96-inputs.json',
    'docs/db/evidence/T277-99-inputs.json',
)
DB_MIGRATION_INPUTS = (
    'docs/contracts/DB.md',
    'docs/db/evidence/T277-35-inputs.json', 'docs/db/evidence/T277-36-review-inputs.json',
    'docs/db/evidence/T277-44-inputs.json', 'docs/db/evidence/T277-46-implementation-inputs.json',
    'docs/db/evidence/T277-89-inputs.json',
)
DB_RETENTION_INPUTS = ()

# 디자인 폴더에 있지만 코드 입력인 파일. 바뀌면 문서 전용이 아니라 코드 변경으로 본다.
# 실제로 읽는 곳: scripts/web-tokens.ts가 이 파일로 apps/web/app/tokens.css를 만들고(pnpm tokens:generate),
# unit 잡의 pnpm tokens:check와 apps/web/app/_shell/contracts.test.ts가 둘의 일치를 검사한다.
# 코드가 design/의 다른 파일을 읽게 되면 여기에 더한다. test_scope.py가 코드의 design/ 참조와 이 목록을 대조한다.
CODE_INPUTS = ('design/base.tokens.json',)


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
    return {'code': code, 'server': server, 'local': local, 'contract': contract,
            'db_verify': any(path in DB_VERIFY_INPUTS for path in paths),
            'db_migrations': any(path in DB_MIGRATION_INPUTS for path in paths),
            'db_retention': any(path in DB_RETENTION_INPUTS for path in paths)}


def changed_paths(base):
    if base and set(base) != {'0'}:
        # 이름 바꾸기를 감지하면 새 경로만 나온다. 옛 경로도 판정하도록 git 설정과 관계없이 삭제+추가로 읽는다.
        command = ['git', 'diff', '--name-only', '--no-renames', '-z', f'{base}...HEAD']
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
                      f"local: {scope['local']}, 계약 시험: {scope['contract']}, "
                      f"DB 제약: {scope['db_verify']}, migration: {scope['db_migrations']}, "
                      f"보관: {scope['db_retention']}\n")


if __name__ == '__main__':
    main()
