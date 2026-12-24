"""integration 집계가 모든 분리 잡을 실패까지 포함해 확인하는지 검사한다."""
import os
import re
import subprocess
import textwrap
import unittest
from pathlib import Path


class IntegrationWorkflowTest(unittest.TestCase):
    def test_all_split_jobs_are_required_and_checked(self):
        text = (Path(__file__).resolve().parents[2] / '.github/workflows/ci.yml').read_text()
        jobs = dict(re.findall(r'^  ([\w-]+):\n(.*?)(?=^  [\w-]+:\n|\Z)', text,
                               re.MULTILINE | re.DOTALL))
        split = {name for name in jobs if name.startswith('integration-')}
        self.assertTrue(split)
        aggregate = jobs['integration']
        self.assertRegex(aggregate, r'(?m)^    if: always\(\)$')
        needs = re.search(r'(?m)^    needs: \[([^\]]+)\]$', aggregate)
        self.assertIsNotNone(needs)
        self.assertEqual({name.strip() for name in needs.group(1).split(',')}, split | {'setup'})
        for job in split | {'setup'}:
            self.assertIn('needs.' + job + '.result', aggregate)
        self.assertIn('[[ "$result" != success ]]', aggregate)
        self.assertIn('exit 1', aggregate)
        for job in split:
            self.assertNotRegex(jobs[job], r'(?m)^    if:')


    def test_aggregate_rejects_bad_results(self):
        text = (Path(__file__).resolve().parents[2] / '.github/workflows/ci.yml').read_text()
        job = re.search(r'^  integration:\n(.*?)(?=^  [\w-]+:\n|\Z)', text, re.MULTILINE | re.DOTALL).group(1)
        script = textwrap.dedent(job.split('        run: |\n', 1)[1])
        values = {'SETUP_RESULT': 'success', 'DB_RESULT': 'success', 'DB_EXTRA_RESULT': 'success', 'SERVER_RESULT': 'success'}
        self.assertEqual(subprocess.run(['bash', '-c', script], env={**os.environ, **values}, capture_output=True).returncode, 0)
        for name in ('DB_RESULT', 'DB_EXTRA_RESULT'):
            for status in ('failure', 'cancelled', 'skipped'):
                with self.subTest(job=name, status=status):
                    result = subprocess.run(['bash', '-c', script], env={**os.environ, **values, name: status}, capture_output=True)
                    self.assertNotEqual(result.returncode, 0)


if __name__ == '__main__':
    unittest.main()
