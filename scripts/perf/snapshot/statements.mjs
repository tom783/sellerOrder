// 중첩 문장의 호출·계획 횟수와 시간, 함수별 시간을 모은다. 값은 pg_stat_statements(track=all, track_planning)와 track_functions=all.
export const resetStatements = admin => admin.query("SELECT pg_stat_statements_reset(), pg_stat_reset()");
export async function readStatements(admin, limit = 80) {
  const statements = (await admin.query(`SELECT toplevel,calls::int,plans::int,round(total_plan_time::numeric,3)::float8 plan_ms,round(total_exec_time::numeric,3)::float8 exec_ms,
      rows::int,shared_blks_hit::int hit,left(regexp_replace(query,'\\s+',' ','g'),260) query
    FROM pg_stat_statements WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) ORDER BY total_plan_time+total_exec_time DESC LIMIT $1`, [limit])).rows;
  const functions = (await admin.query("SELECT funcname,calls::int,round(total_time::numeric,3)::float8 total_ms,round(self_time::numeric,3)::float8 self_ms FROM pg_stat_user_functions WHERE schemaname='public' ORDER BY total_time DESC")).rows;
  return { statements, functions };
}
