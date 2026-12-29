import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { begin, claimTask, excluded, home, orderTask, shop, type Refused, type Row } from "./home-snapshot-facts-fixture.ts";
import { changed, check, fresh, migration, mismatches, resend, VALUES, type Resend } from "./home-self-ship-resend-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";

// T277-375 앞 판의 홈이 있는 DB에서 올리기, 되돌리기(새 값이 없을 때와 있을 때), 홈을 저장하거나 읽는 중의 이관, 되돌리기의 변이(DB.md §30.13). 격리 PG17 전용.
const execute = promisify(execFile), ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const e = await environment("homeselfshipup"), empty = await environment("homeselfshipempty"), work = await mkdtemp(join(tmpdir(), "sellerorder-home-self-ship-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir("migrations")).filter(f => f.endsWith(".sql") && (f < migration || last && f === migration))) await copyFile(`migrations/${f}`, join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const T = "read_snapshot_tasks", tables = ["read_snapshots", "read_snapshot_tokens", "read_snapshot_coverage", "read_snapshot_products", T, "read_snapshot_excluded_orders"];
try {
  const [before, through] = await Promise.all([upto(false), upto(true)]);
  await Promise.all([e.migrate(before), empty.migrate(through)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), reader = await e.client("sellerorder_app"), watch = await e.client();
  const a = await resend(db, await shop(db)), b = await resend(db, await shop(db));
  const original = await dump(e.target), built = await dump(empty.target); assert.notEqual(original, built);
  const down = (dir = through) => execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
  const up = () => e.migrate(through);
  // 교환의 클레임 확인 하나와 다른 할 일 하나, 그 할 일을 가리키는 빠진 주문 하나를 둔 홈
  const open = async (who: Resend) => { await begin(app, who); return (await home(app, who, { excluded_order_count: 1 }, [who.product])).root; };
  const tasks = async (who: Resend, root: string, row: Row) => { await claimTask(app, who, root, check(who, row)); await excluded(app, who, root, { task_state: "available", task_id: await orderTask(app, who, root) }); };
  const finish = async (run: Promise<unknown>) => { const done = await outcome(run.then(() => app.query("COMMIT"))); if (done.error) await app.query("ROLLBACK"); return done.error as Refused; };
  const save = async (who: Resend, row: Row) => { const root = await open(who); return { root, error: await finish(tasks(who, root, row)) }; };
  // 행이 다시 쓰이면 xmin이나 ctid가 달라진다.
  const rows = async (except: string[] = []) => { const found: Record<string, unknown[]> = {}; for (const t of tables) found[t] = (await db.query(`SELECT x.xmin::text,x.ctid::text,to_jsonb(x) r FROM ${t} x WHERE NOT (to_jsonb(x)->>$2=ANY($1::text[])) ORDER BY id`, [except, t === "read_snapshots" ? "id" : "snapshot_id"])).rows; return found; };
  const left = async (root: string) => { const found: number[] = []; for (const t of tables) found.push((await db.query(`SELECT count(*)::int n FROM ${t} WHERE ${t === "read_snapshots" ? "id" : "snapshot_id"}=$1`, [root])).rows[0].n); return found; };
  const matrix = async (side: "before" | "after") => { await begin(app, a); const got = await mismatches(app, a, side); await app.query("ROLLBACK"); assert.deepEqual(got.wrong, [], side); return got; };
  const value = (replacement_state: string | null): Row => ({ replacement_state });

  // SU01 앞 판: 새 두 값은 저장할 수 없고 홈 전체가 되돌려진다. 있던 값의 홈을 둔 채 올린다.
  const kept: string[] = [];
  for (const [who, row] of [[a, value("none")], [a, value("stopped")], [a, { ...value("shipped"), detail_supplier_id: a.supplier }], [b, value("shipped")], [b, value(null)]] as const) { const saved = await save(who, row); assert.equal(saved.error, undefined); kept.push(saved.root); }
  const stored = await rows();
  for (const v of fresh) { const denied = await save(a, value(v)); assert.deepEqual([denied.error?.code, denied.error?.constraint], ["23514", VALUES]); }
  assert.deepEqual(await rows(), stored, "실패한 홈은 남지 않음");
  assert.deepEqual(changed(a), fresh.flatMap(v => [`연결됨, ${v}`, `연결되지 않음, ${v}`]).concat(fresh.flatMap(v => [`${v}와 공급처`, `연결되지 않음, ${v}와 공급처`])), "두 판의 기대는 새 두 값에서만 다름");
  const first = await matrix("before"), files = async () => (await db.query("SELECT pg_relation_filenode($1::regclass) n", [T])).rows[0].n, file = await files();
  await up(); await up();
  assert.equal(await dump(e.target), built, "빈 DB와 upgrade의 구조"); assert.deepEqual([await rows(), await files()], [stored, file], "기존 행과 파일을 다시 쓰지 않음");
  assert.equal((await db.query("SELECT count(*)::int n FROM pg_constraint WHERE conrelid=$1::regclass AND NOT convalidated", [T])).rows[0].n, 0);
  const second = await matrix("after");
  ok(`SU01 앞 판은 새 두 값을 23514로 거부(저장 ${first.accepted}, 거부 ${first.refused}), 올린 뒤 저장(저장 ${second.accepted}, 거부 ${second.refused}). 나머지 결과는 같고 기존 행은 그대로`);

  // SU02 새 값의 행이 없으면 되돌리기는 아무 홈도 지우지 않는다.
  await down(); assert.equal(await dump(e.target), original); assert.deepEqual(await rows(), stored); await matrix("before");
  await up(); assert.equal(await dump(e.target), built); assert.deepEqual(await rows(), stored);
  ok("SU02 새 값이 없을 때 되돌리고 다시 올려도 홈이 그대로이고 구조가 같음");

  // SU03 새 값이 든 홈은 토큰까지 통째로 지운다. 같은 판매자의 다른 홈과 다른 판매자의 홈은 그대로다.
  const gone = [await save(a, value("self_ship_shipped")), await save(a, value("self_ship_tracking_pending")), await save(b, value("self_ship_tracking_pending"))];
  assert.deepEqual(gone.map(x => x.error), [undefined, undefined, undefined]); for (const { root } of gone) assert.deepEqual(await left(root), [1, 1, 3, 1, 2, 1]);
  const business = async () => (await db.query("SELECT (SELECT jsonb_agg(to_jsonb(i)||jsonb_build_object('x',i.xmin::text) ORDER BY id) FROM order_items i) i,(SELECT jsonb_agg(to_jsonb(c)||jsonb_build_object('x',c.xmin::text) ORDER BY id) FROM claims c) c")).rows[0];
  const survivors = await rows(gone.map(x => x.root)), work3 = await business();
  await down(); assert.equal(await dump(e.target), original); assert.deepEqual(await rows(), survivors); assert.deepEqual(await business(), work3, "주문과 클레임은 그대로");
  for (const { root } of gone) assert.deepEqual(await left(root), [0, 0, 0, 0, 0, 0]); for (const root of kept) assert.deepEqual(await left(root), [1, 1, 3, 1, 2, 1]);
  assert.equal((await save(a, value("self_ship_shipped"))).error?.constraint, VALUES); assert.equal((await save(a, value(null))).error, undefined, "되돌린 뒤 홈을 다시 만듦");
  await up(); assert.equal(await dump(e.target), built); assert.equal((await save(a, value("self_ship_shipped"))).error, undefined); await matrix("after");
  ok("SU03 새 값이 든 홈 셋만 토큰까지 지우고 되돌림. 나머지 홈, 주문, 클레임은 그대로이고 다시 올리면 저장됨");

  // SU04 두 세션: 홈을 저장하는 중에 이관이 온다. root만 넣었을 때와 할 일까지 넣었을 때를 모두 본다. 교착(40P01) 없이 둘 다 끝난다.
  const here = (await db.query("SELECT current_database() d")).rows[0].d as string;
  const waiting = async () => Number((await watch.query("SELECT count(*) n FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE d.datname=$1 AND NOT l.granted", [here])).rows[0].n) > 0;
  type During = { move: () => Promise<unknown>; early: boolean; waits: boolean; row: Row };
  const during = async ({ move, early, waits, row }: During) => {
    const root = await open(a); if (early) await tasks(a, root, row);
    let ended = false; const moving = outcome(move()).finally(() => { ended = true; });
    if (waits) for (let n = 0; !await waiting(); n++) { assert(!ended, "이관이 기다리지 않음"); assert(n < 500, "이관이 기다리는지 알 수 없음"); await new Promise(next => setTimeout(next, 20)); }
    else assert.equal((await moving).error, undefined, "root만 넣은 홈을 기다리지 않음");
    const saved = await finish(early ? Promise.resolve() : tasks(a, root, row)), moved = (await moving).error;
    return { root, saved, moved, left: (await left(root))[0] };
  };
  const passes = async (label: string, plan: During, remains: number, shape: string) => {
    const got = await during(plan); assert.deepEqual([got.saved?.message, got.moved?.message, got.left], [undefined, undefined, remains], label); assert.equal(await dump(e.target), shape, label);
  };
  const pending = value("self_ship_tracking_pending"), plain = value("none");
  await passes("root만 넣은 홈과 되돌리기", { move: () => down(), early: false, waits: true, row: pending }, 0, original);
  await passes("root만 넣은 홈과 올리기", { move: up, early: false, waits: false, row: pending }, 1, built);
  await passes("할 일까지 넣은 홈과 되돌리기", { move: () => down(), early: true, waits: true, row: pending }, 0, original);
  await passes("할 일까지 넣은 홈과 올리기", { move: up, early: true, waits: true, row: plain }, 1, built);
  await passes("있던 값의 홈과 되돌리기", { move: () => down(), early: false, waits: true, row: plain }, 1, original);
  await up();
  ok("SU04 홈을 저장하는 중에 되돌리고 올려도 교착하지 않고, 그 사이 저장된 새 값도 앞 판에 남지 않음");

  // SU05 오래 열린 읽기가 있으면 5초 뒤 55P03으로 끝나고 아무것도 바뀌지 않는다. 그동안 새로 온 읽기도 함께 기다린다.
  const refuses = async (label: string, held: string, move: () => Promise<unknown>, shape: string) => {
    const now = await rows(); await begin(app, a); await app.query(`SELECT count(*) FROM ${held}`);
    let ended = false; const moving = outcome(move()).finally(() => { ended = true; });
    for (let n = 0; !await waiting(); n++) { assert(!ended && n < 500, `${label}: 이관이 기다리지 않음`); await new Promise(next => setTimeout(next, 20)); }
    await begin(reader, a); const from = performance.now(); await reader.query(`SELECT count(*) FROM ${held}`); const waited = performance.now() - from; await reader.query("ROLLBACK");
    const error = (await moving).error as (Error & { stderr?: string }) | undefined; await app.query("ROLLBACK");
    assert.match(`${error?.message}${error?.stderr}`, /canceling statement due to lock timeout|55P03/, label); assert(waited > 1000 && waited < 7000, `${label}: 새 읽기가 ${Math.round(waited)}ms 기다림`);
    assert.equal(await dump(e.target), shape, label); assert.deepEqual(await rows(), now, label);
    return (waited / 1000).toFixed(1);
  };
  const waited = [await refuses("할 일을 읽는 중의 되돌리기", T, () => down(), built), await refuses("root를 읽는 중의 되돌리기", "read_snapshots", () => down(), built)];
  await down(); waited.push(await refuses("할 일을 읽는 중의 올리기", T, up, original)); await up(); assert.equal(await dump(e.target), built);
  ok(`SU05 5초 넘게 열린 읽기가 있으면 55P03으로 끝나고 구조와 홈이 그대로임. 새 읽기가 함께 기다린 시간 ${waited.join("·")}초. 다시 실행하면 됨`);

  // SU06 되돌리기의 변이. 파일이 바뀐 것을 먼저 확인하고, 적어 둔 결과가 나와야 잡힌 것이다. 멈추거나 다른 까닭의 실패는 잡힌 것이 아니다.
  const lock = "LOCK TABLE public.read_snapshots, public.read_snapshot_tasks IN ACCESS EXCLUSIVE MODE;", wipe = "DELETE FROM public.read_snapshots s WHERE EXISTS(SELECT 1 FROM public.read_snapshot_tasks t WHERE t.seller_id=s.seller_id AND t.snapshot_id=s.id AND t.replacement_state IN ('self_ship_shipped','self_ship_tracking_pending'));";
  const mutant = async (from: string, to: string) => {
    const dir = await upto(true), path = join(dir, migration), text = await readFile(path, "utf8"), [head, tail, ...more] = text.split("-- migrate:down"); assert(tail && !more.length);
    assert.equal(tail.split(from).length, 2, `${from} 없음`); const next = `${head}-- migrate:down${tail.replace(from, to)}`; assert.notEqual(next, text); await writeFile(path, next); assert.equal(await readFile(path, "utf8"), next); return dir;
  };
  const said = (error: unknown) => { const x = error as (Error & { code?: string; stderr?: string }) | undefined; return x ? `${x.code} ${x.message} ${x.stderr ?? ""}` : ""; };
  const narrowed = new RegExp(`check constraint "${VALUES}" of relation "${T}" is violated by some row`);
  const caught = (label: string) => process.stdout.write(`  변이 "${label}": 잡힘\n`);
  {
    const dir = await mutant(lock, ""), got = await during({ move: () => down(dir), early: true, waits: true, row: pending });
    assert.equal(got.saved, undefined); assert.match(said(got.moved), narrowed); assert.equal(await dump(e.target), built); caught("LOCK을 뺌: 기다리는 사이 저장된 새 값 때문에 되돌리기가 실패함");
  }
  {
    const dir = await mutant(lock, "LOCK TABLE public.read_snapshot_tasks, public.read_snapshots IN ACCESS EXCLUSIVE MODE;"), got = await during({ move: () => down(dir), early: false, waits: true, row: pending });
    assert.match(`${said(got.saved)} ${said(got.moved)}`, /deadlock detected/); caught("LOCK의 차례를 뒤집음: 홈을 저장하는 transaction과 교착함");
    if (!got.moved) await up(); assert.equal(await dump(e.target), built);
  }
  {
    const saved = await save(a, pending), dir = await mutant(wipe, ""), got = await outcome(down(dir));
    assert.equal(saved.error, undefined); assert.match(said(got.error), narrowed); assert.equal(await dump(e.target), built); caught("DELETE를 뺌: 새 값이 있으면 되돌리기가 실패함");
  }
  {
    const saved = await save(a, pending), dir = await mutant(wipe, "DELETE FROM public.read_snapshot_tasks t WHERE t.replacement_state IN ('self_ship_shipped','self_ship_tracking_pending');"), got = await outcome(down(dir));
    assert.equal(saved.error, undefined); assert.equal(said(got.error), ""); assert.deepEqual(await left(saved.root), [1, 1, 3, 1, 1, 1]); caught("행만 지움: 할 일이 모자란 홈과 토큰이 남음");
    await up(); assert.equal(await dump(e.target), built);
  }
  {
    const shipped = await save(a, value("self_ship_shipped")), dir = await mutant(wipe, wipe.replace("'self_ship_shipped',", "")), got = await outcome(down(dir));
    assert.equal(shipped.error, undefined); assert.match(said(got.error), narrowed); caught("self_ship_shipped의 홈을 지우지 않음: 되돌리기가 실패함");
  }
  {
    const row = await save(a, value("self_ship_shipped")), other = await save(a, pending); assert.deepEqual([row.error, other.error], [undefined, undefined]);
    await down(); assert.equal(await dump(e.target), original); assert.deepEqual([await left(row.root), await left(other.root)], [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]]);
  }
  ok("SU06 되돌리기의 변이 5종이 모두 적어 둔 결과로 걸리고, 바꾸지 않은 파일은 그 자료를 되돌림");
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true }); }
