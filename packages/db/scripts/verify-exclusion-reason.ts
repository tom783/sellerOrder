import assert from "node:assert/strict";
import type pg from "pg";
import { outcome } from "./g11-test-env.ts";
import { lineGround } from "./mapping-line-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./revived-exclusion-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-358 제외의 저장 사유는 DB.md §16.3.1의 값만 받는다. 거부는 SQLSTATE와 제약 이름으로 가린다. 격리 PG17 전용.
// 기대하는 값은 여기 직접 적는다. 제약이나 문서에서 읽어 오면 값이 빠져도 통과한다.
const REASONS = ["재조회 실패", "클레임 보류", "ORDER_CANCELED", "매칭 필요", "quantity_unknown", "양식 필수 칸 비어 있음", "발송 확인", "받는 사람 없음", "판매처에서 이미 발송됨", "거래처 상품 연결 끊김", "거래처 상품 바뀜", "거래처 품절", "교환 중복 의심"], F = t.required;
const RULE: h.Rule = { constraint: "po_exclusions_reason" }, FORCED: h.Rule = { by: "so_template_exclusion_identity", message: "필수 칸 누락을 강제 포함할 수 없음" }, KIND: h.Rule = { by: "so_template_exclusion_identity", message: "양식 제외 최초 transaction/종류 변경 금지" };
assert.equal(new Set(REASONS).size, 13); for (const x of REASONS) assert.equal(x, x.normalize("NFC"));
/** 표에 없는 값. 공개 값(API.md §15), 옛 이름, 지어낸 글자와, 표의 값마다 띄어쓰기·자모·대소문자만 바꾼 글자. */
const flip = (x: string) => x === x.toLowerCase() ? x.toUpperCase() : x.toLowerCase();
const WRONG = [...new Set(["", " ", "refresh_failed", "합성", "다른 사유", "template_required_missing", "CLAIM_OPEN", "MAPPING_INCOMPLETE", "QUANTITY_UNKNOWN", "TEMPLATE_REQUIRED_EMPTY", "SHIP_CHECK_REQUIRED", "RECIPIENT_UNAVAILABLE", "EXCHANGE_DUPLICATE_SUSPECTED", "PREFLIGHT_FAILED",
  "RECHECK_FAILED", "MARKETPLACE_SHIPPED", "SUPPLY_CONNECTION_REMOVED", "SUPPLY_PRODUCT_CHANGED", "SUPPLY_OUT_OF_STOCK", ...REASONS.flatMap(x => [` ${x}`, `${x} `, `${x}\n`, `\t${x}`, x.replace(" ", ""), x.replace(" ", "  "), x.replace(" ", "\u00a0"), x.replace(" ", "_"), x.normalize("NFD"), flip(x)])])].filter(x => !REASONS.includes(x));
for (const x of [" 재조회 실패", "재조회 실패 ", "재조회실패", "재조회  실패", "재조회\u00a0실패", "재조회 실패".normalize("NFD"), "order_canceled"]) assert(WRONG.includes(x), JSON.stringify(x));

