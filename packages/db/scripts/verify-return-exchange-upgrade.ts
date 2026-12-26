import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { bench, begin, day, said, weave, type C, type Order, type Refused, type Run } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { sender } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-253 직전 판에서 어긋난 자료가 있는 upgrade, 직전 판과 견준 취소, 되돌리기와 거부, 겹친 적용(DB.md §32.6, §32.9, §32.12). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261228030000_return_exchange.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile), e = await environment("returnexchangeupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-exchange-"));
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), documented = (label: string) => { const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label); return found[1]!.split("\n```")[0]!; };
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < MINE || last && f === MINE))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before); const db = await e.client(), app = await e.client("sellerorder_app"), rival = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, app); await b.load(); const t = sender(db, b, a), at = day(8);
  type Swap = Order & { swap: string };
  const functions = async () => new Map((await db.query("SELECT oid::text||' '||proname k,to_jsonb(p)-'prosrc' facts,prosrc FROM pg_proc p WHERE pronamespace='public'::regnamespace")).rows.map(r => [r.k as string, { facts: r.facts as object, prosrc: r.prosrc as string }]));
  const tables = ["order_items", "claims", "fulfillment_runs", "order_recipients", "state_events", "po_lines", "po_assignments", "exceptions"], rows = async () => { const all: Record<string, unknown[]> = {}; for (const x of tables) all[x] = (await db.query(`SELECT to_jsonb(x)-'exchange_outcome'-'exchange_outcome_at' r FROM ${x} x ORDER BY id`)).rows; return all; };
  const rollback = async () => { const x = (await outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env }))).error as Refused; return x ? `${x.stdout ?? ""}${x.stderr ?? ""}` : "됨"; };
  const reship = async (sent = true): Promise<Swap> => { const o = await b.make(a, "manual", "발송처리완료"); return b.save(a, c => b.reship(c, a, o, o.supplier, day(6), sent)); };
  const go = (o: Swap, ...names: string[]) => b.save(a, async c => { for (const n of names) if (n === "송장") await b.ship(c, a, o.run, at); else if (n.startsWith("RET")) await b.move(c, a, o.swap, n, at); else await t.play(o, n)(c); });
  const claims = async (kind: "return" | "exchange", when: Date, ...path: string[]): Promise<Swap> => { const o = await b.make(a, "manual", "발송처리완료"); return b.save(a, async c => { const swap = await insert(c, "claims", { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: at, return_state: "접수감지" }); for (const n of path) await b.move(c, a, swap, n, when); return { ...o, swap }; }); };

  // 직전 판이 받던 어긋난 자료. 모두 보통의 저장으로 만든다.
  const closed = await reship(), ended = await reship(), sold = await reship(), pushing = await reship(), leaning = await reship(false), done = await reship(false), asking = await reship(false), telling = await reship(false), unsure = await reship(false);
  await go(closed, "RET-07"); await go(ended, "송장", "ORD-10"); await go(ended, "ORD-20", "ORD-24"); await go(sold, "ORD-16"); await go(pushing, "송장", "ORD-10"); await go(pushing, "ORD-20"); const waiting = await claims("return", at, "RET-01", "RET-02", "RET-03", "RET-06"), early = await claims("return", day(-9), "RET-15");
  for (const o of [leaning, done, asking, telling, unsure]) await go(o, "확인", "ORD-05", "ORD-07"); asking.claim = await b.save(a, t.play(asking, "CAN-03")) as string; telling.claim = await b.save(a, t.play(telling, "CAN-23")) as string; unsure.claim = await b.save(a, t.play(unsure, "CAN-03", "CAN-06")) as string; leaning.claim = await b.save(a, t.play(leaning, "CAN-02")) as string; await go(done, "CAN-01");
  // 어긋나지 않은 자료: 승인을 기다림, 보냄, 송장을 받음, 재발송 없이 끝난 교환, 취소와 함께 재발송을 끝낸 주문.
  const live = await reship(), idle = await reship(false), invoiced = await reship(), plain = await claims("exchange", at, "RET-01", "RET-02", "RET-03", "RET-05"), both = await reship(false); await go(invoiced, "송장", "ORD-10"); await b.save(a, t.play(both, "확인", "ORD-05", "CAN-01", "ORD-07"));
  const find = async () => (await db.query(documented("find-exchange-mismatch"))).rows.map(r => `${r.why} ${r.order_item_id}`).sort();
  const odd = [`교환은 끝났는데 재발송이 남음 ${closed.item}`, `재발송은 발송으로 끝났는데 교환이 남음 ${ended.item}`, `재발송이 품절인데 교환은 재발송을 기다림 ${sold.item}`, `재발송 송장을 판매처에 반영하는 중 ${pushing.item}`, `반품이 재발송을 기다림 ${waiting.item}`, `주문보다 하루 넘게 일찍 끝남 ${early.item}`, `끝난 재발송을 근거로 취소를 진행함 ${leaning.item}`, ...[done, asking, telling, unsure].map(o => `끝난 재발송을 근거로 취소를 진행함 ${o.item}`)].sort();
  assert.deepEqual((await db.query("SELECT cancel_state s FROM claims WHERE order_item_id=ANY($1) AND kind='cancel' ORDER BY 1", [[leaning, done, asking, telling, unsure].map(o => o.item)])).rows.map(r => r.s).sort(), ["취소완료", "출고확인중", "판매자전달대기", "판매자확인필요", "판매처처리가능"].sort());
  assert.deepEqual(await find(), odd); process.stdout.write(`통과 XU01 적용하기 전의 조회가 직전 판이 받던 어긋난 행 ${odd.length}건(7가지)을 찾고 정상 행 ${[live, idle, invoiced, plain, both].length}건은 찾지 않음\n`);

  // 재발송 건의 상태마다 온 취소. 같은 행에서 직전 판과 이 판의 결과를 견준다.
  const state: Record<string, Swap> = { 발주대기: await reship(false), 발주보류: await reship(false), 발주전송됨: await reship(), 출고중지됨: await reship(), 공급사불가: await reship(), 이행중단: await reship(false) }; await go(state.발주보류!, "ORD-05"); await go(state.출고중지됨!, "ORD-12", "ORD-14"); await go(state.공급사불가!, "ORD-16"); await go(state.이행중단!, "확인", "ORD-05", "ORD-07");
  const ends: Record<string, (x: string) => string[]> = { 발주대기: x => ["ORD-05", x, "ORD-07"], 발주보류: x => [x, "ORD-07"], 출고중지됨: x => [x, "ORD-28"], 공급사불가: x => [x, "ORD-19"] };
  const ways: Record<string, (s: string) => string[] | null> = { "CAN-01": () => ["확인", "CAN-01"], "CAN-02": () => ["CAN-02"], "CAN-03": () => ["CAN-03"], "CAN-20": () => ["CAN-20"], "CAN-23": () => ["CAN-23"], "CAN-28": () => ["CAN-28"], "CAN-17": () => ["CAN-17"], "CAN-32": () => ["CAN-32"], "CAN-39": () => ["CAN-39"], "CAN-42": () => ["CAN-42"], "CAN-01과 재발송의 끝": s => ends[s] ? ["확인", ...ends[s]!("CAN-01")] : null, "취소를 두고 재발송만 끝냄": s => ends[s] ? ["감지", "확인", ...ends[s]!("감지")] : null };
  const measure = async () => { const all: Record<string, Record<string, string>> = {}; for (const [s, o] of Object.entries(state)) { all[s] = {}; for (const [w, path] of Object.entries(ways)) { const names = path(s); all[s]![w] = names ? said(await b.attempt(a, t.play(o, ...names))) : "—"; } } return all; };
  const old253 = await measure();
  // 상품주문을 먼저 잠그지 않고 엇갈려 쓴 두 세션은 직전 판에서도 교착이다. 먼저 잠그면 둘 다 저장된다.
  const tangle = async () => { const all: string[] = []; for (const first of [true, false]) { const o = await reship(), got = await weave(db, app, rival, a, c => b.move(c, a, o.run, "ORD-16", at), c => b.move(c, a, o.swap, "RET-08", at), c => c.query("UPDATE claims SET external_status_raw='다시 읽음' WHERE id=$1", [o.swap]), first ? c => c.query("SELECT so_lock_mutation_roots(ARRAY['order_items'],ARRAY[$1]::uuid[])", [o.item]) : undefined); all.push(got.map(x => x.slice(0, 5)).sort().join(" ")); } return all; }, woven = ["저장됨 저장됨", "40P01 저장됨"]; assert.deepEqual(await tangle(), woven);

  // 다른 연결이 클레임을 쓰고 있으면 5초 뒤 실패하고 남는 것이 없다.
  const schema = await dump(), old = await functions(), had = await rows(), found = await find(); await begin(app, a); await app.query("UPDATE claims SET external_status_raw='쓰는 중' WHERE id=$1", [live.swap]);
  const busy = await outcome(e.migrate(after)); assert((busy.error as Refused)?.stderr?.includes("lock timeout"), said(busy.error as Refused)); await app.query("ROLLBACK"); assert.equal(await dump(), schema); assert.deepEqual(await functions(), old);
  await e.migrate(after); assert.deepEqual(await rows(), had); assert.deepEqual(await find(), found); assert.equal((await db.query("SELECT count(*)::int n FROM claims WHERE num_nonnulls(exchange_outcome,exchange_outcome_at)>0")).rows[0].n, 0); await b.load();
  process.stdout.write("통과 XU02 쓰는 중이면 lock_timeout으로 실패하고 남는 것이 없음, 어긋난 자료가 있어도 적용되고 있던 행은 그대로\n");

  const now = await functions(), names = (m: Iterable<string>) => [...m].map(k => k.split(" ")[1]!).sort(), added = [...now.keys()].filter(k => !old.has(k));
  assert.deepEqual(names(added), ["so_event_beside", "so_exchange_hold_guard", "so_exchange_outcome_guard", "so_exchange_outcome_record", "so_exchange_retention_end", "so_exchange_run_guard", "so_exchange_run_pairs", "so_exchange_unheld", "so_send_back_guard"]); assert.equal([...old.keys()].filter(k => !now.has(k)).length, 0);
  assert.deepEqual(names([...old].filter(([k, v]) => now.get(k)!.prosrc !== v.prosrc).map(([k]) => k)), ["so_cancel_fulfillment_guard", "so_purge_pii", "so_purge_record_primitive", "so_recipient_retention_guard", "so_refresh_order_retention", "so_send_start_guard", "so_stop_collection_basis", "so_transition_rules"]); for (const [k, v] of old) assert.deepEqual(now.get(k)!.facts, v.facts, k);
  for (const f of (await db.query("SELECT proname,proowner::regrole::text owner,proconfig,prosecdef,has_function_privilege('sellerorder_app',oid,'EXECUTE') app,has_function_privilege('public',oid,'EXECUTE') pub FROM pg_proc WHERE oid::text=ANY($1)", [added.map(k => k.split(" ")[0])])).rows) assert.deepEqual([f.owner, f.proconfig[0].startsWith("search_path=pg_catalog"), f.app, f.pub, f.prosecdef], ["sellerorder_owner", true, false, false, /_(guard|record)$/.test(f.proname)], f.proname);
  process.stdout.write("통과 XU03 바꾼 함수 8개의 oid·소유자·권한·보안·설정이 그대로, 새 함수 9개는 소유자만 실행\n");

  const new253 = await measure(), past = "23514 이미 이행중단으로 끝난 재발송을 근거로 취소를 처리할 수 없음", want = structuredClone(old253); for (const w of ["CAN-01", "CAN-02", "CAN-03", "CAN-20", "CAN-23"]) { assert.equal(old253.이행중단![w], "저장됨"); want.이행중단![w] = past; } want.이행중단!["CAN-39"] = past; for (const s of Object.keys(ends)) { const w = "취소를 두고 재발송만 끝냄"; assert.equal(old253[s]![w], "저장됨", s); want[s]![w] = "23514 이행중단과 함께 처리하지 않은 취소가 남음"; } assert.deepEqual(await tangle(), woven);
  assert.deepEqual(new253, want); for (const s of Object.keys(state)) assert.equal(new253[s]!["CAN-42"], "저장됨", s); if (process.env.SHOW_TABLE) process.stdout.write(`${JSON.stringify({ 직전: old253, 이판: new253 }, null, 1)}\n`);
  process.stdout.write(`통과 XU04 재발송 상태 ${Object.keys(state).length}개 × 취소의 길 ${Object.keys(ways).length}개가 직전 판과 같고, 재발송이 이미 이행중단인 주문의 CAN-01·02·03·20·23과 취소를 열어 둔 채 재발송만 끝내는 저장 ${Object.keys(ends).length}칸만 거부로 바뀜(CAN-39는 거부의 글만), 상품주문을 먼저 잠그지 않은 엇갈림은 두 판 모두 40P01\n`);

  // 어긋난 행도 다른 열은 고칠 수 있고, 아직 되는 저장은 된다.
  const fine = async (label: string, run: Run) => assert.equal(said(await b.attempt(a, run)), "저장됨", label), not = async (label: string, run: Run, text: string) => assert.equal(said(await b.attempt(a, run)), `23514 ${text}`, label);
  for (const o of [closed, ended, sold, pushing, waiting, early, leaning, done, asking, telling, unsure]) await fine("다른 열", c => c.query("UPDATE claims SET external_status_raw='다시 읽음' WHERE order_item_id=$1", [o.item]));
  await fine("끝난 교환의 재발송이 송장까지", async c => { await b.ship(c, a, closed.run, at); await b.move(c, a, closed.run, "ORD-10", at); }); for (const o of [ended, sold]) await fine("닫히지 않는 교환의 값", c => c.query("UPDATE claims SET exchange_outcome='done',exchange_outcome_at=$2 WHERE id=$1", [o.swap, at])); await fine("끝난 재발송에 기댄 취소의 철회", t.play(leaning, "CAN-18")); await not("끝난 재발송에 기댄 취소의 완료", t.play(leaning, "CAN-09"), past.slice(6)); await not("묻는 중으로 남은 취소의 완료", t.play(asking, "CAN-21"), past.slice(6)); await not("확인 필요로 남은 취소의 완료", t.play(unsure, "CAN-29"), past.slice(6)); await fine("묻는 중에서 출고됨을 거쳐 닫음", t.play(asking, "CAN-05", "CAN-22")); await fine("확인 필요에서 출고됨을 거쳐 닫음", t.play(unsure, "CAN-08", "CAN-22")); await fine("전하기 전의 거부", t.play(telling, "CAN-35")); await not("반품의 정상 종료", c => b.move(c, a, waiting.swap, "RET-07", at), "교환만 재발송을 기다릴 수 있음");

  // 새 전이의 사건이나 이력이 없으면 되돌아가고, 있으면 거부하고 아무것도 바꾸지 않는다.
  const upgraded = await dump(), kept = await rows(); assert.equal(await rollback(), "됨"); assert.equal(await dump(), schema); assert.deepEqual(await functions(), old); assert.deepEqual(await rows(), kept); await e.migrate(after); assert.equal(await dump(), upgraded); const again = await functions(); for (const [k, v] of old) { assert.equal(again.get(k)!.prosrc, now.get(k)!.prosrc); assert.deepEqual(again.get(k)!.facts, v.facts); }
  const refuse = async (label: string, run: (c: C) => Promise<unknown>, message: string, item: string) => { await b.save(a, run); const was = await rows(), r = await rollback(); assert(r.includes(message) && r.includes("55000"), `${label}: ${r}`); assert.equal(await dump(), upgraded); assert.deepEqual(await rows(), was); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM claim_exchange_outcomes WHERE claim_id IN (SELECT id FROM claims WHERE order_item_id=$1)", [item]); await db.query("DELETE FROM state_events WHERE transition_id=ANY($1)", [["TRN-RET-21", "TRN-RET-23", "TRN-RET-24", "TRN-RET-25", "TRN-ORD-42", "TRN-ORD-45"]]); await db.query("COMMIT"); };
  const used = "새 회수·교환 전이로 저장한 사건이 있어 되돌릴 수 없음"; for (const [last, ...path] of [["RET-23", "RET-17"], ["RET-24", "RET-01", "RET-02"], ["RET-25", "RET-01", "RET-02", "RET-03"]] as const) { const o = await claims("return", at, ...path); await refuse(last, c => b.move(c, a, o.swap, last, at), used, o.item); }
  await refuse("ORD-45", async c => { await b.move(c, a, invoiced.swap, "RET-07", at); await b.move(c, a, invoiced.run, "ORD-45", at); }, used, invoiced.item); { const o = await reship(); await go(o, "ORD-16", "RET-08"); await refuse("ORD-42", async c => { await b.move(c, a, o.swap, "RET-09", at); await b.move(c, a, o.run, "ORD-42", at); }, used, o.item); }
  await refuse("비운 이력", async c => { await c.query("UPDATE claims SET exchange_outcome='rejected',exchange_outcome_at=$2 WHERE id=$1", [live.swap, at]); await c.query("UPDATE claims SET exchange_outcome=NULL,exchange_outcome_at=NULL WHERE id=$1", [live.swap]); }, "교환 승인 뒤의 결과를 저장한 기록이 있어 되돌릴 수 없음", live.item);
  assert.equal(await rollback(), "됨"); assert.equal(await dump(), schema);
  process.stdout.write("통과 XU05 어긋난 행의 그 뒤 저장, 되돌리면 구조와 함수 본문이 직전 판과 글자까지 같음, 새 전이의 사건이나 이력이 있으면 55000으로 거부하고 그대로\n");
} finally { await e.close(); await rm(work, { recursive: true }); }
