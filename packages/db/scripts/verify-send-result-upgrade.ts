import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { bench, begin, said, type Order, type Refused } from "./cancel-close-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { refused, sender, words } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-256 직전 판에서 어긋난 자료가 있는 upgrade, 되돌리기, 겹친 적용(DB.md §30.7, §30.10). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = ["20261227020000_send_result.sql", "20261227020100_send_start.sql"], source = new URL("../migrations/", import.meta.url), execute = promisify(execFile), e = await environment("sendresultupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-send-"));
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), documented = (label: string) => { const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label); return found[1]!.split("\n```")[0]!; };
const upto = async (count: number) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < MINE[0]! || MINE.slice(0, count).includes(f)))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  const [before, half, after] = [await upto(0), await upto(1), await upto(2)]; await e.migrate(before); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, app); await b.load(); const t = sender(db, b, a), { make, play } = t, first = ["PO-01", "PO-03"];
  const functions = async () => new Map((await db.query("SELECT oid::text||' '||proname k,to_jsonb(p)-'prosrc' facts,prosrc FROM pg_proc p WHERE pronamespace='public'::regnamespace")).rows.map(r => [r.k as string, { facts: r.facts as object, prosrc: r.prosrc as string }]));
  const tables = ["order_items", "claims", "fulfillment_runs", "purchase_orders", "po_lines", "po_assignments", "po_exclusions", "state_events", "delivery_attempts"], rows = async () => { const all: Record<string, unknown[]> = {}; for (const x of tables) all[x] = (await db.query(`SELECT to_jsonb(x) r FROM ${x} x ORDER BY id`)).rows; return all; };
  const rollback = async () => { const r = await outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env })), x = r.error as Refused; assert(!x, `${x?.stdout ?? ""}${x?.stderr ?? ""}`); };

  // 직전 판이 받던 어긋난 자료. 모두 보통의 저장으로 만든다.
  const held = await make("manual", ...first), asked = await make("manual", ...first), received = await make("trade_link", ...first, "PO-06"), stuck = await make("manual", "PO-01"), late = await make("manual", ...first, "PO-06", "ORD-08"), left = await make("trade_link", ...first), unsure = await make("manual", ...first, "PO-07");
  await b.save(a, play(held, "감지", "ORD-05")); await b.save(a, play(asked, "CAN-03")); await b.save(a, play(stuck, "ORD-05")); late.claim = await b.save(a, play(late, "CAN-02")) as string; left.claim = await b.save(a, play(left, "ORD-05", "빼기", "CAN-02")) as string; await b.save(a, play(unsure, "ORD-05", "빼기", "CAN-02"));
  // 발송으로 끝나 줄도 살아 있는 이행도 남지 않은 주문.
  const closed = await b.make(a, "manual", "발송처리완료"); await b.save(a, async c => { await b.free(c, closed); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [closed.run]); await play(closed, "CAN-02")(c); });
  // 취소가 끝나 이행이 중단된 주문: 보내기 전에 줄이 남음, 실은 채 보내는 중, 보낸 뒤, 보내는 중에 빠짐, 실은 채 보낸 뒤에 빠짐. 신규를 실은 차수와 까닭을 모르는 실패.
  const done = ["확인", "ORD-05", "CAN-01", "ORD-07"], lone = async (...before: string[]) => { const o = await make("manual", ...before); await b.save(a, play(o, ...done)); return o; };
  const keep = await lone("PO-01"), aboard = await lone("PO-01"), carried = await lone("PO-01"), torn = await make("manual", ...first), dropped = await lone("PO-01"), masked = await lone("PO-01"), vague = await make("trade_link", ...first, "PO-07"), fresh = await make("manual", "PO-01");
  await b.save(a, play(aboard, "PO-03")); await b.save(a, play(carried, "PO-03", "PO-06")); await b.save(a, play(torn, ...done, "빼기")); await b.save(a, play(dropped, "PO-03", "PO-06")); await b.save(a, t.drop(dropped)); await b.mask(a, masked.item); await t.plant("UPDATE fulfillment_runs SET state='신규' WHERE id=$1", [fresh.run]);
  // 어긋나지 않은 자료: 보내는 중에 저장만 한 취소, 확실한 실패 뒤 뺀 주문, 재확인에서 뺀 보류, 보낸 뒤 물은 취소, 품절로 돌아온 주문.
  const waits = await make("manual", ...first), gone = await make("trade_link", ...first, "PO-07:post_failed"), checked = await make("manual", "PO-01", "제외", "PO-03", "ORD-05"), sent = await make("manual", ...first, "PO-06", "ORD-08", "CAN-03"), early = await make("manual", "PO-01", "PO-02"), failed = await make("trade_link", ...first, "PO-07:post_failed"), over = await make("manual", ...first, "PO-06", "ORD-08", "ORD-16"), left2 = await make("manual", "PO-01", "제외", "PO-03", "PO-06"), normal = [waits, gone, checked, sent, early, failed, over, left2];
  // 보내기 전이나 확실한 실패 뒤에 빼고 끝낸 취소, 보낸 뒤 품절로 끝난 주문, 재확인에서 뺀 채 끝난 취소는 정상이다.
  await b.save(a, play(early, ...done, "빼기")); await b.save(a, play(early, "PO-04")); await b.save(a, c => t.batch(c, early, "PO-06", new Date())); await b.save(a, play(failed, ...done, "빼기")); await b.save(a, play(over, "확인", "ORD-19", "빼기")); await b.save(a, play(left2, ...done, "빼기")); waits.claim = await b.save(a, play(waits, "감지")) as string; await b.save(a, play(gone, "ORD-05", "빼기", "CAN-02"));
  const find = async () => (await db.query(documented("find-send-mismatch"))).rows.map(r => `${r.why} ${r.order_item_id}`).sort();
  const odd = [`보내는 중인데 보류됐거나 연결되지 않음 ${held.item}`, `보내는 중인데 취소를 진행함 ${asked.item}`, `받은 차수인데 이행은 보내기 전 ${received.item}`, `보류됐거나 연결되지 않았는데 줄이 남아 보내지 못함 ${stuck.item}`, `보낸 뒤인데 발주 전 취소로 처리함 ${late.item}`, `보낸 뒤인데 발주 전 취소로 처리함 ${closed.item}`, `이미 나갔을 수 있는 차수에서 빠짐 ${left.item}`, `이미 나갔을 수 있는 차수에서 빠짐 ${unsure.item}`,
    `보내지 않고 이행이 중단됐는데 줄이 남음 ${keep.item}`, `보내는 중인데 이행이 중단됨 ${aboard.item}`, `보내지 않고 이행이 중단됐는데 줄이 남음 ${carried.item}`, `보내지 않고 이행이 중단됐는데 줄이 남음 ${masked.item}`, `이미 나갔을 수 있는 차수에서 빠진 채 이행이 중단됨 ${torn.item}`, `이미 나갔을 수 있는 차수에서 빠진 채 이행이 중단됨 ${dropped.item}`, `보내기가 실패한 까닭을 모름 ${vague.item}`, `보류됐거나 연결되지 않았는데 줄이 남아 보내지 못함 ${fresh.item}`, /* 공용 자료의 신규 주문도 열린 차수에 줄이 있다. */ `보류됐거나 연결되지 않았는데 줄이 남아 보내지 못함 ${a.item}`].sort();
  assert.deepEqual(await find(), odd); process.stdout.write(`통과 SU01 적용하기 전의 조회가 직전 판이 받던 어긋난 행 ${odd.length}건(${new Set(odd.map(x => x.replace(/ \S+$/, ""))).size}가지)을 찾고 정상 행 ${normal.length}건은 찾지 않음\n`);

  // 다른 연결이 쓰고 있으면 5초 뒤 실패하고 남는 것이 없다. 둘째 파일은 차수를 쓰고 있을 때다.
  const schema = await dump(), old = await functions(), had = await rows(); await begin(app, a); await app.query("UPDATE claims SET external_status_raw='쓰는 중' WHERE order_item_id=$1", [waits.item]);
  const busy = async (dir: string) => { const r = await outcome(e.migrate(dir)); assert((r.error as Refused)?.stderr?.includes("lock timeout"), said(r.error as Refused)); await app.query("ROLLBACK"); };
  await busy(half); assert.equal(await dump(), schema); assert.deepEqual(await functions(), old); await e.migrate(half); const middle = await dump();
  await begin(app, a); await app.query("UPDATE purchase_orders SET updated_at=updated_at WHERE id=$1", [waits.batch]); await busy(after); assert.equal(await dump(), middle); await e.migrate(after); assert.deepEqual(await rows(), had); assert.deepEqual(await find(), odd);
  process.stdout.write("통과 SU02 쓰는 중이면 두 파일 모두 lock_timeout으로 실패하고 남는 것이 없음, 어긋난 자료가 있어도 적용되고 있던 행은 그대로\n");

  const now = await functions(), names = (m: Iterable<string>) => [...m].map(k => k.split(" ")[1]!).sort(), added = [...now.keys()].filter(k => !old.has(k));
  assert.deepEqual(names(added), ["so_handoff_unanswered", "so_send_result_guard", "so_send_result_open", "so_send_start_guard"]); assert.equal([...old.keys()].filter(k => !now.has(k)).length, 0);
  assert.deepEqual(names([...old].filter(([k, v]) => now.get(k)!.prosrc !== v.prosrc).map(([k]) => k)), ["so_cancel_fulfillment_guard", "so_claim_round_guard"]); for (const [k, v] of old) assert.deepEqual(now.get(k)!.facts, v.facts, k);
  for (const f of (await db.query("SELECT proname,proowner::regrole::text owner,proconfig,prosecdef,has_function_privilege('sellerorder_app',oid,'EXECUTE') app,has_function_privilege('public',oid,'EXECUTE') pub FROM pg_proc WHERE oid::text=ANY($1)", [added.map(k => k.split(" ")[0])])).rows) assert.deepEqual([f.owner, f.proconfig, f.app, f.pub, f.prosecdef], ["sellerorder_owner", ["search_path=pg_catalog, public, pg_temp"], false, false, f.proname.endsWith("_guard")], f.proname);
  process.stdout.write("통과 SU03 바꾼 함수 2개의 oid·소유자·권한·보안·설정이 그대로, 새 함수 4개는 소유자만 실행\n");

  // 어긋난 자료는 그 뒤에도 저장된다. 보내지 못하던 차수는 줄을 끝내면 닫히고, 새 규칙은 바로 선다.
  await b.load(); const refuse = async (label: string, o: Order, want: string, ...steps: string[]) => assert.equal(said(await b.attempt(a, play(o, ...steps))), want, label), fine = async (label: string, o: Order, ...steps: string[]) => assert.equal(said(await b.attempt(a, play(o, ...steps))), "저장됨", label);
  await refuse("보내는 중의 보류", waits, refused(words.hold), "ORD-05"); await refuse("줄이 남은 채 보내기", stuck, refused(words.start), "PO-03"); for (const o of [keep, masked]) { await refuse("중단된 줄이 남은 채 보내기", o, refused(words.stopped), "PO-03"); await fine("중단된 줄을 끝냄", o, "빼기"); } await refuse("신규를 실은 채 보내기", fresh, refused(words.start), "PO-03");
  for (const r of ["PO-06", "PO-07:post_failed"]) await fine(`중단된 주문을 실은 채 보내던 차수의 결과: ${r}`, aboard, r, "빼기"); await fine("중단된 주문이 든 받은 차수에서 빼기", carried, "빼기"); await refuse("까닭을 모르는 실패의 보류", vague, refused(words.hold), "ORD-05"); await fine("까닭을 모르는 실패를 다시 보내 결과를 적음", vague, "PO-08", "PO-07:post_failed", "ORD-05", "빼기");
  for (const r of ["PO-06", "PO-07:post_failed"]) { await fine(`보류된 채 남은 줄: ${r}`, held, r, "빼기"); await fine(`물은 취소: ${r}`, asked, r); } await fine("받은 차수의 발주전송됨", received, "ORD-08"); await fine("보내지 못하던 줄을 끝냄", stuck, "빼기"); await fine("보낸 뒤 발주 전 취소의 철회", late, "CAN-18"); await fine("빠진 주문의 철회", left, "CAN-18", "ORD-06");

  // 이 판의 자료가 있어도 되돌아가고, 다시 올리면 같다.
  await b.save(a, play(waits, "PO-07:post_failed", "ORD-05", "빼기", "CAN-02")); const upgraded = await dump(), kept = await rows(); await rollback(); assert.equal(await dump(), middle); await rollback(); assert.equal(await dump(), schema); assert.deepEqual(await functions(), old); assert.deepEqual(await rows(), kept);
  await e.migrate(after); assert.equal(await dump(), upgraded); const again = await functions(); for (const [k, v] of old) { assert.equal(again.get(k)!.prosrc, now.get(k)!.prosrc); assert.deepEqual(again.get(k)!.facts, v.facts); } assert.deepEqual(await rows(), kept);
  process.stdout.write("통과 SU04 어긋난 자료의 결과 기록과 그 뒤 저장이 됨, 이 판의 자료가 있어도 한 파일씩 되돌아가 구조와 함수 본문이 직전 판과 글자까지 같음, 다시 올리면 처음과 같음\n");
} finally { await e.close(); await rm(work, { recursive: true }); }
