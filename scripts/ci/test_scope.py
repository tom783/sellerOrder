"""scope.py 판정 회귀 시험. CI setup 잡에서 `python3 -m unittest -v scripts/ci/test_scope.py`로 실행한다."""
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scope import (CODE_INPUTS, CONTRACT_INPUTS, DB_VERIFY_INPUTS, DB_MIGRATION_INPUTS,
                   DB_RETENTION_INPUTS, classify)  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]

DOCS_ONLY = {'code': False, 'server': False, 'local': False, 'contract': False,
             'db_verify': False, 'db_migrations': False, 'db_retention': False}

def expected(**changes):
    return {**DOCS_ONLY, **changes}


class ScopeTest(unittest.TestCase):
    def test_openapi_only_runs_contract(self):
        # 계약 시험(http.contract.test.ts)이 읽는 openapi만 바뀌어도 계약 시험이 돈다.
        self.assertEqual(classify(['docs/contracts/openapi.yaml']),
                         expected(contract=True))

    def test_contract_documents_only_run_contract(self):
        for path in ('docs/contracts/API.md', 'docs/contracts/DB.md', 'docs/COPY.md'):
            with self.subTest(path=path):
                self.assertEqual(classify([path]),
                                 expected(contract=True, db_verify=path == 'docs/contracts/DB.md',
                                                      db_migrations=path == 'docs/contracts/DB.md'))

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

    def test_db_docs_match_executed_scripts_and_helpers(self):
        # package.json의 세 명령과 정적 import·문자열 scripts/*.ts 호출을 재귀 추적한다.
        # 분할·계산된 경로, 동적 호출, 외부 패키지 및 비문자열 파일 접근은 찾지 못한다.
        scripts = json.loads((ROOT / 'packages/db/package.json').read_text())['scripts']
        doc = re.compile(r"[\"'`](?:\.\./)*(docs/[^\"'`*$\s]+)[\"'`]")
        imports = re.compile(r"(?:from\s*|import\s*\(|import\s*)[\"'`](\.{1,2}/[^\"'`]+)[\"'`]")
        calls = re.compile(r"[\"'`](scripts/[^\"'`]+\.(?:ts|js|mjs|cjs))[\"'`]")
        for name, inputs in (('db:verify', DB_VERIFY_INPUTS),
                             ('db:verify:migrations', DB_MIGRATION_INPUTS),
                             ('db:verify:retention:suite', DB_RETENTION_INPUTS)):
            with self.subTest(command=name):
                pending = [ROOT / 'packages/db' / path for path in re.findall(r'scripts/[\w./-]+\.(?:ts|js|mjs|cjs)', scripts[name])]
                visited, read = set(), set()
                while pending:
                    file = pending.pop().resolve()
                    if file in visited:
                        continue
                    self.assertTrue(file.is_file(), str(file))
                    visited.add(file)
                    source = file.read_text(errors='ignore')
                    read.update(doc.findall(source))
                    pending.extend(file.parent / path for path in imports.findall(source))
                    pending.extend(ROOT / 'packages/db' / path for path in calls.findall(source))
                self.assertEqual(read, set(inputs))

    def test_db_document_classification(self):
        for path in DB_VERIFY_INPUTS:
            with self.subTest(path=path):
                self.assertEqual(classify([path]), expected(db_verify=True, contract=path == 'docs/contracts/DB.md',
                                                          db_migrations=path in DB_MIGRATION_INPUTS))
        for path in DB_MIGRATION_INPUTS:
            with self.subTest(path=path):
                self.assertEqual(classify([path]), expected(db_migrations=True, contract=path == 'docs/contracts/DB.md',
                                                          db_verify=path in DB_VERIFY_INPUTS))
        self.assertEqual(classify(['docs/planning/index.json', 'apps/local/src/main.ts']),
                         expected(code=True, local=True, contract=True, db_verify=True))
        self.assertEqual(classify(['docs/db/evidence/T277-44-inputs.json', 'packages/server/src/http.ts']),
                         expected(code=True, server=True, local=True, contract=True, db_migrations=True))

    def test_openapi_with_other_docs_runs_contract(self):
        self.assertTrue(classify(['docs/contracts/openapi.yaml', 'docs/FUNCTIONAL.md', 'wiki/index.md'])['contract'])

    def test_other_docs_only_stays_docs_only(self):
        for paths in (['docs/FUNCTIONAL.md'],
                      ['docs/contracts/INFRA.md'],
                      ['design/feedback.md', 'wiki/decisions.md', 'README.md'],
                      ['03_outputs/report.html']):
            with self.subTest(paths=paths):
                self.assertEqual(classify(paths), DOCS_ONLY)

    def test_openapi_lookalike_paths_stay_docs_only(self):
        for path in ('docs/contracts/openapi.yaml.bak', 'docs/openapi.yaml', 'docs/contracts/old/openapi.yaml'):
            with self.subTest(path=path):
                self.assertEqual(classify([path]), DOCS_ONLY)

    def test_web_token_source_is_code(self):
        # scripts/web-tokens.ts의 입력이 바뀌면 static·unit(토큰 일치 검사)·build·e2e-smoke가 모두 돌아야 한다.
        full = expected(code=True, server=True, local=True, contract=True)
        self.assertEqual(classify(['design/base.tokens.json']), full)
        self.assertEqual(classify(['design/base.tokens.json', 'design/README.md', 'wiki/log.md']), full)

    def test_other_design_files_stay_docs_only(self):
        for path in ('design/base.tokens.json.bak', 'design/blocks/base.tokens.json',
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
                         expected(code=True, server=True, local=True, contract=True))
        self.assertEqual(classify(['apps/local/src/main.ts']),
                         expected(code=True, local=True, contract=True))
        self.assertEqual(classify(['.github/workflows/ci.yml', 'docs/contracts/openapi.yaml']),
                         expected(code=True, server=True, local=True, contract=True))
        self.assertEqual(classify(['packages/server/src/http.ts', 'docs/contracts/API.md', 'docs/FUNCTIONAL.md']),
                         expected(code=True, server=True, local=True, contract=True))


