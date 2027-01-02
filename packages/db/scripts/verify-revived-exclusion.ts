import assert from "node:assert/strict";
import type pg from "pg";
import { flush, id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./revived-exclusion-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-359 판매자가 되살린 주문도 필수 칸이 비면 다시 뺀다(DB.md §16.3.1). 거부는 어느 검사가 했는지까지 본다. 격리 PG17 전용.
const b = await h.bench("revivedexclusion"), { e, root, app, make, run, deny, mutant, ok, count } = b, F = t.required;
const identity = (message: string): h.Rule => ({ by: "so_template_exclusion_identity", message }), KIND = identity("양식 제외 최초 transaction/종류 변경 금지"), FORCED = identity("필수 칸 누락을 강제 포함할 수 없음"), FIXED = identity("양식 제외 근거의 원 제외 사실 불변");
const COMPLETE: h.Rule = { by: "so_template_exclusion_complete", message: "양식 필수 누락의 칸 근거가 없는 제외 저장 금지" }, GROUND: h.Rule = { by: "so_template_exclusion_guard", message: "양식 누락 사유의 같은 차수/판/필수 칸 근거 필요" };
const immediate = (db: pg.Client) => db.query("SET CONSTRAINTS ALL IMMEDIATE"), name = "so_template_exclusion_identity";
/** 되돌리는 transaction에서 저장하고 commit 검사까지 지난 뒤의 값을 본다. */
async function peek<R>(x: r.Revived, act: (db: pg.Client) => Promise<R>): Promise<R> { await app.query("BEGIN"); try { await templateContext(app, x.a); const v = await act(app); await flush(app); return v; } finally { await app.query("ROLLBACK"); } }
try {
  // RE01 정상 저장. 되살린 사람과 시각은 옮겨 적힌다.
  for (const upto of [undefined, "PO-01", "PO-02"] as const) { const x = await r.revived(b, upto ? { upto } : {}), was = await r.fact(root, x.exclusion); await run(x.a, db => r.again(db, x));
    assert.deepEqual(await r.fact(root, x.exclusion), { reason: F, override_by: null, override_at: null, last_override_by: x.a.user, last_override_at: was.override_at, stamped: true, columns: 1 }, upto ?? "차수열림"); assert.equal(was.last_override_by, null); }
  ok("RE01 되살린 줄은 차수열림·전송전확인·검토대기에서 같은 행을 고쳐 다시 뺄 수 있고, 되살린 사람과 시각이 last_override_by·at에 남음");

  // RE02 거부. 되살린 줄이어도 새 제외와 같은 근거가 같은 transaction에 있어야 한다.
  const x = await r.revived(b), a = x.a, other = a.items[1]!, away = await r.revived(b);
  await deny("새 행 INSERT", a, { code: "23505", constraint: "po_exclusions_line_once" }, db => t.missing(db, a, x.i, a.batch, a.supplier, x.version));
  await deny("되살림을 남김", a, FORCED, async db => { await r.rewrite(db, x, F, ""); await r.ground(db, x, await t.exception(db, a, x.i.item)); });
  await deny("override_at만 비움", a, FORCED, db => r.rewrite(db, x, F, "override_at=NULL")); await deny("override_by만 비움", a, { constraint: "po_exclusions_check" }, db => r.rewrite(db, x, F, "override_by=NULL"));
  await deny("근거 없음", a, COMPLETE, db => r.rewrite(db, x)); await deny("예외만", a, COMPLETE, async db => { await r.rewrite(db, x); await t.exception(db, a, x.i.item); });
  await deny("예외의 대상 없음", a, COMPLETE, async db => { await r.rewrite(db, x); await r.ground(db, x, await insert(db, "exceptions", { seller_id: a.seller, kind: "template_required_missing", cause_domain: "order_item", cause_id: x.i.item, category: "발주", immediate_action: false, state: "열림" })); });
  await deny("다른 주문의 예외", a, COMPLETE, async db => { await r.rewrite(db, x); await r.ground(db, x, await t.exception(db, a, other.item)); }); await deny("없는 예외", a, { code: "23503" }, async db => { await r.rewrite(db, x); await r.ground(db, x, id()); });
  await deny("줄을 바꿈", a, identity("제외한 줄 변경 금지"), db => r.rewrite(db, x, F, `override_by=NULL,override_at=NULL,line_id='${other.line}'`)); await deny("판매자를 바꿈", a, { code: "42501" }, db => r.rewrite(db, x, F, `override_by=NULL,override_at=NULL,seller_id='${away.a.seller}'`));
  await deny("주문을 바꿈", a, { code: "23503", constraint: "po_exclusions_line" }, async db => { await r.rewrite(db, x, F, `override_by=NULL,override_at=NULL,order_item_id='${other.item}'`); await r.ground(db, x, await t.exception(db, a, other.item)); });
  await deny("늦은 근거: 먼저 통과시킨 뒤 다시 뺌", a, COMPLETE, async db => { await immediate(db); await r.again(db, x); });
  await deny("통과한 뒤 근거를 지움", a, { code: "42501" }, async db => { await r.again(db, x); await immediate(db); await db.query("DELETE FROM po_exclusion_template_columns WHERE exclusion_id=$1", [x.exclusion]); });
  await deny("통과한 뒤 사유를 또 바꿈", a, FIXED, async db => { await r.again(db, x); await immediate(db); await r.rewrite(db, x, "클레임 보류"); });
  await deny("다시 뺀 줄을 되살림", a, FORCED, async db => { await r.again(db, x); await r.revive(db, x); });
  const first = await run(a, db => r.again(db, x)); await deny("다시 뺀 줄을 다음 transaction에서 되살림", a, FORCED, db => r.revive(db, x)); await deny("다음 transaction에서 근거를 더 붙임", a, GROUND, db => r.ground(db, x, first)); await deny("다시 뺀 줄의 사유 변경", a, FIXED, db => r.rewrite(db, x, "클레임 보류", ""));
  ok("RE02 되살림을 남기거나, 칸 근거·예외·대상이 없거나, 줄·주문·판매자를 바꾸거나, 늦게 붙이거나, 다시 되살리는 저장은 거부");

  // RE03 되살리지 않은 줄과 칸 근거가 있는 제외는 전과 같다.
  const active = await r.revived(b, { active: true }), grounded = await r.revived(b, { active: true, count: 3 }), second = grounded.a.items[1]!, g = await run(grounded.a, db => t.missing(db, grounded.a, second, grounded.a.batch, grounded.a.supplier, grounded.version)), fixed = { ...grounded, i: second, exclusion: g.exclusion };
  await deny("되살리지 않은 줄의 사유를 필수 칸으로", active.a, KIND, db => r.again(db, active)); await deny("근거가 있는 제외를 되살림", fixed.a, FORCED, db => r.revive(db, fixed)); await deny("근거가 있는 제외의 사유 변경", fixed.a, FIXED, db => r.rewrite(db, fixed, "클레임 보류", "")); await deny("근거가 있는 제외의 checked_at 변경", fixed.a, FIXED, db => r.rewrite(db, fixed, F, ""));
  // DB가 쓸 때마다 적는 write_transaction_id는 불변 비교에서 빠진다. 근거가 있는 제외도 updated_at만 고치는 저장은 다음 transaction에서 된다.
  const touch = (db: pg.Client) => db.query("UPDATE po_exclusions SET updated_at=clock_timestamp() WHERE id=$1", [fixed.exclusion]), stamp = async () => h.one(root, "SELECT write_transaction_id::text w,updated_at::text u FROM po_exclusions WHERE id=$1", [fixed.exclusion]), before = await stamp(); await run(fixed.a, touch); const after = await stamp(); assert(after.w !== before.w && after.u !== before.u, "근거가 있는 제외의 updated_at만 고침");
  await deny("template_transaction_id를 직접 적음", active.a, KIND, db => r.rewrite(db, active, r.RECHECK, "template_transaction_id=pg_current_xact_id()"));
  // 판정은 문장 직전에 저장된 값이다. 되살리기는 필수 칸이 아닌 모든 사유에 열려 있어 transaction 둘로 나눈 것과 같다.
  assert.equal((await peek(active, async db => { await r.revive(db, active); await r.again(db, active); return r.fact(db, active.exclusion); })).last_override_by, active.a.user, "한 transaction에서 되살린 뒤 다시 뺌");
  ok("RE03 되살리지 않은 줄의 필수 칸 사유와 근거가 있는 제외의 변경은 전과 같이 거부. 한 transaction에서 되살린 뒤 빼면 저장되고 기록이 남음. 근거가 있는 제외도 updated_at만 고치는 저장은 됨");

  // RE04 확정한 차수. 고정본이 있으면 옛 고정본으로 확정할 수 없고, 확정한 뒤에는 어느 길로도 다시 뺄 수 없다.
  { const y = await r.revived(b); await run(y.a, db => r.names(db, y.a)); await deny("옛 고정본으로 확정", y.a, { code: "40001", by: "so_template_binding_guard" }, async db => { await h.move(db, y.a.seller, "PO-01", y.a.batch); const snap = await t.save(db, y.a.batch); await r.again(db, y); await h.move(db, y.a.seller, "PO-03", y.a.batch, { set: { template_snapshot_id: snap, template_revision: 1, frozen_at: await h.now(db) } }); });
    await run(y.a, db => r.again(db, y)); const snap = await run(y.a, db => r.freeze(db, y)); assert.deepEqual(await t.saved(root, snap), [y.a.items[1]!.line], "다시 뺀 뒤의 고정본");
    const z = await r.revived(b); await run(z.a, db => r.names(db, z.a)); assert.equal((await t.saved(root, await run(z.a, db => r.freeze(db, z)))).length, 2); await deny("고정본으로 확정한 차수", z.a, GROUND, db => r.again(db, z)); }
  for (const [label, name, channel, upto, rule] of [["고정본 없이 확정한 차수", "PO-03", "manual", "", GROUND], ["확정한 자체 출고 차수", "PO-30", "self", "", { by: "so_self_list_guard", message: "확정한 자체 출고 차수의 제외 기록 변경 금지" }], ["이미 전달된 차수", "PO-03", "manual", "전달됨", GROUND]] as const) {
    const q = await make(2, { upto: "차수열림", channel }), i = q.items[0]!; const exclusion = await t.owner(root, q, async () => { const k = await t.exclude(root, q, i, q.batch, { reason: r.RECHECK }); await r.revive(root, { a: q, i, exclusion: k, version: "" }); await h.move(root, q.seller, "PO-01", q.batch); await h.move(root, q.seller, name, q.batch, { set: { frozen_at: await h.now(root) } }); return k; });
    if (upto) await run(q, db => h.delivered(db, q)); const version = await run(q, db => t.template(db, q.supplier)); await deny(label, q, rule, db => r.again(db, { a: q, i, exclusion, version })); }
  ok("RE04 다시 뺀 뒤의 고정본에는 그 줄이 없고 옛 고정본으로는 확정할 수 없음. 고정본이 있거나 없이 확정한 차수, 확정한 자체 출고, 전달된 차수는 거부");

  // RE05 되살린 기록. 비우는 길이 무엇이든 남고, 앱이 적은 값은 받지 않는다.
  for (const reason of [r.RECHECK, "클레임 보류", "매칭 필요", "quantity_unknown"]) { const y = await r.revived(b), at = (await r.fact(root, y.exclusion)).override_at; await run(y.a, db => r.rewrite(db, y, reason)); const f = await r.fact(root, y.exclusion); assert.deepEqual([f.override_by, f.last_override_by, f.last_override_at, f.stamped], [null, y.a.user, at, false], reason);
    await run(y.a, db => r.revive(db, y)); assert.equal((await r.fact(root, y.exclusion)).last_override_at, at, "또 되살려도 앞의 기록은 그대로"); const again = (await r.fact(root, y.exclusion)).override_at; await run(y.a, db => r.rewrite(db, y, reason)); assert.equal((await r.fact(root, y.exclusion)).last_override_at, again, "마지막 되살리기가 남음"); }
  { const y = await r.revived(b), at = (await r.fact(root, y.exclusion)).override_at, fake = `last_override_by='${id()}',last_override_at='2020-01-01'`; await run(y.a, db => db.query("UPDATE po_exclusions SET override_at=clock_timestamp() WHERE id=$1", [y.exclusion])); assert.equal((await r.fact(root, y.exclusion)).last_override_at, at, "시각만 다시 적어도 앞의 값이 남음");
    const kept = await r.fact(root, y.exclusion); await run(y.a, db => db.query(`UPDATE po_exclusions SET ${fake} WHERE id=$1`, [y.exclusion])); await run(y.a, db => db.query("UPDATE po_exclusions SET last_override_by=NULL,last_override_at=NULL WHERE id=$1", [y.exclusion])); assert.deepEqual(await r.fact(root, y.exclusion), kept, "앱이 적은 값");
    const key = await run(y.a, db => t.exclude(db, y.a, y.a.items[1]!, y.a.batch, { reason: r.RECHECK, last_override_by: id(), last_override_at: new Date() })); assert.equal((await r.fact(root, key)).last_override_by, null, "새 행에 적은 값"); }
  ok("RE05 되살림을 비우거나 바꾸면 사유와 관계없이 직전의 사람과 시각이 남음. 앱이 두 열에 적은 값은 INSERT와 UPDATE 모두 무시됨");

  // RE06 값을 채운 뒤 다음 차수에 넣기, 5년 기록 파기. 칸 근거가 있는 제외의 파기는 이 판과 상관없이 전부터 23503이라(파기 함수가 예외를 칸 근거보다 먼저 지움) 다른 까닭으로 다시 뺀 줄로 본다.
  { const y = await r.revived(b); await run(y.a, db => r.again(db, y)); const { line, snap } = await run(y.a, async db => { await r.names(db, y.a); await t.leave(db, y.i, y.a.batch); const to = await h.another(db, y.a, y.a.supplier, 7), line = await h.assign(db, y.a, y.i, to, y.a.supplier); return { line, snap: await t.save(db, to) }; }); assert.deepEqual(await t.saved(root, snap), [line]); assert.equal((await r.fact(root, y.exclusion)).last_override_by, y.a.user);
    const z = await r.revived(b), keep = await r.revived(b); for (const v of [z, keep]) await run(v.a, db => r.rewrite(db, v, "클레임 보류")); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [z.i.item]); await root.query("COMMIT");
    await t.owner(root, z.a, async () => { await root.query("SELECT so_purge_record_primitive('order_item',$1)", [z.i.item]); await flush(root); }); assert.equal(await count("po_exclusions WHERE id=$1 OR last_override_by=$2", [z.exclusion, z.a.user]), 0, "파기한 주문의 기록"); assert.equal(await count("po_exclusions WHERE id=$1 AND last_override_by=$2", [keep.exclusion, keep.a.user]), 1); }
  ok("RE06 값을 채우면 다음 차수의 고정본에 들고 옛 기록은 남음. 5년 기록 파기는 되살린 기록까지 행과 함께 지움");

  // RE07 조건을 하나씩 뺀 변이. 문자열이 본문의 한 곳과 맞는지는 mutant가 본다.
  { const y = await r.revived(b), s = await r.revived(b, { active: true }), saved = (error: unknown, label: string) => { assert.equal(error, undefined, `변이 ${label}: 여전히 거부 ${(error as Error | undefined)?.message}`); process.stdout.write(`변이 ${label}: 저장됨\n`); };
    saved(await mutant(s.a, name, "NEW.reason='양식 필수 칸 비어 있음' AND OLD.override_by IS NOT NULL THEN", "NEW.reason='양식 필수 칸 비어 있음' THEN", db => r.again(db, s)), "되살린 줄인지 보지 않음");
    saved(await mutant(y.a, name, " IF TG_OP='UPDATE' AND NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE", " IF false THEN RAISE", async db => { await r.rewrite(db, y, F, ""); await r.ground(db, y, await t.exception(db, y.a, y.i.item)); }), "되살림을 남겨도 받음");
    h.rejected(await mutant(y.a, name, "  NEW.template_transaction_id:=pg_current_xact_id();\n", "  NULL;\n", db => r.again(db, y)), "변이 transaction을 다시 적지 않음", GROUND);
    saved(await mutant(y.a, "so_template_exclusion_complete", "IF EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.id=NEW.id AND", "IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.id=NEW.id AND", db => r.rewrite(db, y)), "UPDATE의 근거를 보지 않음");
    { const both = (side: string) => `(to_jsonb(${side})-'override_by'-'override_at'-'updated_at'-'write_transaction_id')`, old = (side: string) => both(side).replace("-'write_transaction_id'", ""); h.rejected(await mutant(fixed.a, name, `${both("NEW")} IS DISTINCT FROM ${both("OLD")}`, `${old("NEW")} IS DISTINCT FROM ${old("OLD")}`, touch), "변이 불변 비교에서 write_transaction_id를 빼지 않음", FIXED); }
    // 기록: 값을 직접 견준다.
    const kept = async (from: string, to: string, act: (db: pg.Client) => Promise<unknown>) => { let v: Row = {}; const e2 = await mutant(y.a, name, from, to, async db => { await act(db); v = await r.fact(db, y.exclusion); }); assert.equal(e2, undefined, e2?.message); return v; }; type Row = Record<string, unknown>;
    assert.equal((await kept("   NEW.last_override_by:=OLD.override_by; NEW.last_override_at:=OLD.override_at; END IF;", "   NULL; END IF;", db => r.again(db, y))).last_override_by, null, "변이 옮겨 적지 않음");
    assert.equal((await kept("  NEW.last_override_by:=OLD.last_override_by; NEW.last_override_at:=OLD.last_override_at;\n", "", db => db.query("UPDATE po_exclusions SET last_override_by=$2,last_override_at='2020-01-01' WHERE id=$1", [y.exclusion, a.user]))).last_override_by, a.user, "변이 앱의 값을 받음");
    assert.equal((await kept("IF OLD.override_by IS NOT NULL AND (NEW.override_by", "IF (NEW.override_by", async db => { await r.rewrite(db, y, r.RECHECK); await r.revive(db, y); })).last_override_by, null, "변이 되살릴 때 앞의 기록을 지움");
    let forged: unknown; assert.equal(await mutant(y.a, name, "  NEW.last_override_by:=NULL; NEW.last_override_at:=NULL;\n", "", async db => { const k = await t.exclude(db, y.a, y.a.items[1]!, y.a.batch, { last_override_by: a.user, last_override_at: new Date() }); forged = (await r.fact(db, k)).last_override_by; }), undefined); assert.equal(forged, a.user, "변이 새 행의 값을 받음"); }
  ok("RE07 조건을 하나씩 뺀 변이 9개를 모두 잡음");
} finally { await e.close(); }
