import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dashboardSchema } from "../../../apps/web/app/_shell/api.ts";
import { columns, publish } from "../../db/scripts/supplier-template-test.ts";
import { ReadProvider } from "../src/read-provider.ts";
import type { S } from "../src/read-model.ts";
import { businessDay } from "./fixtures/business-day.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";
import { reschedule, seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { fixture } from "./pg-fixture.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let startDay: Awaited<ReturnType<typeof businessDay>>;
beforeAll(async () => { pg = await fixture(); startDay = await businessDay(pg); http = await readProviderHttp(pg); });
afterAll(async () => { await http?.close(); await pg?.close(); });

async function seed(label: string, count = 2) {
  await startDay();
  const owner = await pg.owner(label), data = await seedReadProvider(pg, owner, count);
  const { batch, supplier } = await seedTodayDispatch(pg, owner, data);
  await reschedule(pg, [batch], "date_trunc('day',scheduled_at AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'");
  const { rows: lines } = await pg.setup.query<{ id: string; item: string; run: string }>(
    "SELECT id,order_item_id item,fulfillment_id run FROM po_lines WHERE batch_id=$1 ORDER BY id", [batch]);
  return { owner, batch, supplier, lines };
}
type Seed = Awaited<ReturnType<typeof seed>>;
type Line = Seed["lines"][number];
type Reason = S["BatchLine"]["exclusionReason"];

async function write<T>(s: Seed, action: () => Promise<T>, historical = false) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query(historical ? "SET LOCAL session_replication_role=replica" : "SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [s.owner.sellerId, s.owner.userId]);
    const result = await action();
    await pg.setup.query("COMMIT");
    return result;
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
async function exclude(s: Seed, line: Line, reason: string) {
  const { rows } = await pg.setup.query<{ id: string }>(
    "INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at) VALUES($1,$2,$3,$4,$5,clock_timestamp()) RETURNING id",
    [s.owner.sellerId, s.batch, line.item, line.id, reason]);
  return rows[0]!.id;
}
async function leave(s: Seed, line: Line) {
  await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line.id]);
  await pg.setup.query("SELECT so_release_ended_assignment($1,$2)", [s.batch, line.item]);
}
async function assign(s: Seed, line: Line, batch: string, name: string) {
  const id = randomUUID();
  await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) VALUES($1,$2,$3,$4,$5,$6,'기본 옵션','[]',1,$7)",
    [id, s.owner.sellerId, batch, line.run, line.item, name, s.supplier]);
  await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES($1,$2,$3,$4,$5)",
    [s.owner.sellerId, line.item, line.run, batch, id]);
}

