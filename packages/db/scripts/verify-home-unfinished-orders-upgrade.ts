import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { begin, excluded, home, shop, type Refused, type Row } from "./home-snapshot-facts-fixture.ts";
import { COLUMN, LARGE, mapping, migration, mismatches, others, T, task, UNFINISHED, unfinished, type Unfinished } from "./home-unfinished-orders-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";

// T277-393 앞 판의 홈이 있는 DB에서 올리기, 홈과 토큰을 둔 채 되돌리기, 다시 올리기, 서버와 DB의 순서를 어겼을 때의 오류, 홈을 저장하거나 읽는 중의 이관, 이관의 변이(DB.md §30.8). 격리 PG17 전용.
const execute = promisify(execFile), ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const e = await environment("homeunfinishedup"), empty = await environment("homeunfinishedempty"), work = await mkdtemp(join(tmpdir(), "sellerorder-home-unfinished-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir("migrations")).filter(f => f.endsWith(".sql") && (f < migration || last && f === migration))) await copyFile(`migrations/${f}`, join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const tables = ["read_snapshots", "read_snapshot_tokens", "read_snapshot_coverage", "read_snapshot_products", T, "read_snapshot_excluded_orders"];
try {
  const [before, through] = await Promise.all([upto(false), upto(true)]);
  await Promise.all([e.migrate(before), empty.migrate(through)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), reader = await e.client("sellerorder_app"), watch = await e.client();
  const a = await unfinished(db, await shop(db)), b = await unfinished(db, await shop(db));
  const original = await dump(e.target), built = await dump(empty.target); assert.notEqual(original, built);
  const down = (dir = through) => execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
  const up = (dir = through) => e.migrate(dir);
  // 연결 할 일 하나, 다른 할 일 하나, 그 할 일을 가리키는 빠진 주문 하나를 둔 홈
  const open = async (who: Unfinished) => { await begin(app, who); return (await home(app, who, { excluded_order_count: 1 }, [who.product])).root; };
  const fill = async (who: Unfinished, root: string, more: Row) => { await task(app, who, root, mapping(who, more)); await excluded(app, who, root, { task_state: "available", task_id: await task(app, who, root, others(who).order_item!) }); };
  const finish = async (run: Promise<unknown>) => { const done = await outcome(run.then(() => app.query("COMMIT"))); if (done.error) await app.query("ROLLBACK"); return done.error as Refused; };
  const save = async (who: Unfinished, more: Row = {}) => { const root = await open(who); return { root, error: await finish(fill(who, root, more)) }; };
  // 행이 다시 쓰이면 xmin이나 ctid가 달라진다. 새 열은 빼고 견준다.
  const rows = async () => { const found: Record<string, unknown[]> = {}; for (const t of tables) found[t] = (await db.query(`SELECT x.xmin::text,x.ctid::text,to_jsonb(x)-$1 r FROM ${t} x ORDER BY id`, [COLUMN])).rows; return found; };
  const counts = async () => (await db.query(`SELECT ${COLUMN} v,count(*)::int n FROM ${T} WHERE target_kind='mapping_group' GROUP BY 1 ORDER BY 1 NULLS FIRST`)).rows.map(x => `${x.v}:${x.n}`);
  // 토큰으로 홈을 이어 읽는 길. 서버가 부르는 함수로 잠그고 그 홈의 할 일을 센다.
  const resume = async (who: Unfinished, root: string) => {
    const t = (await db.query("SELECT t.id,s.visibility_digest d FROM read_snapshot_tokens t JOIN read_snapshots s ON s.id=t.snapshot_id WHERE t.snapshot_id=$1 AND t.kind='home'", [root])).rows[0]; assert(t, "홈 토큰 없음");
    await begin(reader, who); const got = (await reader.query("SELECT snapshot_id FROM so_lock_read_snapshot($1,'home',$2,NULL)", [t.id, t.d])).rows[0].snapshot_id, n = (await reader.query(`SELECT count(*)::int n FROM ${T} WHERE snapshot_id=$1`, [root])).rows[0].n; await reader.query("ROLLBACK"); assert.equal(got, root); return n as number;
  };
  const missing = (error: Refused) => { assert.equal(error?.code, "42703", error?.message); assert(error.message.includes(`column "${COLUMN}" of relation "${T}" does not exist`), error.message); };
  const fits = async () => { await begin(app, a); assert.deepEqual(await mismatches(app, a), []); await app.query("ROLLBACK"); };

  // UU01 자료가 있는 앞 판에서 올린다. 서버를 먼저 올리면 홈 저장 전체가 42703이다.
  const kept = [[a, (await save(a)).root], [a, (await save(a, { facts_version: null })).root], [b, (await save(b, { urgent: false })).root]] as [Unfinished, string][], stored = await rows();
  missing((await save(a, { [COLUMN]: "1" })).error); missing((await save(a, { [COLUMN]: null })).error); assert.deepEqual(await rows(), stored, "실패한 홈은 남지 않음");
  const file = async () => (await db.query("SELECT pg_relation_filenode($1::regclass) n", [T])).rows[0].n, was = await file();
  await up(); await up();
  assert.equal(await dump(e.target), built, "빈 DB와 upgrade의 구조"); assert.deepEqual([await rows(), await file()], [stored, was], "기존 행과 파일을 다시 쓰지 않음"); assert.deepEqual(await counts(), ["null:3"]);
  assert.equal((await db.query("SELECT convalidated v FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$2", [T, UNFINISHED])).rows[0].v, true);
  for (const [who, root] of kept) assert.equal(await resume(who, root), 2);
  await fits();
  ok("UU01 앞 판에 새 서버가 쓰면 42703으로 홈이 남지 않음. 올린 뒤 기존 홈 셋은 다시 쓰이지 않고 수가 NULL이며 토큰으로 이어 읽힘. 빈 DB에 올린 구조와 같음");

  // UU02 수가 든 홈이 있어도 되돌리고, 홈과 토큰은 하나도 지우지 않는다. 옛 서버의 저장과 이어 읽기가 계속되고, 남은 새 서버의 저장만 42703이다.
  for (const count of ["0", "1", "2", ...LARGE]) { const saved = await save(a, { [COLUMN]: count }); assert.equal(saved.error, undefined); kept.push([a, saved.root]); }
  const legacy = await save(b); assert.equal(legacy.error, undefined, "이 열을 모르는 서버의 저장"); kept.push([b, legacy.root]); assert.deepEqual(await counts(), ["null:4", "0:1", "1:1", "2:1", ...LARGE.map(x => `${x}:1`)]);
  const all = await rows();
  await down(); assert.equal(await dump(e.target), original, "되돌린 구조"); assert.deepEqual(await rows(), all, "홈, 토큰, 할 일이 그대로"); for (const [who, root] of kept) assert.equal(await resume(who, root), 2);
  missing((await save(a, { [COLUMN]: "1" })).error); const after = await save(a); assert.equal(after.error, undefined, "되돌린 뒤 옛 서버의 저장"); kept.push([a, after.root]);
  const again = await rows(); await up(); assert.equal(await dump(e.target), built, "다시 올린 구조"); assert.deepEqual(await rows(), again); assert.deepEqual(await counts(), [`null:${kept.length}`], "지운 수는 돌아오지 않고 모름");
  for (const [who, root] of kept) assert.equal(await resume(who, root), 2); await fits(); const fresh = await save(a, { [COLUMN]: "1" }); assert.equal(fresh.error, undefined);
  ok(`UU02 수가 든 홈 다섯을 둔 채 되돌려도 홈 ${kept.length - 1}개와 토큰이 그대로이고 이어 읽힘. 되돌린 DB에 새 서버가 쓰면 42703, 옛 서버는 저장됨. 다시 올리면 구조가 같고 지운 수는 NULL`);

  // UU03 두 세션: 홈을 저장하는 중의 이관. root만 넣은 홈은 기다리지 않고, 할 일까지 넣은 홈은 끝나기를 기다린다. 어느 쪽도 교착(40P01)하지 않고 홈이 남는다.
  const here = (await db.query("SELECT current_database() d")).rows[0].d as string;
  const waiting = async () => Number((await watch.query("SELECT count(*) n FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE d.datname=$1 AND NOT l.granted", [here])).rows[0].n) > 0;
  const during = async (move: () => Promise<unknown>, early: boolean, more: Row) => {
    const root = await open(a); if (early) await fill(a, root, more);
    let ended = false, waited = false; const moving = outcome(move()).finally(() => { ended = true; });
    for (let n = 0; !ended && !waited; n++) { assert(n < 1500, "이관이 끝나지도 기다리지도 않음"); waited = await waiting(); if (!waited) await new Promise(next => setTimeout(next, 20)); }
    if (!early) await moving;
    const saved = await finish(early ? Promise.resolve() : fill(a, root, more)), moved = (await moving).error as (Error & { stderr?: string }) | undefined;
    return { waited, saved, moved: moved && `${moved.message} ${moved.stderr ?? ""}`, left: (await db.query(`SELECT count(*)::int n FROM ${T} WHERE snapshot_id=$1`, [root])).rows[0].n as number };
  };
  const number: Row = { [COLUMN]: "1" }, done = (waited: boolean) => ({ waited, saved: undefined, moved: undefined, left: 2 });
  assert.deepEqual(await during(() => down(), false, {}), done(false), "root만 넣은 홈과 되돌리기"); assert.equal(await dump(e.target), original);
  assert.deepEqual(await during(() => up(), false, number), done(false), "root만 넣은 홈과 올리기"); assert.equal(await dump(e.target), built);
  assert.deepEqual(await during(() => down(), true, number), done(true), "할 일까지 넣은 홈과 되돌리기"); assert.equal(await dump(e.target), original);
  assert.deepEqual(await during(() => up(), true, {}), done(true), "할 일까지 넣은 홈과 올리기"); assert.equal(await dump(e.target), built);
  ok("UU03 홈을 저장하는 중에 올리고 되돌려도 교착하지 않음. root만 넣은 홈은 기다리지 않고, 할 일까지 넣은 홈은 기다렸다가 둘 다 끝나며 그 홈이 남음");

  // UU04 이 표를 읽는 transaction이 5초 넘게 열려 있으면 55P03으로 끝나고 아무것도 바뀌지 않는다. 그동안 새로 온 읽기도 함께 기다린다.
  const refuses = async (label: string, move: () => Promise<unknown>, shape: string) => {
    const now = await rows(); await begin(app, a); await app.query(`SELECT count(*) FROM ${T}`);
    let ended = false; const moving = outcome(move()).finally(() => { ended = true; });
    for (let n = 0; !await waiting(); n++) { assert(!ended && n < 1500, `${label}: 이관이 기다리지 않음`); await new Promise(next => setTimeout(next, 20)); }
    await begin(reader, a); const from = performance.now(); await reader.query(`SELECT count(*) FROM ${T}`); const waited = performance.now() - from; await reader.query("ROLLBACK");
    const error = (await moving).error as (Error & { stderr?: string }) | undefined; await app.query("ROLLBACK");
    assert.match(`${error?.message}${error?.stderr}`, /canceling statement due to lock timeout/, label); assert(waited > 1000 && waited < 7000, `${label}: 새 읽기가 ${Math.round(waited)}ms 기다림`);
    assert.equal(await dump(e.target), shape, label); assert.deepEqual(await rows(), now, label); return (waited / 1000).toFixed(1);
  };
  const waited = [await refuses("읽는 중의 되돌리기", () => down(), built)]; await down(); waited.push(await refuses("읽는 중의 올리기", () => up(), original)); await up(); assert.equal(await dump(e.target), built);
  ok(`UU04 5초 넘게 열린 읽기가 있으면 잠금 시간 초과(55P03)로 끝나고 구조와 홈이 그대로임. 새 읽기가 함께 기다린 시간 ${waited.join("·")}초. 다시 실행하면 됨`);

  // UU05 이관의 변이. 파일이 바뀐 것을 먼저 확인하고, 적어 둔 결과가 나와야 잡힌 것이다.
  const mutant = async (side: "up" | "down", from: string, to: string) => {
    const dir = await upto(true), path = join(dir, migration), text = await readFile(path, "utf8"), cut = text.indexOf("-- migrate:down"), [head, tail] = [text.slice(0, cut), text.slice(cut)], part = side === "up" ? head : tail;
    assert.equal(part.split(from).length, 2, `${from}이 한 번 있어야 함`); const next = side === "up" ? head.replace(from, to) + tail : head + tail.replace(from, to); assert.notEqual(next, text); await writeFile(path, next); return dir;
  };
  const caught = (label: string) => process.stdout.write(`  변이 "${label}": 잡힘\n`), drop = "ALTER TABLE public.read_snapshot_tasks\n DROP CONSTRAINT";
  {
    const saved = await save(a, number); assert.equal(saved.error, undefined); const now = await rows(), dir = await mutant("down", drop, `DELETE FROM public.read_snapshots s WHERE EXISTS(SELECT 1 FROM public.read_snapshot_tasks t WHERE t.snapshot_id=s.id AND t.${COLUMN} IS NOT NULL);\nSET CONSTRAINTS ALL IMMEDIATE;\n${drop}`);
    await down(dir); assert.notDeepEqual(await rows(), now); assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [saved.root])).rows[0].n, 0); caught("되돌리기가 수가 든 홈을 지움: UU02의 홈과 토큰이 사라짐"); await up();
  }
  {
    const dir = await mutant("down", drop, `LOCK TABLE public.read_snapshot_tasks, public.read_snapshots IN ACCESS EXCLUSIVE MODE;\n${drop}`), root = await open(a); let ended = false;
    const moving = outcome(down(dir)).finally(() => { ended = true; }); for (let n = 0; !await waiting(); n++) { assert(!ended && n < 1500); await new Promise(next => setTimeout(next, 20)); }
    const saved = await finish(fill(a, root, {})), moved = (await moving).error as (Error & { stderr?: string }) | undefined; assert.match(`${saved?.message} ${moved?.message} ${moved?.stderr}`, /deadlock detected/); caught("두 표를 할 일부터 잡음: root만 넣은 홈과 교착함"); if (!moved) await up();
  }
  {
    await down(); const now = await rows(), dir = await mutant("up", `ADD COLUMN ${COLUMN} bigint,`, `ADD COLUMN ${COLUMN} bigint DEFAULT 0,`), got = (await outcome(up(dir))).error as (Error & { stderr?: string }) | undefined;
    assert.match(`${got?.message}${got?.stderr}`, new RegExp(`check constraint "${UNFINISHED}" of relation "${T}" is violated by some row`)); assert.equal(await dump(e.target), original); assert.deepEqual(await rows(), now); caught("기본값 0으로 올림: 이미 있는 다른 할 일이 어긋나 올리기가 실패하고 되돌려짐");
  }
  await up(); assert.equal(await dump(e.target), built); await fits();
  ok("UU05 이관의 변이 3종이 모두 적어 둔 결과로 걸리고, 바꾸지 않은 파일은 그 자료에서 되돌리고 올라감");
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true }); }
