"""묶음 대조가 누락·중복·유령 시험과 잘못된 묶음을 차단하는지 확인한다."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.ci import db_groups


class DbGroupsTest(unittest.TestCase):
    def setUp(self):
        self.commands = [('node', f'scripts/verify-{name}.ts') for name in ('one', 'two', 'three', 'four')]
        self.groups = {name: [list(command)] for name, command in zip(db_groups.NAMES, self.commands, strict=True)}
        self.available = {command[1] for command in self.commands}

    def rejected(self, message, groups=None, expected=None, available=None):
        with self.assertRaisesRegex(ValueError, message):
            db_groups.validate(self.groups if groups is None else groups,
                               self.commands if expected is None else expected,
                               self.available if available is None else available)

    def test_valid_groups_pass(self):
        self.assertEqual(db_groups.validate(self.groups, self.commands, self.available), self.commands)

    def test_missing_from_every_group(self):
        new = ('node', 'scripts/verify-new.ts')
        self.rejected(r"미등록=\[\('node', 'scripts/verify-new.ts'\)\]", expected=[*self.commands, new],
                      available={*self.available, new[1]})

    def test_duplicate_between_any_two_groups(self):
        for source in db_groups.NAMES:
            for target in db_groups.NAMES:
                with self.subTest(source=source, target=target):
                    groups = {**self.groups, target: [*self.groups[target], self.groups[source][0]]}
                    self.rejected(r"미등록=\[\], 중복=\[\('node'", groups=groups)

    def test_stale_and_absent(self):
        self.rejected(r"원본에 없음=\[\('node'", expected=self.commands[:-1])
        self.rejected(r"파일 없음=\[\('node'", available={command[1] for command in self.commands[:-1]})

    def test_unknown_and_lacking_group_names(self):
        self.rejected(r"없는 묶음 이름=\['z'\]", groups={**self.groups, 'z': [list(self.commands[0])]})
        for name in db_groups.NAMES:
            with self.subTest(name=name):
                self.rejected(rf"빠진 묶음=\['{name}'\]",
                              groups={k: v for k, v in self.groups.items() if k != name})

    def test_empty_group(self):
        for name in db_groups.NAMES:
            with self.subTest(name=name):
                self.rejected(rf"빈 묶음=\['{name}'\]", groups={**self.groups, name: []})

    def test_running_unknown_group_fails(self):
        with patch.object(db_groups, 'check', return_value=self.groups), \
                patch.object(db_groups.subprocess, 'run') as run, \
                patch.object(db_groups.sys, 'argv', ['db_groups.py', 'run', 'z']), \
                contextlib.redirect_stderr(io.StringIO()):  # Actions가 ::error::를 주석으로 읽지 않게 한다
            self.assertEqual(db_groups.main(), 1)
            run.assert_not_called()

    def test_migration_groups_keep_all_commands_in_order(self):
        split = db_groups.MIGRATION_SPLIT
        commands = [*self.commands[:2], split, *self.commands[2:]]
        available = self.available | {split[1]}
        groups = db_groups.split_migrations(commands, available)
        self.assertEqual(list(groups.values()), [commands[:2], commands[2:]])
        with self.assertRaisesRegex(ValueError, '분할 시작 명령'):
            db_groups.split_migrations(self.commands, available)
        with self.assertRaisesRegex(ValueError, '시험 중복'):
            db_groups.split_migrations([*commands, split], available)

    def test_unregistered_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            (base / 'scripts').mkdir()
            for command in self.commands:
                (base / command[1]).write_text('')
            split = db_groups.MIGRATION_SPLIT
            (base / split[1]).write_text('')
            (base / 'scripts/verify-new.ts').write_text('')
            (base / 'package.json').write_text(json.dumps({'scripts': {
                'db:verify': ' && '.join(' '.join(command) for command in self.commands),
                'db:verify:migrations': ' && '.join(('node scripts/verify-one.ts', ' '.join(split))),
                'db:verify:retention:suite': 'node scripts/verify-two.ts'}}))
            manifest = base / 'groups.json'
            manifest.write_text(json.dumps(self.groups))
            with patch.object(db_groups, 'DB', base), patch.object(db_groups, 'GROUPS', manifest):
                with self.assertRaisesRegex(ValueError, 'verify-new.ts'):
                    db_groups.check()


if __name__ == '__main__':
    unittest.main()
