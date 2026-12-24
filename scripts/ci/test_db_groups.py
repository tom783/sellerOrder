"""묶음 대조가 누락·중복·유령 시험을 차단하는지 확인한다."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.ci import db_groups


class DbGroupsTest(unittest.TestCase):
    def setUp(self):
        self.one = ('node', 'scripts/verify-one.ts')
        self.two = ('node', 'scripts/verify-two.ts')
        self.groups = {'a': [list(self.one)], 'b': [list(self.two)]}
        self.available = {self.one[1], self.two[1]}

    def test_missing_duplicate_and_stale(self):
        db_groups.validate(self.groups, [self.one, self.two], self.available)
        cases = [
            ({'a': [list(self.one)], 'b': [list(self.one)]}, [self.one, self.two], self.available),
            ({'a': [list(self.one)], 'b': [list(self.one), list(self.two)]}, [self.one, self.two], self.available),
            (self.groups, [self.one], self.available),
            (self.groups, [self.one, self.two], {self.one[1]}),
        ]
        for groups, expected, available in cases:
            with self.subTest(groups=groups, expected=expected, available=available):
                with self.assertRaises(ValueError):
                    db_groups.validate(groups, expected, available)

    def test_unregistered_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            (base / 'scripts').mkdir()
            (base / 'scripts/verify-one.ts').write_text('')
            (base / 'scripts/verify-two.ts').write_text('')
            (base / 'scripts/verify-new.ts').write_text('')
            (base / 'package.json').write_text('{"scripts":{"db:verify":"node scripts/verify-one.ts && node scripts/verify-two.ts", "db:verify:migrations":"node scripts/verify-one.ts", "db:verify:retention:suite":"node scripts/verify-two.ts"}}')
            manifest = base / 'groups.json'
            import json
            manifest.write_text(json.dumps(self.groups))
            with patch.object(db_groups, 'DB', base), patch.object(db_groups, 'GROUPS', manifest):
                with self.assertRaisesRegex(ValueError, 'verify-new.ts'):
                    db_groups.check()


if __name__ == '__main__':
    unittest.main()
