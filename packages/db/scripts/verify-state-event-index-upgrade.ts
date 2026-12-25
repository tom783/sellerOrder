import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { environment, guard, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { body, MINE } from "./state-event-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-245 직전 판에서 자료가 있는 upgrade, 되돌리기와 다시 올리기, 상태를 바꾸는 중인 transaction과 겹친 적용(DB.md §27.11). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const NAME = "so_state_event_required", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const e = await environment("stateeventupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-event-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < MINE || last && f === MINE))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const ok = (name: string) => process.stdout.write(`통과 ${name}\n`);
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before); const root = await e.client();
  const [first, second, third, fourth, fifth] = [await h.batch(root, 1, { upto: "차수열림" }), await h.batch(root, 1, { upto: "차수열림" }), await h.batch(root, 1, { upto: "차수열림" }), await h.batch(root, 1, { upto: "차수열림" }), await h.batch(root, 1, { upto: "차수열림" })];
  /** 함수마다의 모든 값. 본문은 글자 그대로다. oid는 CREATE OR REPLACE가 지켜야 한다. */
  const functions = async () => new Map((await root.query("SELECT oid::text||' '||proname k,to_jsonb(p)-'prosrc' facts,prosrc FROM pg_proc p WHERE pronamespace='public'::regnamespace")).rows.map(r => [r.k as string, { facts: r.facts as object, prosrc: r.prosrc as string }]));
  const events = async () => (await root.query("SELECT to_jsonb(s) r FROM state_events s ORDER BY id")).rows, mine = (m: Awaited<ReturnType<typeof functions>>) => [...m].filter(([k]) => k.endsWith(` ${NAME}`)).map(([, v]) => v);
  /** 함수 안 문장이 찾은 길. 어느 본문이 돌았는지 여기서 본다. */
  const watch = async () => { const c = await e.client(), seen: string[] = []; await c.query("LOAD 'auto_explain'; SET auto_explain.log_min_duration=0; SET auto_explain.log_nested_statements=on; SET client_min_messages=log"); c.on("notice", n => { if (new RegExp(`function (public\\.)?${NAME}\\(`).test(n.where ?? "") && n.message?.includes("FROM state_events")) seen.push(n.message.includes("COALESCE(e.connection_id") ? "뒤" : "전"); }); return { c, seen }; };
  const change = async (c: pg.Client, a: h.Batch) => { await templateContext(c, a, "sellerorder_owner"); await h.move(c, a.seller, "PO-01", a.batch); };

  const schema = await dump(), old = await functions(), rows = await events(); assert.equal(mine(old).length, 1);
  await root.query("BEGIN"); await root.query(await body("뒤")); assert.deepEqual((await root.query("SELECT c.relname,l.mode FROM pg_locks l JOIN pg_class c ON c.oid=l.relation WHERE l.pid=pg_backend_pid() AND c.relnamespace='public'::regnamespace")).rows, [], "업무 표를 잠그지 않음"); await root.query("ROLLBACK");

  // 적용할 때 열려 있던 두 연결. 하나는 이 함수를 이미 부른 적이 있고 상태를 바꾼 채 commit 전이며, 하나는 사건 없이 바꾼 채 commit 전이다.
  const open = await watch(), wrong = await watch(); await open.c.query("BEGIN"); await change(open.c, first); await open.c.query("COMMIT"); assert.deepEqual(open.seen, ["전"]); open.seen.length = 0;
  await open.c.query("BEGIN"); await change(open.c, second); await wrong.c.query("BEGIN"); await templateContext(wrong.c, third, "sellerorder_owner"); await wrong.c.query("UPDATE purchase_orders SET state='전송전확인',version=version+1 WHERE id=$1", [third.batch]);
  await e.migrate(after); assert.deepEqual(open.seen, []); await open.c.query("COMMIT"); const last = [...open.seen]; assert.equal(last.length, 1); open.seen.length = 0;
  guard((await outcome(wrong.c.query("COMMIT"))).error, "23514", NAME, "상태 변경과 같은 transaction의 사건 필요"); assert.equal(wrong.seen.length, 1); await wrong.c.query("ROLLBACK");
  // 열려 있던 연결은 다음 transaction부터 새 본문을 읽는다. 겹친 COMMIT이 어느 본문으로 돌았는지는 PostgreSQL이 정하므로 적기만 한다.
  await open.c.query("BEGIN"); await change(open.c, fifth); await open.c.query("COMMIT"); assert.deepEqual(open.seen, ["뒤"], "열려 있던 연결의 다음 transaction");
  ok(`EU01 상태를 바꾸는 중인 transaction이 있어도 적용이 기다리지 않음. 겹친 COMMIT은 ${last[0]}의 본문으로 저장되고, 그 연결의 다음 transaction은 뒤의 본문으로 돎. 사건을 빠뜨린 겹친 저장은 그대로 거부(${wrong.seen[0]}의 본문)`);

  const upgraded = await dump(), now = await functions(); assert.notEqual(upgraded, schema); assert.equal(now.size, old.size);
  const changed = [...now].filter(([k, v]) => v.prosrc !== old.get(k)?.prosrc).map(([k]) => k.split(" ")[1]); assert.deepEqual(changed, [NAME]); for (const [k, v] of now) assert.deepEqual(v.facts, old.get(k)?.facts, k);
  const kept = await events(); assert.equal(kept.length, rows.length + 3); for (const r of rows) assert(kept.some(k => JSON.stringify(k) === JSON.stringify(r)));
  ok(`EU02 바뀐 함수는 ${NAME}의 본문 하나뿐이고 함수 ${now.size}개의 소유자·권한·보안·설정·oid가 그대로임. 업무 표를 잠그지 않고 사건 자료가 그대로임`);

  await execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env }); assert.equal(mine(await functions())[0]!.prosrc, mine(old)[0]!.prosrc, "되돌린 본문이 직전 판과 글자까지 같지 않음"); assert.deepEqual(await functions(), old); assert.equal(await dump(), schema);
  open.seen.length = 0; await open.c.query("BEGIN"); await change(open.c, fourth); await open.c.query("COMMIT"); assert.deepEqual(open.seen, ["전"]);
  await e.migrate(after); assert.deepEqual(await functions(), now); assert.equal(await dump(), upgraded); ok("EU03 새 판에서 바꾼 자료가 있어도 되돌려지고 본문과 구조가 직전 판과 글자까지 같으며, 다시 올리면 처음 올린 것과 같음");
} finally { await e.close(); await rm(work, { recursive: true }); }
