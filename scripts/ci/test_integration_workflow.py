"""DB·서버 시험 잡의 분할·실행 조건과 integration 집계를 ci.yml에 실제로 든 내용으로 검사한다."""
import itertools
import os
import re
import subprocess
import textwrap
import unittest
from pathlib import Path

from scripts.ci import db_groups, server_groups

TEXT = (Path(__file__).resolve().parents[2] / '.github/workflows/ci.yml').read_text()
JOBS = dict(re.findall(r'^  ([\w-]+):\n(.*?)(?=^  [\w-]+:\n|\Z)', TEXT[TEXT.index('\njobs:\n') + 7:],
                       re.MULTILINE | re.DOTALL))
# DB 시험 잡 → 제약 시험 묶음(없으면 None)과 그 잡을 켜는 setup 출력
DB_JOBS = {
    'integration-db': ('a', ('server', 'db_verify')),
    'integration-db-extra': ('b', ('server', 'db_verify')),
    'integration-db-migrations': (None, ('server', 'db_migrations')),
    'integration-db-c': ('c', ('server', 'db_verify')),
    'integration-db-d': ('d', ('server', 'db_verify', 'db_retention')),
}
# 서버 통합 시험 잡 → 돌리는 묶음
SERVER_JOBS = {'integration-server': 'a', 'integration-server-b': 'b'}
# DB 검증 suite → 켜는 setup 출력과 그것을 돌리는 잡
SUITES = {'db:verify:migrations': ('db_migrations', 'integration-db-migrations'),
          'db:verify:retention:suite': ('db_retention', 'integration-db-d')}
OUTPUTS = ('server', 'db_verify', 'db_migrations', 'db_retention')


def steps(job):
    """잡의 단계별 (이름, if 식, 본문)."""
    found = []
    for body in re.split(r'(?m)^      - ', JOBS[job].split('    steps:\n', 1)[1])[1:]:
        name = re.match(r'(?:name|uses): (.*)', body).group(1)
        condition = re.search(r'(?m)^        if: (.*)$', body)
        found.append((name, condition.group(1) if condition else None, body))
    return found


def runs(condition, on):
    """단계의 if 식을 setup 출력 값으로 계산한다. 모르는 식이 섞이면 실패한다."""
    if condition is None:
        return True
    text = re.sub(r"needs\.setup\.outputs\.(\w+) (==|!=) 'true'",
                  lambda m: str((m[1] in on) == (m[2] == '==')), condition)
    text = text.replace("hashFiles('packages/db/migrations/*.sql') != ''", 'True').replace('always()', 'True')
    text = text.replace('&&', ' and ').replace('||', ' or ')
    if not re.fullmatch(r'(?:True|False|and|or|[()\s])+', text):
        raise ValueError(f'해석할 수 없는 조건: {condition}')
    return eval(text)  # noqa: S307 - 위에서 참·거짓·and·or·괄호만 남은 것을 확인했다


