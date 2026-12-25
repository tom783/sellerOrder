"""서버 통합 시험 묶음의 누락·중복·없는 파일을 차단하고 고른 묶음만 돌리는지 확인한다."""
import contextlib
import io
import unittest
from subprocess import CalledProcessError
from unittest.mock import patch

from scripts.ci import server_groups


class ServerGroupsTest(unittest.TestCase):
    def setUp(self):
        self.files = [f'test/{name}.integration.test.ts' for name in ('one', 'two')]
        self.groups = {name: [path] for name, path in zip(server_groups.NAMES, self.files, strict=True)}

    def rejected(self, message, groups=None, files=None):
        with self.assertRaisesRegex(ValueError, message):
            server_groups.validate(groups or self.groups, files or self.files)

    def test_valid_groups_pass(self):
        self.assertEqual(server_groups.validate(self.groups, self.files), self.files)

    def test_new_file_must_be_registered(self):
        self.rejected(r"미등록=\['test/new\.integration\.test\.ts'\]", files=[*self.files, 'test/new.integration.test.ts'])

    def test_duplicate_absent_empty_and_names(self):
        self.rejected(r"중복=\['test/one", groups={**self.groups, 'b': self.files})
        self.rejected(r"파일 없음=\['test/two", files=self.files[:1])
        self.rejected(r"빈 묶음=\['b'\]", groups={'a': self.files, 'b': []})
        self.rejected('묶음 이름', groups={'a': self.files})
        self.rejected('묶음 이름', groups={**self.groups, 'z': self.files})

    def test_filter_matching_two_files_is_rejected(self):
        nested = 'test/sub/test/one.integration.test.ts'
        self.rejected(r"여러 파일에 걸림=\['test/one", groups={**self.groups, 'b': [self.files[1], nested]}, files=[*self.files, nested])

    def test_run_passes_only_the_group_and_keeps_failure(self):
        def code(group, error=None):
            with patch.object(server_groups, 'check', return_value=self.groups), \
                    patch.object(server_groups.subprocess, 'run', side_effect=error) as run, \
                    patch.object(server_groups.sys, 'argv', ['server_groups.py', 'run', group]), \
                    contextlib.redirect_stderr(io.StringIO()):
                return server_groups.main(), run

        result, run = code('a')
        self.assertEqual((result, run.call_args.args[0][-1]), (0, self.files[0]))
        self.assertNotIn(self.files[1], run.call_args.args[0])
        self.assertEqual(code('a', CalledProcessError(1, 'vitest'))[0], 1)
        result, run = code('z')
        self.assertEqual(result, 1)
        run.assert_not_called()


if __name__ == '__main__':
    unittest.main()
