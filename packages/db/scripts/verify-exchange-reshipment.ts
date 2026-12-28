import assert from "node:assert/strict";
import {
  bench, day, judge, without, type C, type Order, type Run,
} from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import {
  assign, download, drop, mark, move, notYet, now, one, type Batch,
} from "./manual-handoff-fixture.ts";
import { sender } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";
import { unlinkedOut } from "./order-link-fixture.ts";

// T277-304. 격리 PG17에서 판매자 역할로 commit까지 돌린다.
const e = await environment("exchangereshipment");
try {
  await e.migrate();
  const db = await e.client(), app = await e.client("sellerorder_app"), otherApp = await e.client("sellerorder_app");
  const b = bench(db, app);
  await b.load();
  const { a, other } = await (async () => {
    await db.query("BEGIN");
    const result = { a: await fixture(db), other: await fixture(db) };
    await db.query("COMMIT");
    return result;
  })();
  const { no, killed } = judge(db, b, a);
  const assertRejected = (error: Awaited<ReturnType<typeof b.attempt>>, constraint: string) => {
    assert.equal(error?.code, "23514", error?.message ?? `${constraint}: 거부되지 않음`);
    assert.equal((error as { constraint?: string } | undefined)?.constraint, constraint, error?.message);
  };

  const create = (c: C, o: Order, kind: "return" | "exchange", key: string, round = 1,
    observedState: string | null = "received", at = day(round === 1 ? 8 : 10)) =>
    insert(c, "claims", {
      seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: key,
      origin: "channel", kind, return_state: "접수감지", claim_round: round,
      external_status_raw: observedState ?? "모름", observed_at: at, return_observed_state: observedState,
    });
  const observe = (c: C, claim: string, state: string, at = day(9)) =>
    c.query("UPDATE claims SET external_status_raw=$2,return_observed_state=$2,observed_at=$3 WHERE id=$1", [claim, state, at]);

  for (const kind of ["return", "exchange"] as const) {
    for (const [end, state] of [["RET-24", "withdrawn"], ["RET-09", "rejected"], ["RET-05", "completed"]] as const) {
      const o = await b.make(a, "manual", "발송처리완료"), key = id();
      const previous = await b.save(a, async c => {
        const claim = await create(c, o, kind, key);
        for (const step of ["RET-01", "RET-02", ...(end === "RET-24" ? [] : ["RET-03"])]) {
          await b.move(c, a, claim, step, day(8));
        }
        return claim;
      });
      await b.save(a, async c => {
        await observe(c, previous, state);
        await b.move(c, a, previous, end, day(9));
      });
      await no(`${kind} 관측이 뒤로 돌아감`, c => observe(c, previous, "processing", day(8)),
        "반품·교환의 마지막으로 읽은 상태를 지우거나 앞선 관측으로 돌릴 수 없음",
        [["so_return_observation_guard", "NEW.observed_at<OLD.observed_at", "false"]]);

      const readObservation = () => one(db,
        "SELECT external_status_raw,return_observed_state,observed_at FROM claims WHERE id=$1", [previous]);
      const before = await readObservation();
      const changes = [
        "external_status_raw='다른 원문'",
        "return_observed_state='processing'",
        "external_status_raw='다른 원문',return_observed_state='processing'",
      ];
      for (const change of changes) {
        const write: Run = c => c.query(`UPDATE claims SET ${change} WHERE id=$1`, [previous]);
        assertRejected(await b.attempt(a, write), "return_claim_observation_order");
        assertRejected(await b.attempt(a, c => c.query(
          `UPDATE claims SET ${change},observed_at=$2 WHERE id=$1`, [previous, day(8)],
        )), "return_claim_observation_order");
        assert.equal(await b.attempt(a, c => c.query(
          `UPDATE claims SET ${change},observed_at=$2 WHERE id=$1`, [previous, day(10)],
        )), undefined);
      }
      await b.save(a, c => observe(c, previous, state, day(9)));
      assert.deepEqual(await readObservation(), before);

      if (state === "completed") {
        const add: Run = c => create(c, o, kind, key, 2);
        assertRejected(await b.attempt(a, add), "return_claim_round_predecessor");
        assert.equal(await b.attempt(a, add, () => without(db, "so_claim_round_guard",
          "before_state NOT IN ('고객철회됨','거부완료')", "false")), undefined);
        continue;
      }

      for (const observed of ["withdrawn", "rejected", "unknown", null]) {
        const add: Run = c => create(c, o, kind, key, 2, observed);
        assertRejected(await b.attempt(a, add), "return_claim_round_observation");
        assert.equal(await b.attempt(a, add, () => without(db, "so_claim_round_guard",
          "(NEW.return_observed_state IN ('received','processing','completed')) IS NOT TRUE", "false")), undefined);
      }
      assertRejected(await b.attempt(a, c => create(c, o, kind, key, 3)), "return_claim_round_predecessor");
      for (const at of [day(7), day(9)]) {
        assertRejected(await b.attempt(a, c => create(c, o, kind, key, 2, "received", at)),
          "return_claim_round_observation");
      }
      for (const observed of ["received", "processing", "completed"]) {
        assert.equal(await b.attempt(a, c => create(c, o, kind, key, 2, observed)), undefined);
      }

      const write = (c: C) => create(c, o, kind, key, 2, "received");
      const fresh = await b.save(a, async c => {
        const claim = await write(c);
        const later = outcome(b.save(a, write, otherApp));
        const pid = async (x: C) => (await one(x, "SELECT pg_backend_pid() pid")).pid as number;
        await blocked(db, await pid(otherApp), await pid(c));
        return { claim, later };
      });
      assert.equal((await fresh.later).error?.code, "23505");
      assert.deepEqual((await db.query("SELECT claim_round,return_observed_state FROM claims WHERE id=ANY($1) ORDER BY claim_round",
        [[previous, fresh.claim]])).rows, [{ claim_round: 1, return_observed_state: state }, { claim_round: 2, return_observed_state: "received" }]);
      assert.equal((await one(db, "SELECT count(*)::int n FROM state_events WHERE claim_id=$1 AND transition_id IN ('TRN-RET-02','TRN-RET-03')",
        [fresh.claim])).n, 0);
      assert.equal(await b.save(other, async c => (await c.query("SELECT id FROM claims WHERE id=ANY($1)", [[previous, fresh.claim]])).rowCount), 0);
    }
  }
  process.stdout.write(`통과 XR01 반품·교환 회차, 과거·동시각의 관측 변경 거부와 동일 자료 재생, 재접수 조건, 두 세션, 판매자 격리, 종전 도착·검수 보존 및 변이 ${killed()}건과 회차 조건 변이\n`);

  const send = sender(db, b, a);
  const supplier = await b.save(a, c => b.supplier(c, a, "manual"));
  async function received(withOthers = false, withAnotherExchange = false) {
    const original = await b.make(a, "manual", "발송처리완료");
    const exchange = await b.save(a, c => b.reship(c, a, original, supplier, day(6), false));
    const batch = { ...a, batch: exchange.batch, supplier, items: [exchange] } as unknown as Batch;
    if (withOthers) {
      await b.save(a, async c => {
        for (let index = 0; index < 2; index++) {
          const item = await b.order(c, a, []);
          await c.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [item.run, supplier]);
          await b.move(c, a, item.run, "ORD-01", day(7));
          const line = await assign(c, batch, { ...item, line: "" }, batch.batch, supplier);
          batch.items.push({ ...item, line });
        }
      });
    }
    let second;
    if (withAnotherExchange) {
      const original = await b.make(a, "manual", "발송처리완료");
      second = await b.save(a, async c => {
        const replacement = await b.reship(c, a, original, supplier, day(6), false);
        await b.free(c, replacement);
        const line = await assign(c, batch, replacement, batch.batch, supplier);
        return { ...replacement, line };
      });
      batch.items.push(second);
    }
    await b.save(a, send.play(exchange, "PO-01", "PO-03", "PO-07:post_failed"));
    const file = await b.save(a, c => download(c, batch));
    return { batch, exchange, file, second };
  }
  const record = (c: C, swap: string, value: string | null) =>
    c.query("UPDATE claims SET exchange_outcome=$2,exchange_outcome_at=$3 WHERE id=$1", [swap, value, value ? day(8) : null]);
  const reasons = (owner: typeof a) => b.save(owner, async c =>
    (await c.query("SELECT batch_id,order_item_id,reason FROM batch_handoff_question_reasons ORDER BY reason")).rows);
  const pending = await received();
  await b.save(a, c => record(c, pending.exchange.swap, "returned"));
  assert.deepEqual(await reasons(a), [{ batch_id: pending.batch.batch, order_item_id: pending.exchange.item, reason: "held_replacement" }]);
  assert.deepEqual(await reasons(other), []);
  assert((await b.attempt(a, c => b.move(c, a, pending.exchange.run, "ORD-05", day(8))))?.message.includes("전했는지 답하기 전"));
  await b.save(a, c => record(c, pending.exchange.swap, null));
  assert.deepEqual(await reasons(a), []);
  assert.equal(await b.save(a, c => download(c, pending.batch)), pending.file);
  await b.save(a, c => record(c, pending.exchange.swap, "rejected"));
  await b.save(a, c => mark(c, pending.batch));
  assert.deepEqual(await reasons(a), []);
  assert.equal((await b.facts(pending.exchange)).state, "발주전송됨");
  assert.equal((await one(db, "SELECT exchange_outcome FROM claims WHERE id=$1", [pending.exchange.swap])).exchange_outcome, "rejected");

  for (const otherOrders of [false, true]) {
    const { batch, exchange, file } = await received(otherOrders);
    const cancelled = batch.items[1]?.item;
    const cancelClaim = await b.save(a, async c => {
      await record(c, exchange.swap, "withdrawn");
      return cancelled && b.claim(c, a, { item: cancelled }, day(8));
    });
    const rows = await reasons(a);
    assert.equal(new Set(rows.map(r => r.batch_id)).size, 1);
    assert.deepEqual(rows.map(r => r.reason), otherOrders ? ["cancelled", "held_replacement"] : ["held_replacement"]);
    const answer: Run = async c => {
      const answerId = id();
      await c.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [file, answerId]);
      await move(c, a.seller, otherOrders ? "PO-33" : "PO-34", batch.batch, { owner: a.user, eventId: answerId });
      const at = await now(c);
      await move(c, a.seller, "ORD-05", exchange.run, { at });
      await c.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [exchange.line, at]);
      await c.query("SELECT so_release_ended_assignment($1,$2)", [batch.batch, exchange.item]);
      if (cancelled && cancelClaim) await drop(c, batch, { id: cancelClaim, item: cancelled, raw: "취소요청", at });
    };
    assert.equal(await b.attempt(a, answer), undefined);
    if (!otherOrders) {
      assert((await b.attempt(a, answer, () => without(db, "so_handoff_removed_by_exchange",
        "AND public.so_handoff_exchange_outcome_before(r.seller_id,r.replacement_claim_id,a.recorded_at)",
        "AND false")))?.message.includes("뺄 수 없음"));
    }
    await b.save(a, answer);
    assert.deepEqual(await reasons(a), []);
    assert.equal((await b.facts(exchange)).state, "발주보류");
    if (otherOrders) {
      await b.save(a, c => record(c, exchange.swap, null));
      const next = await b.save(a, c => download(c, batch));
      assert.notEqual(next, file);
      assert.deepEqual((await db.query(`SELECT m.order_item_id FROM batch_handoff_files h
        JOIN asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id WHERE h.id=$1`, [next])).rows,
      [{ order_item_id: batch.items[2]?.item }]);
    }
  }
  process.stdout.write("통과 XR02 받은 파일의 두 답, 물음 한 건, 승인 복귀, 기존 파일 유지, 비어 있는 차수와 새 파일 및 변이\n");

  // XR03: 판매처 교환 완료도 같은 물음이고, 사유가 겹치면 그 주문은 취소에만 센다.
  const completed = await received();
  await b.save(a, c => record(c, completed.exchange.swap, "done"));
  assert.deepEqual((await reasons(a)).map(row => row.reason), ["held_replacement"]);
  const cancel = await b.save(a, c => b.claim(c, a, completed.exchange, day(8)));
  assert.deepEqual((await reasons(a)).map(row => row.reason), ["cancelled"]);
  await b.save(a, c => record(c, completed.exchange.swap, null));
  assert.deepEqual((await reasons(a)).map(row => row.reason), ["cancelled"]);
  await b.save(a, c => b.move(c, a, cancel, "CAN-17", day(9)));
  assert.deepEqual(await reasons(a), []);
  assert.equal(await b.save(a, c => download(c, completed.batch)), completed.file);
  for (const otherOrders of [false, true]) {
    const { batch, exchange, file, second } = await received(otherOrders, otherOrders);
    const cancel = await b.save(a, async c => {
      await record(c, exchange.swap, "done");
      if (second) await record(c, second.swap, "rejected");
      return b.claim(c, a, exchange, day(8));
    });
    assert.deepEqual((await reasons(a)).map(row => row.reason), second ? ["cancelled", "held_replacement"] : ["cancelled"]);
    const answerTransition = otherOrders ? "PO-33" : "PO-34";
    assert.equal((await b.attempt(a, c => notYet(c, batch, {
      name: otherOrders ? "PO-34" : "PO-33",
    })))?.code, "23514");
    assert.equal((await b.attempt(a, c => notYet(c, batch, { name: answerTransition, dropping: row =>
      drop(c, batch, row, { ended: null }),
    })))?.code, "23514");
    if (second) {
      assert.match((await b.attempt(a, c => notYet(c, batch)))?.message ?? "",
        /재발송을 모두 보류하고 빼야 함|재발송 건은 발주보류로 멈춰야 함/);
    }
    await b.save(a, async c => {
      await notYet(c, batch);
      if (second) {
        const at = await now(c);
        await move(c, a.seller, "ORD-05", second.run, { at });
        await c.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [second.line, at]);
        await c.query("SELECT so_release_ended_assignment($1,$2)", [batch.batch, second.item]);
      }
    });
    assert.deepEqual(await reasons(a), []);
    assert.equal((await one(db, "SELECT cancel_state FROM claims WHERE id=$1", [cancel])).cancel_state, "판매처처리가능");
    await assert.rejects(b.save(a, c => notYet(c, batch)), { code: "NOT_ASKING" });
    assert.deepEqual((await db.query(`SELECT e.transition_id FROM batch_handoff_files h
      JOIN state_events e ON e.seller_id=h.seller_id AND e.batch_id=h.batch_id
      WHERE h.id=$1 AND e.transition_id IN ('TRN-PO-33','TRN-PO-34') AND e.id=h.superseded_event_id`, [file])).rows,
    [{ transition_id: `TRN-${answerTransition}` }]);
  }
  process.stdout.write("통과 XR03 검증된 송장이 없는 교환 완료, 같은 주문의 사유 우선순위, 기존 순서의 PO-33·34와 한 답, 교환 승인 복귀 때 취소 사유 유지\n");

  const prepare = async (kind: Order["kind"], sent: boolean, recovered: boolean) => {
    const original = await b.make(a, kind, "발송처리완료");
    if (!recovered) {
      await b.save(a, async c => {
        const previous = await create(c, original, "exchange", id());
        for (const step of ["RET-01", "RET-02", "RET-24"]) await b.move(c, a, previous, step, day(4));
      });
    }
    return b.save(a, c => b.reship(c, a, original, original.supplier, day(6), sent, recovered));
  };
  type Exchange = Awaited<ReturnType<typeof prepare>>;
  const fact = (o: Exchange, cancel: string) => one(db, `SELECT r.state,f.return_state,c.cancel_state,c.replacement_cancel_confirmed_at,
    r.stopped_at,f.closed_at,c.cancel_replacement_run_id,i.retention_base_at,i.record_purge_due_at,f.exchange_outcome
    FROM fulfillment_runs r JOIN claims f ON f.seller_id=r.seller_id AND f.id=r.replacement_claim_id
    JOIN claims c ON c.seller_id=r.seller_id AND c.id=$2
    JOIN order_items i ON i.seller_id=r.seller_id AND i.id=r.order_item_id WHERE r.id=$1`, [o.run, cancel]);
  const confirm = async (c: C, claim: string) => {
    const at = await now(c);
    await c.query(`UPDATE claims SET observed_at=$2,replacement_cancel_confirmed_at=$2,external_status_raw='취소 완료'
       WHERE id=$1 AND replacement_cancel_confirmed_at IS NULL`, [claim, at]);
    return at;
  };
  const complete = (o: Exchange, claim: string, can: string, ret: string, ord: string,
    sendStop = false, owner = false, deliveryEventId?: string): Run => async c => {
    const at = await confirm(c, claim);
    if (sendStop) await b.move(c, a, o.run, "ORD-14", at, {}, { stop_delivery_event_id: deliveryEventId ?? null });
    await b.move(c, a, claim, can, at, {}, owner ? { actor_type: "owner", actor_id: a.user } : {});
    await b.move(c, a, o.swap, ret, at, { exchange_outcome: null, exchange_outcome_at: null });
    await b.move(c, a, o.run, ord, at);
  };
  const stock = (o: Exchange): Run => async c => {
    await b.move(c, a, o.run, "ORD-16", day(8));
    await b.move(c, a, o.swap, "RET-08", day(8));
  };
  const detect = (o: Exchange) => b.save(a, c => b.claim(c, a, o, day(8)));
  const doc = (got: Awaited<ReturnType<typeof fact>>, recovered: boolean) => {
    assert.equal(got.state, "이행중단");
    assert.equal(got.return_state, "처리완료");
    assert.equal(got.cancel_state, recovered ? "취소완료" : "출고됨");
    assert.equal(got.exchange_outcome, null);
    assert.equal(got.closed_at.getTime(), got.stopped_at.getTime());
    assert.equal(got.retention_base_at.getTime() - got.stopped_at.getTime(), 30 * 86400000);
    assert(got.record_purge_due_at > got.retention_base_at);
  };

  for (const recovered of [true, false]) {
    const o = await prepare("manual", false, recovered), key = await detect(o);
    const can = recovered ? "CAN-01" : "CAN-48", wrong = recovered ? "CAN-48" : "CAN-01";
    assertRejected(await b.attempt(a, c => b.move(c, a, key, "CAN-42", day(8))), "replacement_cancel_before_tracking");
    assertRejected(await b.attempt(a, c => b.move(c, a, key, "CAN-02", day(8))), "replacement_cancel_stop_basis");
    await b.save(a, c => b.move(c, a, o.run, "ORD-05", day(8)));
    assertRejected(await b.attempt(a, complete(o, key, wrong, "RET-28", "ORD-07")), "replacement_cancel_recovery_evidence");
    assert.equal(await b.attempt(a, complete(o, key, wrong, "RET-28", "ORD-07"), () => without(db,
      "so_replacement_cancel_end_guard", "IF had_arrival=(e.transition_id=ANY(return_to_sender)) THEN", "IF false THEN")), undefined);
    const finish = complete(o, key, can, "RET-28", "ORD-07");
    if (recovered) {
      const missingExchange: Run = async c => {
        const at = await confirm(c, key);
        await b.move(c, a, key, can, at);
        await b.move(c, a, o.run, "ORD-07", at);
      };
      assertRejected(await b.attempt(a, missingExchange), "replacement_cancel_triplet");
      assert.equal(await b.attempt(a, missingExchange, () => without(db, "so_replacement_cancel_end_guard",
        "OR k.id IS NULL OR r.stopped_at", "OR r.stopped_at")), undefined);
    }
    for (const [, missing] of [["취소만", "RET-28"], ["교환과 취소만", "ORD-07"]] as const) {
      const partial: Run = async c => {
        const at = await confirm(c, key);
        await b.move(c, a, key, can, at);
        if (missing === "ORD-07") await b.move(c, a, o.swap, "RET-28", at);
      };
      assert.match((await b.attempt(a, partial))?.message ?? "", /한 transaction|재발송|R51 유효 이행/);
    }
    const stopOnly = await b.attempt(a, async c => {
      await confirm(c, key);
      await b.move(c, a, o.run, "ORD-07", await now(c));
    });
    assert.equal(stopOnly?.code, "23514");
    assert.match(stopOnly.message, /처리하지 않은 취소|같은 취소 회차/);

    // 수집 두 개가 같은 상품주문 root를 잡고 같은 취소 회차를 다시 읽는다.
    const effect = async (c: C) => {
      await c.query("SELECT so_lock_mutation_roots(ARRAY['order_items'],ARRAY[$1]::uuid[])", [o.item]);
      const current = await one(c, "SELECT replacement_cancel_confirmed_at FROM claims WHERE id=$1", [key]);
      if (current.replacement_cancel_confirmed_at) return "재생";
      await finish(c);
      return "저장";
    };
    const replay = await b.save(a, async c => {
      assert.equal(await effect(c), "저장");
      const later = outcome(b.save(a, effect, otherApp));
      const pid = async (x: C) => (await one(x, "SELECT pg_backend_pid() pid")).pid as number;
      await blocked(db, await pid(otherApp), await pid(c));
      return { later };
    });
    assert.equal((await replay.later).value, "재생");
    const prior = await fact(o, key);
    doc(prior, recovered);
    assert.equal((await one(db, "SELECT count(*)::int n FROM state_events WHERE claim_id=$1 AND transition_id=$2",
      [key, `TRN-${can}`])).n, 1);
    assertRejected(await b.attempt(a, c => c.query(
      "UPDATE claims SET replacement_cancel_confirmed_at=NULL WHERE id=$1", [key])), "replacement_cancel_identity");
    assert.equal(await b.save(other, async c =>
      (await c.query("UPDATE claims SET replacement_cancel_confirmed_at=NULL WHERE id=$1", [key])).rowCount), 0);
    if (!recovered) {
      await b.save(a, c => b.move(c, a, key, "CAN-22", new Date()));
      const after = await fact(o, key);
      assert.deepEqual(after.retention_base_at, prior.retention_base_at);
      assert.deepEqual(after.record_purge_due_at, prior.record_purge_due_at);
    }
  }
  process.stdout.write("통과 XR04 미전송이면 세 전이를 한 transaction에 저장, 회수 증거 변이, 같은 취소 완료 두 세션, 30일·5년 및 반송 뒤 시각 보존\n");

  for (const recovered of [true, false]) {
    for (const asked of [true, false]) {
      const o = await prepare("manual", true, recovered);
      await b.save(a, stock(o));
      const key = await detect(o);
      if (asked) await b.save(a, c => b.move(c, a, key, "CAN-39", day(8)));
      await b.save(a, complete(o, key, recovered ? asked ? "CAN-09" : "CAN-40" : asked ? "CAN-49" : "CAN-48",
        "RET-05", "ORD-19"));
      doc(await fact(o, key), recovered);
    }
    for (const end of ["RET-05", "RET-09", "RET-25"]) {
      const o = await prepare("manual", true, recovered);
      await b.save(a, stock(o));
      const key = await detect(o);
      await b.save(a, c => b.move(c, a, key, "CAN-39", day(8)));
      await b.save(a, async c => {
        await b.move(c, a, o.swap, end, day(9));
        await b.move(c, a, o.run, "ORD-42", day(9));
      });
      const before = await fact(o, key);
      assert.equal(before.retention_base_at.getTime(), day(39).getTime());
      const finish: Run = async c => {
        const at = await confirm(c, key);
        await b.move(c, a, key, recovered ? "CAN-09" : "CAN-49", at);
      };
      const bad = await b.attempt(a, finish, () => without(db, "so_replacement_cancel_stock_exit",
        "a.transition_id='TRN-CAN-39'", "false"));
      assert.equal(bad?.code, "23514");
      await b.save(a, finish);
      const after = await fact(o, key);
      for (const field of ["state", "return_state", "stopped_at", "closed_at", "retention_base_at", "record_purge_due_at"]) {
        assert.deepEqual(after[field], before[field], field);
      }
    }
  }
  process.stdout.write("통과 XR05 품절 직접·CAN-39 뒤 종결, 교환이 먼저 끝난 6가지에서 그 취소만 완료, 기한과 이행 이력 보존\n");

  const markManualStop = async (c: C, claim: string, seller = a) => {
    const at = await now(c), eventId = id();
    await insert(c, "delivery_attempts", { seller_id: seller.seller, claim_id: claim, channel: "manual",
      confirmation_kind: "seller_mark", confirmed_by: seller.user, confirmed_at: at, mark_event_id: eventId });
    await move(c, seller.seller, "CAN-24", claim, { owner: seller.user, at, eventId });
    return eventId;
  };
  const finishOrdinary = (order: Order, claim: string, options: { replyTo?: string; stop?: boolean; owner?: boolean } = {}): Run => async c => {
    const at = day(9);
    await b.collect(c, order.item, at, true);
    await c.query("UPDATE claims SET observed_at=$2 WHERE id=$1", [claim, at]);
    if (options.replyTo) await b.move(c, a, order.run, "ORD-14", at, {}, { stop_delivery_event_id: options.replyTo });
    await b.move(c, a, claim, "CAN-45", at, {}, options.owner === false ? {} : { actor_type: "owner", actor_id: a.user });
    if (options.stop !== false) await b.move(c, a, order.run, "ORD-28", at);
  };
  const ordinary = await b.make(a, "manual", "발주전송됨");
  const ordinaryCancel = await b.save(a, c => b.claim(c, a, ordinary, day(8), { external_status_raw: "취소완료" }));
  const ordinaryMark = await b.save(a, async c => {
    await b.move(c, a, ordinary.run, "ORD-12", day(8));
    await b.move(c, a, ordinaryCancel, "CAN-23", day(8));
    return markManualStop(c, ordinaryCancel);
  });
  assertRejected(await b.attempt(a, c => c.query(
    "UPDATE claims SET cancel_replacement_run_id=$2 WHERE id=$1", [ordinaryCancel, ordinary.run],
  )), "replacement_cancel_identity");
  for (const replyTo of [undefined, ordinaryMark]) {
    assert.equal((await b.attempt(a, finishOrdinary(ordinary, ordinaryCancel, { replyTo, stop: false })))?.code, "23514");
  }
  assertRejected(await b.attempt(a, finishOrdinary(ordinary, ordinaryCancel, { replyTo: ordinaryMark, owner: false })),
    "cancel_manual_stop_basis");
  await b.save(a, finishOrdinary(ordinary, ordinaryCancel, { replyTo: ordinaryMark }));
  assert.deepEqual(await one(db, `SELECT c.cancel_state,c.cancel_replacement_run_id,c.replacement_cancel_confirmed_at,r.state
    FROM claims c JOIN fulfillment_runs r ON r.seller_id=c.seller_id AND r.order_item_id=c.order_item_id
    WHERE c.id=$1 AND r.id=$2`, [ordinaryCancel, ordinary.run]), {
    cancel_state: "취소완료", cancel_replacement_run_id: null, replacement_cancel_confirmed_at: null, state: "이행중단",
  });

  for (const recovered of [true, false]) {
    for (const [kind, ask, yes, no] of [
      ["trade_link", "CAN-03", "CAN-21", "CAN-50"],
      ["manual", "CAN-23", "CAN-45", "CAN-50"],
      ["self", "CAN-28", "CAN-29", "CAN-51"],
    ] as const) {
      const o = await prepare(kind, true, recovered), key = await detect(o);
      await b.save(a, async c => {
        await b.move(c, a, o.run, kind === "self" ? "ORD-13" : "ORD-12", day(8));
        await b.move(c, a, key, ask, day(8));
      });
      let mark: string | undefined;
      if (kind === "manual") {
        assertRejected(await b.attempt(a, c => c.query(
          "UPDATE claims SET cancel_replacement_run_id=NULL WHERE id=$1", [key],
        )), "replacement_cancel_identity");
        const noReply = await b.attempt(a, c => c.query(
          "UPDATE claims SET cancel_state=$2,version=version+1 WHERE id=$1",
          [key, recovered ? "취소완료" : "출고됨"],
        ));
        assert.equal(noReply?.code, "23514");
        mark = await b.save(a, c => markManualStop(c, key));
        if (recovered) {
          assertRejected(await b.attempt(a, async c => {
            const at = await confirm(c, key);
            await b.move(c, a, o.run, "ORD-14", at, {}, { stop_delivery_event_id: mark });
            await b.move(c, a, key, "CAN-45", at, {}, { actor_type: "owner", actor_id: a.user });
            await b.move(c, a, o.run, "ORD-28", at);
          }), "replacement_cancel_triplet");
        }
      }
      await b.save(a, complete(o, key, recovered ? yes : no, "RET-28", "ORD-28", true, kind === "manual", mark));
      doc(await fact(o, key), recovered);
    }
  }
  const unrelatedMarks = [];
  for (const seller of [a, other]) {
    const order = await b.make(seller, "manual", "발주전송됨");
    unrelatedMarks.push(await b.save(seller, async c => {
      const claim = await b.claim(c, seller, order, day(8));
      await b.move(c, seller, order.run, "ORD-12", day(8));
      await b.move(c, seller, claim, "CAN-23", day(8));
      return markManualStop(c, claim, seller);
    }));
  }
  for (const mode of ["ordinary", "recovered", "unrecovered"] as const) {
    const recovered = mode === "recovered";
    const exchange = mode === "ordinary" ? null : await prepare("manual", true, recovered);
    const order = exchange ?? await b.make(a, "manual", "발주전송됨");
    const externalKey = id();
    const transition = recovered ? "CAN-45" : "CAN-50";
    const close = (claim: string): Run => exchange ? complete(exchange, claim, transition, "RET-28", "ORD-28", false, true)
      : finishOrdinary(order, claim);
    const openCancel = async (c: C, round: number) => {
      const at = day(7 + round);
      const claim = await b.claim(c, a, order, at, { external_claim_key: externalKey, claim_round: round });
      if (round === 1) await b.move(c, a, order.run, "ORD-12", at);
      await b.move(c, a, claim, "CAN-23", at);
      return { claim, mark: await markManualStop(c, claim) };
    };
    const first = await b.save(a, async c => {
      const previous = await openCancel(c, 1);
      await b.move(c, a, order.run, "ORD-14", day(8), {}, {
        recorded_at: day(365), stop_delivery_event_id: mode === "ordinary" ? null : previous.mark,
      });
      await b.move(c, a, previous.claim, "CAN-19", day(8));
      return previous;
    });
    const second = await b.save(a, c => openCancel(c, 2));
    const stale = await outcome(b.save(a, close(second.claim)));
    assert.equal(stale.error?.code, "23514", stale.error?.message ?? "이전 회차 중지 회신을 재사용했습니다");
    const closeConstraint = exchange ? "replacement_cancel_stop_basis" : "cancel_manual_stop_basis";
    assert.equal((stale.error as { constraint?: string }).constraint, closeConstraint, stale.error?.message);
    await b.save(a, async c => {
      await b.move(c, a, order.run, "ORD-29", day(9));
      await b.move(c, a, order.run, "ORD-12", day(9));
    });
    assertRejected(await b.attempt(a, c => b.move(c, a, order.run, "ORD-14", day(9), {},
      { stop_delivery_event_id: first.mark })), "stop_delivery_reply_scope");
    for (const unrelatedMark of unrelatedMarks) {
      assertRejected(await b.attempt(a, c => b.move(c, a, order.run, "ORD-14", day(9), {},
        { stop_delivery_event_id: unrelatedMark })), "stop_delivery_reply_scope");
    }
    assertRejected(await b.attempt(a, async c => {
      await b.move(c, a, order.run, "ORD-14", day(9));
      await close(second.claim)(c);
    }), closeConstraint);
    await b.save(a, c => b.move(c, a, order.run, "ORD-14", day(9), {},
      { recorded_at: day(9), stop_delivery_event_id: second.mark }));
    await b.save(a, close(second.claim));
    if (exchange) doc(await fact(exchange, second.claim), recovered);
    assert.deepEqual((await db.query("SELECT cancel_state FROM claims WHERE external_claim_key=$1 ORDER BY claim_round",
      [externalKey])).rows, [{ cancel_state: "고객철회됨" }, { cancel_state: mode === "unrecovered" ? "출고됨" : "취소완료" }]);
    assert.equal((await one(db, "SELECT count(*)::int AS n FROM state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-14'",
      [order.run])).n, 2);
  }
  for (const mode of ["ordinary", "recovered", "unrecovered"] as const) {
    const exchange = mode === "ordinary" ? null : await prepare("manual", true, mode === "recovered");
    const order = exchange ?? await b.make(a, "manual", "발주전송됨");
    const claim = await b.save(a, async c => {
      const key = await b.claim(c, a, order, day(8));
      await b.move(c, a, order.run, "ORD-12", day(8));
      await b.move(c, a, key, "CAN-23", day(8));
      await markManualStop(c, key);
      await b.move(c, a, order.run, "ORD-14", day(8));
      await b.move(c, a, key, "CAN-25", day(8), {}, { actor_type: "owner", actor_id: a.user });
      return key;
    });
    if (exchange) {
      await b.save(a, complete(exchange, claim, mode === "recovered" ? "CAN-09" : "CAN-49", "RET-28", "ORD-28"));
      doc(await fact(exchange, claim), mode === "recovered");
    } else {
      await b.save(a, async c => {
        await b.collect(c, order.item, day(9), true);
        await b.move(c, a, claim, "CAN-09", day(9));
        await b.move(c, a, order.run, "ORD-28", day(9));
      });
      assert.equal((await one(db, "SELECT cancel_state FROM claims WHERE id=$1", [claim])).cancel_state, "취소완료");
    }
  }
  for (const end of ["CAN-18", "CAN-33"]) {
    const o = await prepare("manual", false, true), key = await detect(o);
    await b.save(a, async c => {
      await b.move(c, a, o.run, "ORD-05", day(8));
      await b.move(c, a, key, "CAN-02", day(8));
    });
    assertRejected(await b.attempt(a, c => b.move(c, a, key, end, day(9))), "replacement_cancel_resume");
    await b.save(a, async c => {
      await b.move(c, a, key, end, day(9));
      await b.move(c, a, o.run, "ORD-06", day(9));
    });
    assert.equal((await fact(o, key)).state, "발주대기");
  }
  for (const marked of [true, false]) {
    const exchange = await prepare("manual", true, false), key = await detect(exchange);
    await b.save(a, async c => {
      await b.move(c, a, exchange.run, "ORD-12", day(8));
      await b.move(c, a, key, "CAN-23", day(8));
      await b.move(c, a, key, "CAN-27", day(9));
    });
    if (marked) {
      await b.save(a, async c => {
        const at = await now(c), eventId = id();
        await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: key, channel: "manual",
          confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: at, mark_event_id: eventId });
        await move(c, a.seller, "CAN-47", key, { owner: a.user, at, eventId });
      });
    }
    const waiting = await fact(exchange, key);
    assert.equal(waiting.state, "출고중지요청");
    assert.equal(waiting.cancel_state, "판매자확인필요");
    const premature = await b.attempt(a, async c => {
      const at = await confirm(c, key);
      await b.move(c, a, key, "CAN-51", at);
      await b.move(c, a, exchange.swap, "RET-28", at);
      await c.query("UPDATE fulfillment_runs SET state='이행중단',version=version+1,stopped_at=$2 WHERE id=$1",
        [exchange.run, at]);
    });
    assert.equal(premature?.code, "23514");
    assert.match(premature.message, /허용 전이/);
    await b.save(a, complete(exchange, key, "CAN-51", "RET-28", "ORD-28", true));
    doc(await fact(exchange, key), false);
  }
  const shipped = await prepare("manual", true, true);
  await b.save(a, async c => {
    await b.ship(c, a, shipped.run, day(8));
    await b.move(c, a, shipped.run, "ORD-10", day(8));
  });
  const afterTracking = await detect(shipped);
  await b.save(a, c => b.move(c, a, afterTracking, "CAN-42", day(9)));
  assert.equal((await fact(shipped, afterTracking)).cancel_replacement_run_id, null);
  process.stdout.write("통과 XR06 일반·재발송 CAN-45와 직접 CAN-50의 회차별 회신, 출처 없는 회신·이전 회차의 늦은 회신 거부, 기존 CAN-25 뒤 종결, CAN-47과 실제 회신 구분, 송장 수령 뒤 CAN-42\n");

  const unmatched = await prepare("manual", false, true);
  await b.save(a, async c => {
    await b.free(c, unmatched);
    await unlinkedOut(c, [unmatched.run]);
    await b.move(c, a, unmatched.run, "ORD-35", day(8), { supplier_id: null }, { actor_type: "owner", actor_id: a.user });
  });
  const unmatchedCancel = await detect(unmatched);
  await b.save(a, complete(unmatched, unmatchedCancel, "CAN-01", "RET-28", "ORD-34"));
  doc(await fact(unmatched, unmatchedCancel), true);

  const aged = await prepare("manual", false, false), agedCancel = await detect(aged);
  await b.save(a, async c => {
    await b.move(c, a, aged.run, "ORD-05", day(8));
    await confirm(c, agedCancel);
    await b.move(c, a, agedCancel, "CAN-48", day(10));
    await b.move(c, a, aged.swap, "RET-28", day(10));
    await b.move(c, a, aged.run, "ORD-07", day(10));
  });
  const holding = await fact(aged, agedCancel);
  doc(holding, false);
  assert(holding.record_purge_due_at < new Date());
  await b.mask(a, aged.item);
  assert.equal((await b.facts(aged)).named, false);
  assert.equal((await b.purge(a, aged.item))?.code, "55000");
  await b.save(a, c => b.move(c, a, agedCancel, "CAN-22", day(11)));
  const afterReturn = await fact(aged, agedCancel);
  assert.deepEqual(afterReturn.retention_base_at, holding.retention_base_at);
  assert.deepEqual(afterReturn.record_purge_due_at, holding.record_purge_due_at);
  assert.equal(await b.purge(a, aged.item), undefined);
  process.stdout.write("통과 XR07 매칭 전 재발송 종결과 30일 가림, 열린 반송 처리의 5년 파기 보류, 반송 뒤 같은 기한으로 파기\n");
} finally {
  await e.close();
  const control = await import("pg").then(({ default: pg }) => new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }));
  await control.connect();
  try {
    await control.query(`DROP DATABASE ${e.target.pathname.slice(1)}`);
  } finally {
    await control.end();
  }
}
