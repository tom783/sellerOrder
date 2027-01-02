import assert from "node:assert/strict";
import { Kysely, PostgresDialect, type PostgresPoolClient } from "kysely";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { batch } from "./manual-handoff-fixture.ts";

// 홈이 이력에 비례해 읽지 않게 하는 색인(T277-385)의 시험이 함께 쓴다. 제품 코드가 아니다. 격리 PG17 전용.
export const MIGRATION = "20261230020000_home_history_indexes.sql";
export const DAY = ["2026-12-29T15:00:00Z", "2026-12-30T15:00:00Z"] as const;
/** 색인마다 그 색인이 지키는 표. */
export const INDEXES = { state_events_batch_delivered: "state_events", order_items_cancel_confirmed: "order_items", order_items_option_source: "order_items", purchase_orders_undelivered: "purchase_orders", po_lines_open: "po_lines", claims_open: "claims" } as const;
export type Statement = { sql: string; args: unknown[] };
export type Statements = { delivered: Statement; chosen: Statement; direct: Statement };
/** 문장마다 표에서 읽은 행(걸러진 행을 더함). */
export type Plan = { rows: string[]; read: Record<string, number>; indexes: string[] };
const keys = ["delivered", "chosen", "direct"] as const;
const marks = { delivered: "as first_success", chosen: "i.cancel_confirmed_at='-infinity'", direct: "as first_order" };