async function get<T>(path: string, s: Seed, server = http): Promise<T> {
  const response = await server.get(path, s.owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  return response.json();
}
type Expected = { id: string; remaining: Line[]; excluded?: [Line, Reason][]; sent?: Line[] };
async function check(s: Seed, expected: Expected[]) {
  const summary = await get<S["HomeSummary"]>("/home/summary", s);
  const pending = expected.filter(batch => !batch.sent && batch.remaining.length);
  const toSend = pending.reduce((sum, batch) => sum + batch.remaining.length, 0);
  const sent = expected.reduce((sum, batch) => sum + (batch.sent?.length ?? 0), 0);
  expect(summary).toMatchObject({ dispatchCoverage: "complete", pendingDispatch: { state: "known", pendingBatchCount: pending.length, pendingOrderCount: toSend } });
  const dashboard = await get<S["Dashboard"]>("/dashboard", s);
  expect(schemaErrors("Dashboard", dashboard)).toEqual([]);
  // work-shell.tsx의 /v1/dashboard 응답을 검증하는 실제 웹 스키마다.
  expect(dashboardSchema.parse(dashboard).counts?.todayDispatch).toMatchObject({ state: "known", total: toSend + sent, toSend, sent });
  for (const { id, remaining, excluded = [], sent } of expected) {
    const db = await pg.setup.query<{ ids: string[] }>("SELECT so_handoff_open_items($1,$2) ids", [s.owner.sellerId, id]);
    expect(db.rows[0]!.ids).toEqual(remaining.map(line => line.item).sort());
    const stored = await pg.setup.query<{ id: string; remaining: boolean }>(`
      SELECT i.order_item_id as id,i.remaining FROM read_snapshot_dispatch_items i
      JOIN read_snapshot_tokens t ON t.snapshot_id=i.snapshot_id WHERE t.id=$1 AND i.batch_id=$2 ORDER BY i.order_item_id`, [summary.snapshot, id]);
    expect(stored.rows).toEqual((sent ?? remaining).map(line => line.item).sort()
      .map(orderItemId => ({ id: orderItemId, remaining: remaining.some(line => line.item === orderItemId) })));
    const batch = dashboard.openBatches.find(batch => batch.id === id)!;
    expect(batch).toMatchObject({ includedCount: (sent ?? remaining).length, excludedCount: excluded.length });
    const expectedLines = [
      ...(sent ?? remaining).map(line => ({ orderItemId: line.item, included: true, exclusionReason: null })),
      ...excluded.map(([line, reason]) => ({ orderItemId: line.item, included: false, exclusionReason: reason })),
    ].sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
    expect(batch.lines.map(({ orderItemId, included, exclusionReason }) => ({ orderItemId, included, exclusionReason }))).toEqual(expectedLines);
    expect(batch.lines.filter(line => line.exclusionReason !== "TEMPLATE_REQUIRED_EMPTY").every(line => line.templateMissingColumns?.length === 0)).toBe(true);
  }
  return dashboard.openBatches;
}

it("같은 차수로 돌아오면 지금 줄만 세고 지금 상품명으로 한 줄을 낸다", async () => {
  const s = await seed("돌아온 줄"), [back, other] = s.lines as [Line, Line];
  await write(s, async () => { await exclude(s, back, "클레임 보류"); await leave(s, back); await assign(s, back, s.batch, "돌아온 상품"); });
  const [batch] = await check(s, [{ id: s.batch, remaining: [back, other] }]);
  expect(batch!.lines.find(line => line.orderItemId === back.item)?.productName).toBe("돌아온 상품");
});

const publicReasons = [
  ["클레임 보류", "CLAIM_OPEN"],
  ["매칭 필요", "MAPPING_INCOMPLETE"],
  ["교환 중복 의심", "EXCHANGE_DUPLICATE_SUSPECTED"],
  ["발송 확인", "SHIP_CHECK_REQUIRED"],
  ["받는 사람 없음", "RECIPIENT_UNAVAILABLE"],
  ["quantity_unknown", "QUANTITY_UNKNOWN"],
  ["재조회 실패", null],
  ["판매처에서 이미 발송됨", null],
  ["거래처 상품 연결 끊김", null],
  ["거래처 상품 바뀜", null],
  ["거래처 품절", null],
] as const satisfies readonly (readonly [string, Reason])[];

it.each(publicReasons)("저장 사유 %s의 공개 까닭은 %s이며 실제 대시보드가 응답을 받는다", async (stored, reason) => {
  const s = await seed(`까닭 대응 ${stored}`), [excluded, other] = s.lines as [Line, Line];
  await write(s, () => exclude(s, excluded, stored));
  await check(s, [{ id: s.batch, remaining: [other], excluded: [[excluded, reason]] }]);
});

it("같은 차수에 끝나지 않은 줄이 여럿이면 남은 줄이 있는 주문을 한 번 센다", async () => {
  const s = await seed("남은 줄 중복"), [kept, other] = s.lines as [Line, Line];
  await write(s, async () => {
    const { rows } = await pg.setup.query<{ id: string }>(`INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id)
      SELECT seller_id,batch_id,fulfillment_id,order_item_id,'제외한 상품',option_snapshot,sku_snapshot,quantity,supplier_id FROM po_lines WHERE id=$1 RETURNING id`, [kept.id]);
    await exclude(s, { ...kept, id: rows[0]!.id }, "클레임 보류");
  });
  const [batch] = await check(s, [{ id: s.batch, remaining: [kept, other] }]);
  expect(batch!.lines.find(line => line.orderItemId === kept.item)?.productName).toBe("가 합성 상품");
});

it("첫 전달 성공 전에 취소로 끝난 줄만 빼고 전달 뒤 끝난 보낸 줄은 남긴다", async () => {
  const s = await seed("전달과 종료", 6);
  const [before, equal, canceledAfter, endedAfter, after, remaining] = s.lines as [Line, Line, Line, Line, Line, Line];
  await write(s, async () => {
    for (const line of [before, equal, canceledAfter, endedAfter]) await exclude(s, line, "클레임 보류");
  });
  // 같은 날짜의 전달 이력을 재현한다. 제품의 전달 쓰기는 이 시험의 대상이 아니다.
  await write(s, async () => {
    const event = (await pg.setup.query(`
      INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id)
      VALUES($1,'batch',$2,'TRN-PO-06','전송중','전달됨',1,'system',clock_timestamp(),'합성',gen_random_uuid()) RETURNING id,occurred_at::text`, [s.owner.sellerId, s.batch])).rows[0];
    await pg.setup.query(`
      INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id)
      VALUES($1,'batch',$2,'TRN-PO-37','무응답','전달됨',2,'system',$3::timestamptz-interval '2 seconds','합성',gen_random_uuid())`,
      [s.owner.sellerId, s.batch, event.occurred_at]);
    const attempt = (await pg.setup.query(`INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at)
      VALUES($1,$2,'합성','합성',gen_random_uuid()::text,'channel_receipt',$3) RETURNING id`, [s.owner.sellerId, s.batch, event.occurred_at])).rows[0];
    await pg.setup.query(`UPDATE po_lines SET created_at=$3::timestamptz-interval '1 minute',
      ended_at=CASE WHEN id=ANY($1::uuid[]) THEN $3::timestamptz-interval '1 second'
      ELSE $3::timestamptz+interval '1 second' END WHERE id=ANY($2::uuid[])`,
      [[before.id, equal.id, canceledAfter.id], [before.id, equal.id, canceledAfter.id, endedAfter.id, after.id], event.occurred_at]);
    await pg.setup.query(`UPDATE order_items SET cancel_confirmed_at=$5::timestamptz+
      CASE WHEN id IN ($1,$4) THEN interval '-1 second' WHEN id=$2 THEN interval '0 second' ELSE interval '1 second' END WHERE id IN ($1,$2,$3,$4)`,
      [before.item, equal.item, canceledAfter.item, endedAfter.item, event.occurred_at]);
    await pg.setup.query("DELETE FROM po_assignments WHERE line_id=ANY($1::uuid[])", [[before.id, equal.id, canceledAfter.id, endedAfter.id, after.id]]);
    await pg.setup.query("UPDATE purchase_orders SET state='전달됨',frozen_at=$2::timestamptz-interval '1 minute',delivered_at=$2,delivery_evidence_event_id=$3,delivery_attempt_id=$4 WHERE id=$1",
      [s.batch, event.occurred_at, event.id, attempt.id]);
  }, true);
  await check(s, [{ id: s.batch, remaining: [remaining], sent: [after, remaining],
    excluded: [[equal, "CLAIM_OPEN"], [canceledAfter, "CLAIM_OPEN"], [endedAfter, "CLAIM_OPEN"]] }]);
});

it("전달 전 마지막 줄의 취소 완료를 바로잡으면 다시 세고 최초 취소 제외는 계속 뺀다", async () => {
  const s = await seed("취소 완료 바로잡기", 4);
  const [canceled, canceledFirst, stillOpen, other] = s.lines as [Line, Line, Line, Line];
  await write(s, async () => {
    await exclude(s, canceled, "클레임 보류");
    await exclude(s, canceledFirst, "ORDER_CANCELED");
    await exclude(s, stillOpen, "매칭 필요");
    await leave(s, canceled);
    await leave(s, canceledFirst);
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at=clock_timestamp() WHERE id=ANY($1::uuid[])",
      [[canceled.item, canceledFirst.item, stillOpen.item]]);
  }, true);
  await check(s, [{ id: s.batch, remaining: [other], excluded: [[stillOpen, "MAPPING_INCOMPLETE"]] }]);
  await write(s, () => pg.setup.query("UPDATE order_items SET cancel_confirmed_at=NULL WHERE id=ANY($1::uuid[])",
    [[canceled.item, canceledFirst.item]]));
  await check(s, [{ id: s.batch, remaining: [other], excluded: [[canceled, "CLAIM_OPEN"], [stillOpen, "MAPPING_INCOMPLETE"]] }]);
});

