"""저장소를 받는 모든 단계가 멈춤을 끊고 한 번 더 받는지 검사한다."""
import re
import unittest
from pathlib import Path

WORKFLOWS = sorted((Path(__file__).resolve().parents[2] / '.github/workflows').glob('*.y*ml'))
FIRST = re.compile(
    r"      - uses: (?P<action>actions/checkout@[0-9a-f]{40} # v\S+)\n"
    r"        id: checkout\n        continue-on-error: true\n        timeout-minutes: (?P<first>\d+)\n"
    r"(?P<options>        with:\n(?:          .*\n)+)"
    r"      - name: 저장소 다시 받기\n        if: steps\.checkout\.outcome != 'success'\n"
    r"        uses: (?P=action)\n        timeout-minutes: (?P<retry>\d+)\n(?P=options)")


class CheckoutTest(unittest.TestCase):
    def test_every_checkout_is_bounded_and_retried(self):
        found = 0
        for path in WORKFLOWS:
            text = path.read_text()
            for name, body in re.findall(r'^  ([\w-]+):\n(.*?)(?=^  [\w-]+:\n|\Z)',
                                         text[text.index('\njobs:\n') + 7:], re.MULTILINE | re.DOTALL):
                uses = body.count('uses: actions/checkout@')
                if not uses:
                    continue
                with self.subTest(workflow=path.name, job=name):
                    pairs = list(FIRST.finditer(body))
                    self.assertEqual(uses, 2 * len(pairs))
                    limit = int(re.search(r'(?m)^    timeout-minutes: (\d+)$', body).group(1))
                    for pair in pairs:
                        # 둘 다 멈춰도 잡 한도보다 먼저 끝난다.
                        self.assertLess(int(pair['first']) + int(pair['retry']), limit)
                found += 1
        self.assertGreater(found, 0)


if __name__ == '__main__':
    unittest.main()