async function copy(db: pg.Client, table: string, source: string, own: Record<string, string>, from: string, args: unknown[]) {
  const rest = (await db.query("SELECT quote_ident(attname) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' AND attname<>ALL($2)", [table, Object.keys(own)])).rows.map(r => r.c as string);
  await db.query(`INSERT INTO ${table}(${[...Object.keys(own), ...rest].join(",")}) SELECT ${[...Object.values(own), ...rest.map(c => `s.${c}`)].join(",")} FROM ${from},${table} s WHERE s.id='${source}'`, args);
}
/** 업무 저장으로 만든 차수의 사건, 주문, 발주서를 베낀다. 베끼는 동안에는 trigger와 외래 키를 끈다. 발주 줄의 번호(DB.md §16.6)는 베끼지 않고 비워 두면 DB가 붙인다. */
export async function ground(db: pg.Client) {
  const a = await batch(db, 1, { upto: "차수열림" }), one = a.items[0]!;
  const seed = (await db.query("SELECT id FROM state_events WHERE seller_id=$1 AND domain='fulfillment' LIMIT 1", [a.seller])).rows[0].id as string;
  const quiet = async (run: () => Promise<void>) => { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); try { await run(); await db.query("COMMIT"); } catch (error) { await db.query("ROLLBACK"); throw error; } };
  const event = { id: "gen_random_uuid()", domain: "'batch'", fulfillment_id: "NULL", from_state: "'전송중'", to_state: "'전달됨'", aggregate_version: "1", transaction_id: "pg_current_xact_id()" };
  const order = { id: "gen_random_uuid()", external_order_item_id: "gen_random_uuid()::text" };
  const { option, source } = (await db.query("SELECT sale_option_id option,sales_source_id source FROM order_items WHERE id=$1", [one.item])).rows[0] as { option: string; source: string };
  const options = Array.from({ length: 20 }, () => id()), manual = id(), remote = id(), claim = id(), pick = `('{${options.join(",")}}'::uuid[])[1+n%${options.length}]`;
  await quiet(async () => {
    await copy(db, "sale_options", option, { id: "m.i", name: "m.i::text" }, "unnest($1::uuid[]) m(i)", [options]);
    await db.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','직접 판매 합성')", [manual, a.seller]);
    // 닫힌 클레임 하나. 나머지 클레임은 이것을 베낀다.
    await insert(db, "claims", { id: claim, seller_id: a.seller, order_item_id: id(), sales_source_id: remote, external_claim_key: id(), origin: "collected", kind: "cancel", external_status_raw: "합성", observed_at: DAY[0], cancel_state: "취소완료", closed_at: DAY[0] });
  });
  return {
    seller: a.seller!, user: a.user, options, manual, item: one.item, option, source,
    /** [차수, 전이, 시각]마다 전달 사건 하나 */
    delivered: (list: [string, string, string][]) => quiet(() => copy(db, "state_events", seed, { ...event, batch_id: "m.b", transition_id: "m.t", occurred_at: "m.w", recorded_at: "greatest(m.w,now())", aggregate_version: "m.n" },
      "(SELECT b,t,w,row_number() OVER () n FROM unnest($1::uuid[],$2::text[],$3::timestamptz[]) x(b,t,w)) m", [list.map(x => x[0]), list.map(x => x[1]), list.map(x => x[2])])),
    canceled: (list: [string, string | null][]) => quiet(() => copy(db, "order_items", one.item, { ...order, id: "m.i", cancel_confirmed_at: "m.w" }, "unnest($1::uuid[],$2::timestamptz[]) m(i,w)", [list.map(x => x[0]), list.map(x => x[1])])),
    /** [옵션, 판매처]마다 주문 하나 */
    sold: (list: [string, string][]) => quiet(() => copy(db, "order_items", one.item, { ...order, sale_option_id: "m.o", sales_source_id: "m.s" }, "unnest($1::uuid[],$2::uuid[]) m(o,s)", [list.map(x => x[0]), list.map(x => x[1])])),
    /** [주문, 상태, 보내는 길, 전달한 시각]마다 발주서와 줄 하나 */
    batches: (list: [string, string, string, string | null][]) => quiet(async () => {
      const made = list.map(() => id());
      await copy(db, "purchase_orders", a.batch, { id: "m.b", send_idempotency_key: "m.b::text", supplier_id: "gen_random_uuid()", state: "m.s", channel_snapshot: "m.c", delivered_at: "m.w", delivery_evidence_event_id: "CASE WHEN m.w IS NOT NULL THEN m.b END", delivery_attempt_id: "CASE WHEN m.w IS NOT NULL THEN m.b END", frozen_at: "now()", slot_released: "false" },
        "unnest($1::uuid[],$2::text[],$3::text[],$4::timestamptz[]) m(b,s,c,w)", [made, list.map(x => x[1]), list.map(x => x[2]), list.map(x => x[3])]);
      await copy(db, "po_lines", one.line, { id: "gen_random_uuid()", line_number: "NULL", batch_id: "m.b", order_item_id: "m.i", fulfillment_id: "gen_random_uuid()" }, "unnest($1::uuid[],$2::uuid[]) m(b,i)", [made, list.map(x => x[0])]);
    }),
    /** [클레임, 주문, 닫힌 시각] */
    claims: (list: [string, string, string | null][]) => quiet(() => copy(db, "claims", claim, { id: "m.c", external_claim_key: "m.c::text", order_item_id: "m.i", closed_at: "m.w" }, "unnest($1::uuid[],$2::uuid[],$3::timestamptz[]) m(c,i,w)", [list.map(x => x[0]), list.map(x => x[1]), list.map(x => x[2])])),
    /** 오늘 전에 끝난 이력. 표마다 count건이고 발주서는 줄 열 개에 하나다. 발주서 서른에 하나는 취소돼 전달된 시각이 없다. open은 보냈지만 아직 끝나지 않은 줄의 수다. */
    history: (count: number, open = 0) => quiet(async () => {
      const each = "generate_series(1,$1::int) n", past = `'${DAY[0]}'::timestamptz-n*interval '1 minute'`, sent = (value: string) => `CASE WHEN n%30>0 THEN ${value} END`, turn = id(), made = (n: string) => `md5('${turn}'||(${n}))::uuid`;
      await copy(db, "state_events", seed, { ...event, batch_id: "gen_random_uuid()", transition_id: "'TRN-PO-06'", occurred_at: past, recorded_at: "now()" }, each, [count]);
      await copy(db, "order_items", one.item, { ...order, sale_option_id: pick, sales_source_id: `'${remote}'::uuid`, cancel_confirmed_at: `CASE WHEN n%20=0 THEN ${past} END` }, each, [count]);
      await copy(db, "fulfillment_runs", one.run, { id: "gen_random_uuid()", order_item_id: "gen_random_uuid()", state: "'발송처리완료'", ended_at: past }, each, [count]);
      await copy(db, "purchase_orders", a.batch, { id: made("n"), send_idempotency_key: "gen_random_uuid()::text", supplier_id: "gen_random_uuid()", state: "CASE WHEN n%30>0 THEN '확인완료' ELSE '취소됨' END", delivered_at: sent(past), delivery_evidence_event_id: sent("gen_random_uuid()"), delivery_attempt_id: sent("gen_random_uuid()"), frozen_at: "now()" }, each, [count / 10]);
      await copy(db, "po_lines", one.line, { id: "gen_random_uuid()", line_number: "NULL", batch_id: made("1+(n-1)/10"), order_item_id: "gen_random_uuid()", fulfillment_id: "gen_random_uuid()", ended_at: `CASE WHEN n>${open} THEN ${past} END` }, each, [count]);
      await copy(db, "claims", claim, { id: "gen_random_uuid()", external_claim_key: "gen_random_uuid()::text", order_item_id: "gen_random_uuid()", closed_at: past }, each, [count]);
    })
  };
}
export type Ground = Awaited<ReturnType<typeof ground>>;

