import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { one } from "./dispatch-calendar-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { GONE, ORDERS, type Scene } from "./line-left-unsent-fixture.ts";
import { delivered, move, now, rejected, type Rule } from "./manual-handoff-fixture.ts";
import { maybeGround } from "./maybe-sent-fixture.ts";

// T277-401 받았는지 모르는 실패가 있던 차수의 주문을 전 공급처에 두는 판의 올리기와 되돌리기(DB.md §31.7·§31.10). 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20270103010000_maybe_sent.sql", CHANGED = ["so_batch_maybe_sent", "so_line_left_unsent", "so_run_left_sent", "so_send_result_open"], RESULT = { by: "so_send_result_guard", message: "보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음" };
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), documented = (label: string) => { const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label); return found[1]!.split("\n```")[0]!; };
const execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-maybe-sent-")), before = join(work, "before"), through = join(work, "through");
await mkdir(before); await mkdir(through); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) { await copyFile(join("migrations", file), join(through, file)); if (file < MINE) await copyFile(join("migrations", file), join(before, file)); }
const t = await maybeGround("maybeup", before), empty = await environment("maybeempty"), { db, e, step, failed, unsure, answered, shift, leave, mixed, plant } = t, nil = null as unknown as string;
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, ""), back = (env: NodeJS.ProcessEnv) => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env });
type Fn = { facts: object; prosrc: string };
const functions = async (c: pg.Client) => new Map((await c.query("SELECT oid::text||' '||proname k,to_jsonb(p)-'prosrc' facts,prosrc FROM pg_proc p WHERE pronamespace='public'::regnamespace")).rows.map(r => [r.k as string, { facts: r.facts, prosrc: r.prosrc } as Fn]));
const TABLES = ["order_items", "claims", "fulfillment_runs", "purchase_orders", "po_lines", "po_assignments", "state_events", "batch_handoff_files"];
/** 있던 행의 내용과 행 버전, 표의 파일. 하나라도 다시 썼으면 달라진다. */
const stored = async () => { const all: Record<string, unknown> = {}; for (const x of TABLES) all[x] = [(await db.query(`SELECT to_jsonb(x) j,x.xmin::text x FROM ${x} x ORDER BY id`)).rows, await one(db, "SELECT pg_relation_filenode($1::regclass)", [x])]; return all; };
const find = async (label: string, key: string, c = db) => (await c.query(documented(label))).rows.map(r => r[key] as string).sort();
try {
  { // 시험 자료가 함수 하나를 시험용으로 바꿔 두므로 구조는 빈 DB끼리 견준다
    await empty.migrate(before); const c = await empty.client(), old = await dump(empty.target), was = await functions(c); await empty.migrate(through); const fresh = await dump(empty.target), after = await functions(c);
    assert.deepEqual([...after.keys()].sort(), [...was.keys()].sort(), "함수의 수와 oid가 그대로"); for (const [k, v] of was) assert.deepEqual(after.get(k)!.facts, v.facts, `${k}: 소유자·권한·설정`);
    assert.deepEqual([...was].filter(([k, v]) => after.get(k)!.prosrc !== v.prosrc).map(([k]) => k.split(" ")[1]).sort(), CHANGED, "본문이 바뀐 함수"); assert.notEqual(fresh, old);
    for (const q of ["find-batch-missing-events", "find-moved-after-unsure"]) assert.equal((await c.query(documented(q))).rowCount, 0, `빈 DB의 ${q}`);
    await back(empty.env); assert.equal(await dump(empty.target), old, "되돌린 구조"); assert.deepEqual(await functions(c), was, "되돌린 함수"); await empty.migrate(through); assert.equal(await dump(empty.target), fresh, "다시 올린 구조");
    process.stdout.write(`통과 MU01 함수 ${CHANGED.length}개의 본문만 바뀌고 oid·소유자·권한·설정은 그대로, 되돌린 구조는 직전 판과 글자까지 같고 다시 올린 구조도 같음\n`);
  }
  const moves = async (label: string, v: Scene, expected: boolean, rule: Rule = GONE) => { const r = await t.attempt(db, () => shift(v)); if (expected) assert.equal(r.error, undefined, `${label}: ${r.error?.message}`); else rejected(r.error, label, rule); };
  /** 이름, 자료, 앞 판에서 옮겨지는가, 이 판에서 옮겨지는가. */
  const all: [string, Scene, boolean, boolean, Rule?][] = [], add = async (name: string, old: boolean, now: boolean, v: Scene, rule?: Rule) => { all.push([name, v, old, now, rule]); };
  await t.begin();
  await add("모르는 실패 뒤 확실히 실패한 차수에 든 주문", true, false, await unsure());
  await add("그 차수에서 뺀 주문", true, false, await leave(await unsure(), "줄만 끝냄"));
  await add("그 차수를 닫으며 뺀 주문", true, false, await leave(await unsure(), "TRN-PO-39"));
  { const v = await leave(await unsure(), "줄만 끝냄"); await t.load(v); await add("그 차수에서 빠져 같은 공급처의 다음 발주에 실린 주문", true, false, v); }
  await add("그 차수에서 뺀 뒤 나머지를 다시 보내 받음", false, false, await t.sent(await leave(await unsure(), "줄만 끝냄"), "PO-08"));
  { const v = await failed(); await mixed(v, [3], [["PO-08"], ["PO-07"], ["PO-08"], ["PO-07", { reason_code: "post_failed" }]]); await step(); await add("모르는 실패의 사건을 적기 전에 뺀 주문", true, false, v); }
  await add("받았는지 모르는 실패로 끝난 차수에 든 주문", false, false, await failed(nil), RESULT);
  for (const [order, late] of ORDERS) { const v = await answered(order); await t.download(v); await t.mark(v); await add(`"아직 안 전했어요"로 빠진 뒤 나머지를 전함(${order})`, !late, true, v); }
  await add("확실한 실패 뒤 뺀 주문, 나머지를 다시 보내 받음", true, true, await t.sent(await leave(await failed(), "줄만 끝냄"), "PO-08"));
  await add("확실한 실패가 두 번 있던 차수에 든 주문", true, true, await t.again(await failed("link_inactive"), "manual_handoff"));
  // 이미 옮긴 주문: 이 판이 막는 것 둘(옮김, 연결을 풀어 기다리는 중)과 막지 않는 것 넷
  const moved = [await leave(await unsure(), "줄만 끝냄"), await unsure()], fine = [await leave(await failed(), "줄만 끝냄"), await unsure(), await t.make()]; for (const v of [...moved, fine[0]!]) await shift(v); await step();
  const p = await t.goods(), l = await t.line(db, p), loose = await t.sale(db, l), x = await t.batch(db, p.s, [loose, await t.order(db, p.s, null, (await t.option(db, p.s)).option)], "전송중"); await step();
  for (const reason of [nil, "post_failed"]) { await t.lost(x, reason); if (!reason) await t.resend(x); } await t.relink(db, l, null, { bend: { blind: true } }); await step();
  { // 모르는 실패 전에 빼거나 제외한 주문은 옮겨도 된다. 모르는 실패 뒤 받은 주문이 품절로 돌아와 대체 공급처로 간 것도 된다
    const v = fine[2]!; await t.end(v); await step(); await t.start(v); await step(); await t.fail(v, nil); await step(); await shift(v); await step();
    const w = { ...fine[1]!, how: "줄만 끝냄" as const }; await t.resend(w.x); await t.got(w); await t.soldOut(w); await step(); await t.substitute(w, w.g.to); await step(); const c = (await t.shop()).s; await shift(w, c); await step();
    const k = await t.make({ frozen: false }); await t.exclude(k); await step(); await t.start(k); await step(); await t.fail(k, nil); await step(); await shift(k); await step(); }
  // 사건이 빠진 차수. 정상 저장으로는 생기지 않아 심는다
  const torn = await failed(), other = await failed(), lost = (await db.query("SELECT to_jsonb(e) j FROM state_events e WHERE batch_id=$1 AND transition_id='TRN-PO-02'", [torn.x])).rows[0].j as Record<string, unknown>; await plant("DELETE FROM state_events WHERE batch_id=ANY($1) AND transition_id='TRN-PO-02'", [[torn.x, other.x]]); const open = await failed(), held = await leave(await unsure(), "줄만 끝냄"); await step(); await db.query("COMMIT");

  const late = (v: Scene) => mixed(v, [], [["PO-08"], ["PO-07"]]), cases = async (label: string, now: boolean) => { await t.begin(); for (const [name, v, a, b, rule] of all) await moves(`${label}: ${name}`, v, now ? b : a, rule); for (const [name, run] of [["사건을 적기 전에 뺌", () => late(open)], ["사건이 빠진 차수에서 뺌", () => t.end(torn)]] as const) { const r = await t.attempt(db, run); if (now) rejected(r.error, `${label}: ${name}`, RESULT); else assert.equal(r.error, undefined, `${label}: ${name}: ${r.error?.message}`); } await db.query("ROLLBACK"); };
  const counts = async (label: string) => { assert.deepEqual(await find("find-batch-missing-events", "batch_id"), [torn.x, other.x].sort(), `${label}: 사건 수가 판과 다른 차수`); assert.deepEqual(await find("find-moved-after-unsure", "order_item_id"), [...moved.map(v => v.i.item), loose.item].sort(), `${label}: 모르는 실패 뒤 이미 옮긴 주문`); };
  await cases("앞 판", false); await counts("앞 판"); process.stdout.write(`통과 MU02 적용하기 전의 조회가 사건이 빠진 차수 2건과 모르는 실패 뒤 이미 옮긴 주문 ${moved.length + 1}건만 찾음, 빈 DB에서는 0건\n`);

  // 쓰는 저장이 열려 있어도 기다리지 않는다. 그 저장은 commit할 때 새 규칙으로 본다
  const app = await e.client("sellerorder_app"), was = await stored(); await t.begin(app); await shift(held, held.g.to, app); const from = Date.now(); await e.migrate(through); const took = Date.now() - from; rejected((await outcome(app.query("COMMIT"))).error, "올리기 전에 시작해 올린 뒤에 끝낸 저장", GONE); assert.deepEqual(await stored(), was, "있던 행과 표를 다시 쓰지 않음");
  await cases("올린 판", true); await counts("올린 판"); process.stdout.write(`통과 MU03 옮기는 저장이 열려 있는 동안에도 기다리지 않고 올라감(${took}ms), 있던 행과 표는 그대로, 열려 있던 저장은 새 규칙으로 거부\n통과 MU04 옛 자료 ${all.length}가지의 결과가 새 규칙대로 바뀜. 사건을 적기 전이나 사건이 빠진 차수에서는 빼지 못함\n`);

  { // 이미 옮긴 주문은 새 공급처로 그대로 보낼 수 있고, 한 번 더 옮기지는 못한다. 사건이 빠진 차수는 다시 보내 받거나 빠진 사건을 채우면 이어 간다
    await t.begin(); const v = moved[0]!, c = (await t.shop()).s; rejected((await t.attempt(db, () => shift(v, c))).error, "이미 옮긴 주문을 또 옮김", GONE);
    const y = await t.open(db, v.g.to, t.past()); await t.assign(db, v.g.to, y, v.i); await step(); await t.move(db, y, "PO-01"); await t.move(db, y, "PO-02"); await step(); await t.sendOff(y); await delivered(db, await t.sheetOf(v.g.to, y)); await step(); assert.equal(await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [v.i.run]), "발주전송됨", "이미 옮긴 주문을 새 공급처로 보냄");
    // 앞 판에서 연결을 풀어 둔 주문은 공급처를 정하지 못한다. 전 공급처도 같다. 취소로 끝내는 길은 있다
    for (const to of [p.s, v.g.to]) rejected((await t.attempt(db, () => t.move(db, loose.run, "ORD-03", `,supplier_id='${to}'`))).error, "앞 판에서 연결을 풀어 둔 주문의 공급처를 정함", { by: "so_run_supplier_guard", message: GONE.message });
    const dropped = await t.attempt(db, async () => { const key = await t.claim(db, loose.item), at = await now(db); await db.query("UPDATE order_items SET external_observed_at=$2,cancel_confirmed_at=$2 WHERE id=$1", [loose.item, at]); await move(db, t.a.seller, "CAN-01", key, { at, set: { closed_at: at } }); await t.halt(db, loose.run, "ORD-34", at); }); assert.equal(dropped.error, undefined, `앞 판에서 연결을 풀어 둔 주문의 취소: ${dropped.error?.message}`);
    await t.start(other, "PO-08"); await step(); await t.arrive(other); assert.equal(await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [other.i.run]), "발주전송됨", "사건이 빠진 차수를 다시 보내 받음");
    const filled = await t.attempt(db, async () => { await plant("INSERT INTO state_events SELECT * FROM jsonb_populate_record(NULL::state_events,$1)", [lost]); await shift(torn); }); assert.equal(filled.error, undefined, `빠진 사건을 채운 뒤 옮김: ${filled.error?.message}`); await db.query("ROLLBACK");
    process.stdout.write("통과 MU05 이미 옮긴 주문은 새 공급처로 보낼 수 있고 또 옮기지는 못함, 연결을 풀어 둔 주문은 공급처를 정하지 못하고 취소는 됨, 사건이 빠진 차수는 다시 보내 받거나 빠진 사건을 채우면 이어 감\n");
  }
  { // 이 판에서만 저장되던 것을 저장한 뒤 되돌린다
    await t.begin(); const kept = await answered("OES"); await t.download(kept); await t.mark(kept); await shift(kept); await db.query("COMMIT"); const facts = await stored(); await back(e.env); assert.deepEqual(await stored(), facts, "되돌려도 행은 그대로"); await cases("되돌린 판", false); await counts("되돌린 판"); await e.migrate(through); assert.deepEqual(await stored(), facts, "다시 올려도 행은 그대로"); await cases("다시 올린 판", true);
    process.stdout.write("통과 MU06 이 판에서만 옮겨지던 주문이 있어도 되돌릴 수 있고 행은 그대로, 판정은 직전 판과 같아지고 다시 올리면 처음과 같음\n");
  }
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
