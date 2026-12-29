import { randomUUID } from "node:crypto";
import type { fixture } from "../pg-fixture.ts";
import { homeValues, hours } from "./home-values.ts";

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Fixture["owner"]>>;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const old = daysAgo(180);

/** Orders that can still affect today's answers even though they were placed six months ago. */
export async function seedOpenHistory(pg: Fixture, owner: Owner) {
  const v = homeValues(pg, owner);
  return v.build(async () => {
    await v.source();
    const supplier = await v.supplier("과거 발주의 공급처");
    const { product, option } = await v.product("오래된 일의 상품", { default_supplier_id: supplier });
    const listing = await v.listing("연결되지 않은 판매", "발견됨");
    const secondListing = await v.listing("두 번째 연결 줄", "발견됨");
    const active = await v.listing("연결된 판매", "연결됨", option);
    const { rows: [mapping] } = await pg.setup.query<{ id: string }>("SELECT id FROM mapping_rules WHERE listing_id=$1", [active]);
    const waiting = await v.order(null, "매칭필요", { orderedAt: old, item: { listing_id: listing } });
    const oldOrder = (state: string, ended = false) => v.order(option, state, {
      orderedAt: old, due: hours(8), item: { created_at: old },
      run: { created_at: old, supplier_id: supplier, ...(ended ? { ended_at: old } : {}) },
    });
    for (const [state, category, due] of [["공급사불가", "발주", 5], ["송장오류", "송장", 6], ["반영확인필요", "송장", 7]] as const) {
      const order = await oldOrder(state);
      await v.exception("fulfillment", order.run, category, hours(due), true);
    }
    const form = await oldOrder("발송처리완료", true);
    await v.exception("order_item", form.item, "발주", hours(8), false, { kind: "template_required_missing", supplier_id: supplier });
    const lateCancel = await oldOrder("발송처리완료", true);
    const cancel = await v.claim(lateCancel.item, "cancel", "감지됨", hours(4), false);
    await v.exception("claim", cancel, "클레임", hours(4), true);
    const unlinkedCancel = await v.claim(waiting.item, "cancel", "감지됨", hours(6), false);
    await v.exception("claim", unlinkedCancel, "클레임", hours(6), false);
    const returned = await oldOrder("수취인가림", true);
    await v.put("order_recipients", { order_item_id: returned.item, privacy_state: "가려짐", mask_due_at: old, masked_at: old });
    const returnedClaim = await v.claim(returned.item, "return", "판매자회수안내대기");
    await v.exception("claim", returnedClaim, "클레임", null, false);
    const exchanged = await oldOrder("발송처리완료", true);
    const exchange = await v.claim(exchanged.item, "exchange", "재발송대기", hours(3), false);
    const replacement = await v.put("fulfillment_runs", { order_item_id: exchanged.item, kind: "replacement", replacement_claim_id: exchange,
      option_snapshot: "{}", components_snapshot: "[]", state: "발주대기", supplier_id: supplier });
    await pg.setup.query("UPDATE claims SET replacement_run_id=$2 WHERE id=$1", [exchange, replacement]);
    await v.exception("claim", exchange, "클레임", hours(3), false);
    const canceledShipment = await oldOrder("발송처리완료");
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at=$2 WHERE id=$1", [canceledShipment.item, old]);
    await v.claim(canceledShipment.item, "cancel", "출고됨");
    await v.exception("order_item", canceledShipment.item, "클레임", null, true);

    const restored = await oldOrder("발주대기");
    const batch = await v.batch(supplier, [restored], old);
    const { rows: [line] } = await pg.setup.query<{ id: string }>("SELECT id FROM po_lines WHERE batch_id=$1", [batch]);
    await v.put("po_exclusions", { batch_id: batch, line_id: line!.id, order_item_id: restored.item, reason: "클레임 보류",
      checked_at: old, override_at: hours(-1), override_by: owner.userId });
    const silent = await oldOrder("발송처리완료", true);
    const sent = { delivered_at: old, delivery_attempt_id: randomUUID(), delivery_evidence_event_id: randomUUID(), frozen_at: old };
    const silentBatch = await v.batch(supplier, [silent], daysAgo(179), "무응답", sent);
    await pg.setup.query("UPDATE po_lines SET ended_at=$2 WHERE batch_id=$1", [silentBatch, old]);
    await v.exception("batch", silentBatch, "발주", null, false);
    const waitingFile = await oldOrder("발송처리완료", true);
    const kakao = await v.batch(supplier, [waitingFile], daysAgo(178), "판매자발송대기", { frozen_at: old });
    await pg.setup.query("UPDATE po_lines SET ended_at=$2 WHERE batch_id=$1", [kakao, old]);
    await v.exception("batch", kakao, "발주", null, false);
    const waitingUpload = await oldOrder("발송처리완료", true);
    const uploadBatch = await v.batch(supplier, [waitingUpload], daysAgo(177), "사람확인대기", { frozen_at: old });
    await pg.setup.query("UPDATE po_lines SET ended_at=$2 WHERE batch_id=$1", [uploadBatch, old]);
    const upload = await v.put("jobs", { kind: "supplier.upload", read_write: "write", method: "manual", execution_location: "server", scheduled_at: old,
      available_at: old, idempotency_key: randomUUID(), policy_revision: "합성", state: "사람확인대기", input_revision: 0 });
    await v.put("job_input_snapshots", { job_id: upload, input_revision: 0, kind: "supplier.upload", policy_revision: "합성", initial_scheduled_at: old,
      enqueue_cause: "scheduled", batch_id: uploadBatch, batch_revision: 0, template_file_id: randomUUID(), template_revision: 0, frozen_at: old });
    await v.exception("job", upload, "발주", null, false, { kind: "human_check_timeout" });

    const today = await oldOrder("이행중단", true);
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at=transaction_timestamp() WHERE id=$1", [today.item]);
    return { product, option, listings: [listing, secondListing], mapping: mapping!.id, batch, silentBatch, kakao, uploadBatch,
      cancel, unlinkedCancel, returnedClaim, exchange, canceled: today.item };
  });
}

