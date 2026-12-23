"""integration 집계가 모든 분리 잡을 실패까지 포함해 확인하는지 검사한다."""
import re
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


if __name__ == '__main__':
    unittest.main()
