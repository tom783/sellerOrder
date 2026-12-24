import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { insert } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-209 홈 스냅샷에 고정한 발주서별 가장 이른 발송 기한과 기한을 넘기는 주문 수(DB.md §24.10), 원본 발송 기한의 저장 규칙(§27.8). 격리 PG17 전용.
type Row = Record<string, unknown>;
type Refused = (Error & { code: string; constraint?: string; table?: string }) | undefined;
const target = "20261224075000_home_snapshot_deadline.sql", validate = "20261224075100_dispatch_due_validate.sql", check = "read_snapshot_dispatch_deadline", form = "order_item_dispatch_due";
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
// 문서의 읽는 SQL을 그대로 실행한다.
const documented = contract.split("<!-- sql:dispatch-deadline -->\n```sql\n"); assert.equal(documented.length, 2);
const readSql = documented[1]!.split("\n```")[0]!.replaceAll(":seller", "$1").replaceAll(":snapshot", "$2");
const e = await environment("homedeadline"), empty = await environment("homedeadlineempty"), broken = await environment("homedeadlinebroken");
const before = await mkdtemp(join(tmpdir(), "sellerorder-deadline-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-deadline-through-"));
const down = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
const visibility = createHash("sha256").update("발송 기한 합성 가림").digest();
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= validate)) {
    await copyFile(`migrations/${file}`, join(through, file));
    if (file < target) await copyFile(`migrations/${file}`, join(before, file));
  }
  await Promise.all([e.migrate(before), empty.migrate(through), broken.migrate(before)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup"), blank = await empty.client();
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  type Who = typeof a;
  async function begin(client: pg.Client = app, role = "sellerorder_app", who: Who = a) {
    await client.query(`BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  // 한 시도를 되돌리며 결과만 본다.
  async function attempt(client: pg.Client, run: () => Promise<unknown>) {
    await client.query("SAVEPOINT attempt"); const error = (await outcome(run())).error as Refused;
    await client.query("ROLLBACK TO SAVEPOINT attempt"); return error;
  }
  async function home(client: pg.Client, who: Who = a) {
    const s = { seller_id: who.seller }, common = { ...s, actor_user_id: who.user, visibility_digest: visibility };
    const covered = (snapshot_id: string, dataset: string) => insert(client, "read_snapshot_coverage", { ...s, snapshot_id, dataset, state: "complete", observed_as_of: new Date(), stale: false });
    const source = await insert(client, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) }); await covered(source, "connection_rows");
    const token = await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
    const root = await insert(client, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token });
    await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "home" });
    for (const dataset of ["products", "tasks", "dispatches"]) await covered(root, dataset);
    return { root, source };
  }
  // 두 열을 모르는 지금 서버의 INSERT(packages/server/src/read-snapshot.ts newHome). 열 목록을 그대로 옮겼다.
  const oldServer = (client: pg.Client, root: string, batch: string) => client.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,delivered_at,delivery_attempt_id,delivery_event_id) SELECT b.seller_id,$1,b.id,b.scheduled_at,b.state,b.delivered_at IS NOT NULL,b.delivered_at,b.delivery_attempt_id,b.delivery_evidence_event_id FROM purchase_orders b WHERE b.id=$2", [root, batch]);
  // 두 열을 쓰는 서버의 INSERT. 기한은 마이크로초까지 그대로 보내려고 글자로 넣는다.
  const store = (client: pg.Client, root: string, batch: string, late: number | null, due: string | null, who: Who = a, scheduled = at) =>
    client.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,late_order_count,earliest_dispatch_due_at) VALUES($1,$2,$3,$4,'차수열림',false,$5,$6)", [who.seller, root, batch, scheduled, late, due]);
  const at = "2026-12-14T15:00:00.000000Z", same = at, prior = "2026-12-14T14:59:59.999999Z", later = "2026-12-14T15:00:00.000001Z"; // fixture 차수의 예정 시각과 양옆 1마이크로초
  const saved = async (root: string) => (await db.query("SELECT batch_id,late_order_count late,earliest_dispatch_due_at=scheduled_at same,to_char(earliest_dispatch_due_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS.US') due,xmin::text FROM read_snapshot_dispatches WHERE snapshot_id=$1", [root])).rows as Row[];
  const structure = async (client: pg.Client) => {
    const found: Record<string, Row[]> = {};
    for (const [key, sql] of Object.entries({
      columns: "SELECT c.relname,a.attnum-(SELECT count(*) FROM pg_attribute d WHERE d.attrelid=c.oid AND d.attnum>0 AND d.attnum<a.attnum AND d.attisdropped) n,a.attname,format_type(a.atttypid,a.atttypmod) type,a.attnotnull,a.attgenerated,pg_get_expr(d.adbin,d.adrelid) def,a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1,2",
      constraints: "SELECT conrelid::regclass::text t,conname,pg_get_constraintdef(oid) def,convalidated FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype<>'n' ORDER BY 1,2",
      indexes: "SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1",
      functions: "SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1",
      triggers: "SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2",
      policies: "SELECT * FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
      tables: "SELECT relname,pg_get_userbyid(relowner) owner,relacl::text,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','v') ORDER BY 1",
    })) { found[key] = (await client.query(sql)).rows; assert(found[key].length > 0, key); }
    return found;
  };

  // HD01: 직전 판에서 만든 스냅샷을 둔 채 올린다.
  await begin(); const past = await home(app); await oldServer(app, past.root, a.batch); await app.query("COMMIT");
  // 규칙에 맞는 기한이 있는 옛 주문: 날짜만 온 것, 시각까지 온 것. b의 주문은 기한을 모른다.
  const item = async (due: string | null) => insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: randomUUID(), sale_option_id: a.option, quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date(), dispatch_due_at: due });
  await begin(db, "sellerorder_owner"); await item("2026-12-15T14:59:59.999Z"); await item("2026-12-15T05:00:00Z"); await db.query("COMMIT");
  const orders = async () => (await db.query("SELECT to_jsonb(i) r,xmin::text FROM order_items i ORDER BY id")).rows, oldOrders = await orders(); assert.equal(oldOrders.filter(x => x.r.dispatch_due_at !== null).length, 2);
  const rows = async () => (await db.query("SELECT to_jsonb(d)-'late_order_count'-'earliest_dispatch_due_at' r,xmin::text FROM read_snapshot_dispatches d ORDER BY id")).rows;
  const original = await structure(db), kept = await rows(); assert.equal(kept.length, 1);
  await e.migrate(through); await e.migrate(through); const upgraded = await structure(db);
  assert.deepEqual(await rows(), kept, "기존 행은 다시 쓰지 않음"); assert.deepEqual(await orders(), oldOrders, "기존 주문도 그대로"); assert.deepEqual((await saved(past.root)).map(x => [x.late, x.due]), [[null, null]], "옛 판의 행은 모름");
  assert.deepEqual(await structure(blank), upgraded, "빈 DB와 직전 판 upgrade의 구조");
  const only = (from: typeof original, other: typeof original, key: string) => { const has = new Set(other[key]!.map(x => JSON.stringify(x))); return from[key]!.filter(x => !has.has(JSON.stringify(x))); };
  assert.deepEqual(only(upgraded, original, "columns").map(x => [x.relname, x.attname, x.type, x.attnotnull, x.def, x.attacl]), [["read_snapshot_dispatches", "earliest_dispatch_due_at", "timestamp with time zone", false, null, null], ["read_snapshot_dispatches", "late_order_count", "integer", false, null, null]]);
  assert.deepEqual(only(upgraded, original, "constraints").map(x => [x.t, x.conname, x.convalidated]), [["order_items", form, true], ["read_snapshot_dispatches", check, true]]);
  for (const key of ["indexes", "functions", "triggers", "policies", "tables"]) assert.deepEqual(upgraded[key], original[key], key);
  for (const key of ["columns", "constraints"]) assert.deepEqual(only(original, upgraded, key), [], key);
  await begin(); const lost = await home(app); await store(app, lost.root, a.batch, 2, prior); await app.query("COMMIT");
  await down(); assert.deepEqual(only(upgraded, await structure(db), "constraints").map(x => x.conname), [form], "둘째 파일의 down은 검증 표시만 되돌림");
  await down(); assert.deepEqual(await structure(db), original, "down 구조"); await e.migrate(through); assert.deepEqual(await structure(db), upgraded);
  assert.deepEqual((await saved(lost.root)).map(x => [x.late, x.due]), [[null, null]], "down이 버린 값은 다시 올려도 모름");
  process.stdout.write("통과 HD01 옛 판의 스냅샷 행은 그대로 남고 두 값은 NULL, 빈 DB와 직전 판 upgrade의 구조 같음, 바뀐 것은 열 둘과 CHECK 둘뿐, 기한이 있는 옛 주문도 그대로, down/up\n");

  // HD01-2: 규칙에 어긋난 옛 기한이 있으면 둘째 파일이 실패하고, 고치면 이어서 올라간다.
  const old = await broken.client(); await old.query("BEGIN"); const c = await fixture(old); await old.query("UPDATE order_items SET dispatch_due_at='2026-12-15T05:00:00.5Z' WHERE id=$1", [c.item]); await old.query("COMMIT");
  const stopped = (await outcome(broken.migrate(through))).error as (Error & { stdout: string; stderr: string }) | undefined; assert(stopped, "어긋난 옛 행이 있는데 적용됨");
  assert.match(stopped.stdout + stopped.stderr, new RegExp(`check constraint "${form}" of relation "order_items" is violated by some row`));
  const applied = async () => (await old.query("SELECT version FROM schema_migrations WHERE version>='20261224075000' ORDER BY 1")).rows.map(x => x.version);
  assert.deepEqual(await applied(), ["20261224075000"]);
  const stuck = (await outcome(old.query("UPDATE order_items SET quantity=2 WHERE id=$1", [c.item]))).error as Refused; assert.deepEqual([stuck?.code, stuck?.constraint], ["23514", form], "고치기 전에는 다른 칸의 변경도 거부");
  await old.query("UPDATE order_items SET dispatch_due_at=date_trunc('second',dispatch_due_at) WHERE id=$1", [c.item]); await broken.migrate(through); assert.deepEqual(await applied(), ["20261224075000", "20261224075100"]); assert.deepEqual(await structure(old), upgraded);
  process.stdout.write("통과 HD01 어긋난 옛 기한이 있으면 검증 파일이 실패하고 첫 파일만 남음, 그 행을 고친 뒤 다시 올리면 구조가 같음\n");

  // HD02: 두 값과 예정 시각의 모순
  await begin(); const table = await home(app);
  const allowed: [string, number | null, string | null][] = [["모름", null, null], ["0, 기한을 아는 주문 없음", 0, null], ["0, 예정과 같음", 0, same], ["0, 예정보다 뒤", 0, later], ["1, 예정보다 앞", 1, prior], ["여럿, 예정보다 앞", 37, prior]];
  const denied: [string, number | null, string | null][] = [["음수, 기한 없음", -1, null], ["음수, 앞", -1, prior], ["1, 기한 없음", 1, null], ["1, 예정과 같음", 1, same], ["1, 뒤", 1, later], ["0, 앞", 0, prior], ["모르는데 앞", null, prior], ["모르는데 뒤", null, later]];
  const wrong: string[] = [];
  for (const [label, late, due] of allowed) { const error = await attempt(app, () => store(app, table.root, a.batch, late, due)); if (error) wrong.push(`${label}: 통과해야 하는데 ${error.code} ${error.constraint}`); }
  for (const [label, late, due] of denied) { const error = await attempt(app, () => store(app, table.root, a.batch, late, due)); if (!error || error.code !== "23514" || error.constraint !== check || error.table !== "read_snapshot_dispatches") wrong.push(`${label}: ${check} 23514여야 하는데 ${error ? `${error.code} ${error.constraint} ${error.message}` : "저장됨"}`); }
  assert.deepEqual(wrong, [], wrong.join("\n")); await app.query("ROLLBACK");
  process.stdout.write(`통과 HD02 통과 ${allowed.length}종, 거부 ${denied.length}종은 모두 23514 ${check}, 예정 시각의 양옆 1마이크로초를 가름\n`);

  // HD03: 옛 서버의 저장, 앱 역할의 쓰기와 읽기, 다른 판매자
  await begin(); const unknown = await home(app); await oldServer(app, unknown.root, a.batch); await app.query("COMMIT");
  assert.deepEqual((await saved(unknown.root)).map(x => [x.late, x.due]), [[null, null]], "옛 서버의 INSERT");
  await begin(); const filled = await home(app); await store(app, filled.root, a.batch, 3, prior); await app.query("COMMIT");
  const read = async (root: string, who: Who = a) => { await begin(app, "sellerorder_app", who); const found = (await app.query(readSql, [a.seller, root])).rows as Row[]; await app.query("COMMIT"); return found; };
  const first = await read(filled.root); assert.deepEqual(first.map(x => [x.batch_id, x.late_order_count]), [[a.batch, 3]]); assert.equal((await saved(filled.root))[0]!.due, "2026-12-14 23:59:59.999999");
  assert.deepEqual((await read(unknown.root)).map(x => [x.late_order_count, x.earliest_dispatch_due_at]), [[null, null]]);
  assert.deepEqual(await read(filled.root, b), [], "다른 판매자의 읽기");
  await begin(app, "sellerorder_app", b);
  assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_dispatches WHERE late_order_count IS NOT NULL OR earliest_dispatch_due_at IS NOT NULL")).rows[0].n, 0);
  guard(await attempt(app, () => store(app, filled.root, a.batch, 3, prior)), "42501", "so_read_snapshot_guard", "현재 seller snapshot 필요");
  guard(await attempt(app, () => store(app, filled.root, b.batch, 3, prior, b)), "23503", "so_read_snapshot_guard", "같은 seller snapshot 필요");
  const mine = await home(app, b); assert.equal(await attempt(app, () => store(app, mine.root, b.batch, 3, prior, b)), undefined, "자기 스냅샷에는 저장됨"); await app.query("ROLLBACK");
  process.stdout.write("통과 HD03 두 열을 모르는 INSERT는 그대로 저장되고 NULL, 앱 역할의 쓰기와 문서의 읽기, 다른 판매자는 0행이고 쓰기 거부 2종\n");

  // HD04: 저장한 뒤에는 고칠 수 없다. 앱에는 UPDATE 권한이 없고, 권한이 있는 owner도 기존 guard가 막는다.
  const changes: [string, string, string, boolean][] = [
    ["수만 고침", filled.root, "late_order_count=4", true], ["기한만 고침", filled.root, "earliest_dispatch_due_at=earliest_dispatch_due_at-interval '1 hour'", true],
    ["수만 비움", filled.root, "late_order_count=NULL", false], ["기한만 비움", filled.root, "earliest_dispatch_due_at=NULL", false], ["둘 다 비움", filled.root, "late_order_count=NULL,earliest_dispatch_due_at=NULL", true],
    ["모르는 수만 채움", unknown.root, "late_order_count=0", true], ["모르는 기한만 채움", unknown.root, "earliest_dispatch_due_at=scheduled_at", false], ["둘 다 채움", unknown.root, "late_order_count=0,earliest_dispatch_due_at=scheduled_at", true],
  ];
  const frozen = [await saved(filled.root), await saved(unknown.root)];
  for (const [label, root, set, consistent] of changes) {
    const update = (client: pg.Client) => client.query(`UPDATE read_snapshot_dispatches SET ${set} WHERE snapshot_id=$1`, [root]);
    await begin(); const byApp = await attempt(app, () => update(app)); await app.query("ROLLBACK");
    assert(byApp, label); assert.equal(byApp.code, "42501", label); assert.match(byApp.message, /permission denied for table read_snapshot_dispatches/);
    await begin(db, "sellerorder_owner"); guard(await attempt(db, () => update(db)), "23514", "so_read_snapshot_guard", "읽기 snapshot 변경 금지");
    // guard를 끄면 CHECK에 맞는 값은 고쳐진다. 막은 것이 CHECK가 아니라 guard임을 본다.
    await db.query("ALTER TABLE read_snapshot_dispatches DISABLE TRIGGER read_snapshot_guard"); const loose = await attempt(db, async () => assert.equal((await update(db)).rowCount, 1));
    assert.equal(loose?.constraint, consistent ? undefined : check, label); assert.equal(loose?.code, consistent ? undefined : "23514", label); await db.query("ROLLBACK");
  }
  assert.deepEqual([await saved(filled.root), await saved(unknown.root)], frozen);
  process.stdout.write(`통과 HD04 저장 뒤 변경 ${changes.length}종(고치기, 채우기, 비우기)을 앱은 42501, owner는 기존 guard가 23514로 거부, guard를 끄면 고쳐짐\n`);

  // HD05: 날짜만 온 기한(그날 KST 23:59:59.999)은 넣은 값 그대로이고, 원본이 바뀌어도 이 스냅샷은 그대로다.
  const day = "2026-12-15T14:59:59.999Z", due = (value: string) => db.query("UPDATE order_items SET dispatch_due_at=$2 WHERE id=$1", [a.item, value]);
  await begin(db, "sellerorder_owner"); await due(day); await db.query("COMMIT");
  const dated = async () => { await begin(); const made = await home(app); await app.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,late_order_count,earliest_dispatch_due_at) SELECT b.seller_id,$1,b.id,b.scheduled_at,b.state,false,(i.dispatch_due_at<b.scheduled_at)::int,i.dispatch_due_at FROM purchase_orders b JOIN order_items i ON i.seller_id=b.seller_id AND i.id=$3 WHERE b.id=$2", [made.root, a.batch, a.item]); await app.query("COMMIT"); return made; };
  const page = await dated(), firstPage = await read(page.root); assert.equal((await saved(page.root))[0]!.due, "2026-12-15 23:59:59.999000");
  assert.deepEqual([(firstPage[0]!.earliest_dispatch_due_at as Date).toISOString(), firstPage[0]!.late_order_count], [day, 0]);
  await begin(db, "sellerorder_owner"); await due("2026-12-14T05:00:00Z"); await db.query("COMMIT");
  assert.deepEqual(await read(page.root), firstPage, "원본 기한이 바뀌어도 다음 페이지는 같은 값"); assert.deepEqual((await saved((await dated()).root)).map(x => [x.late, x.due]), [[1, "2026-12-14 14:00:00.000000"]], "새 스냅샷만 새 값");
  process.stdout.write("통과 HD05 날짜만 온 기한이 KST 23:59:59.999 그대로, 원본 기한을 바꿔도 같은 스냅샷은 그대로이고 새 스냅샷만 바뀜\n");

  // HD06: 원본 기한의 저장 규칙. 앱 역할의 INSERT와 UPDATE, 세션 시간대 둘.
  const good: [string, string | null][] = [["모름", null], ["KST 23:59:59.000", "2026-12-15T23:59:59+09:00"], ["KST 23:59:59.999", "2026-12-15T23:59:59.999+09:00"], ["KST 14:00:00", "2026-12-15T14:00:00+09:00"]];
  const bad: [string, string][] = [["KST 14:00:00.500", "2026-12-15T14:00:00.5+09:00"], ["KST 23:59:59.998", "2026-12-15T23:59:59.998+09:00"], ["KST 23:59:59.999의 1마이크로초 뒤", "2026-12-15T23:59:59.999001+09:00"], ["UTC 23:59:59.999", "2026-12-15T23:59:59.999Z"], ["무한대", "infinity"], ["음의 무한대", "-infinity"]];
  const add = (value: string | null) => app.query("INSERT INTO order_items(seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at,dispatch_due_at) VALUES($1,$2,$3,$4,$5,1,'합성','합성','합성','SALE',now(),$6)", [a.seller, a.order, a.source, randomUUID(), a.option, value]);
  const change = async (value: string | null) => assert.equal((await app.query("UPDATE order_items SET dispatch_due_at=$2 WHERE id=$1", [a.item, value])).rowCount, 1);
  for (const zone of ["UTC", "Asia/Seoul"]) {
    await begin(); await app.query("SELECT set_config('TimeZone',$1,true)", [zone]); assert.equal((await app.query("SHOW TimeZone")).rows[0].TimeZone, zone);
    for (const [how, run] of [["INSERT", add], ["UPDATE", change]] as const) {
      for (const [label, value] of good) assert.equal(await attempt(app, () => run(value)), undefined, `${zone} ${how} ${label}`);
      for (const [label, value] of bad) { const error = await attempt(app, () => run(value)); assert.deepEqual([error?.code, error?.constraint, error?.table], ["23514", form, "order_items"], `${zone} ${how} ${label}`); }
    }
    await app.query("ROLLBACK");
  }
  process.stdout.write(`통과 HD06 발송 기한 통과 ${good.length}종, 거부 ${bad.length}종은 모두 23514 ${form}, INSERT와 UPDATE가 같고 세션 시간대 UTC와 Asia/Seoul이 같음\n`);

  // HD07: 두 값이 든 행도 기존 함수가 파기한다. 만료되지 않은 스냅샷은 남는다.
  const roots = [filled.root, filled.source, unknown.root, unknown.source];
  await db.query("BEGIN; ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
  await db.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()-interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '900 seconds',expires_at=t.v,forget_at=t.v+interval '86400 seconds' FROM t WHERE id=ANY($1::uuid[])", [roots]);
  await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE s.id=t.snapshot_id AND s.id=ANY($1::uuid[])", [roots]);
  await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; COMMIT");
  const purge = async (who: Who) => { await begin(cleanup, "sellerorder_cleanup", who); const n = (await cleanup.query("SELECT so_cleanup_read_snapshots(1000) n")).rows[0].n; await cleanup.query("COMMIT"); return n; };
  assert.equal(await purge(b), 0, "다른 판매자의 파기"); assert.equal((await saved(filled.root)).length, 1);
  assert.equal(await purge(a), roots.length); assert.deepEqual([await saved(filled.root), await saved(unknown.root)], [[], []]); assert.equal((await saved(page.root)).length, 1);
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=ANY($1::uuid[]) AND payload_purged_at IS NOT NULL", [roots])).rows[0].n, roots.length);
  process.stdout.write("통과 HD07 두 값이 든 행과 NULL인 행을 기존 정리 함수가 파기, 만료 전 스냅샷과 다른 판매자의 호출은 영향 없음\n");
} finally { await e.close(); await empty.close(); await broken.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