/** Each order here enters through just one branch of the home history selection. */
export async function seedHistoryBoundaries(pg: Fixture, owner: Owner) {
  const v = homeValues(pg, owner);
  return v.build(async () => {
    await v.source();
    const supplier = await v.supplier("경계 시험 공급처");
    const { product, option } = await v.product("경계 시험 상품", { default_supplier_id: supplier });
    const oldOrder = (state: string, end: Date | null) => v.order(option, state, {
      orderedAt: old, item: { created_at: old }, run: { created_at: old, ended_at: end, supplier_id: supplier },
    });
    // ④ has no claim, target row, or batch line that would also select this order.
    const canceled = await oldOrder("발송처리완료", null);
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at=$2 WHERE id=$1", [canceled.item, old]);
    const exception = await v.exception("fulfillment", canceled.run, "클레임", null, false);

    // ⑦ exercises a DB-permitted combination of an ended run and an open batch line.
    const pending = await v.batch(supplier, [await oldOrder("발송처리완료", daysAgo(179))], old);
    const { rows: [clock] } = await pg.setup.query<{ delivered: Date; ended: Date }>(`
      SELECT kst_midnight + (t - kst_midnight) / 2 AS delivered, t + interval '1 millisecond' AS ended
      FROM (SELECT transaction_timestamp() AS t, date_trunc('day', transaction_timestamp() AT TIME ZONE 'Asia/Seoul')
        AT TIME ZONE 'Asia/Seoul' AS kst_midnight) clock`);
    const { delivered, ended } = clock!;
    // ⑧ relies on its actual delivery event, even though both the run and line are now ended.
    const sent = await v.batch(supplier, [await oldOrder("발송처리완료", ended)], daysAgo(181));
    const attempt = await v.put("delivery_attempts", { batch_id: sent, channel: "manual", confirmation_kind: "provider", confirmed_at: delivered });
    const event = await v.put("state_events", { domain: "batch", batch_id: sent, transition_id: "TRN-PO-06", from_state: "전송중", to_state: "전달됨",
      actor_type: "system", occurred_at: delivered, recorded_at: delivered, policy_revision: "합성", correlation_id: randomUUID() });
    await pg.setup.query(`UPDATE purchase_orders SET state='전달됨', frozen_at=$2::timestamptz, delivered_at=$2,
      delivery_attempt_id=$3, delivery_evidence_event_id=$4 WHERE id=$1`, [sent, delivered, attempt, event]);
    await pg.setup.query("UPDATE po_lines SET ended_at=$2 WHERE batch_id=$1", [sent, ended]);

    const indefinite = await oldOrder("이행중단", daysAgo(179));
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at='-infinity' WHERE id=$1", [indefinite.item]);
    return { product, canceled: canceled.item, exception, pending, sent };
  });
}

/** Repeatable selection of states and ages. UUIDs are fixture identifiers only. */
export async function seedRandomHistory(pg: Fixture, owner: Owner, seed: number) {
  const v = homeValues(pg, owner);
  const next = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8);
  await v.build(async () => {
    await v.source("무작위 직접 판매");
    const supplier = await v.supplier("무작위 공급처");
    const { option } = await v.product("무작위 상품", { default_supplier_id: supplier });
    const listing = await v.listing("무작위 미연결 줄", "발견됨");
    const states = ["매칭필요", "발주대기", "발주보류", "송장오류", "반영확인필요", "공급사불가", "발송처리완료", "이행중단", "수취인가림"];
    for (let n = 0; n < 96; n++) {
      const state = states[next() % states.length]!, at = new Date(Date.now() - (1 + next() % 365) * 86_400_000);
      const ended = next() % 3 === 0, connected = next() % 3 !== 0;
      const { item, run } = await v.order(connected ? option : null, state, { orderedAt: at, item: { listing_id: connected ? null : listing, created_at: at },
        run: { created_at: at, ended_at: ended ? at : null, supplier_id: supplier }, due: hours(next() % 40) });
      if (next() % 4 === 0) {
        const kind = next() % 2 ? "cancel" : "return";
        const claim = await v.claim(item, kind, kind === "cancel" ? "감지됨" : "접수감지", null, null,
          { created_at: at, closed_at: next() % 2 ? at : null });
        if (next() % 3) await v.exception("claim", claim, "클레임", hours(1), false);
      } else if (next() % 3 === 0) {
        const target = await v.exception("fulfillment", run, state === "공급사불가" ? "발주" : "송장", hours(2), false);
        await v.put("exception_targets", { exception_id: target, order_item_id: item });
      }
    }
  });
}