it("취소된 이행에서 이전 차수의 제외는 남고 마지막 차수의 제외만 빠진다", async () => {
  const s = await seed("다른 차수의 마지막 줄"), [moved, other] = s.lines as [Line, Line];
  const next = randomUUID();
  await write(s, async () => {
    await exclude(s, moved, "재조회 실패");
    await leave(s, moved);
    await pg.setup.query(`INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state)
      SELECT $1,seller_id,supplier_id,scheduled_at+interval '1 day',channel_snapshot,mode_snapshot,0,gen_random_uuid(),'차수열림' FROM purchase_orders WHERE id=$2`, [next, s.batch]);
    await assign(s, moved, next, "다음 차수 상품");
    const last = { ...moved, id: (await pg.setup.query("SELECT id FROM po_lines WHERE batch_id=$1", [next])).rows[0].id };
    const nextSeed = { ...s, batch: next };
    await exclude(nextSeed, last, "클레임 보류");
    await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [last.id]);
    await pg.setup.query("DELETE FROM po_assignments WHERE line_id=$1", [last.id]);
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at=clock_timestamp() WHERE id=$1", [moved.item]);
  }, true);
  await check(s, [{ id: s.batch, remaining: [other], excluded: [[moved, null]] }, { id: next, remaining: [] }]);
});

