"""scope.py 판정 회귀 시험. CI setup 잡에서 `python3 -m unittest -v scripts/ci/test_scope.py`로 실행한다."""
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scope import CODE_INPUTS, CONTRACT_INPUTS, classify  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]

DOCS_ONLY = {'code': False, 'server': False, 'local': False, 'contract': False}


class ScopeTest(unittest.TestCase):
    def test_openapi_only_runs_contract(self):
        # 계약 시험(http.contract.test.ts)이 읽는 openapi만 바뀌어도 계약 시험이 돈다.
        self.assertEqual(classify(['docs/contracts/openapi.yaml']),
                         {'code': False, 'server': False, 'local': False, 'contract': True})

    def test_contract_documents_only_run_contract(self):
        for path in ('docs/contracts/API.md', 'docs/contracts/DB.md'):
            with self.subTest(path=path):
                self.assertEqual(classify([path]),
                                 {'code': False, 'server': False, 'local': False, 'contract': True})

    def test_contract_inputs_match_docs_referenced_by_tests(self):
        # 계약 시험 전체와 도우미, 웹 타입 검사 스크립트의 문자열 경로를 대조한다.
        # 경로를 여러 문자열로 나누거나 동적 계산·외부 패키지에서 읽으면 찾지 못한다.
        listed = subprocess.check_output(['git', '-C', str(ROOT), 'ls-files', '-z']).decode().strip('\0').split('\0')
        pattern = re.compile(r'''["'`](?:\.\./)*(docs/[^"'`*$]+)["'`]''')
        read = set()
        for path in listed:
            if not (path.startswith('packages/server/test/') and re.search(r'\.(ts|tsx|mts|js|mjs|cjs)$', path)
                    or path == 'scripts/web-api-types.ts'):
                continue
            file = ROOT / path
            if file.is_file():
                read.update(pattern.findall(file.read_text(errors='ignore')))
        self.assertEqual(read, set(CONTRACT_INPUTS))

    def test_openapi_with_other_docs_runs_contract(self):
        self.assertTrue(classify(['docs/contracts/openapi.yaml', 'docs/FUNCTIONAL.md', 'wiki/index.md'])['contract'])

    def test_other_docs_only_stays_docs_only(self):
        for paths in (['docs/FUNCTIONAL.md'],
                      ['docs/contracts/INFRA.md'],
                      ['docs/planning/index.json'],
                      ['design/feedback.md', 'wiki/decisions.md', 'README.md'],
                      ['03_outputs/report.html']):
            with self.subTest(paths=paths):
                self.assertEqual(classify(paths), DOCS_ONLY)

    def test_openapi_lookalike_paths_stay_docs_only(self):
        for path in ('docs/contracts/openapi.yaml.bak', 'docs/openapi.yaml', 'docs/contracts/old/openapi.yaml'):
            with self.subTest(path=path):
                self.assertEqual(classify([path]), DOCS_ONLY)

    def test_design_folder_is_docs_only(self):
        # 옛 design/(12-20 폐기)은 코드가 읽지 않는다. 토큰 원본을 바꾸거나 지워도 문서 전용이다.
        for path in ('design/base.tokens.json', 'design/base.tokens.json.bak', 'design/blocks/base.tokens.json',
                     'docs/base.tokens.json', 'design/map.json', 'design/README.md', 'DESIGN.md'):
            with self.subTest(path=path):
                self.assertEqual(classify([path]), DOCS_ONLY)

    def test_code_inputs_match_design_files_read_by_code(self):
        # 코드(문서 폴더 밖)가 문자열로 읽는 design/ 파일 = CODE_INPUTS. 글롭(design/**)은 읽기가 아니므로 뺀다.
        listed = subprocess.check_output(['git', '-C', str(ROOT), 'ls-files', '-z']).decode().strip('\0').split('\0')
        pattern = re.compile(r'''["'`](design/[^"'`*]+)["'`]''')
        read = set()
        for path in listed:
            if (path.startswith(('docs/', 'design/', 'wiki/', '03_outputs/', 'scripts/ci/'))
                    or not re.search(r'\.(ts|tsx|mts|js|mjs|cjs|py|sh)$', path)):
                continue
            file = ROOT / path
            if file.is_file():
                read.update(pattern.findall(file.read_text(errors='ignore')))
        self.assertEqual(read, set(CODE_INPUTS))

    def test_existing_code_judgements_unchanged(self):
        self.assertEqual(classify(['packages/server/src/http.ts']),
                         {'code': True, 'server': True, 'local': True, 'contract': True})
        self.assertEqual(classify(['apps/local/src/main.ts']),
                         {'code': True, 'server': False, 'local': True, 'contract': True})
        self.assertEqual(classify(['.github/workflows/ci.yml', 'docs/contracts/openapi.yaml']),
                         {'code': True, 'server': True, 'local': True, 'contract': True})
        self.assertEqual(classify(['packages/server/src/http.ts', 'docs/contracts/API.md', 'docs/FUNCTIONAL.md']),
                         {'code': True, 'server': True, 'local': True, 'contract': True})


