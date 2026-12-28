import assert from "node:assert/strict";
import type { fixture } from "../pg-fixture.ts";

/**
 * 시험 하나의 업무 시계를 시작한 한국 날짜 안에 둔다. 자료를 준비한 뒤 자정을 넘어도 "오늘"이 바뀌지 않는다.
 * 그날의 마지막 1초 전까지는 실제 시각이다. 그 뒤로는 계속 앞으로 가지만 점점 느려져 자정에 닿지 않는다.
 * 자료 준비(setup)와 서버(앱 역할)와 스냅샷의 as_of가 같은 시계를 읽는다. DB의 다른 가드와 기본값은 실제 시각을 쓴다.
 * 앱 역할의 연결을 열기 전에 부르고, 돌려받은 함수를 시험마다 자료를 준비하기 전에 부른다.
 */
export async function businessDay(pg: Awaited<ReturnType<typeof fixture>>) {
  assert.equal(pg.pool.totalCount, 0, "앱 연결을 열기 전에 업무 시계를 준비해야 합니다.");
  const clocks = { clock_timestamp: "VOLATILE", transaction_timestamp: "STABLE", now: "STABLE" };
  await pg.setup.query(`CREATE SCHEMA test_day; GRANT USAGE ON SCHEMA test_day TO PUBLIC;
    CREATE TABLE test_day.day (last_second timestamptz NOT NULL); INSERT INTO test_day.day VALUES('infinity'); GRANT SELECT ON test_day.day TO PUBLIC;
    CREATE FUNCTION test_day.within(at timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$
      SELECT CASE WHEN at <= last_second THEN at
        ELSE last_second + interval '1 second' - interval '1 second' / (1 + extract(epoch FROM at - last_second)::float8) END FROM test_day.day $$;
    ${Object.entries(clocks).map(([name, volatility]) => `CREATE FUNCTION test_day.${name}() RETURNS timestamptz LANGUAGE sql ${volatility} AS $$ SELECT test_day.within(pg_catalog.${name}()) $$;`).join("\n")}`);
  // 같은 이름의 함수를 앞에 두어 시험과 서버의 SQL을 고치지 않는다.
  await pg.setup.query(`ALTER ROLE ${pg.login} SET search_path=test_day,pg_catalog,public; SET search_path=test_day,pg_catalog,public`);
  // as_of는 search_path를 고정한 가드가 정한다. 이 격리 DB에서만 그 시각의 출처를 바꾸고 나머지 검사는 그대로 둔다.
  const guard = (await pg.setup.query<{ body: string }>("SELECT pg_get_functiondef('public.so_read_snapshot_guard()'::regprocedure) body")).rows[0]!.body;
  const source = "NEW.as_of:=transaction_timestamp();";
  assert.equal(guard.split(source).length, 2, "스냅샷 가드가 as_of를 정하는 문장이 바뀌었습니다.");
  await pg.setup.query(guard.replace(source, () => "NEW.as_of:=test_day.transaction_timestamp();"));
  /** at이 속한 한국 날짜로 시작한다. 비우면 지금이다. */
  return async function start(at: Date | null = null) {
    await pg.setup.query(`UPDATE test_day.day SET last_second=((coalesce($1,pg_catalog.clock_timestamp()) AT TIME ZONE 'Asia/Seoul')::date+1)::timestamp AT TIME ZONE 'Asia/Seoul'-interval '1 second'`, [at]);
  };
}