it("재발송에 연결된 취소 완료는 원 주문 시각을 비워도 이행의 마지막 제외 줄을 뺀다", async () => {
  const s = await seed("재발송의 취소"), [replacement, other] = s.lines as [Line, Line];
  await write(s, async () => {
    const exchange = randomUUID();
    await pg.setup.query(`INSERT INTO claims(id,seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,return_state,replacement_run_id)
      SELECT $3,seller_id,id,sales_source_id,gen_random_uuid()::text,'manual','exchange','합성',clock_timestamp(),'재발송대기',$2 FROM order_items WHERE id=$1`,
      [replacement.item, replacement.run, exchange]);
    await pg.setup.query("UPDATE fulfillment_runs SET kind='replacement',replacement_claim_id=$2 WHERE id=$1", [replacement.run, exchange]);
    await exclude(s, replacement, "클레임 보류");
    await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [replacement.id]);
    await pg.setup.query("DELETE FROM po_assignments WHERE line_id=$1", [replacement.id]);
    await pg.setup.query(`INSERT INTO claims(seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,cancel_state,
      cancel_replacement_run_id,replacement_cancel_confirmed_at,closed_at)
      SELECT seller_id,id,sales_source_id,gen_random_uuid()::text,'manual','cancel','합성',now(),'취소완료',$2,now(),now() FROM order_items WHERE id=$1`,
      [replacement.item, replacement.run]);
  }, true);
  await check(s, [{ id: s.batch, remaining: [other] }]);
  await expect(write(s, () => pg.setup.query("UPDATE claims SET replacement_cancel_confirmed_at=NULL WHERE cancel_replacement_run_id=$1",
    [replacement.run]))).rejects.toMatchObject({ code: "23514", constraint: "replacement_cancel_identity" });
});

it("양식 없이 확정하기 전에 되살린 줄은 홈과 오늘 발주에서 모두 포함된다", async () => {
  const s = await seed("되살림"), [restored, other] = s.lines as [Line, Line];
  await write(s, async () => {
    await exclude(s, restored, "재조회 실패");
    await pg.setup.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [restored.id, s.owner.userId]);
    await pg.setup.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [s.batch]);
  });
  await check(s, [{ id: s.batch, remaining: [restored, other] }]);
});

it("다른 차수로 떠나면 옛 차수의 제외 줄은 남고 새 차수에서만 포함한다", async () => {
  const s = await seed("다른 차수로 이동"), [moved, other] = s.lines as [Line, Line];
  const next = randomUUID();
  await write(s, async () => {
    await exclude(s, moved, "매칭 필요");
    await leave(s, moved);
    await pg.setup.query(`INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state)
      SELECT $1,seller_id,supplier_id,scheduled_at+interval '1 hour',channel_snapshot,mode_snapshot,0,gen_random_uuid(),'차수열림' FROM purchase_orders WHERE id=$2`, [next, s.batch]);
    await assign(s, moved, next, "옮긴 상품");
  });
  await check(s, [{ id: s.batch, remaining: [other], excluded: [[moved, "MAPPING_INCOMPLETE"]] }, { id: next, remaining: [moved] }]);
});

