"""within-budget.sh의 공유 마감과 재시도 마감을 검사한다."""
import os
import re
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'scripts/ci/within-budget.sh'
TEXT = (ROOT / '.github/workflows/ci.yml').read_text()


class WithinBudgetTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp = Path(temp.name)
        # 받은 제한 시간만 출력하는 timeout. macOS에는 timeout이 없다.
        fake = self.temp / 'bin/timeout'
        fake.parent.mkdir()
        fake.write_text('#!/bin/sh\necho "$4"\n')
        fake.chmod(0o755)

    def run_script(self, deadline, attempt):
        env = {**os.environ, 'PATH': f'{self.temp}/bin:{os.environ["PATH"]}', 'CI_DEADLINE': deadline,
               'GITHUB_RUN_ATTEMPT': str(attempt), 'RUNNER_TEMP': str(self.temp)}
        return subprocess.run(['bash', str(SCRIPT), 'true'], env=env, capture_output=True, text=True)

    def seconds(self, deadline, attempt):
        result = self.run_script(deadline, attempt)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return int(result.stdout.strip().removesuffix('s'))

    def test_same_attempt_keeps_shared_deadline(self):
        # 첫 시도와 전체 재실행: 늦게 시작한 잡도 남은 시간만 받는다.
        for attempt in (1, 2):
            with self.subTest(attempt=attempt):
                self.assertAlmostEqual(self.seconds(f'{int(time.time()) + 100}@{attempt}', attempt), 100, delta=5)

    def test_same_attempt_rejects_expired_deadline(self):
        for attempt in (1, 2):
            with self.subTest(attempt=attempt):
                self.assertEqual(self.run_script(f'{int(time.time()) - 1}@{attempt}', attempt).returncode, 1)

    def test_retry_gets_new_deadline(self):
        for attempt in (2, 3, 10):
            with self.subTest(attempt=attempt):
                self.assertAlmostEqual(self.seconds(f'{int(time.time()) - 600}@1', attempt), 870, delta=5)

    def test_retry_shares_one_deadline_within_job(self):
        old = f'{int(time.time()) - 600}@1'
        self.seconds(old, 2)
        saved = self.temp / 'ci-retry-deadline-2'
        saved.write_text(str(int(time.time()) + 50))
        self.assertAlmostEqual(self.seconds(old, 2), 50, delta=5)
        saved.write_text(str(int(time.time()) - 1))
        self.assertEqual(self.run_script(old, 2).returncode, 1)

    def test_plain_deadline_is_unchanged(self):
        # image-amd64.yml은 잡 안에서 만든 시각만 넘긴다.
        self.assertAlmostEqual(self.seconds(str(int(time.time()) + 100), 3), 100, delta=5)
        self.assertEqual(self.run_script('', 1).returncode, 1)

    def test_every_job_uses_setup_deadline(self):
        budget = re.search(r'(?m)^BUDGET_SECONDS=(\d+)$', SCRIPT.read_text()).group(1)
        self.assertIn(f'echo "deadline=$(( $(date +%s) + {budget} ))@$GITHUB_RUN_ATTEMPT"', TEXT)
        jobs = re.findall(r'^  ([\w-]+):\n(.*?)(?=^  [\w-]+:\n|\Z)', TEXT[TEXT.index('\njobs:\n') + 7:],
                          re.MULTILINE | re.DOTALL)
        users = [(name, body) for name, body in jobs
                 if name != 'setup' and ('within-budget.sh' in body or './.github/actions/pnpm' in body)]
        self.assertGreater(len(users), 0)
        for name, body in users:
            with self.subTest(job=name):
                self.assertEqual(re.findall(r'CI_DEADLINE: (.*)', body), ['${{ needs.setup.outputs.deadline }}'])


if __name__ == '__main__':
    unittest.main()