class IntegrationWorkflowTest(unittest.TestCase):
    def test_all_split_jobs_are_required_and_checked(self):
        split = {name for name in JOBS if name.startswith('integration-')}
        self.assertEqual(split, set(DB_JOBS) | set(SERVER_JOBS))
        aggregate = JOBS['integration']
        self.assertRegex(aggregate, r'(?m)^    if: always\(\)$')
        needs = re.search(r'(?m)^    needs: \[([^\]]+)\]$', aggregate)
        self.assertIsNotNone(needs)
        self.assertEqual({name.strip() for name in needs.group(1).split(',')}, split | {'setup'})
        for job in split:
            self.assertNotRegex(JOBS[job], r'(?m)^    if:')

    def test_aggregate_rejects_bad_results(self):
        aggregate = JOBS['integration']
        script = textwrap.dedent(aggregate.split('        run: |\n', 1)[1])
        names = {job: name for name, job in re.findall(
            r'(?m)^          (\w+): \$\{\{ needs\.([\w-]+)\.result \}\}$', aggregate)}
        self.assertEqual(set(names), set(DB_JOBS) | set(SERVER_JOBS) | {'setup'})

        def code(**bad):
            env = {**os.environ, **{name: 'success' for name in names.values()}, **bad}
            return subprocess.run(['bash', '-c', script], env=env, capture_output=True).returncode

        self.assertEqual(code(), 0)
        for job, name in names.items():
            for status in ('failure', 'cancelled', 'skipped', ''):
                with self.subTest(job=job, status=status):
                    self.assertNotEqual(code(**{name: status}), 0)

    def test_each_group_and_suite_runs_in_exactly_one_job(self):
        self.assertEqual(sorted(group for group, _ in DB_JOBS.values() if group is not None), sorted(db_groups.NAMES))
        self.assertEqual(sorted(re.findall(r'db_groups\.py run (\w+)', TEXT)), sorted(db_groups.NAMES))
        for job, (group, _) in DB_JOBS.items():
            with self.subTest(job=job):
                self.assertEqual(re.findall(r'db_groups\.py run (\w+)', JOBS[job]), [group] if group is not None else [])
                # 잡마다 제 러너에서 제 PG 17.12 컨테이너를 하나 띄운다.
                self.assertEqual(JOBS[job].count('docker run -d --name sellerorder-verify-pg --network none'), 1)
                self.assertEqual(JOBS[job].count('postgres:17.12-alpine'), 1)
        for suite, (_, job) in SUITES.items():
            self.assertEqual(len(re.findall(rf'@sellerorder/db {suite}$', TEXT, re.MULTILINE)), 1)
            self.assertRegex(JOBS[job], rf'(?m)@sellerorder/db {suite}$')

    def test_db_jobs_follow_the_change_scope(self):
        for size in range(len(OUTPUTS) + 1):
            for on in map(set, itertools.combinations(OUTPUTS, size)):
                for job, (group, switches) in DB_JOBS.items():
                    active = bool(on & set(switches))
                    for name, condition, body in steps(job):
                        if name == '저장소 다시 받기':
                            continue  # setup 출력이 아니라 첫 받기 결과를 본다. test_checkout.py가 검사한다.
                        if name.startswith('actions/checkout'):
                            want = True
                        elif name == '실행 범위 밖':
                            want = not active
                        elif group is not None and f'db_groups.py run {group}' in body:
                            want = bool(on & {'server', 'db_verify'})
                        elif name == '격리 검증 PG 도구 준비':
                            want = bool(on & {'server', *(switch for switch, owner in SUITES.values() if owner == job)})
                        elif suite := next((s for s in SUITES if re.search(rf'(?m)@sellerorder/db {s}$', body)), None):
                            want = bool(on & {'server', SUITES[suite][0]})
                        else:
                            want = active
                        with self.subTest(on=sorted(on), job=job, step=name):
                            self.assertEqual(runs(condition, on), want)

    def test_each_server_group_runs_in_exactly_one_job(self):
        self.assertEqual(sorted(SERVER_JOBS.values()), sorted(server_groups.NAMES))
        self.assertEqual(sorted(re.findall(r'server_groups\.py run (\w+)', TEXT)), sorted(server_groups.NAMES))
        for job, group in SERVER_JOBS.items():
            with self.subTest(job=job):
                self.assertEqual(re.findall(r'server_groups\.py run (\w+)', JOBS[job]), [group])
                # 잡마다 제 러너에서 제 PG 17.12 서비스를 띄운다.
                self.assertEqual(JOBS[job].count('postgres:17.12-alpine'), 1)
                for name, condition, _ in steps(job):
                    if name == '저장소 다시 받기':
                        continue
                    want = {'실행 범위 밖': (True, False)}.get(name, (name.startswith('actions/checkout'), True))
                    self.assertEqual((runs(condition, set()), runs(condition, {'server'})), want, name)
        # 스키마·타입 차이는 한 잡에서 한 번만 본다.
        for check in ('db:schema:check', 'db:types:check'):
            self.assertEqual(len(re.findall(rf'(?m)@sellerorder/db {check}$', TEXT)), 1)


if __name__ == '__main__':
    unittest.main()