it("양식 고정본은 이후 제외보다 우선하고, 고정본에 없는 줄의 누락 근거는 보존한다", async () => {
  const s = await seed("양식 고정본", 4), [kept, missing, absent, missingEvidence] = s.lines as [Line, Line, Line, Line];
  const specs = columns();
  specs[3] = { ...specs[3]!, binding: "recipient_name" };
  const template = await write(s, async () => {
    const version = await publish(pg.setup, s.supplier, undefined, specs);
    const exclusion = await exclude(s, missing, "양식 필수 칸 비어 있음");
    const exception = (await pg.setup.query(`INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,state,immediate_action)
      VALUES($1,'template_required_missing','order_item',$2,'발주','열림',false) RETURNING id`, [s.owner.sellerId, missing.item])).rows[0].id;
    await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [s.owner.sellerId, exception, missing.item]);
    await pg.setup.query(`INSERT INTO po_exclusion_template_columns(seller_id,exclusion_id,batch_id,supplier_id,template_version_id,exception_id,column_position)
      SELECT $1,$2,$3,$4,$5,$6,position FROM (VALUES(4),(1)) columns(position)`, [s.owner.sellerId, exclusion, s.batch, s.supplier, version, exception]);
    return version;
  });
  // 이관 중 근거가 빠진 옛 자료와 고정 후 제외를 합성한다.
  await write(s, async () => {
    const snapshot = randomUUID();
    await pg.setup.query(`INSERT INTO batch_template_snapshots(id,seller_id,batch_id,supplier_id,batch_revision,batch_date)
      SELECT $1,seller_id,id,supplier_id,mutation_revision,CURRENT_DATE FROM purchase_orders WHERE id=$2`, [snapshot, s.batch]);
    await pg.setup.query(`INSERT INTO batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,order_quantity_text)
      SELECT seller_id,batch_id,$1,id,order_item_id,'1' FROM po_lines WHERE id=$2`, [snapshot, kept.id]);
    await pg.setup.query("UPDATE purchase_orders SET frozen_at=clock_timestamp(),template_snapshot_id=$2 WHERE id=$1", [s.batch, snapshot]);
    await exclude(s, kept, "클레임 보류");
    await exclude(s, missingEvidence, "양식 필수 칸 비어 있음");
  }, true);
  const [batch] = await check(s, [{ id: s.batch, remaining: [kept], excluded: [[missing, "TEMPLATE_REQUIRED_EMPTY"], [absent, null], [missingEvidence, null]] }]);
  expect(batch!.lines.find(line => line.orderItemId === missing.item)?.templateMissingColumns).toEqual(
    [[1, "supplier_item_name"], [4, "recipient_name"]].map(([position, binding]) => ({
      templateVersionId: template, templateRevision: 1, position, header: `머리글${position}`, binding, code: "TEMPLATE_REQUIRED_VALUE_MISSING",
    })));
});

it("조회 중 제외가 커밋돼도 같은 응답의 오늘 발주와 차수 줄은 한 스냅샷을 쓴다", async () => {
  const s = await seed("동시 제외"), [held] = s.lines as [Line, Line];
  const reads = new ReadProvider(), load = reads.source.load.bind(reads.source);
  const started = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>();
  vi.spyOn(reads.source, "load").mockImplementationOnce(async context => {
    const facts = await load(context);
    started.resolve();
    await proceed.promise;
    return facts;
  });
  const server = await readProviderHttp(pg, reads);
  const pending = get<S["Dashboard"]>("/dashboard", s, server);
  try {
    await started.promise;
    await write(s, () => exclude(s, held, "CLAIM_OPEN"));
    proceed.resolve();
    const first = await pending;
    expect(first.counts?.todayDispatch).toMatchObject({ total: 2, toSend: 2 });
    expect(first.openBatches[0]).toMatchObject({ includedCount: 2, excludedCount: 0 });
    expect(first.openBatches[0]!.lines.every(line => line.included)).toBe(true);
    const second = await get<S["Dashboard"]>("/dashboard", s, server);
    expect(second.counts?.todayDispatch).toMatchObject({ total: 1, toSend: 1 });
    expect(second.openBatches[0]).toMatchObject({ includedCount: 1, excludedCount: 1 });
    expect(second.openBatches[0]!.lines.find(line => line.orderItemId === held.item)?.included).toBe(false);
  } finally {
    proceed.resolve();
    await pending.catch(() => {});
    await server.close();
  }
});
