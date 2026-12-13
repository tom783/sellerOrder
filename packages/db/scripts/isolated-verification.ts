import assert from "node:assert/strict";
import type pg from "pg";

// 직접 과거 자료·변이 시험 전 실제 연결 대상을 확인한다. 런타임 모듈로 내보내지 않는다.
export async function assertIsolatedVerificationDb(client: pg.Client, connection: string | undefined, marker: string | undefined) {
  assert.equal(marker, "1", "격리 DB 명시가 필요합니다.");
  assert(connection, "격리 DB URL이 필요합니다.");
  const url = new URL(connection);
  assert.match(url.pathname, /^\/sellerorder_verify[a-z_]*$/, "검증 DB 이름만 허용합니다.");
  assert(url.searchParams.get("host")?.startsWith("/tmp/"), "전용 /tmp Unix socket만 허용합니다.");
  const actual = (await client.query("SELECT current_database() name,current_setting('server_version_num') version,current_setting('listen_addresses') listener,inet_server_addr() address")).rows[0];
  assert.equal(actual.name, decodeURIComponent(url.pathname.slice(1)), "실제 DB와 선언한 검증 DB가 다릅니다.");
  assert.match(actual.name, /^sellerorder_verify[a-z_]*$/);
  assert(Number(actual.version) >= 170000 && Number(actual.version) < 180000, "PG17만 허용합니다.");
  assert.equal(actual.listener, "", "TCP 수신 클러스터는 금지합니다.");
  assert.equal(actual.address, null, "실제 Unix socket 연결만 허용합니다.");
}
