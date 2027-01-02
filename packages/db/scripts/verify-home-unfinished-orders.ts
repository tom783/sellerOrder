import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attempt, begin, expire, home, shop, type Refused, type Row } from "./home-snapshot-facts-fixture.ts";
import { cases, COLUMN, LARGE, mapping, migration, mismatches, others, T, task, UNFINISHED, unfinished } from "./home-unfinished-orders-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";

// T277-393 홈 할 일이 끝나지 않은 상품주문 수를 받는다(DB.md §30.3). 격리 PG17 전용. 올리기와 되돌리기는 verify-home-unfinished-orders-upgrade.ts.
const e = await environment("homeunfinished"), through = await mkdtemp(join(tmpdir(), "sellerorder-home-unfinished-"));
const ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
try {
  // 뒤의 이관이 열이나 제약을 바꿔도 이 판의 기대를 그대로 본다.
  for (const file of (await readdir("migrations")).filter(f => f.endsWith(".sql") && f <= migration)) await copyFile(`migrations/${file}`, join(through, file));
  await e.migrate(through);
  const db = await e.client(), app = await e.client("sellerorder_app"), reader = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  const a = await unfinished(db, await shop(db)), b = await unfinished(db, await shop(db)), all = cases(a), refused = all.filter(x => x.expected !== "");

  // UO01 값과 짝. 대상은 표가 받는 값 열한 가지를 모두 본다.
  const kinds = [...(await db.query("SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$2", [T, `${T}_target_kind_check`])).rows[0].d.matchAll(/'([a-z_]+)'::text/g)].map(x => x[1] as string);
  assert.deepEqual([...kinds].sort(), ["mapping_group", ...Object.keys(others(a))].sort(), "대상의 값과 시험에 적은 값");
  await begin(app, a); assert.deepEqual(await mismatches(app, a), []); await app.query("ROLLBACK");
  // 거부한 줄은 수만 빼면 저장된다. 거부가 이 검사 하나 때문임을 보인다.
  const without = (row: Row): Row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== COLUMN));
  await begin(app, a); assert.deepEqual(await mismatches(app, a, refused.map(x => ({ label: `${x.label}에서 수를 뺌`, row: without(x.row), expected: "", stored: null }))), []); await app.query("ROLLBACK");
  ok(`UO01 저장 ${all.length - refused.length}종(0·1·2·큰 수, 열을 적지 않은 줄은 NULL), 거부 ${refused.length}종(음수, 판 없음, 기한 없음, 다른 대상 ${kinds.length - 1}가지)은 모두 23514 ${UNFINISHED}. 거부한 줄은 수만 빼면 저장됨`);

  // UO02 앱 역할로 COMMIT하고 다른 연결에서 읽는다. 서버처럼 한 문장에 여러 줄을 넣어 마지막 하나만 틀리면 홈 전체가 남지 않는다.
  const save = async (...rows: Row[]) => {
    await begin(app, a); const { root } = await home(app, a, {}, [a.product]);
    const done = await outcome((async () => { for (const row of rows) await task(app, a, root, row); await app.query("COMMIT"); })());
    if (done.error) await app.query("ROLLBACK");
    return { root, error: done.error as Refused };
  };
  const read = async (root: string, who = a) => { await begin(reader, who); const rows = (await reader.query(`SELECT target_kind,${COLUMN} FROM ${T} WHERE snapshot_id=$1 ORDER BY position`, [root])).rows; await reader.query("ROLLBACK"); return rows.map(x => `${x.target_kind} ${x[COLUMN]}`); };
  for (const count of ["0", "1", "2", ...LARGE]) { const saved = await save(mapping(a, { [COLUMN]: count })); assert.equal(saved.error, undefined); assert.deepEqual(await read(saved.root), [`mapping_group ${count}`]); }
  const old = await save(mapping(a), others(a).order_item!); assert.equal(old.error, undefined); assert.deepEqual(await read(old.root), ["mapping_group null", "order_item null"]);
  const bad = await save(mapping(a, { [COLUMN]: "3" }), { ...others(a).order_item!, [COLUMN]: "1" }); assert.deepEqual([bad.error?.code, bad.error?.constraint], ["23514", UNFINISHED]); assert.deepEqual(await read(bad.root), []);
  await begin(app, a); const { root: many } = await home(app, a, {}, [a.product]);
  const rows = (counts: (number | null)[]) => app.query(`INSERT INTO ${T}(seller_id,snapshot_id,action_key,target_kind,category,relation,urgent,due_at,position,facts_version,listing_ids,${COLUMN}) SELECT $1,$2,'connect_'||n,'mapping_group','발주·상품','unlinked_sale',true,now()-interval '1 hour',1000+n,1,ARRAY[$3::uuid],c FROM unnest($4::bigint[]) WITH ORDINALITY x(c,n)`, [a.seller, many, a.looseListing, counts]);
  const last: Refused = await attempt(app, () => rows([...Array.from({ length: 599 }, (_, n) => n), -1])); assert.deepEqual([last?.code, last?.constraint], ["23514", UNFINISHED]);
  await rows(Array.from({ length: 600 }, (_, n) => n)); await app.query("COMMIT"); assert.equal((await read(many)).length, 600);
  ok("UO02 앱 역할로 COMMIT한 수를 다른 연결이 그대로 읽음. 한 줄이라도 거부되면 홈이 남지 않고, 600줄을 한 문장에 넣어 마지막 하나만 틀려도 거부됨");

  // UO03 저장한 뒤에는 이 열도 다른 칸과 같이 바꿀 수 없다.
  const kept = (await save(mapping(a, { [COLUMN]: "1", waiting_order_count: 1 }))).root, changes = ["NULL", "1", "2", "-1"];
  const change = async (client: typeof db, set: string) => { const done = await outcome(client.query(`UPDATE ${T} SET ${set} WHERE snapshot_id=$1`, [kept])); return done.error as Refused; };
  await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
  for (const value of changes) {
    await db.query("SAVEPOINT s"); const mine = await change(db, `${COLUMN}=${value}`); await db.query("ROLLBACK TO SAVEPOINT s"); const theirs = await change(db, `waiting_order_count=${value}`); await db.query("ROLLBACK TO SAVEPOINT s");
    for (const error of [mine, theirs]) { guard(error, "23514", "so_read_snapshot_guard", "읽기 snapshot 변경 금지"); assert.equal(error?.constraint, undefined, "CHECK가 아니라 guard가 거부"); }
    assert.equal(mine?.message, theirs?.message);
  }
  await db.query("ROLLBACK");
  await begin(app, a); for (const column of [COLUMN, "waiting_order_count"]) { const denied: Refused = await attempt(app, async () => { const error = await change(app, `${column}=2`); if (error) throw error; }); assert.equal(denied?.code, "42501", column); } await app.query("ROLLBACK");
  // 변이: guard가 없으면 소유자의 UPDATE가 저장된다. 그래도 어긋난 값은 CHECK가 막는다.
  await db.query(`BEGIN; ALTER TABLE ${T} DISABLE TRIGGER read_snapshot_guard; SET LOCAL ROLE sellerorder_owner`);
  await db.query("SAVEPOINT s"); assert.equal(await change(db, `${COLUMN}=2`), undefined); assert.equal((await db.query(`SELECT ${COLUMN} v FROM ${T} WHERE snapshot_id=$1`, [kept])).rows[0].v, "2"); assert.equal((await change(db, `${COLUMN}=-1`))?.constraint, UNFINISHED); await db.query("ROLLBACK");
  assert.deepEqual(await read(kept), ["mapping_group 1"]);
  ok(`UO03 저장한 뒤의 UPDATE ${changes.length}가지를 so_read_snapshot_guard가 waiting_order_count와 같은 글로 거부, 앱 역할은 둘 다 42501. guard를 끈 변이에서는 저장됨`);

  // UO04 판매자 격리. b의 대화는 a의 홈을 읽지도, a의 홈에 넣지도 못한다.
  const own = (await save(mapping(a, { [COLUMN]: "7" }))).root; assert.deepEqual(await read(own), ["mapping_group 7"]); assert.deepEqual(await read(own, b), []);
  const colleague = { ...a, user: b.user }; assert.deepEqual(await read(own, colleague), [], "같은 판매자의 다른 사람");
  await begin(app, b); const { root: theirs } = await home(app, b, {}, [b.product]);
  const crossed = async (label: string, run: () => Promise<unknown>, code: string, message: string) => { const error: Refused = await attempt(app, run); assert.equal(error?.code, code, `${label}: ${error?.message}`); assert(error.message.includes(message), `${label}: ${error.message}`); };
  const count = { [COLUMN]: "1" };
  await crossed("a의 홈에 a의 이름으로", () => task(app, a, own, mapping(a, count)), "42501", "현재 seller snapshot 필요");
  await crossed("a의 홈에 b의 이름으로", () => task(app, b, own, mapping(b, count)), "23503", "같은 seller snapshot 필요");
  await crossed("b의 홈에 a의 판매 줄로", () => task(app, b, theirs, mapping(b, { ...count, listing_ids: [a.looseListing] })), "23514", "처리 줄 전체 근거/상품 tenant 불일치");
  assert.equal(await attempt(app, () => task(app, b, theirs, mapping(b, count))), undefined, "b의 홈에 b의 줄"); await app.query("ROLLBACK");
  // 변이: RLS를 끄면 b가 a의 수를 읽는다.
  await db.query(`BEGIN; ALTER TABLE ${T} DISABLE ROW LEVEL SECURITY; SET LOCAL ROLE sellerorder_app`); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [b.seller, b.user]);
  assert.equal((await db.query(`SELECT ${COLUMN} v FROM ${T} WHERE snapshot_id=$1`, [own])).rows[0]?.v, "7"); await db.query("ROLLBACK");
  ok("UO04 다른 판매자와 같은 판매자의 다른 사람은 수를 읽지 못하고, 다른 판매자의 홈과 판매 줄로는 넣지 못함. RLS를 끈 변이에서는 읽힘");

  // UO05 만료된 홈의 정리가 수가 든 할 일도 지운다.
  await expire(db, [own]); await cleanup.query("BEGIN; SET LOCAL ROLE sellerorder_cleanup"); await cleanup.query("SELECT set_config('app.seller_id',$1,true)", [a.seller]); assert((await cleanup.query("SELECT so_cleanup_read_snapshots(100) n")).rows[0].n >= 1); await cleanup.query("COMMIT");
  assert.equal((await db.query(`SELECT count(*)::int n FROM ${T} WHERE snapshot_id=$1`, [own])).rows[0].n, 0); assert.deepEqual(await read(kept), ["mapping_group 1"], "만료되지 않은 홈");
  ok("UO05 만료된 홈을 정리하면 수가 든 할 일도 지워지고 다른 홈은 그대로임");

  // UO06 열의 모양. 기본값이 있으면 이 열을 모르는 서버의 줄이 NULL로 남지 않는다.
  assert.deepEqual((await db.query("SELECT attname::text n,format_type(atttypid,atttypmod) t,attnotnull,atthasdef FROM pg_attribute WHERE attrelid=$1::regclass AND NOT attisdropped AND attnum>(SELECT attnum FROM pg_attribute WHERE attrelid=$1::regclass AND attname='send_back_self_ship') ORDER BY attnum", [T])).rows, [{ n: COLUMN, t: "bigint", attnotnull: false, atthasdef: false }]);
  const definition = async () => (await db.query("SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$2", [T, UNFINISHED])).rows[0]?.d as string | undefined;
  const known = `CHECK ((((${COLUMN} IS NULL) OR ((${COLUMN} >= 0) AND (facts_version IS NOT NULL) AND (target_kind = 'mapping_group'::text) AND (due_at IS NOT NULL))) IS TRUE))`;
  assert.equal(await definition(), known);
  ok("UO06 더한 열은 bigint 하나, NULL을 받고 기본값이 없음. 검사의 글이 적어 둔 것과 같음");

  // UO07 변이. 글이 실제로 바뀐 것을 먼저 확인하고, 적어 둔 줄이 걸리는지 본다. 이미 저장된 행은 보지 않게 NOT VALID로 바꾼다.
  const swap = (from: string, to: string) => async () => {
    assert.equal(known.split(from).length, 2, `${from}이 한 번 있어야 함`); const next = known.replace(from, to); assert.notEqual(next, known);
    await db.query(`ALTER TABLE ${T} DROP CONSTRAINT ${UNFINISHED}, ADD CONSTRAINT ${UNFINISHED} ${next} NOT VALID`); assert.notEqual((await definition())!.replace(" NOT VALID", ""), known);
  };
  const named = (row: string) => all.filter(x => x.label.startsWith(row)).map(x => x.label), dated = Object.keys(others(a)).filter(kind => kind !== "product");
  const mutants: [label: string, change: () => Promise<unknown>, caught: string[]][] = [
    ["0 이상을 뺌", swap(`(${COLUMN} >= 0)`, "true"), named("음수 ")],
    ["0을 거부", swap(">= 0", "> 0"), named("연결 할 일 0건")],
    ["-1을 받음", swap(">= 0", ">= '-1'::integer"), ["음수 -1"]],
    ["판을 묻지 않음", swap("(facts_version IS NOT NULL)", "true"), named("판 없음, ")],
    ["대상을 묻지 않음", swap("(target_kind = 'mapping_group'::text)", "true"), dated.flatMap(kind => [`${kind}, 0건`, `${kind}, 1건`])],
    ["기한을 묻지 않음", swap("(due_at IS NOT NULL)", "true"), named("기한 없음, ")],
    ["연결 할 일의 NULL을 막음", swap(`(${COLUMN} IS NULL)`, `((${COLUMN} IS NULL) AND ((target_kind <> 'mapping_group'::text) OR (due_at IS NULL)))`), ["열을 적지 않은 연결 할 일", "열을 적지 않은 연결 할 일, 판 없음", "NULL을 적은 연결 할 일"]],
    ["검사를 뺌", async () => { await db.query(`ALTER TABLE ${T} DROP CONSTRAINT ${UNFINISHED}`); assert.equal(await definition(), undefined); }, refused.map(x => x.label)],
    ["기본값 0을 둠", async () => { await db.query(`ALTER TABLE ${T} ALTER COLUMN ${COLUMN} SET DEFAULT 0`); }, ["열을 적지 않은 연결 할 일", "order_item, 수 없음"]],
  ];
  const trial = async (change?: () => Promise<unknown>) => {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    try { if (change) await change(); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); return await mismatches(db, a); } finally { await db.query("ROLLBACK"); }
  };
  assert.deepEqual(await trial(), [], "바꾸지 않은 판");
  for (const [label, change, caught] of mutants) {
    const wrong = await trial(change); assert(caught.length > 0);
    for (const name of caught) assert(wrong.some(w => w.startsWith(`${name}: `)), `${label}: "${name}"이 걸리지 않음\n${wrong.join("\n")}`);
    process.stdout.write(`  변이 "${label}": ${wrong.length}줄이 걸림\n`);
  }
  // IS TRUE를 뺀 변이는 결과로 드러나지 않는다. 글이 바뀌고(위의 known이 잡는다) 저장의 결과는 같다.
  assert.deepEqual(await trial(swap(" IS TRUE)", ")")), [], "IS TRUE를 뺀 판의 저장 결과");
  // 까닭: 조건 넷 가운데 NULL이 될 수 있는 것은 대상의 비교뿐이고, target_kind는 NOT NULL이라 그런 행이 없다.
  const bare = known.slice("CHECK (".length, -1).replace(" IS TRUE)", ")"), verdicts = async (kind: string) => (await db.query(`SELECT DISTINCT ${bare} v FROM unnest(ARRAY[NULL,-1,0,1,9223372036854775807]::bigint[]) ${COLUMN},unnest(ARRAY[NULL,1]::smallint[]) facts_version,unnest(${kind}::text[]) target_kind,unnest(ARRAY[NULL,now(),'infinity','-infinity']::timestamptz[]) due_at ORDER BY 1`)).rows.map(x => x.v);
  assert.deepEqual(await verdicts(`ARRAY['${kinds.join("','")}']`), [false, true]); assert((await verdicts("ARRAY[NULL]")).includes(null), "target_kind가 NULL이면 NULL이 됨");
  assert.equal((await db.query("SELECT attnotnull v FROM pg_attribute WHERE attrelid=$1::regclass AND attname='target_kind'", [T])).rows[0].v, true);
  assert.deepEqual(await trial(), [], "되돌린 판"); assert.equal(await definition(), known);
  ok(`UO07 변이 ${mutants.length}종이 모두 적힌 줄에서 걸림. IS TRUE를 뺀 변이는 결과가 같고(target_kind가 NOT NULL이라 조건이 NULL이 되는 행이 없음) 검사의 글로만 잡힘`);
} finally { await e.close(); await rm(through, { recursive: true }); }
