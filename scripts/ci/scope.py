"""PR 전체 변경 또는 main push 변경을 판정한다. 알 수 없는 경로는 전체 검사한다."""
import os
import subprocess
from pathlib import PurePosixPath

base = os.environ.get('BASE_SHA', '')
if base and set(base) != {'0'}:
    command = ['git', 'diff', '--name-only', '-z', f'{base}...HEAD']
else:
    command = ['git', 'ls-files', '-z']
paths = subprocess.check_output(command).decode().strip('\0').split('\0')


def document(path):
    return (path.startswith(('docs/', 'design/', 'wiki/', '03_outputs/'))
            or PurePosixPath(path).suffix == '.md')


code = any(not document(path) for path in paths)
server = any(not document(path) and not path.startswith('apps/local/') for path in paths)
local = code and (server or any(path.startswith('apps/local/') for path in paths))
with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
    for name, value in [('code', code), ('server', server), ('local', local)]:
        output.write(f'{name}={str(value).lower()}\n')
with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as summary:
    summary.write(f'### 변경 범위\n코드: {code}, 서버·공유: {server}, local: {local}\n')
