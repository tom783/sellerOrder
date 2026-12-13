"""scope.py 판정 회귀 시험. CI setup 잡에서 `python3 -m unittest -v scripts/ci/test_scope.py`로 실행한다."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scope import classify  # noqa: E402

DOCS_ONLY = {'code': False, 'server': False, 'local': False, 'contract': False}


class ScopeTest(unittest.TestCase):
    def test_openapi_only_runs_contract(self):
        # 계약 시험(http.contract.test.ts)이 읽는 openapi만 바뀌어도 계약 시험이 돈다.
        self.assertEqual(classify(['docs/contracts/openapi.yaml']),
                         {'code': False, 'server': False, 'local': False, 'contract': True})

    def test_openapi_with_other_docs_runs_contract(self):
        self.assertTrue(classify(['docs/contracts/openapi.yaml', 'docs/FUNCTIONAL.md', 'wiki/index.md'])['contract'])

    def test_other_docs_only_stays_docs_only(self):
        for paths in (['docs/FUNCTIONAL.md'],
                      ['docs/contracts/API.md'],
                      ['docs/contracts/DB.md', 'docs/contracts/INFRA.md'],
                      ['docs/planning/index.json'],
                      ['design/feedback.md', 'wiki/decisions.md', 'README.md'],
                      ['03_outputs/report.html']):
            with self.subTest(paths=paths):
                self.assertEqual(classify(paths), DOCS_ONLY)

    def test_openapi_lookalike_paths_stay_docs_only(self):
        for path in ('docs/contracts/openapi.yaml.bak', 'docs/openapi.yaml', 'docs/contracts/old/openapi.yaml'):
            with self.subTest(path=path):
                self.assertEqual(classify([path]), DOCS_ONLY)

    def test_existing_code_judgements_unchanged(self):
        self.assertEqual(classify(['packages/server/src/http.ts']),
                         {'code': True, 'server': True, 'local': True, 'contract': True})
        self.assertEqual(classify(['apps/local/src/main.ts']),
                         {'code': True, 'server': False, 'local': True, 'contract': True})
        self.assertEqual(classify(['.github/workflows/ci.yml', 'docs/contracts/openapi.yaml']),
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

    def test_other_docs_only_output(self):
        self.assertEqual(self.run_scope(['docs/FUNCTIONAL.md', 'docs/contracts/API.md']),
                         {'code': 'false', 'server': 'false', 'local': 'false', 'contract': 'false'})


if __name__ == '__main__':
    unittest.main()
