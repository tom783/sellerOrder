import assert from "node:assert/strict";
import type pg from "pg";
import { everyRow, one, pid, stage } from "./dispatch-calendar-fixture.ts";
import { flush } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-226 판을 문장마다 한 번 올리는 trigger(DB.md §12.1). 같은 문장을 행마다 도는 옛 trigger와 새 trigger에서 돌려 판이 오른 root를 견주고, 차수가 잠긴 것을 전제로 하는 검사를 두 세션에서 본다. 격리 PG17 전용.
const t = await stage("propagate"), { db, app, rival, a, b, kst, same, ok, begin } = t, ROOTS = ["order_items", "purchase_orders"] as const;
type Op = () => Promise<unknown>;
/** 바뀌면 판이 올라야 하는 열. trigger에서 읽으면 trigger에서 빠진 열을 놓치므로 여기에 적는다(DB.md §12.1). */
const PINNED: Record<string, string> = {
  po_lines: "batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot",
  po_assignments: "order_item_id,fulfillment_id,batch_id,line_id",
  order_items: "order_id,sales_source_id,listing_id,sale_option_id,mapping_rule_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,dispatch_due_at,gross_line_krw,discount_line_krw,price_basis,cost_version_id,cancel_confirmed_at,return_confirmed_at",
  purchase_orders: "supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,frozen_at,completed_at,confirmation_due_at,locked_at,expires_at,state,delivered_at,delivery_evidence_event_id,delivery_attempt_id,confirmed_at"
};
try {
  // 자료: 판매자 둘. A는 차수 셋과 주문 넷, B는 차수 둘과 주문 둘. a1은 A3에서 A1로 옮겨 온 이력이 있다.
  const name = new Map<string, string>(), make = async (who: typeof a, tag: string, batches: number, places: number[]) => {
    await begin(app, who); const s = await t.supplier(app, "supplier", who), { option } = await t.option(app, s, who), x: string[] = [], items: { item: string; run: string }[] = [];
    for (let n = 0; n < batches; n++) { x.push(await t.open(app, s, kst(4 + n, "16:00"), {}, who)); name.set(x[n]!, `${tag.toUpperCase()}${n + 1}`); }
    for (const [n, p] of places.entries()) { const i = await t.order(app, s, x[p]!, option, null, who); items.push(i); name.set(i.item, `${tag}${n + 1}`); }
    await app.query("COMMIT"); return { s, x, items };
  };
  const A = await make(a, "a", 3, [2, 0, 0, 1]), B = await make(b, "b", 2, [0, 1]);
  await begin(app, a); await t.release(app, A.x[2]!, A.items[0]!.item); await t.assign(app, A.s, A.x[0]!, A.items[0]!); await app.query("COMMIT");
  await db.query("DELETE FROM po_lines WHERE id=ANY($1)", [[a.line, b.line]]); name.set(a.item, "a0"); // 공용 자료가 만든 줄은 쓰지 않는다. a0은 발주 줄이 없는 주문
  const [A1, A2, A3] = A.x as [string, string, string], B2 = B.x[1]!, [a1, a2, a3, a4] = A.items.map(i => i.item) as [string, string, string, string], b1 = B.items[0]!.item;
  const both = [...A.x, ...B.x], q = (sql: string, args: unknown[] = []): Op => () => db.query(sql, args), LINE = "seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id";
  const revisions = async () => { const m = new Map<string, number>(); for (const r of ROOTS) for (const x of (await db.query(`SELECT id,mutation_revision::int v FROM ${r}`)).rows) m.set(x.id, x.v); return m; };
  type Run = { old?: boolean; prepare?: Op; mutate?: Op };
  /** 되돌리는 transaction에서 소유자 역할로 돌리고, 있던 root의 판이 얼마나 올랐는지 준다. */
  async function raised(op: Op, { old, prepare, mutate }: Run = {}) {
    await db.query("BEGIN"); try { if (old) await everyRow(db); await prepare?.(); await mutate?.(); await db.query("SET LOCAL ROLE sellerorder_owner"); const was = await revisions(); await op(); const now = await revisions(), up: Record<string, number> = {}; for (const [k, v] of was) { const d = (now.get(k) ?? v) - v; if (d) up[name.get(k) ?? k] = d; } return up; } finally { await db.query("ROLLBACK"); }
  }
  let compared = 0; const sorted = (x: Record<string, number>) => Object.keys(x).sort();
  /** want는 손으로 센 root다. statements는 그 root를 건드린 문장의 가장 큰 수이고, 옛 값은 줄마다 오르므로 그보다 작지 않다. */
  async function compare(label: string, want: string[], op: Op, o: { prepare?: Op; statements?: number; single?: boolean } = {}) {
    const run = o.prepare ? { prepare: o.prepare } : {}, before = await raised(op, { ...run, old: true }), after = await raised(op, run);
    same(`${label}: 행마다 오른 root`, [...want].sort(), sorted(before)); same(`${label}: 문장마다 오른 root`, [...want].sort(), sorted(after));
    for (const k of want) { assert(after[k]! <= (o.statements ?? 1), `${label} ${k}: 문장마다인데 ${after[k]}번`); assert(before[k]! >= after[k]!, `${label} ${k}`); } if (o.single) same(`${label}: 한 줄이면 오르는 값도 같음`, before, after); compared++; return { before, after };
  }
  /** 규칙 하나를 빼면 결과가 달라진다. 빠지거나 더 오른 root를 견준다. */
  const mutation = async (label: string, want: { missing?: string[]; extra?: string[] }, op: Op, mutate: Op, prepare: Op = async () => {}) => { const right = sorted(await raised(op, { prepare })), got = sorted(await raised(op, { prepare, mutate })); same(`변이 ${label}`, { missing: [], extra: [], ...want }, { missing: right.filter(k => !got.includes(k)), extra: got.filter(k => !right.includes(k)) }); process.stdout.write(`변이 ${label}: 오른 root가 달라짐\n`); };
  const edit = (from: string, to: string): Op => async () => { const def = await one(db, "SELECT pg_get_functiondef('so_mutation_propagate_rows()'::regprocedure)") as string; assert.equal(def.split(from).length, 2, `변이 위치 하나 필요: ${from}`); await db.query(def.replace(from, () => to)); };

  { // 고정한 열은 trigger마다 같고, 앞에서 거르는 조건은 고정한 열을 모두 본다
    const rows = (await db.query("SELECT c.relname rel,t.tgname name,pg_get_triggerdef(t.oid) def FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE t.tgname LIKE 'z\\_mutation\\_%' AND c.relname=ANY($1) ORDER BY 1,2", [["po_lines", "po_assignments", ...ROOTS]])).rows, args = (d: string) => /\('([^']*)'\)$/.exec(d)![1]!;
    same("네 표의 trigger", { order_items: ["z_mutation_propagate", "z_mutation_propagate_update"], po_assignments: ["z_mutation_lock", "z_mutation_propagate_delete", "z_mutation_propagate_insert", "z_mutation_propagate_update"], po_lines: ["z_mutation_lock", "z_mutation_propagate_delete", "z_mutation_propagate_insert", "z_mutation_propagate_update"], purchase_orders: ["z_mutation_propagate", "z_mutation_propagate_update"] }, Object.fromEntries([...new Set(rows.map(r => r.rel))].map(r => [r, rows.filter(x => x.rel === r).map(x => x.name)])));
    for (const r of rows.filter(x => ROOTS.includes(x.rel) && x.name.endsWith("_update"))) for (const side of ["old", "new"]) same(`${r.rel}의 WHEN이 고정한 열을 모두 봄(${side})`, args(r.def).split(","), [...r.def.matchAll(new RegExp(`\\b${side}\\.(\\w+)`, "gi"))].map(m => m[1]));
    for (const r of rows) same(`${r.rel}의 ${r.name}이 보는 열`, PINNED[r.rel], args(r.def));
    // 열 하나씩: 그 열만 바꿔도 판이 오르고, trigger의 목록에서 그 열을 빼면 오르지 않는다
    const to: Record<string, string> = { batch_id: `'${A3}'`, fulfillment_id: `'${A.items[1]!.run}'`, order_item_id: `'${a2}'`, quantity: "quantity+1", supplier_id: `'${B.s}'`, ended_at: "clock_timestamp()", product_snapshot: "'다른 이름'", option_snapshot: "'다른 옵션'", sku_snapshot: `'[{"다른":"구성"}]'`, line_id: "gen_random_uuid()" };
    for (const rel of ["po_lines", "po_assignments"]) for (const col of PINNED[rel]!.split(",")) {
      const op = q(`UPDATE ${rel} SET ${col}=${to[col]} WHERE order_item_id=$1`, [a4]), root = [...new Set(["a4", "A2", ...(col === "batch_id" ? ["A3"] : col === "order_item_id" ? ["a2", "A1"] : [])])].sort(), def = rows.find(x => x.rel === rel && x.name === "z_mutation_propagate_update")!.def as string, less = def.replace(PINNED[rel]!, PINNED[rel]!.split(",").filter(c => c !== col).join(","));
      assert.notEqual(less, def); await mutation(`${rel}의 고정한 열에서 ${col} 뺌`, { missing: root }, op, async () => { await db.query(`DROP TRIGGER z_mutation_propagate_update ON ${rel}`); await db.query(less); }, rel === "po_assignments" && col === "order_item_id" ? q("DELETE FROM po_assignments WHERE order_item_id=$1", [a2]) : rel === "po_lines" && col === "supplier_id" ? q("DROP TRIGGER po_line_number_fixed ON po_lines") : undefined); // 줄의 공급처는 이 trigger가 막는다(DB.md §16.6). 판을 올리는 목록은 그대로 본다
    }
    ok("고정한 열");
  }
  { // 발주 줄
    const copy = (target: string, where: string, args: unknown[] = []) => q(`INSERT INTO po_lines(${LINE}) SELECT ${LINE.replace("batch_id", target)} FROM po_lines WHERE ended_at IS NULL AND ${where}`, args), other = `CASE seller_id WHEN '${a.seller}' THEN '${A2}'::uuid ELSE '${B2}'::uuid END`;
    await compare("줄 INSERT 한 줄", ["a4", "A2", "A3"], copy(`'${A3}'::uuid`, "order_item_id=$1", [a4]), { single: true });
    const many = await compare("줄 INSERT 여러 줄, 여러 차수, 두 판매자", ["a1", "a2", "a3", "a4", "b1", "b2", "A1", "A2", "A3", "B1", "B2"], copy(other, "true")); same("새 줄 넷이 든 차수: 네 번 → 한 번", [4, 1], [many.before.A2, many.after.A2]);
    await compare("줄 INSERT 0행", [], copy(`'${A3}'::uuid`, "false"));
    await compare("줄 UPDATE 한 줄(이력 있는 주문)", ["a1", "A1", "A3"], q("UPDATE po_lines SET ended_at=clock_timestamp() WHERE order_item_id=$1 AND ended_at IS NULL", [a1]), { single: true });
    await compare("줄 UPDATE 여러 줄, 두 판매자", ["a1", "a2", "a3", "a4", "b1", "b2", "A1", "A2", "A3", "B1", "B2"], q("UPDATE po_lines SET ended_at=clock_timestamp() WHERE ended_at IS NULL"));
    await compare("줄 UPDATE 고정하지 않은 열", [], q("UPDATE po_lines SET updated_at=clock_timestamp()")); await compare("줄 UPDATE 같은 값", [], q("UPDATE po_lines SET quantity=quantity,batch_id=batch_id")); await compare("줄 UPDATE 0행", [], q("UPDATE po_lines SET quantity=9 WHERE false"));
    await compare("줄 UPDATE 한 문장에서 하나만 실제로 바뀜", ["a2", "A1"], q("UPDATE po_lines SET quantity=CASE WHEN order_item_id=$1 THEN 7 ELSE quantity END,updated_at=clock_timestamp()", [a2]));
    const swap = q("UPDATE po_lines SET batch_id=CASE batch_id WHEN $1::uuid THEN $2::uuid ELSE $3::uuid END WHERE ended_at IS NULL AND batch_id IN ($1,$2)", [A1, A2, A3]); await compare("줄 UPDATE 옛 차수와 새 차수가 다름", ["a1", "a2", "a3", "a4", "A1", "A2", "A3"], swap);
    const away = q("UPDATE po_lines SET batch_id=$1 WHERE order_item_id=$2 AND ended_at IS NULL", [A3, a4]); await compare("줄 UPDATE 떠나는 차수에 다른 줄이 없음", ["a4", "A2", "A3"], away, { single: true });
    await compare("줄 UPDATE 옛 주문과 새 주문이 다름", ["a2", "a4", "A1", "A2"], q("UPDATE po_lines SET order_item_id=$2,fulfillment_id=$3 WHERE order_item_id=$1", [a2, a4, A.items[3]!.run]), { single: true });
    await compare("줄 DELETE 여러 줄, 두 판매자", ["a2", "a3", "a4", "b1", "A1", "A2", "B1"], q("DELETE FROM po_lines WHERE order_item_id=ANY($1)", [[a2, a3, a4, b1]])); await compare("줄 DELETE 한 줄", ["a4", "A2"], q("DELETE FROM po_lines WHERE order_item_id=$1", [a4]), { single: true }); await compare("줄 DELETE 0행", [], q("DELETE FROM po_lines WHERE false"));
    const upsert = (tail: string) => q(`INSERT INTO po_lines(id,${LINE}) SELECT id,${LINE} FROM po_lines WHERE order_item_id=$1 UNION ALL SELECT gen_random_uuid(),${LINE.replace("batch_id", `'${A3}'::uuid`)} FROM po_lines WHERE order_item_id=$2 ON CONFLICT(id) ${tail}`, [a2, a4]);
    await compare("줄 ON CONFLICT DO UPDATE: 하나는 고치고 하나는 넣음", ["a2", "a4", "A1", "A2", "A3"], upsert("DO UPDATE SET quantity=po_lines.quantity+1"), { statements: 1 }); await compare("줄 ON CONFLICT DO UPDATE: 값이 그대로면 넣은 것만", ["a4", "A2", "A3"], upsert("DO UPDATE SET quantity=po_lines.quantity")); await compare("줄 ON CONFLICT DO NOTHING", ["a4", "A2", "A3"], upsert("DO NOTHING"));
    await compare("줄 MERGE: 넣기, 고치기, 지우기를 한 문장에", ["a2", "a3", "a4", "A1", "A2", "A3"], q(`MERGE INTO po_lines l USING (SELECT id k,'fix' act FROM po_lines WHERE order_item_id=$1 UNION ALL SELECT id,'cut' FROM po_lines WHERE order_item_id=$2 UNION ALL SELECT gen_random_uuid(),'new') s ON l.id=s.k WHEN MATCHED AND s.act='fix' THEN UPDATE SET quantity=5 WHEN MATCHED THEN DELETE
      WHEN NOT MATCHED THEN INSERT (${LINE}) VALUES ($3,$4,$5,$6,'합성','합성','[]',1,$7)`, [a2, a3, a.seller, A3, A.items[3]!.run, a4, A.s]), { statements: 3 });
    // id를 바꾸면 짝이 없다. 빠지지 않고, 고정한 열이 그대로여도 오르는 것이 옛 판과 다른 하나다.
    const rename = q("UPDATE po_lines SET id=gen_random_uuid() WHERE order_item_id=$1", [a4]); same("줄 UPDATE id만: 옛 판은 그대로", {}, await raised(rename, { old: true })); same("줄 UPDATE id만: 새 판은 한 번", { a4: 1, A2: 1 }, await raised(rename)); await compare("줄 UPDATE id와 차수", ["a4", "A2", "A3"], q("UPDATE po_lines SET id=gen_random_uuid(),batch_id=$1 WHERE order_item_id=$2", [A3, a4]), { single: true });
    await begin(db, a); same("앱 역할은 다른 판매자의 줄에 닿지 못함", 0, (await db.query("UPDATE po_lines SET quantity=3 WHERE order_item_id=$1", [b1])).rowCount); await db.query("ROLLBACK"); ok("발주 줄");
    await mutation("옛 줄의 대상을 세지 않음", { missing: ["A2"] }, q("UPDATE po_lines SET batch_id=$1 WHERE id=(SELECT line_id FROM po_assignments WHERE order_item_id=$2)", [A3, a4]), edit("(coalesce(n.seller_id,o.seller_id),o.order_item_id,o.batch_id),", ""));
    await mutation("id를 바꾼 줄을 버림", { missing: ["A2", "A3", "a4"] }, q("UPDATE po_lines SET id=gen_random_uuid(),batch_id=$1 WHERE order_item_id=$2", [A3, a4]), edit("FULL JOIN", "JOIN"));
    await mutation("고정한 열이 바뀌었는지 보지 않음", { extra: ["A1", "A2", "A3", "B1", "B2", "a1", "a2", "a3", "a4", "b1", "b2"] }, q("UPDATE po_lines SET updated_at=clock_timestamp()"), edit(" AND EXISTS(SELECT 1 FROM unnest(cols) c WHERE to_jsonb(o)->c IS DISTINCT FROM to_jsonb(n)->c)", ""));
    for (const [event, op, missing] of [["insert", copy(`'${A3}'::uuid`, "order_item_id=$1", [a4]), ["A2", "A3", "a4"]], ["update", away, ["A2", "A3", "a4"]], ["delete", q("DELETE FROM po_lines WHERE order_item_id=$1", [a4]), ["A2", "a4"]]] as [string, Op, string[]][]) await mutation(`줄의 ${event} trigger 없음`, { missing }, op, q(`DROP TRIGGER z_mutation_propagate_${event} ON po_lines`));
  }
  { // 배정
    const live = "SELECT seller_id,order_item_id,fulfillment_id,batch_id,id FROM po_lines WHERE ended_at IS NULL", every = ["a1", "a2", "a3", "a4", "b1", "b2", "A1", "A2", "A3", "B1", "B2"], bare = q("DELETE FROM po_assignments"), put = (tail: string) => q(`INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) ${live} ${tail}`);
    await compare("배정 INSERT 여러 줄, 두 판매자", every, put(""), { prepare: bare }); await compare("배정 INSERT 한 줄", ["a4", "A2"], put(`AND order_item_id='${a4}'`), { prepare: bare, single: true }); await compare("배정 INSERT 0행", [], put("AND false"));
    await compare("배정 DELETE 여러 줄, 두 판매자", every, bare); await compare("배정 DELETE 한 줄", ["a1", "A1", "A3"], q("DELETE FROM po_assignments WHERE order_item_id=$1", [a1]), { single: true }); await compare("배정 DELETE 0행", [], q("DELETE FROM po_assignments WHERE false"));
    await compare("배정 UPDATE 옛 차수와 새 차수가 다름", ["a2", "a3", "a4", "A1", "A2", "A3"], q("UPDATE po_assignments SET batch_id=$1 WHERE order_item_id=ANY($2)", [A3, [a2, a3, a4]])); await compare("배정 UPDATE 고정하지 않은 열과 같은 값", [], q("UPDATE po_assignments SET updated_at=clock_timestamp(),batch_id=batch_id")); await compare("배정 UPDATE 0행", [], q("UPDATE po_assignments SET line_id=gen_random_uuid() WHERE false"));
    await compare("배정 ON CONFLICT DO UPDATE: 하나는 고치고 하나는 넣음", ["a2", "a4", "b1", "A1", "A2", "A3", "B1"], put(`AND order_item_id IN ('${a2}','${a4}','${b1}') ON CONFLICT(seller_id,order_item_id) DO UPDATE SET batch_id='${A3}'`), { prepare: q("DELETE FROM po_assignments WHERE order_item_id=ANY($1)", [[a4, b1]]) });
    // 옮기기처럼 줄과 배정을 한 문장에서 넣음
    await compare("한 문장에서 줄과 배정을 함께 넣음", ["a2", "a3", "A1", "A3"], q(`WITH l AS (INSERT INTO po_lines(${LINE}) SELECT ${LINE.replace("batch_id", `'${A3}'::uuid`)} FROM po_lines WHERE batch_id=$1 AND order_item_id=ANY($2) RETURNING *) INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT seller_id,order_item_id,fulfillment_id,batch_id,id FROM l`, [A1, [a2, a3]]), { prepare: q("DELETE FROM po_assignments WHERE order_item_id=ANY($1)", [[a2, a3]]), statements: 2 });
    // FK로 이어지는 변경. 지금 두 표에 CASCADE나 SET NULL인 FK는 없어 시험에서만 만든다.
    same("두 표에 이어지는 FK 없음", 0, await one(db, "SELECT count(*)::int FROM pg_constraint WHERE contype='f' AND conrelid IN ('po_lines'::regclass,'po_assignments'::regclass) AND (confdeltype IN ('c','n','d') OR confupdtype IN ('c','n','d'))"));
    const link = (rule: string): Op => async () => { await db.query("ALTER TABLE po_assignments DROP CONSTRAINT fk_096,DROP CONSTRAINT fk_283,DROP CONSTRAINT fk_284,ALTER COLUMN line_id DROP NOT NULL"); await db.query(`ALTER TABLE po_assignments ADD CONSTRAINT probe FOREIGN KEY(seller_id,line_id) REFERENCES po_lines(seller_id,id) ${rule}`); };
    await compare("FK CASCADE 삭제: 줄을 지우면 배정도 지워짐", ["a4", "b1", "A2", "B1"], q("DELETE FROM po_lines WHERE order_item_id=ANY($1)", [[a4, b1]]), { prepare: link("ON DELETE CASCADE"), statements: 2 });
    const orphan: Op = async () => { await link("ON DELETE CASCADE")(); await db.query("DROP TRIGGER z_mutation_propagate_delete ON po_lines"); }; same("이어 지워진 배정만으로도 판이 오름", { a4: 1, b1: 1, A2: 1, B1: 1 }, await raised(q("DELETE FROM po_lines WHERE order_item_id=ANY($1)", [[a4, b1]]), { mutate: orphan }));
    await compare("FK SET NULL: 줄을 지우면 배정의 줄이 비워짐", ["a4", "A2"], q("DELETE FROM po_lines WHERE order_item_id=$1", [a4]), { prepare: link("ON DELETE SET NULL(line_id)"), statements: 2 }); await compare("FK CASCADE 갱신: 줄의 id를 따라 배정이 바뀜", ["a4", "A2"], q("UPDATE po_lines SET id=gen_random_uuid(),quantity=quantity+1 WHERE order_item_id=$1", [a4]), { prepare: link("ON UPDATE CASCADE"), statements: 2 }); ok("배정과 이어지는 변경");
    for (const [event, op, missing] of [["insert", put(`AND order_item_id='${a4}'`), ["A2", "a4"]], ["update", q("UPDATE po_assignments SET batch_id=$1 WHERE order_item_id=$2", [A3, a4]), ["A2", "A3", "a4"]], ["delete", q("DELETE FROM po_assignments WHERE order_item_id=$1", [a4]), ["A2", "a4"]]] as [string, Op, string[]][]) await mutation(`배정의 ${event} trigger 없음`, { missing }, op, q(`DROP TRIGGER z_mutation_propagate_${event} ON po_assignments`), event === "insert" ? bare : undefined);
  }
  { // 상품주문과 차수: 여전히 행마다. 앞에서 거르는 조건이 결과를 바꾸지 않는다
    const items = (set: string, args: unknown[] = []) => q(`UPDATE order_items SET ${set}`, args), one1 = (set: string) => q(`UPDATE order_items SET ${set} WHERE id=$1`, [a1]);
    for (const set of ["quantity=quantity+1", "name_snapshot='다른 이름'", "option_snapshot='다른 옵션'", "external_status_raw='다름'", "dispatch_due_at=date_trunc('second',clock_timestamp())", "gross_line_krw=1000", "discount_line_krw=10"]) await compare(`상품주문 UPDATE ${set.split("=")[0]}`, ["a1", "A1", "A3"], one1(set), { single: true });
    await compare("상품주문 UPDATE 있던 기한을 비움", ["a1", "A1", "A3"], one1("dispatch_due_at=NULL"), { prepare: one1("dispatch_due_at=date_trunc('second',clock_timestamp())"), single: true }); await compare("상품주문 UPDATE 관측 시각만", [], items("external_observed_at=clock_timestamp(),updated_at=clock_timestamp()")); await compare("상품주문 UPDATE 같은 값", [], items("quantity=quantity"));
    const all = await compare("상품주문 UPDATE 여러 줄, 두 판매자: 행마다 그대로", ["a1", "a2", "a3", "a4", "b1", "b2", "A1", "A2", "A3", "B1", "B2"], items("quantity=quantity+1 WHERE id=ANY($1)", [[...A.items, ...B.items].map(i => i.item)]), { single: true, statements: 9 }); same("같은 차수의 주문 셋을 고치면 세 번", 3, all.after.A1);
    await compare("주문 묶음 UPDATE", ["a0", "a1", "a2", "a3", "a4", "A1", "A2", "A3"], q("UPDATE orders SET paid_at=clock_timestamp() WHERE id=$1", [a.order]), { single: true, statements: 9 });
    await compare("차수 UPDATE 고정한 열", ["a4", "A2"], q("UPDATE purchase_orders SET confirmation_due_at=clock_timestamp() WHERE id=$1", [A2]), { single: true, statements: 9 }); await compare("차수 UPDATE 상태(지난 줄만 남은 차수)", ["a1", "A1", "A3"], () => t.turn(db, A3, "PO-38"), { single: true, statements: 9 }); await compare("차수 UPDATE 고정하지 않은 열", [], q("UPDATE purchase_orders SET updated_at=clock_timestamp() WHERE id=ANY($1)", [both]));
    // 판 끝에서 넘치지 않고 거부한다. 판을 직접 바꾸는 길은 그대로 막혀 있다.
    const edge: Op = async () => { await db.query("SET LOCAL session_replication_role=replica"); await db.query("UPDATE purchase_orders SET mutation_revision=9007199254740991 WHERE id=$1", [A2]); await db.query("SET LOCAL session_replication_role=origin"); }, full = await outcome(raised(q("UPDATE po_lines SET quantity=2 WHERE order_item_id=$1", [a4]), { prepare: edge })); same("판이 끝에 닿은 차수", "22003", full.error?.code);
    const direct = await outcome(raised(q("UPDATE purchase_orders SET mutation_revision=mutation_revision+1 WHERE id=$1", [A2]))); same("판을 직접 올림", ["23514", "mutation_revision 직접 대입/감소/재초기화 금지"], [direct.error?.code, direct.error?.message]); ok("상품주문과 차수");
  }
  process.stdout.write(`견준 문장 ${compared}가지: 판이 올라야 할 root가 빠진 것 0건, 더 오른 것 0건\n`);

  // 두 세션. 문장 trigger는 행 trigger가 모두 돈 뒤에 돌므로, 잠금을 전제로 하는 검사가 앞선 쪽의 결과로 판정하는지 순서를 바꿔 본다.
  const p1 = await pid(app), p2 = await pid(rival); let raced = 0; type Act = (c: pg.Client) => Promise<unknown>;
  async function race(x: h.Batch, left: Act, right: Act) { await app.query("BEGIN"); await templateContext(app, x); try { await left(app); const later = outcome(h.tx(rival, x, () => right(rival))); await blocked(t.e.control, p2, p1); await app.query("COMMIT"); raced++; return (await later).error as h.Failure | undefined; } finally { await app.query("ROLLBACK"); } }
  const roots = (c: pg.Client, x: h.Batch, items: string[], batches: string[]) => { const r = [["suppliers", x.supplier], ...[...items].sort().map(i => ["order_items", i]), ...[...batches].sort().map(k => ["purchase_orders", k])]; return c.query("SELECT so_lock_mutation_roots($1,$2)", [r.map(v => v[0]), r.map(v => v[1])]); };
  const freeze = (x: h.Batch, snap: string | null): Act => async c => h.move(c, x.seller, "PO-03", x.batch, { set: { template_snapshot_id: snap, frozen_at: await h.now(c) } }), won = (e: h.Failure | undefined, label: string) => assert.equal(e, undefined, `${label}: ${e?.code} ${e?.message}`);
  const addAll = (x: h.Batch, from: string) => async (c: pg.Client) => c.query(`WITH l AS (INSERT INTO po_lines(${LINE}) SELECT ${LINE.replace("batch_id", "$1::uuid")} FROM po_lines WHERE batch_id=$2 RETURNING *) INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT seller_id,order_item_id,fulfillment_id,batch_id,id FROM l`, [x.batch, from]);
  /** 끝난 줄만 있고 배정이 없는 주문 둘이 든 옆 차수 */
  const spare = async (x: h.Batch) => h.tx(app, x, async () => { const side = await h.another(app, x, x.supplier, 7), moved = x.items.slice(0, 2); for (const i of moved) { await h.release(app, x, i); await h.assign(app, x, i, side, x.supplier); } await app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1", [side]); for (const i of moved) await app.query("SELECT so_release_ended_assignment($1,$2)", [side, i.item]); return { side, items: moved.map(i => i.item) }; });
  for (const locked of [true, false]) {
    const way = locked ? "잠그고" : "잠금 없이", hold = (x: h.Batch, items: string[], batches: string[], act: Act): Act => async c => { if (locked) await roots(c, x, items, batches); return act(c); }, mine = (x: h.Batch) => x.items.map(i => i.item);
    { // so_line_end_time: 전달보다 이른 시각으로 줄을 끝냄. 두 줄을 한 문장으로
      // 처음 보내는 중에는 줄을 끝낼 수 없다(DB.md §31). 한 번 전달된 뒤 다시 보내는 중인 차수로 본다.
      const build = async () => { const x = await h.batch(db, 2, { upto: "전달됨" }); await h.tx(app, x, async () => { await h.move(app, x.seller, "PO-12", x.batch); await h.move(app, x.seller, "PO-14", x.batch); }); return x; }, sent = (x: h.Batch): Act => async c => { await h.lock(c, x); return h.delivered(c, x); }, end = (x: h.Batch, at: string) => hold(x, mine(x), [x.batch], c => c.query("UPDATE po_lines SET ended_at=$2 WHERE batch_id=$1", [x.batch, at]));
      const x = await build(), at = await h.now(db); h.rejected(await race(x, sent(x), end(x, at)), `전달 → 줄 종료 ${way}`, { by: "so_line_end_time", message: "전달보다 늦은 시각으로만" }); same("거부된 줄은 그대로", 2, await one(db, "SELECT count(*)::int FROM po_lines WHERE batch_id=$1 AND ended_at IS NULL", [x.batch]));
      const y = await build(); won(await race(y, end(y, await h.now(db)), sent(y)), `줄 종료 → 전달 ${way}`); }
    { // so_freeze_guard: 확정과 줄 고치기·지우기·넣기를 한 문장으로
      for (const [what, act] of [["고치기", (c: pg.Client, k: string) => c.query("UPDATE po_lines SET product_snapshot=product_snapshot||'.' WHERE batch_id=$1", [k])], ["넣기", (c: pg.Client, k: string) => c.query(`INSERT INTO po_lines(${LINE}) SELECT ${LINE} FROM po_lines WHERE batch_id=$1`, [k])]] as const) {
        const build = async () => { const x = await h.batch(db, 3, { upto: "차수열림" }); await h.tx(app, x, () => h.move(app, x.seller, "PO-01", x.batch)); return x; }, x = await build();
        h.rejected(await race(x, hold(x, mine(x), [x.batch], freeze(x, null)), hold(x, mine(x), [x.batch], c => act(c, x.batch))), `확정 → 줄 ${what} ${way}`, { by: "so_freeze_guard", message: "전송 확정 차수의 포함 목록 수정 금지" });
        const y = await build(); won(await race(y, hold(y, mine(y), [y.batch], c => act(c, y.batch)), hold(y, mine(y), [y.batch], freeze(y, null))), `줄 ${what} → 확정 ${way}`); same("고친 뒤 확정됨", true, await one(db, "SELECT frozen_at IS NOT NULL FROM purchase_orders WHERE id=$1", [y.batch])); } }
    { // so_template_binding_guard: 양식을 저장한 뒤 줄이 바뀌면 그 양식으로 확정하지 못한다. 판이 한 번만 올라도 알아챈다
      const build = async () => { const x = await h.batch(db, 3, { upto: "차수열림" }); return { x, snap: await h.tx(app, x, async () => { await h.move(app, x.seller, "PO-01", x.batch); return (await one(app, "SELECT so_create_batch_template_snapshot($1,(SELECT mutation_revision FROM purchase_orders WHERE id=$1))", [x.batch])) as string; }) }; }, cut = (x: h.Batch): Act => c => c.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1 AND order_item_id<>$2", [x.batch, x.items[0]!.item]);
      const { x, snap } = await build(), late = await race(x, hold(x, mine(x), [x.batch], cut(x)), hold(x, mine(x), [x.batch], freeze(x, snap))); same(`줄 종료 → 옛 양식으로 확정 ${way}`, ["40001", "오래된 생성 snapshot 동결 금지"], [late?.code, late?.message]);
      const y = await build(); // 확정이 곧 보내기라, 뒤에 온 줄 종료는 보내기의 결과를 기다린다(DB.md §31).
      h.rejected(await race(y.x, hold(y.x, mine(y.x), [y.x.batch], freeze(y.x, y.snap)), hold(y.x, mine(y.x), [y.x.batch], cut(y.x))), `확정 → 줄 종료 ${way}`, { by: "so_send_result_guard", message: "발주서에서 뺄 수 없음" }); }
    { // so_closed_batch_guard와 넣기: 여러 줄과 배정을 한 문장으로 넣음
      const build = async () => { const x = await h.batch(db, 3, { upto: "차수열림" }), s = await spare(x); return { x, ...s }; }, close = (x: h.Batch, items: string[], side: string): Act => hold(x, [...new Set([...mine(x), ...items])], [x.batch, side], async c => { const rest = x.items[2]!; await h.release(c, x, rest); await h.move(c, x.seller, "PO-38", x.batch, { owner: x.user, event: { reason_code: "removed_from_home" } }); });
      const u = await build(); h.rejected(await race(u.x, close(u.x, u.items, u.side), hold(u.x, u.items, [u.x.batch, u.side], addAll(u.x, u.side))), `닫기 → 여러 줄 넣기 ${way}`, { by: "so_self_list_guard", message: "취소된 차수에 발주 줄을 넣을 수 없음" });
      const v = await build(); h.rejected(await race(v.x, hold(v.x, v.items, [v.x.batch, v.side], addAll(v.x, v.side)), close(v.x, v.items, v.side)), `여러 줄 넣기 → 닫기 ${way}`, { by: "so_closed_batch_guard", message: "남은 발주 줄이 있는 차수는 취소할 수 없음" }); }
  }
  { // 엇갈려 옮기기: 두 줄씩 한 문장으로 서로의 차수에. 정한 순서로 잠그면 둘 다 저장된다
    const x = await h.batch(db, 4, { upto: "차수열림" }), side = await h.tx(app, x, async () => { const k = await h.another(app, x, x.supplier, 8); await app.query("UPDATE po_lines SET batch_id=$2 WHERE batch_id=$1 AND order_item_id=ANY($3)", [x.batch, k, x.items.slice(2).map(i => i.item)]); await app.query("UPDATE po_assignments SET batch_id=$1 WHERE order_item_id=ANY($2)", [k, x.items.slice(2).map(i => i.item)]); return k; });
    const go = (items: string[], to: string): Act => async c => { await roots(c, x, items, [x.batch, side]); await c.query("UPDATE po_lines SET batch_id=$1 WHERE order_item_id=ANY($2)", [to, items]); await c.query("UPDATE po_assignments SET batch_id=$1 WHERE order_item_id=ANY($2)", [to, items]); };
    won(await race(x, go(x.items.slice(0, 2).map(i => i.item), side), go(x.items.slice(2).map(i => i.item), x.batch)), "엇갈려 옮기기"); same("서로 자리를 바꿈", [2, 2], [await one(db, "SELECT count(*)::int FROM po_assignments WHERE batch_id=$1", [side]), await one(db, "SELECT count(*)::int FROM po_assignments WHERE batch_id=$1", [x.batch])]); }
  { // 변이: 줄마다 잡는 잠금을 빼면 배정의 검사가 닫히기 전의 상태를 보고, 취소된 차수에 배정이 남는다
    const defs = (await db.query("SELECT tgrelid::regclass::text rel,pg_get_triggerdef(oid) def FROM pg_trigger WHERE tgname='z_mutation_lock'")).rows, attempt = async () => { const x = await h.batch(db, 1, { upto: "차수열림" }), i = x.items[0]!; await h.tx(app, x, () => h.release(app, x, i)); const e = await race(x, c => h.move(c, x.seller, "PO-38", x.batch, { owner: x.user, event: { reason_code: "removed_from_home" } }), c => c.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES($1,$2,$3,$4,$5)", [x.seller, i.item, i.run, x.batch, i.line])); return [e?.code, await one(db, "SELECT count(*)::int FROM po_assignments WHERE batch_id=$1", [x.batch])]; };
    same("닫기 → 배정만 넣기", ["23514", 0], await attempt()); for (const d of defs) await db.query(`DROP TRIGGER z_mutation_lock ON ${d.rel}`); try { same("변이 줄마다의 잠금 없음: 취소된 차수에 배정이 저장됨", [undefined, 1], await attempt()); } finally { for (const d of defs) await db.query(d.def); } process.stdout.write("변이 줄마다의 잠금 없음: 틀린 결과가 저장됨\n"); }
  { // 변이: 잠금 함수에서 상품주문을 잠그는 줄만 빼면, 막 출고가 시작된 주문이 자체 출고 차수에 배정된다(so_self_assignment_guard가 시작하기 전의 상태를 봄)
    await begin(app); const s = await t.supplier(app, "self"), { option } = await t.option(app, s), x = await t.open(app, s, kst(6, "16:00"), { channel_snapshot: "self" }); await app.query("COMMIT");
    const attempt = async () => {
      await begin(app); const i = await t.order(app, s, null, option); await app.query("COMMIT"); await begin(app); await begin(rival);
      try { await h.move(app, a.seller, "ORD-08", i.run); const later = outcome(rival.query(`WITH l AS (INSERT INTO po_lines(${LINE}) VALUES($1,$2,$3,$4,'합성','합성','[]',1,$5) RETURNING *) INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT seller_id,order_item_id,fulfillment_id,batch_id,id FROM l`, [a.seller, x, i.run, i.item, s]).then(() => rival.query("COMMIT")));
        await blocked(t.e.control, p2, p1); await app.query("COMMIT"); const e = (await later).error as h.Failure | undefined; return [e?.code, e?.message, await one(db, "SELECT count(*)::int FROM po_assignments WHERE order_item_id=$1", [i.item])]; } finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); } };
    same("출고 시작 → 자체 출고 차수에 넣기", ["23514", "출고가 진행 중인 주문의 자체 출고 배정 변경 금지", 0], await attempt()); raced++;
    const def = await one(db, "SELECT pg_get_functiondef('so_mutation_lock_rows()'::regprocedure)") as string, less = def.replace(/ PERFORM 1 FROM public\.order_items [^\n]*\n/, ""); assert.notEqual(less, def); await db.query(less);
    try { same("변이 상품주문을 잠그지 않음: 출고가 시작된 주문이 배정됨", [undefined, undefined, 1], await attempt()); } finally { await db.query(def); } process.stdout.write("변이 상품주문을 잠그지 않음: 틀린 결과가 저장됨\n"); }
  ok(`두 세션 ${raced}가지: 진 쪽은 23514나 40001이고 교착(40P01) 없음`);
  await db.query("BEGIN"); await flush(db); await db.query("ROLLBACK"); process.stdout.write(`판을 문장마다 올리기 ${t.total()}건 통과\n`);
} finally { await t.e.close(); }
