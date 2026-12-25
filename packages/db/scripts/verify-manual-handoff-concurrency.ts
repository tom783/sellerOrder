import assert from "node:assert/strict";
import type pg from "pg";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-157 직접 전달 발주의 경합(DB.md §23.7). 앱 역할의 실제 두 세션이고, 뒤쪽이 앞쪽을 기다리는 것을 pg_blocking_pids로 확인한 뒤 commit한다. 격리 PG17 전용.
const t = await h.bench("handoffrace"), { e, root, app: first, make, run, state, count, ok } = t;
type Act = (db: pg.Client) => Promise<unknown>;
const event = "so_handoff_event_guard", seconds = Number(process.env.HANDOFF_MIX_SECONDS ?? 8);
try {
  const second = await e.client("sellerorder_app"), pid = async (db: pg.Client) => (await h.one(db, "SELECT pg_backend_pid() p")).p as number, p1 = await pid(first), p2 = await pid(second);
  async function race(x: h.Batch, left: Act, right: Act, isolation?: string) {
    await first.query("BEGIN"); await templateContext(first, x); await left(first);
    const waits = outcome(h.tx(second, x, () => right(second), isolation)); await blocked(e.control, p2, p1); await first.query("COMMIT"); return waits as Promise<{ value?: unknown; error?: h.Failure }>;
  }
  const seen = async (x: h.Batch) => (await h.one(root, "SELECT mutation_revision r FROM purchase_orders WHERE id=$1", [x.batch])).r as string;
  const marks = (x: h.Batch) => count("delivery_attempts WHERE batch_id=$1", [x.batch]), files = (x: h.Batch) => count("batch_handoff_files WHERE batch_id=$1", [x.batch]), downloads = (file: unknown) => count("batch_handoff_downloads WHERE file_id=$1", [file]);
  const cancelState = async (key: unknown) => (await h.one(root, "SELECT cancel_state s FROM claims WHERE id=$1", [key])).s as string;
  const got = async (n = 2) => { const x = await make(n); await run(x, db => h.download(db, x)); return x; };
  const asked = async () => { const x = await got(), c = await run(x, db => h.detect(db, x, x.items[0]!.item)); return { x, c }; };
  const lost = (r: { error?: h.Failure }, label: string) => assert.equal(r.error?.code, "40001", `${label}: ${r.error?.code} ${r.error?.message}`);

  // CC01 전달함과 전달함
  { const x = await got(), r = await seen(x); lost(await race(x, db => h.mark(db, x, { expected: r }), db => h.mark(db, x, { expected: r })), "같은 화면"); assert.equal(await marks(x), 1); }
  { const x = await got(), r = await race(x, db => h.mark(db, x), db => h.mark(db, x)); assert.equal(r.error?.code, "REPLAY"); assert.equal(await marks(x), 1); }
  { const x = await got(), r = await race(x, db => h.mark(db, x), db => h.mark(db, x, { check: false })); h.rejected(r.error, "앱 확인을 건너뛴 두 번째 전달함", {}); assert.equal(await marks(x), 1); }
  ok("CC01 전달함 두 번은 기록 한 줄");

  // CC02 이미 ↔ 아직
  { const { x } = await asked(), r = await seen(x); lost(await race(x, db => h.mark(db, x, { expected: r }), db => h.notYet(db, x, { expected: r })), "이미 → 아직"); assert.equal(await state(x), "전달됨"); }
  { const { x } = await asked(), r = await seen(x); lost(await race(x, db => h.notYet(db, x, { expected: r }), db => h.mark(db, x, { expected: r })), "아직 → 이미"); assert.equal(await state(x), "전달실패"); assert.equal(await marks(x), 0); }
  { const { x } = await asked(), r = await race(x, db => h.notYet(db, x), db => h.mark(db, x)); h.rejected(r.error, "화면 판을 견주지 않은 이미", { constraint: "delivery_mark_shape" }); assert.equal(await state(x), "전달실패"); }
  { const { x } = await asked(), r = await seen(x); lost(await race(x, db => h.notYet(db, x, { expected: r }), db => h.notYet(db, x, { expected: r })), "아직 두 번"); assert.equal(await files(x), 1); }
  ok("CC02 두 답은 먼저 한 답만 남고 뒤는 40001");

  // CC03 취소 감지 ↔ 받기·전달함·답
  { const x = await got(), r = await seen(x); lost(await race(x, db => h.detect(db, x, x.items[0]!.item), db => h.mark(db, x, { expected: r })), "감지 → 전달함"); assert.equal(await h.asking(root, x), 1); }
  { const x = await got(), r = await race(x, db => h.mark(db, x), db => h.detect(db, x, x.items[0]!.item)); assert.ifError(r.error); assert.equal(await cancelState(r.value), "판매자전달대기"); }
  { const x = await make(2), r = await race(x, db => h.detect(db, x, x.items[0]!.item), db => h.download(db, x)); assert.ifError(r.error); assert.equal(await count("asset_order_items m JOIN batch_handoff_files f ON f.asset_id=m.asset_id WHERE f.id=$1", [r.value]), 1, "취소 주문이 빠진 파일"); }
  { const x = await make(2), r = await race(x, db => h.download(db, x), db => h.detect(db, x, x.items[0]!.item)); assert.ifError(r.error); assert.equal(await h.asking(root, x), 1); }
  ok("CC03 취소 감지와 받기·전달함");

  // CC04 받기와 받기, 받기와 대체
  { const x = await make(2), r = await race(x, db => h.download(db, x), db => h.download(db, x)); assert.ifError(r.error); assert.equal(await files(x), 1); assert.equal(await downloads(r.value), 2); }
  { const x = await make(2), all = x.items.map(i => i.item), r = await race(x, db => h.addFile(db, x, all), db => h.addFile(db, x, all)); assert.equal(r.error?.code, "23505"); assert.equal(await files(x), 1); }
  { const { x } = await asked(), f = (await h.current(root, x)).id, r = await race(x, db => h.notYet(db, x), db => h.again(db, x, f)); h.rejected(r.error, "대체 → 예전 판", { constraint: "handoff_file_superseded" }); }
  { const { x } = await asked(), f = (await h.current(root, x)).id, r = await race(x, db => h.again(db, x, f), db => h.notYet(db, x)); assert.ifError(r.error); assert.equal(await downloads(f), 2); }
  ok("CC04 처음 받기 두 번은 판 하나와 기록 두 줄. 대체된 판은 이름으로 거부");

  // CC05 고객 철회 ↔ 답
  { const { x, c } = await asked(), r = await seen(x); lost(await race(x, db => h.withdraw(db, x, c), db => h.notYet(db, x, { expected: r })), "철회 → 아직"); assert((await h.current(root, x)).id); }
  { const { x, c } = await asked(), r = await race(x, db => h.notYet(db, x), db => h.withdraw(db, x, c)); assert.equal(r.value, "판매처처리가능"); assert.equal(await cancelState(c), "고객철회됨"); }
  { const { x, c } = await asked(), r = await race(x, db => h.mark(db, x), db => h.withdraw(db, x, c)); assert.equal(r.value, "판매자전달대기"); assert.equal(await cancelState(c), "고객철회됨"); assert.equal((await h.one(root, "SELECT state s FROM fulfillment_runs WHERE id=$1", [x.items[0]!.run])).s, "발주전송됨"); }
  { const { x, c } = await asked(), r = await race(x, db => h.withdraw(db, x, c), db => h.mark(db, x)); assert.ifError(r.error); assert.equal(await state(x), "전달됨"); assert.equal(await count("state_events WHERE claim_id=$1 AND transition_id='TRN-CAN-23'", [c]), 0); }
  ok("CC05 고객 철회와 두 답. 이미 뒤의 철회는 CAN-37과 ORD-30");

  // CC06 다시 보내기(PO-08) ↔ 취소 감지. 잠금 순서를 지키든 확인을 건너뛰든 답 없이 나가지 않는다.
  { const resend = async (db: pg.Client, x: h.Batch) => { await h.lock(db, x); await h.move(db, x.seller, "PO-08", x.batch); };
    { const x = await got(), r = await race(x, db => h.detect(db, x, x.items[0]!.item), db => resend(db, x)); h.rejected(r.error, "감지 → 다시 보내기", { by: event, message: "다시 보낼 수 없음" }); assert.equal(await state(x), "전달실패"); }
    { const x = await got(), r = await race(x, db => resend(db, x), db => h.detect(db, x, x.items[0]!.item)); assert.ifError(r.error); assert.equal(await state(x), "전송중"); assert.equal(await cancelState(r.value), "감지됨");
      await run(x, db => h.fail(db, x)); assert.equal(await h.asking(root, x), 1, "실패하면 묻는 중"); }
    { const x = await got(), r = await race(x, db => resend(db, x), async db => { const c = await h.detect(db, x, x.items[0]!.item); await h.drop(db, x, (await h.waiting(db, x)).find(w => w.id === c)!); }); h.rejected(r.error, "다시 보내는 중 취소 진행", { by: "so_send_result_guard", message: "취소를 진행할 수 없음" }); } }
  ok("CC06 PO-08과 취소 감지. 감지가 먼저면 거부, 뒤면 감지됨에 남고 실패하면 묻는 중");

  // CC07 받기 ↔ 빼기(PO-39). 받기는 앱 확인 없이 판만 넣는 가장 약한 쪽이다.
  { const pull = async (db: pg.Client, x: h.Batch) => { await h.carry(db, x); await h.move(db, x.seller, "PO-39", x.batch, { owner: x.user, event: { reason_code: "removed_from_home" } }); };
    for (const isolation of ["READ COMMITTED", "REPEATABLE READ"]) {
      { const x = await make(2), all = x.items.map(i => i.item); await first.query("BEGIN"); await templateContext(first, x);
        // 빼기 쪽이 먼저 snapshot을 잡아 앞쪽의 판을 볼 수 없다.
        await second.query(`BEGIN ISOLATION LEVEL ${isolation}`); await templateContext(second, x); await second.query("SELECT count(*) FROM batch_handoff_files");
        await h.addFile(first, x, all); const w = outcome((async () => { await pull(second, x); await second.query("COMMIT"); })()); await blocked(e.control, p2, p1); await first.query("COMMIT"); const r = await w; await second.query("ROLLBACK");
        if (isolation === "READ COMMITTED") h.rejected(r.error, "받기 → 빼기", { by: event, message: "뺄 수 없음" }); else assert.equal(r.error?.code, "40001", r.error?.message);
        assert.equal(await state(x), "전달실패"); assert.equal(await files(x), 1); }
      { const x = await make(2), all = x.items.map(i => i.item), r = await race(x, db => pull(db, x), db => h.addFile(db, x, all), isolation); assert(r.error, "빼기 → 받기"); if (isolation === "READ COMMITTED") h.rejected(r.error, "빼기 → 받기", { by: "so_handoff_file_valid" }); else assert.equal(r.error.code, "40001", r.error.message); assert.equal(await state(x), "취소됨"); assert.equal(await files(x), 0); }
    } }
  ok("CC07 받기와 빼기는 하나만 남음. REPEATABLE READ의 진 쪽은 40001");

  // CC08 순서를 어겨 차수를 먼저 잠그면 교착이 나고 PG가 한쪽을 끊는다. 정한 순서가 필요한 까닭이다.
  { const x = await make(1); await first.query("BEGIN"); await templateContext(first, x); await first.query("SELECT so_lock_mutation_roots(ARRAY['purchase_orders'],ARRAY[$1::uuid])", [x.batch]);
    const w = outcome(h.tx(second, x, () => h.lock(second, x))); await blocked(e.control, p2, p1);
    const l = await outcome(first.query("SELECT so_lock_mutation_roots(ARRAY['suppliers'],ARRAY[$1::uuid])", [x.supplier])); await first.query("ROLLBACK"); assert([l.error?.code, (await w).error?.code].includes("40P01")); }
  ok("CC08 차수를 먼저 잠그면 40P01");

  // CC09 여섯 연결이 정한 순서로 섞여 돈다
  { const dbs = await Promise.all(Array.from({ length: 6 }, () => e.client("sellerorder_app"))), tally: Record<string, number> = {}, until = Date.now() + seconds * 1000; let rounds = 0;
    while (Date.now() < until) { const x = await make(4); rounds++;
      await Promise.all(dbs.map(async (db, k) => { for (let n = 0; n < 6; n++) { const pick = (k * 7 + n * 3 + rounds) % 7, item = x.items[(n + k) % 4]!.item;
        const r = await outcome(h.tx(db, x, async (): Promise<unknown> => {
          if (pick <= 1) return h.download(db, x); if (pick === 3) return h.notYet(db, x); if (pick === 4) return n > 3 ? h.mark(db, x) : h.download(db, x);
          await h.lock(db, x);
          if (pick === 2) { if (Number((await h.one(db, "SELECT count(*) n FROM claims WHERE order_item_id=$1 AND closed_at IS NULL", [item])).n) || !(await h.open(db, x)).includes(item)) throw new h.Stopped("SKIP", ""); return h.detect(db, x, item); }
          if (pick === 6) { if ((await h.one(db, "SELECT state s FROM purchase_orders WHERE id=$1", [x.batch])).s !== "전달실패") throw new h.Stopped("SKIP", ""); await h.move(db, x.seller, "PO-08", x.batch); return h.fail(db, x); }
          const c = (await h.waiting(db, x))[0]; if (!c) throw new h.Stopped("SKIP", ""); return h.withdraw(db, x, c.id); }));
        const key = r.error ? r.error.code === "23514" ? `23514 ${r.error.message}` : r.error.code ?? r.error.message : "성공"; tally[key] = (tally[key] ?? 0) + 1; } }));
      assert(await marks(x) <= 1); assert.equal(await count("batch_handoff_files f WHERE f.batch_id=$1 AND f.superseded_at IS NULL AND so_handoff_file_items(f.seller_id,f.asset_id) IS DISTINCT FROM so_handoff_open_items(f.seller_id,f.batch_id)", [x.batch]), 0, "현재 판과 남은 줄이 다름");
      assert.equal(await count("po_assignments p JOIN po_lines l ON l.id=p.line_id WHERE p.batch_id=$1 AND l.ended_at IS NOT NULL", [x.batch]), 0, "끝난 줄의 배정"); }
    process.stdout.write(`섞어 돌림 ${seconds}초, 차수 ${rounds}개: ${JSON.stringify(tally)}\n`);
    const known = new Set(["성공", "SKIP", "NOT_ASKING", "REPLAY"]); for (const key of Object.keys(tally)) assert(known.has(key) || key.startsWith("23514 받은 파일을 전했는지") || key.startsWith("23514 새 파일로 바뀐") || key.startsWith("23514 발주 파일의 상품주문이") || key.startsWith("23514 직접 전달을 기다리는") || key.includes("delivery_mark_shape"), `예상 밖 결과: ${key}`); assert(rounds > 0 && tally["성공"]); }
  ok("CC09 섞어 돌려도 교착이 없고 판·줄·배정이 어긋나지 않음");
  process.stdout.write(`통과 직접 전달 경합 ${t.total()}건\n`);
} finally { await t.e.close(); }