const b = await h.bench("exclusionreason"), { e, root, app, make, run, deny, ok } = b;
const put = (db: pg.Client, a: h.Batch, i: h.Item, reason: unknown) => t.exclude(db, a, i, a.batch, { reason }), reasons = async (a: h.Batch) => (await root.query("SELECT reason r FROM po_exclusions WHERE batch_id=$1 ORDER BY created_at", [a.batch])).rows.map(x => x.r as string);
/** 되돌리는 transaction 하나에서 값마다 넣어 보고, 받은 값과 거부한 제약을 돌려준다. */
async function sweep(db: pg.Client, i: h.Item, a: h.Batch, values: string[]) {
  const taken: string[] = [], refused = new Map<string, h.Failure>();
  for (const x of values) { await db.query("SAVEPOINT one"); const o = await outcome(put(db, a, i, x)); await db.query("ROLLBACK TO one"); if (o.error) refused.set(x, o.error); else taken.push(x); }
  return { taken, refused };
}
try {
  // ER01 앱 역할이 열세 값을 하나씩 저장하고 commit한다. 필수 칸은 칸 근거와 예외를 함께 적는다.
  const a = await make(13, { upto: "차수열림" }), version = await run(a, db => t.template(db, a.supplier));
  for (const [n, x] of REASONS.entries()) await run<unknown>(a, db => x === F ? t.missing(db, a, a.items[n]!, a.batch, a.supplier, version) : put(db, a, a.items[n]!, x));
  assert.deepEqual(await reasons(a), REASONS);
  ok("ER01 표의 열세 값은 앱 역할로 하나씩 저장됨");

  // ER02 표에 없는 값은 INSERT, 사유를 바꾸는 UPDATE, UPSERT, 되살린 줄을 다시 빼는 UPDATE 모두 같은 제약이 거부한다.
  const c = await make(3, { upto: "차수열림" }), [free, active, revived] = c.items as [h.Item, h.Item, h.Item], keys = await run(c, async db => ({ active: await put(db, c, active, r.RECHECK), revived: await put(db, c, revived, r.RECHECK) })), back: r.Revived = { a: c, i: revived, exclusion: keys.revived, version: "" }; await run(c, db => r.revive(db, back));
  await app.query("BEGIN"); await templateContext(app, c); let tried = 0;
  const same = (error: unknown, label: string) => { h.rejected(error, label, RULE); tried++; };
  for (const [x, error] of (({ taken, refused }) => { assert.deepEqual(taken, []); return refused; })(await sweep(app, free, c, WRONG))) same(error, `INSERT ${JSON.stringify(x)}`);
  const paths: [string, (x: string) => Promise<unknown>][] = [["UPDATE", x => app.query("UPDATE po_exclusions SET reason=$2 WHERE id=$1", [keys.active, x])], ["다시 빼는 UPDATE", x => r.rewrite(app, back, x)], ["되살린 채 UPDATE", x => r.rewrite(app, back, x, "")],
    ["UPSERT", x => app.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT ON CONSTRAINT po_exclusions_line_once DO UPDATE SET reason=$6", [c.seller, c.batch, active.item, active.line, r.RECHECK, x])]];
  for (const [label, act] of paths) for (const x of WRONG) { await app.query("SAVEPOINT one"); const o = await outcome(act(x)); await app.query("ROLLBACK TO one"); same(o.error, `${label} ${JSON.stringify(x)}`); }
  await app.query("ROLLBACK"); assert.equal(tried, WRONG.length * 5);
  await deny("NULL INSERT", c, { code: "23502" }, db => put(db, c, free, null)); await deny("NULL UPDATE", c, { code: "23502" }, db => db.query("UPDATE po_exclusions SET reason=NULL WHERE id=$1", [keys.active])); assert.deepEqual(await reasons(c), [r.RECHECK, r.RECHECK]);
  ok(`ER02 표에 없는 값 ${WRONG.length}가지(공개 값, 띄어쓰기·줄바꿈 없는 공백·자모·대소문자만 다른 값)는 INSERT·UPDATE·UPSERT·다시 빼기에서 모두 po_exclusions_reason이 거부. NULL은 NOT NULL이 거부`);

  // ER03 표의 값끼리 바꾸기, 되살리기, 되살린 뒤 다시 빼기. 필수 칸의 규칙은 전과 같다(§16.3.1).
  const d = await make(13, { upto: "차수열림" }), v2 = await run(d, db => t.template(db, d.supplier)), rows: r.Revived[] = [];
  for (const [n, x] of REASONS.entries()) { const i = d.items[n]!; rows.push({ a: d, i, version: v2, exclusion: x === F ? (await run(d, db => t.missing(db, d, i, d.batch, d.supplier, v2))).exclusion : await run(d, db => put(db, d, i, x)) }); }
  const now = async (x: r.Revived) => { const f = await r.fact(root, x.exclusion); return [f.reason, f.override_by !== null]; }, plain = REASONS.filter(x => x !== F), form = rows[REASONS.indexOf(F)]!, others = rows.filter(x => x !== form);
  await deny("필수 칸을 되살림", d, FORCED, db => r.revive(db, form)); await deny("되살리지 않은 줄을 필수 칸으로", d, KIND, db => r.again(db, others[0]!));
  for (const [n, x] of others.entries()) {
    const next = plain[(n + 1) % plain.length]!, last = REASONS[(REASONS.indexOf(plain[n]!) + 1) % REASONS.length]!;
    await run(d, db => r.rewrite(db, x, next, "")); assert.deepEqual(await now(x), [next, false], "사유를 바꿈"); await run(d, db => r.rewrite(db, x, plain[n]!, ""));
    await run(d, db => r.revive(db, x)); assert.deepEqual(await now(x), [plain[n], true], "되살림"); await run<unknown>(d, db => last === F ? r.again(db, x) : r.rewrite(db, x, last)); assert.deepEqual(await now(x), [last, false], "되살린 뒤 다시 뺌");
  }
  { const [x] = await Promise.all([r.revived(b)]); await run(x.a, db => r.again(db, x)); assert.deepEqual(await now(x), [F, false]); }
  ok("ER03 사유를 표의 다른 값으로 바꾸기, 되살리기, 되살린 뒤 다시 빼기가 값마다 저장됨. 필수 칸의 되살리기와 종류 변경은 전과 같은 검사가 거부");

  // ER04 다른 길로 적는 두 값: 연결 해제의 "매칭 필요"와 DB 함수가 적는 quantity_unknown.
  { const m = await lineGround("exclusionreasonline"); try {
    await m.begin(); const g = await m.goods(), l = await m.line(m.db, g), [i, j] = [await m.sale(m.db, l), await m.sale(m.db, await m.line(m.db, g))], batch = await m.batch(m.db, g.s, [i, j]); await m.step(); await m.relink(m.db, l, null); await m.step(); assert.deepEqual(await m.reasons(i), ["매칭 필요"]);
    await m.db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await m.db.query("UPDATE order_items SET mapping_rule_id=NULL WHERE id=$1", [j.item]); await m.db.query("SET LOCAL session_replication_role=origin"); await m.as("app");
    await m.db.query("SELECT p.* FROM purchase_orders b CROSS JOIN LATERAL so_exclude_unknown_order_quantities(b.id,b.mutation_revision,'T277-358',gen_random_uuid()) p WHERE b.id=$1", [batch]); await m.step(); assert.deepEqual(await m.reasons(j), ["quantity_unknown"]); await m.db.query("ROLLBACK");
  } finally { await m.e.close(); } }
  ok("ER04 연결 해제와 배수 미상 함수가 적는 사유도 저장됨");

  // ER05 허용 값을 하나씩 뺀 변이 13개와 하나 더한 변이. 식의 글자가 정확히 한 곳에서 바뀐 것만 센다.
  const def = (await h.one(root, "SELECT pg_get_constraintdef(oid) d,convalidated v FROM pg_constraint WHERE conrelid='po_exclusions'::regclass AND conname='po_exclusions_reason'")) as { d: string; v: boolean }; assert.equal(def.v, true, "있던 행까지 확인한 제약"); let caught = 0;
  const expected = async (rule: string) => { await root.query("BEGIN"); await root.query("ALTER TABLE po_exclusions DROP CONSTRAINT po_exclusions_reason"); await root.query(`ALTER TABLE po_exclusions ADD CONSTRAINT po_exclusions_reason ${rule} NOT VALID`); await templateContext(root, c); try { const s = await sweep(root, free, c, [...REASONS, ...WRONG]); for (const [x, error] of s.refused) h.rejected(error, x, RULE); return s.taken; } finally { await root.query("ROLLBACK"); } };
  // 넣어 본 글자 밖의 값이 더해져도 드러나게, 식에 적힌 값을 모두 꺼내 목록과 견준다.
  const listed = (rule: string) => [...rule.matchAll(/'((?:[^']|'')*)'/g)].map(x => x[1]!.replaceAll("''", "'")); assert.deepEqual(listed(def.d), REASONS, "제약에 적힌 값과 이 시험의 목록");
  assert.deepEqual(await expected(def.d), REASONS, "바꾸지 않은 식");
  for (const x of REASONS) { const item = `'${x}'::text`, cut = def.d.includes(`${item}, `) ? `${item}, ` : `, ${item}`; assert.equal(def.d.split(cut).length, 2, `변이 위치 하나 필요: ${x}`); assert.deepEqual(await expected(def.d.replace(cut, "")), REASONS.filter(y => y !== x), `변이 ${x}`); caught++; process.stdout.write(`변이 ${x}을 뺌: 그 값만 거부됨\n`); }
  { const from = "ARRAY["; assert.equal(def.d.split(from).length, 2); assert.deepEqual(await expected(def.d.replace(from, `${from}'합성'::text, `)), [...REASONS, "합성"], "변이 값을 더함"); caught++; process.stdout.write("변이 표에 없는 값을 더함: 저장됨\n");
    // 시험이 넣어 보지 않는 글자를 더하면 저장으로는 드러나지 않고, 식에서 꺼낸 값으로만 드러난다.
    const more = def.d.replace(from, `${from}'재고 없음'::text, `); assert(!WRONG.includes("재고 없음")); assert.deepEqual(await expected(more), REASONS, "넣어 본 글자로는 드러나지 않음"); assert.notDeepEqual(listed(more), REASONS, "변이 넣어 보지 않는 값을 더함"); caught++; process.stdout.write("변이 넣어 보지 않는 값을 더함: 식의 값이 목록과 다름\n"); }
  assert.equal(caught, 15); ok("ER05 제약에 적힌 값이 목록과 차례까지 같음. 허용 값을 하나씩 뺀 변이 13개와 하나 더한 변이 2개를 모두 잡음");
} finally { await e.close(); }