async function asSeller<T>(app: pg.Client, who: Ground, run: () => Promise<T>) {
  await app.query("BEGIN; SET LOCAL ROLE sellerorder_app; SET LOCAL jit=off; SET LOCAL TimeZone='UTC'");
  try { await app.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]); return await run(); } finally { await app.query("ROLLBACK"); }
}
/**
 * 서버의 조회를 실제로 불러 PG에 간 문장과 값을 받는다. SQL을 옮겨 적지 않으므로 서버의 문장이 바뀌면 그 문장으로 시험한다.
 * claimIds는 열린 예외가 가리키는 클레임이다. 문장을 찾지 못하면 실패한다.
 */
export async function statements(app: pg.Client, who: Ground, claimIds: string[] = []): Promise<Statements> {
  // packages/db는 서버에 기대지 않는다. 이 시험만 실행할 때 읽는다.
  const seen: Statement[] = [], { ReadSourceRepository } = await import("../../server/src/read-source.ts"), { readHomeHistory } = await import("../../server/src/read-home-history.ts");
  const client = { query: (sql: string, args: unknown[]) => app.query(sql, args), release() {} } as unknown as PostgresPoolClient;
  const tx = new Kysely<unknown>({ dialect: new PostgresDialect({ pool: { options: {}, connect: async () => client, end: async () => {} } }), log: e => { if (e.level === "query") seen.push({ sql: e.query.sql, args: [...e.query.parameters] }); } });
  await asSeller(app, who, async () => {
    const context = { tx, sellerId: who.seller, actor: { type: "owner", id: who.user } } as unknown as Parameters<typeof readHomeHistory>[0], facts = await new ReadSourceRepository().load(context);
    await readHomeHistory(context, { ...facts, exceptions: [...facts.exceptions, ...claimIds.map(c => ({ cause_domain: "claim", cause_id: c } as (typeof facts.exceptions)[number]))] }, new Date(DAY[0]), new Date(DAY[1]));
  });
  const find = (key: keyof typeof marks) => { const found = seen.filter(s => s.sql.includes(marks[key]) && !s.sql.includes("eligible")); assert.equal(found.length, 1, `서버에서 ${key} 문장을 하나로 찾지 못함(${found.length}). 문장이 바뀌었으면 색인과 이 시험을 함께 본다`); return found[0]!; };
  return { delivered: find("delivered"), chosen: find("chosen"), direct: find("direct") };
}
/** 앱 역할로 읽은 답과 실행 계획. */
export const plan = (app: pg.Client, who: Ground, { sql, args }: Statement, how: "그대로" | "훑기" = "그대로"): Promise<Plan> => asSeller(app, who, async () => {
  if (how === "훑기") await app.query("SET LOCAL enable_indexscan=off; SET LOCAL enable_indexonlyscan=off; SET LOCAL enable_bitmapscan=off");
  const rows = (await app.query(sql, args)).rows.map(r => Object.values(r as object).join(" ")).sort();
  type Node = { "Relation Name"?: string; "Index Name"?: string; "Actual Rows": number; "Actual Loops": number; "Rows Removed by Filter"?: number; "Rows Removed by Index Recheck"?: number; Plans?: Node[] };
  const root = (await app.query(`EXPLAIN (ANALYZE,FORMAT JSON) ${sql}`, args)).rows[0]["QUERY PLAN"][0].Plan as Node, read: Record<string, number> = {}, indexes = new Set<string>();
  const walk = (n: Node) => { if (n["Index Name"]) indexes.add(n["Index Name"]); const t = n["Relation Name"]; if (t) read[t] = (read[t] ?? 0) + (n["Actual Rows"] + (n["Rows Removed by Filter"] ?? 0) + (n["Rows Removed by Index Recheck"] ?? 0)) * n["Actual Loops"]; n.Plans?.forEach(walk); };
  walk(root); assert(Object.values(read).every(Number.isFinite)); return { rows, read, indexes: [...indexes].sort() };
});
export async function plans(app: pg.Client, who: Ground, s: Statements) { const out = {} as Record<typeof keys[number], Plan>; for (const k of keys) out[k] = await plan(app, who, s[k]); return out; }