class ScopeOutputTest(unittest.TestCase):
    """scope.py를 실제 git 변경으로 실행해 GITHUB_OUTPUT 줄을 확인한다."""

    def run_scope(self, changed):
        script = Path(__file__).resolve().parent / 'scope.py'
        with tempfile.TemporaryDirectory() as repo:
            git = ['git', '-C', repo, '-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid']
            subprocess.run(['git', 'init', '-q', repo], check=True)
            Path(repo, 'seed').write_text('seed\n')
            subprocess.run([*git, 'add', '-A'], check=True)
            subprocess.run([*git, 'commit', '-qm', 'seed'], check=True)
            base = subprocess.check_output(['git', '-C', repo, 'rev-parse', 'HEAD']).decode().strip()
            for path in changed:
                Path(repo, path).parent.mkdir(parents=True, exist_ok=True)
                Path(repo, path).write_text('changed\n')
            subprocess.run([*git, 'add', '-A'], check=True)
            subprocess.run([*git, 'commit', '-qm', 'change'], check=True)
            output, summary = Path(repo, '.out'), Path(repo, '.summary')
            env = {**os.environ, 'BASE_SHA': base, 'GITHUB_OUTPUT': str(output), 'GITHUB_STEP_SUMMARY': str(summary)}
            subprocess.run([sys.executable, str(script)], cwd=repo, env=env, check=True)
            return dict(line.split('=', 1) for line in output.read_text().split())

    def test_openapi_only_output(self):
        self.assertEqual(self.run_scope(['docs/contracts/openapi.yaml']),
                         {'code': 'false', 'server': 'false', 'local': 'false', 'contract': 'true'})

    def test_design_token_source_output(self):
        self.assertEqual(self.run_scope(['design/base.tokens.json']),
                         {'code': 'false', 'server': 'false', 'local': 'false', 'contract': 'false'})

    def test_other_docs_only_output(self):
        self.assertEqual(self.run_scope(['docs/FUNCTIONAL.md', 'docs/contracts/INFRA.md']),
                         {'code': 'false', 'server': 'false', 'local': 'false', 'contract': 'false'})

    def test_contract_documents_only_output(self):
        for path in ('docs/contracts/API.md', 'docs/contracts/DB.md'):
            with self.subTest(path=path):
                self.assertEqual(self.run_scope([path]),
                                 {'code': 'false', 'server': 'false', 'local': 'false', 'contract': 'true'})

    def test_docs_and_code_output(self):
        self.assertEqual(self.run_scope(['docs/contracts/DB.md', 'packages/server/src/http.ts']),
                         {'code': 'true', 'server': 'true', 'local': 'true', 'contract': 'true'})


if __name__ == '__main__':
    unittest.main()