class ScopeOutputTest(unittest.TestCase):
    """scope.py를 실제 git 변경으로 실행해 GITHUB_OUTPUT 줄을 확인한다."""

    def run_scope(self, changed=(), renamed=()):
        """changed는 새로 쓰는 경로, renamed는 내용을 그대로 둔 채 옮기는 (옛 경로, 새 경로)."""
        script = Path(__file__).resolve().parent / 'scope.py'
        with tempfile.TemporaryDirectory() as repo:
            git = ['git', '-C', repo, '-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid']
            subprocess.run(['git', 'init', '-q', repo], check=True)
            # 이름 바꾸기 감지를 켜 두어 사용자·러너의 git 설정과 관계없이 같은 조건에서 시험한다.
            subprocess.run([*git, 'config', 'diff.renames', 'true'], check=True)
            Path(repo, 'seed').write_text('seed\n')
            for old, _ in renamed:
                Path(repo, old).parent.mkdir(parents=True, exist_ok=True)
                Path(repo, old).write_text(f'{old}\n' * 20)
            subprocess.run([*git, 'add', '-A'], check=True)
            subprocess.run([*git, 'commit', '-qm', 'seed'], check=True)
            base = subprocess.check_output(['git', '-C', repo, 'rev-parse', 'HEAD']).decode().strip()
            for path in changed:
                Path(repo, path).parent.mkdir(parents=True, exist_ok=True)
                Path(repo, path).write_text('changed\n')
            for old, new in renamed:
                Path(repo, new).parent.mkdir(parents=True, exist_ok=True)
                subprocess.run([*git, 'mv', old, new], check=True)
            subprocess.run([*git, 'add', '-A'], check=True)
            subprocess.run([*git, 'commit', '-qm', 'change'], check=True)
            output, summary = Path(repo, '.out'), Path(repo, '.summary')
            env = {**os.environ, 'BASE_SHA': base, 'GITHUB_OUTPUT': str(output), 'GITHUB_STEP_SUMMARY': str(summary)}
            subprocess.run([sys.executable, str(script)], cwd=repo, env=env, check=True)
            return dict(line.split('=', 1) for line in output.read_text().split())

    def expected_output(self, **changes):
        return {key: str(value).lower() for key, value in expected(**changes).items()}

    def test_openapi_only_output(self):
        self.assertEqual(self.run_scope(['docs/contracts/openapi.yaml']),
                         self.expected_output(contract=True))

    def test_design_token_source_output(self):
        self.assertEqual(self.run_scope(['design/base.tokens.json']),
                         self.expected_output(code=True, server=True, local=True, contract=True))

    def test_other_docs_only_output(self):
        self.assertEqual(self.run_scope(['docs/FUNCTIONAL.md', 'docs/contracts/INFRA.md']),
                         self.expected_output())

    def test_contract_documents_only_output(self):
        for path in ('docs/contracts/API.md', 'docs/contracts/DB.md'):
            with self.subTest(path=path):
                self.assertEqual(self.run_scope([path]),
                                 self.expected_output(contract=True, db_verify=path == 'docs/contracts/DB.md',
                                                      db_migrations=path == 'docs/contracts/DB.md'))

    def test_db_document_outputs(self):
        self.assertEqual(self.run_scope(['docs/planning/index.json']), self.expected_output(db_verify=True))
        self.assertEqual(self.run_scope(['docs/db/evidence/T277-44-inputs.json']),
                         self.expected_output(db_migrations=True))

    def test_docs_and_code_output(self):
        self.assertEqual(self.run_scope(['docs/contracts/DB.md', 'packages/server/src/http.ts']),
                         self.expected_output(code=True, server=True, local=True, contract=True, db_verify=True,
                                              db_migrations=True))

    def test_code_input_renamed_to_document_path_is_code(self):
        # 옛 경로가 코드 입력이면 새 경로가 문서여도 코드 변경이다.
        self.assertEqual(self.run_scope(renamed=[('design/base.tokens.json', 'design/old.tokens.json')]),
                         self.expected_output(code=True, server=True, local=True, contract=True))

    def test_code_moved_under_docs_is_code(self):
        for old, new, scope in (
                ('packages/server/src/http.ts', 'docs/examples/http.ts', {'server': True}),
                ('apps/local/src/main.ts', 'docs/examples/main.ts', {})):
            with self.subTest(old=old):
                self.assertEqual(self.run_scope(renamed=[(old, new)]),
                                 self.expected_output(code=True, local=True, contract=True, **scope))

    def test_document_rename_stays_docs_only(self):
        self.assertEqual(self.run_scope(renamed=[('docs/FUNCTIONAL.md', 'docs/archive/FUNCTIONAL.md'),
                                                 ('design/feedback.md', 'wiki/feedback.md')]),
                         self.expected_output())


if __name__ == '__main__':
    unittest.main()
