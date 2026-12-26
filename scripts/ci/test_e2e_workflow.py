"""필수 Chromium 판정이 잘못된 선행 결과와 빈 검사를 차단하는지 확인한다."""
import os
import re
import subprocess
import tempfile
import textwrap
import time
import unittest

from scripts.ci.test_integration_workflow import JOBS


class E2EWorkflowTest(unittest.TestCase):
    def test_each_shard_is_a_required_dependency(self):
        gate = JOBS['e2e-smoke']
        jobs = [f'e2e-chromium-{index}' for index in range(1, 4)]
        self.assertEqual({name for name in JOBS if name.startswith('e2e-chromium-')}, set(jobs))
        self.assertIn('    if: always()\n', gate)
        self.assertIn(f'    needs: [setup, {", ".join(jobs)}]\n', gate)
        for index, prefix in enumerate(('FIRST', 'SECOND', 'THIRD'), start=1):
            job = jobs[index - 1]
            self.assertIn(f"      PLAYWRIGHT_SHARD: '{index}/3'\n", JOBS[job])
            self.assertIn('    needs: setup\n', JOBS[job])
            self.assertIn('    timeout-minutes: 10\n', JOBS[job])
            self.assertNotRegex(JOBS[job], r'(?m)^    if:')
            self.assertIn(f'{prefix}_RESULT: ${{{{ needs.{job}.result }}}}', gate)
            self.assertIn(f'{prefix}_PASSED: ${{{{ needs.{job}.outputs.passed }}}}', gate)

    def test_gate_requires_positive_success_for_each_shard(self):
        for key in ('SETUP_RESULT', 'FIRST_RESULT', 'SECOND_RESULT', 'THIRD_RESULT'):
            for value in ('failure', 'cancelled', 'skipped', ''):
                with self.subTest(key=key, value=value):
                    self.assertNotEqual(self.run_gate(**{key: value}).returncode, 0)
        for key in ('FIRST_PASSED', 'SECOND_PASSED', 'THIRD_PASSED'):
            for value in ('0', '', '-1', '1.5'):
                with self.subTest(key=key, value=value):
                    self.assertNotEqual(self.run_gate(**{key: value}).returncode, 0)
        self.assertEqual(self.run_gate().returncode, 0)

    def test_partial_rerun_accepts_previous_success_and_ignores_its_expired_deadline(self):
        expired = f'{int(time.time()) - 1}@1'
        self.assertIn('예산을 소진', self.run_gate(CI_DEADLINE=expired).stdout)
        retry = self.run_gate(CI_DEADLINE=expired, GITHUB_RUN_ATTEMPT='2')
        self.assertEqual(retry.returncode, 0, retry.stdout)

    def run_gate(self, **overrides):
        gate = JOBS['e2e-smoke']
        script = textwrap.dedent(gate.split('        run: |\n', 1)[1])
        env = {**os.environ, 'CI_DEADLINE': f'{int(time.time()) + 60}@1', 'GITHUB_RUN_ATTEMPT': '1'}
        for key in re.findall(r'(?m)^          (\w+_RESULT|\w+_PASSED):', gate):
            env[key] = 'success' if key.endswith('_RESULT') else '1'
        with tempfile.NamedTemporaryFile() as summary:
            env['GITHUB_STEP_SUMMARY'] = summary.name
            return subprocess.run(['bash', '-e', '-o', 'pipefail', '-c', script], env=env | overrides,
                                  capture_output=True, text=True)
