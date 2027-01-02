import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { one } from "./dispatch-calendar-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { ASSIGN, CHARS, COLUMNS, drawing, drawn, FIND, GUARD, LETTERS, numberGround, ONCE, OWNER, SHAPE, SUPPLIER } from "./po-line-number-fixture.ts";

// T277-365 발주 줄마다 붙는 우리 번호(DB.md §16.6). 두 세션은 verify-po-line-number-concurrency.ts, 올리기와 되돌리기는 verify-po-line-number-upgrade.ts. 격리 PG17 전용.
const t = await numberGround("linenumber"), { db, app, a, b, begin, ok, same, attempt, deny, allow, mutant, numberOf, waiting, put, make, step } = t; let kills = 0;
const FULL = new RegExp(`^[${LETTERS}][${CHARS}]{7}$`), caught = (label: string) => { kills++; process.stdout.write(`변이 ${label}: 잡힘\n`); };
/** 표나 trigger를 바꾼 판에서 돌리고 되돌린다. 바꾸는 문장은 반드시 구조를 바꿔야 한다. */
async function bent<R>(sql: string, run: () => Promise<R>): Promise<R> {
  const shape = () => one(db, "SELECT md5(string_agg(d,'|' ORDER BY d)) FROM (SELECT pg_get_constraintdef(oid)||conname d FROM pg_constraint WHERE conrelid='po_lines'::regclass UNION ALL SELECT pg_get_triggerdef(oid)||tgenabled::text FROM pg_trigger WHERE tgrelid='po_lines'::regclass UNION ALL SELECT pg_get_indexdef(indexrelid) FROM pg_index WHERE indrelid='po_lines'::regclass) q") as Promise<string>;
  await t.pull(); await db.query("SAVEPOINT bent"); const role = await one(db, "SELECT current_user"); try { await db.query("RESET ROLE"); const was = await shape(); await db.query(sql); assert.notEqual(await shape(), was, `바뀐 것이 없는 변이: ${sql}`); await db.query(`SET LOCAL ROLE ${role}`); return await run(); } finally { await db.query("ROLLBACK TO SAVEPOINT bent; RELEASE SAVEPOINT bent"); }
}
/** 그 규칙을 빼면 막히던 것이 저장된다. */
const opens = async (label: string, r: { error: unknown }) => { assert.equal(r.error, undefined, `변이 ${label}: 여전히 거부 ${(r.error as Error | undefined)?.message}`); caught(label); };
/** trigger를 끈 자리에서 값을 그대로 심는다. 모양은 CHECK만 본다. */
const planted = (value: string, seller = a.seller) => db.query(`INSERT INTO po_lines(${COLUMNS},line_number) VALUES($1,$2,$3,$4,'합성','합성','[]',1,$5,$6)`, [seller, id(), id(), id(), id(), value]);
const replica = async <R>(run: () => Promise<R>) => { await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); const r = await run(); await db.query("SET LOCAL session_replication_role=origin"); await t.as("app"); return r; };
const raw = (value: string) => attempt(db, () => replica(() => planted(value)));
try {
  { // 모양과 글자 목록
    await begin(); assert.equal(LETTERS.length, 17); assert.equal(CHARS.length, 25); for (const c of "0O1ILBSZAEU") assert(!CHARS.includes(c), c);
    const probes = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), "\n", "\t", "é", "Ｃ", "가", "２"], check = (await one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname=$1 AND conrelid='po_lines'::regclass", [SHAPE]) as string), pattern = /~ '([^']+)'::text/.exec(check)![1]!;
    const accepted = async (place: number) => (await db.query("SELECT c FROM unnest($1::text[]) c WHERE overlay('C2345678' placing c from $2 for 1) ~ $3", [probes, place + 1, pattern])).rows.map(r => r.c as string).sort().join("");
    const sorted = (s: string) => [...s].sort().join(""); same("첫 글자의 CHECK", sorted(LETTERS), await accepted(0)); for (let p = 1; p < 8; p++) same(`${p + 1}번째 글자의 CHECK`, sorted(CHARS), await accepted(p));
    // 계약(openapi PurchaseOrderLineNumber)의 모양을 옮겨 적은 것이다. 가운데에 "-"가 하나 더 있는 같은 목록이어야 한다.
    const contract = /^[CDFGHJKMNPQRTVWXY][CDFGHJKMNPQRTVWXY2-9]{3}-[CDFGHJKMNPQRTVWXY2-9]{4}$/, shown = (s: string) => `${s.slice(0, 4)}-${s.slice(4)}`;
    for (let p = 0; p < 8; p++) same(`계약의 ${p + 1}번째 글자`, sorted(p ? CHARS : LETTERS), sorted(probes.filter(c => contract.test(shown(`C2345678`.slice(0, p) + c + `C2345678`.slice(p + 1)))).join("")));
    // 모양이 틀린 값은 trigger가 없는 자리에서도 CHECK가 막는다.
    const wrong: [string, string][] = [["소문자", "c2345678"], ["뒤의 소문자", "C234567x"], ["\"-\"", "C234-5678"], ["\"-\"가 든 여덟 글자", "C234-567"], ["일곱 글자", "C234567"], ["아홉 글자", "C23456789"], ["첫 글자 숫자", "22345678"], ["줄바꿈이 붙은 값", "C2345678\n"], ["앞 줄바꿈", "\nC2345678"], ["빈칸이 붙은 값", "C2345678 "], ["빈 글", ""], ...[..."0O1ILBSZAEU"].flatMap(c => [[`뺀 글자 ${c}`, `C23${c}5678`], [`첫 글자 ${c}`, `${c}2345678`]] as [string, string][])];
    for (const [label, value] of wrong) h.rejected((await raw(value)).error, label, { constraint: SHAPE }); assert.equal((await raw("C2345678")).error, undefined); assert.equal((await raw("Y9999999")).error, undefined);
    const shape = (re: string, op = "~") => `ALTER TABLE po_lines DROP CONSTRAINT ${SHAPE}; ALTER TABLE po_lines ADD CONSTRAINT ${SHAPE} CHECK (line_number ${op} '${re}') NOT VALID`, F = `[${LETTERS}]`, R = `[${CHARS}]`;
    for (const [label, re, value, op] of [["끝을 보지 않음", `^${F}${R}{7}`, "C23456789"], ["앞을 보지 않음", `${F}${R}{7}$`, "\nC2345678"], ["대소문자를 가리지 않음", `^${F}${R}{7}$`, "c2345678", "~*"], ["첫 글자에 숫자", `^${R}{8}$`, "22345678"], ["일곱 글자도", `^${F}${R}{6,7}$`, "C234567"], ["뺀 글자 하나", `^${F}[${CHARS}B]{7}$`, "C23B5678"]] as [string, string, string, string?][]) await opens(`CHECK ${label}`, await bent(shape(re, op), () => raw(value)));
    await db.query("ROLLBACK"); ok(`PN01 CHECK와 계약의 글자 목록이 R512와 같고 모양이 틀린 값 ${wrong.length}가지를 CHECK가 거부`);
  }
  { // 뽑기
    const r = (await db.query("SELECT p,string_agg(DISTINCT substr(n,p,1),'' ORDER BY substr(n,p,1)) seen,count(DISTINCT length(n))::int lengths FROM (SELECT so_line_number_draw() n FROM generate_series(1,20000)) d,generate_series(1,8) p GROUP BY p ORDER BY p")).rows, c = (s: string) => [...s].sort().join("");
    same("2만 번 뽑아 나온 글자", [c(LETTERS), ...Array(7).fill(c(CHARS))], r.map(x => c(x.seen))); assert(r.every(x => x.lengths === 1));
    // 셋째 묶음은 글자마다 나온 수다. 자유도 24의 카이제곱이 60을 넘을 가능성은 십만분의 7이라, 16·24 같은 2의 거듭제곱에서 생기는 치우침(1,000을 넘음)과 갈린다.
    const counts = (await db.query("SELECT p,sum(power(n-$1::numeric/k,2)/($1::numeric/k))::float chi FROM (SELECT p,CASE WHEN p=1 THEN 17 ELSE 25 END k,substr(d,p,1) c,count(*) n FROM (SELECT so_line_number_draw() d FROM generate_series(1,$1::int)) q,generate_series(1,8) p GROUP BY 1,2,3) x GROUP BY p ORDER BY p", [50000])).rows.map(x => x.chi as number);
    assert(counts.every(x => x < 90), `글자가 치우침: ${counts.map(x => x.toFixed(0)).join(" ")}`);
    // 나간 번호로 다음 번호를 짐작하지 못하게 한다(DB.md §16.6). 씨앗을 같게 해도 같은 번호가 이어 나오지 않아야 한다.
    await db.query("BEGIN"); const DRAW = "so_line_number_draw", three = async () => { await db.query("SELECT setseed(0.5)"); return (await db.query("SELECT so_line_number_draw() n FROM generate_series(1,3)")).rows.map(x => x.n as string); }, repeats = async () => isDeepStrictEqual(await three(), await three());
    same("씨앗이 같으면 되풀이되는지", false, await repeats()); assert.match(await one(db, "SELECT prosrc FROM pg_proc WHERE oid=$1::regproc", [DRAW]) as string, /h text:=gen_random_uuid\(\);/, "난수의 원천");
    assert(await mutant(DRAW, "('x'||substr(h,1,8)||substr(h,10,4)||substr(h,16,3))::bit(60)::bigint", "floor(random()*1152921504606846976)::bigint", repeats), "random()으로 뽑는 변이"); caught("random()으로 뽑음(씨앗이 같으면 같은 번호가 이어 나옴)"); await db.query("ROLLBACK");
    ok(`PN02 7만 번 뽑아 자리마다 허용 글자가 모두 나오고 그 밖의 글자는 없음, 치우침 없음(카이제곱 최대 ${Math.max(...counts).toFixed(0)}). 씨앗이 같아도 번호가 되풀이되지 않음`);
  }
  { // 붙이기
    await begin(); const w = await waiting(600); await step(); const rows = await put(w); await step(); assert.equal(new Set(rows.map(r => r.n)).size, 600); assert(rows.every(r => FULL.test(r.n)));
    const one1 = await waiting(1), line = (more: [string, string] | null) => () => put(one1, db, more); const empty = await allow("번호에 NULL을 적음", line(["line_number", "NULL"])) as { n: string }[]; assert.match(empty[0]!.n, FULL);
    for (const role of ["app", "owner"] as const) for (const [label, v] of [["맞는 모양", "'C2345678'"], ["틀린 모양", "'x'"], ["빈 글", "''"]] as const) { await t.as(role); await deny(`${role}가 번호를 넣음(${label})`, { by: ASSIGN, constraint: OWNER, message: "DB가 붙임" }, line(["line_number", v])); await t.as("app"); }
    await opens("넣은 값을 거부하지 않음", await mutant(ASSIGN, "IF NEW.line_number IS NOT NULL THEN", "IF false THEN", () => attempt(db, line(["line_number", "'C2345678'"]))));
    // 고치기. 같은 값과 다른 열은 저장된다.
    const held = rows[0]!, other = rows[1]!, set = (v: string) => () => db.query(`UPDATE po_lines SET line_number=${v} WHERE id=$1`, [held.id]), fixed = { by: GUARD, constraint: OWNER, message: "바꿀 수 없음" };
    for (const role of ["app", "owner"] as const) { await t.as(role); for (const [label, v] of [["다른 번호", "'C2345678'"], ["다른 줄의 번호", `'${other.n}'`], ["비우기", "NULL"], ["소문자로", "lower(line_number)"]] as const) await deny(`${role}가 번호를 고침: ${label}`, fixed, set(v)); await allow(`${role}의 같은 값`, set("line_number")); await allow(`${role}의 다른 열`, () => db.query("UPDATE po_lines SET quantity=2 WHERE id=$1", [held.id])); }
    await t.as("app"); const upsert = (to: string) => () => db.query(`INSERT INTO po_lines(id,${COLUMNS}) SELECT id,${COLUMNS} FROM po_lines WHERE id=$1 ON CONFLICT(id) DO UPDATE SET ${to}`, [held.id]);
    await deny("ON CONFLICT DO UPDATE로 새로 붙은 번호", fixed, upsert("line_number=excluded.line_number")); await deny("ON CONFLICT DO UPDATE로 정한 번호", fixed, upsert("line_number='C2345678'")); await allow("ON CONFLICT DO UPDATE로 수량", async () => { await upsert("quantity=3")(); assert.equal(await numberOf(held.id), held.n); });
    const whole = "CREATE TRIGGER po_line_number_fixed BEFORE UPDATE ON po_lines FOR EACH ROW WHEN", again = (when: string) => `DROP TRIGGER po_line_number_fixed ON po_lines; ${whole} (${when}) EXECUTE FUNCTION so_line_number_guard()`;
    await opens("번호가 달라진 것을 보지 않음", await bent(again("old.supplier_id IS DISTINCT FROM new.supplier_id"), () => attempt(db, set("'C2345678'"))));
    { const r = await mutant(GUARD, "NEW.line_number IS DISTINCT FROM OLD.line_number", "false", () => attempt(db, set("'C2345678'"))); assert.equal((r.error as h.Failure).constraint, SUPPLIER); caught("번호와 공급처의 거부를 가르지 않음"); }
    // 확정한 차수의 줄은 더 먼저 도는 검사가 막는다.
    const v = await make(); await deny("확정한 줄의 번호", { by: "so_freeze_guard" }, () => db.query("UPDATE po_lines SET line_number='C2345678' WHERE id=$1", [v.line])); await opens("그 앞의 검사도 뺌", await bent(`DROP TRIGGER po_line_freeze ON po_lines; ${again("false")}`, () => attempt(db, () => db.query("UPDATE po_lines SET line_number='C2345678' WHERE id=$1", [v.line]))));
    await db.query("COMMIT"); ok("PN03 600줄을 한 문장으로 넣어 모두 다른 번호, 앱과 소유자가 넣거나 고치는 값은 제약 이름으로 거부, 같은 값과 다른 열은 저장");
  }
  { // 번호가 남는 길과 새로 붙는 길
    await begin(); const seen = new Set<string>(), fresh = async (label: string, line: string) => { const n = await numberOf(line); assert.match(n, FULL, label); assert(!seen.has(n), `${label}: 앞의 번호와 같음`); seen.add(n); return n; };
    for (const channel of ["manual", "portal"]) { const v = await make({ upto: "차수열림", channel }), n = await fresh(`${channel} 줄`, v.line), keeps = async (when: string) => same(`${channel} ${when} 뒤의 번호`, n, await numberOf(v.line));
      for (const s of ["PO-01", "PO-02"]) await t.move(db, v.x, s); await db.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [v.x]); await step(); await keeps("확정"); await t.start(v); await step(); await keeps("보내기"); await t.fail(v, "post_failed"); await step(); await keeps("실패"); await t.start(v, "PO-08"); await step(); await keeps("다시 보내기"); await t.arrive(v); await keeps("도착"); await t.start(v, "PO-12"); await step(); await keeps("도착한 뒤 다시 보내기"); }
    const v = await make(), n = await fresh("끝낼 줄", v.line); await t.ended(v); same("끝낸 뒤의 번호", n, await numberOf(v.line)); await t.sendRest(v); const y = await t.next0(v); await step(); await fresh("같은 공급처의 다음 발주 줄", await t.lineOf(v.i)); same("옛 줄의 번호", n, await numberOf(v.line)); assert(y);
    const g = await t.shop(), x = await t.open(db, g.s, t.past()), items = [await t.order(db, g.s, x, g.option), await t.order(db, g.s, x, g.option)]; for (const m of ["PO-01", "PO-02"]) await t.move(db, x, m); const olds = (await db.query("SELECT id FROM po_lines WHERE batch_id=$1", [x])).rows.map(r => r.id as string), was: string[] = []; for (const o of olds) was.push(await fresh("옮길 줄", o)); await step(); const moved = await t.change(db, t.supplierPlan(g)); await step(); assert.equal(moved.placed, 2);
    for (const i of items) { const now = await t.lineOf(i); same("옮긴 공급처", g.to, await one(db, "SELECT supplier_id FROM po_lines WHERE id=$1", [now])); await fresh("다른 공급처로 옮긴 줄", now); } for (const [k, o] of olds.entries()) same("옮기기 전 줄의 번호", was[k], await numberOf(o));
    const g2 = await t.shop(), swap = await t.replacement(db, g2.s, g2.option), first = await one(db, "SELECT l.id FROM po_lines l JOIN fulfillment_runs f ON f.prior_run_id=l.fulfillment_id WHERE f.id=$1", [swap.run]) as string; await step(); await fresh("교환 앞의 줄", first); await fresh("교환 재발송 줄", await t.assign(db, g2.s, await t.open(db, g2.s, t.past()), swap)); await step();
    const own = await make({ channel: "self", upto: "차수열림" }); await fresh("직접 출고 줄", own.line); same("직접 출고 줄의 경로", "self", await one(db, "SELECT channel_snapshot FROM purchase_orders WHERE id=$1", [own.x]));
    await db.query("COMMIT"); ok(`PN04 확정·보내기·다시 보내기·도착·줄 끝내기 뒤에도 같은 번호. 옮긴 줄, 다음 발주 줄, 교환 재발송 줄, 직접 출고 줄은 모두 새 번호(${seen.size}개)`);
  }
  { // 공급처를 바꾸는 길
    await begin(); const g = await t.shop(), i = await t.order(db, g.s, null, g.option), x = await t.open(db, g.s, t.past()), y = await t.open(db, g.to, t.past()), line = await t.assign(db, g.s, x, i); await step();
    const only = () => db.query("UPDATE po_lines SET supplier_id=$2 WHERE id=$1", [line, g.to]), run = () => h.switched(db, a, i.run, g.to, {}), batch = () => db.query("UPDATE purchase_orders SET supplier_id=$2 WHERE id=$1", [x, g.to]), leave = () => db.query("DELETE FROM po_assignments WHERE order_item_id=$1", [i.item]);
    const fixed = { by: GUARD, constraint: SUPPLIER, message: "줄을 끝내고 새 줄을 넣어야 함" }, both = () => db.query("UPDATE po_lines SET supplier_id=$2,batch_id=$3 WHERE id=$1", [line, g.to, y]), hold = () => insert(db, "po_assignments", { seller_id: a.seller, order_item_id: i.item, fulfillment_id: i.run, batch_id: y, line_id: line });
    await t.as("owner"); await deny("줄의 공급처만", fixed, only); await deny("차수·이행·줄의 공급처를 함께", fixed, async () => { await batch(); await run(); await only(); }); await deny("줄을 다른 공급처의 차수로", fixed, async () => { await run(); await leave(); await both(); await hold(); });
    await deny("줄의 공급처를 그대로 두고 차수의 공급처만", { code: "23503" }, batch); await deny("줄이 살아 있는 이행의 공급처만", { message: "공급처" }, run);
    const off = "DROP TRIGGER po_line_number_fixed ON po_lines; CREATE TRIGGER po_line_number_fixed BEFORE UPDATE ON po_lines FOR EACH ROW WHEN (old.line_number IS DISTINCT FROM new.line_number) EXECUTE FUNCTION so_line_number_guard()";
    await opens("공급처가 달라진 것을 보지 않음: 차수·이행·줄을 함께", await bent(off, () => attempt(db, async () => { await batch(); await run(); await only(); }))); await t.as("owner"); await opens("공급처가 달라진 것을 보지 않음: 다른 차수로", await bent(off, () => attempt(db, async () => { await run(); await leave(); await both(); await hold(); })));
    await t.as("app"); await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line]); await db.query("SELECT so_release_ended_assignment($1,$2)", [x, i.item]); await step(); await t.as("owner"); await deny("끝난 줄을 다른 공급처의 차수로", fixed, both); await opens("공급처가 달라진 것을 보지 않음: 끝난 줄", await bent(off, () => attempt(db, both)));
    await allow("같은 공급처의 다른 차수로", async () => { const z = await t.open(db, g.s, t.past()), n = await numberOf(line); await db.query("UPDATE po_lines SET batch_id=$2 WHERE id=$1", [line, z]); assert.equal(await numberOf(line), n); }); await t.as("app");
    await db.query("COMMIT"); ok("PN05 줄, 차수, 이행 어느 쪽에서 바꿔도 번호가 붙은 줄은 다른 공급처로 가지 않음");
  }
  { // 겹침
    await begin(); const w = await waiting(3), old = await t.ended(await make()), past = await numberOf(old.line); const stored = "C2222222", free = ["D2222222", "F2222222", "G2222222"]; await drawing(db, [stored]); const first = (await put(w, db, null, w.items.slice(0, 1)))[0]!; assert.equal(first.n, stored); const rest = w.items.slice(1);
    const drew = async (list: string[], run: () => Promise<unknown>) => { await drawing(db, list); const r = await attempt(db, async () => ({ rows: await run(), n: await drawn(db) })); if (r.error) throw r.error; return r.value as { rows: { n: string }[]; n: number }; }, two = () => put(w, db, null, rest), numbers = (r: { rows: { n: string }[]; n: number }) => [...r.rows.map(x => x.n), r.n];
    same("저장된 번호와 겹침", [free[0], free[1], 3], numbers(await drew([stored, ...free], two))); same("같은 문장의 앞 줄과 겹침", [free[0], free[1], 3], numbers(await drew([free[0]!, free[0]!, free[1]!], two)));
    const single = () => put(w, db, null, rest.slice(0, 1));
    // 끝난 줄의 번호도 다시 쓰지 않는다. 찾아보기가 살아 있는 줄만 보면 UNIQUE가 저장 전체를 거부한다.
    assert(await one(db, "SELECT ended_at IS NOT NULL FROM po_lines WHERE id=$1", [old.line])); same("끝난 줄의 번호와 겹침", [free[0], 2], numbers(await drew([past, ...free], single)));
    { await drawing(db, [past, ...free]); const r = await mutant(ASSIGN, "l.line_number>''", "l.line_number>'' AND l.ended_at IS NULL", () => attempt(db, single)); h.rejected(r.error, "살아 있는 줄만 찾아보는 변이", { code: "23505", constraint: ONCE, message: "duplicate key" }); caught("끝난 줄의 번호를 찾아보지 않음"); }
    const end = { code: "23505", by: ASSIGN, constraint: ONCE, message: "저장 전체를 다시 해야 함" }; same("아홉 번 겹친 뒤 열 번째", [free[0], 10], numbers(await drew([...Array(9).fill(stored), free[0]!], single)));
    await drawing(db, Array(10).fill(stored).concat(free)); const before = await one(db, "SELECT count(*)::int FROM po_lines"); await deny("열 번 모두 겹침", end, single); await drawing(db, [free[0]!, ...Array(10).fill(free[0]!)]); await deny("문장의 둘째 줄에서 끝남", end, two); assert.equal(await one(db, "SELECT count(*)::int FROM po_lines"), before, "거부된 문장의 줄은 남지 않음");
    const seek = "NOT EXISTS(SELECT FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.line_number=c AND l.line_number>'')"; { await drawing(db, [stored, ...free]); const r = await mutant(ASSIGN, seek, "true", () => attempt(db, single)); h.rejected(r.error, "찾아보지 않는 변이", { code: "23505", constraint: ONCE, message: "duplicate key" }); caught("넣기 전에 찾아보지 않음"); }
    { await drawing(db, [stored, ...free]); const r = await mutant(ASSIGN, "FOR i IN 1..10 LOOP", "FOR i IN 1..1 LOOP", () => attempt(db, single)); h.rejected(r.error, "다시 뽑지 않는 변이", end); caught("다시 뽑지 않음"); }
    { await drawing(db, [stored]); const r = await mutant(ASSIGN, ",CONSTRAINT='po_lines_line_number_once'", "", () => attempt(db, single)); assert.throws(() => h.rejected(r.error, "", end)); caught("끝났을 때 UNIQUE와 같은 이름을 내지 않음"); }
    // 판매자마다 따로다. 남의 번호는 다시 뽑게 하지 않고, 저장되고, 보이지 않는다.
    await db.query("RESET ROLE"); await t.pull(); await begin0(b); const s2 = await t.supplier(db, "supplier", b), o2 = (await t.option(db, s2, b)).option, x2 = await t.open(db, s2, t.past(), {}, b), i2 = await t.order(db, s2, null, o2, null, b), theirs = () => put({ g: { s: s2 } as never, x: x2, items: [i2] }, db, null, [i2], b);
    same("다른 판매자의 같은 번호", [stored, 1], numbers(await drew([stored, ...free], theirs))); { await drawing(db, [stored, ...free]); const r = await mutant(ASSIGN, "l.seller_id=NEW.seller_id AND ", "", () => attempt(db, theirs)); assert.equal((r.value as { n: string }[])[0]!.n, free[0]); caught("모든 판매자에서 찾아봄"); }
    await opens("UNIQUE를 뺌", await bent(`DROP INDEX ${ONCE}`, () => attempt(db, () => replica(async () => { await planted(free[2]!); await planted(free[2]!); })))); h.rejected((await attempt(db, () => replica(async () => { await planted(free[2]!); await planted(free[2]!); }))).error, "같은 번호 둘", { code: "23505", constraint: ONCE });
    same("판매자마다 같은 번호", undefined, (await attempt(db, () => replica(async () => { await planted(free[2]!); await planted(free[2]!, b.seller); }))).error);
    await db.query("ROLLBACK"); ok("PN06 저장된 번호, 끝난 줄의 번호, 같은 문장의 앞 줄과 겹치면 다시 뽑고, 열 번 모두 겹치면 23505와 UNIQUE의 이름으로 저장 전체를 거부. 겹침은 판매자 안에서만 봄");
  }
  { // 판매자 격리와 찾기
    const mine = await one(db, "SELECT line_number FROM po_lines WHERE seller_id=$1 AND ended_at IS NOT NULL LIMIT 1", [a.seller]) as string, item = await one(db, "SELECT order_id FROM order_items i JOIN po_lines l ON l.order_item_id=i.id WHERE l.line_number=$1 AND l.seller_id=$2", [mine, a.seller]) as string;
    await begin(app, a); const find = async (word: string, seller = a.seller) => (await app.query(FIND, [seller, word])).rows as { id: string; order_id: string }[];
    for (let n = 4; n <= 8; n++) { const hit = await find(mine.slice(0, n)), want = (await app.query("SELECT id FROM po_lines WHERE left(line_number,$1)=$2 ORDER BY line_number", [n, mine.slice(0, n)])).rows; assert(hit.length >= 1); assert.deepEqual(hit.map(r => r.id), want.map(r => r.id), `앞 ${n}글자`); if (n === 8) assert.deepEqual(hit.map(r => r.order_id), [item], "끝난 줄의 번호로 주문까지"); }
    for (const w of ["ZZZZ", "0000", "%%%%", "C___"]) assert.deepEqual(await find(w), [], w); await app.query("ROLLBACK");
    await begin(app, b); assert.deepEqual(await find(mine), [], "남의 번호를 제 판매자로"); assert.deepEqual(await find(mine, a.seller), [], "남의 번호를 그 판매자로"); assert.equal((await app.query("SELECT count(*)::int n FROM po_lines WHERE line_number=$1", [mine])).rows[0].n, 0);
    // 남의 번호를 적어 넣어도 내 번호를 적은 것과 같은 거부라, 그 번호가 있는지 알 수 없다.
    const s2 = await t.supplier(app, "supplier", b), o2 = (await t.option(app, s2, b)).option, x2 = await t.open(app, s2, t.past(), {}, b), i2 = await t.order(app, s2, null, o2, null, b), said: string[] = []; for (const n of [mine, "C2345678"]) { const r = await attempt(app, () => put({ g: { s: s2 } as never, x: x2, items: [i2] }, app, ["line_number", `'${n}'`], [i2], b)); h.rejected(r.error, n, { constraint: OWNER }); said.push(r.error!.message + String((r.error as unknown as { detail?: string }).detail)); } assert.equal(said[0], said[1]);
    { const r = await attempt(app, () => app.query(`INSERT INTO po_lines(${COLUMNS}) VALUES($1,$2,$3,$4,'합성','합성','[]',1,$5)`, [a.seller, x2, i2.run, i2.item, s2])); assert.equal((r.error as h.Failure).code, "42501", "남의 판매자로 넣기"); }
    for (const q of ["SET LOCAL session_replication_role=replica", "SELECT so_line_number_draw()", "ALTER TABLE po_lines DISABLE TRIGGER po_line_number"]) { const r = await attempt(app, () => app.query(q)); assert.equal((r.error as h.Failure | undefined)?.code, "42501", q); } await app.query("ROLLBACK");
    // 앱 역할의 실행 계획. 번호가 색인 조건으로 내려가야 한다. LIKE는 내려가지 않는다(RLS가 먼저 걸러야 하는데 leakproof가 아님).
    await begin(app, a); await app.query("SET LOCAL enable_seqscan=off"); type Node = { "Index Cond"?: string; "Index Name"?: string; Plans?: Node[] }; const conds = (n: Node): string[] => [...n["Index Name"] === ONCE ? [n["Index Cond"] ?? ""] : [], ...(n.Plans ?? []).flatMap(conds)];
    const plan = async (sql: string, args: string) => { await app.query(`PREPARE q AS ${sql}`); const r = conds((await app.query(`EXPLAIN (FORMAT JSON) EXECUTE q(${args})`)).rows[0]["QUERY PLAN"][0].Plan); await app.query("DEALLOCATE q"); return r; };
    for (const mode of ["force_custom_plan", "force_generic_plan"]) { await app.query(`SET LOCAL plan_cache_mode=${mode}`); for (const w of [mine, mine.slice(0, 4)]) { const r = await plan(FIND, `'${a.seller}','${w}'`); assert(r.length === 1 && /line_number >= .*line_number < /.test(r[0]!) && r[0]!.includes("seller_id ="), `${mode}: ${r}`); } const range = "l.line_number >= $2 AND l.line_number < $2 || 'Z'"; assert(FIND.includes(range)); const like = await plan(FIND.replace(range, "l.line_number LIKE $2 || '%'"), `'${a.seller}','${mine.slice(0, 4)}'`); assert(like.every(r => !r.includes("line_number")), `${mode} LIKE: ${like}`);
      const open = " AND l.line_number > ''"; assert(FIND.includes(open)); // 조건을 빼면 값을 보고 세우는 계획만 이 색인을 쓴다. 이어 쓰는 일반 계획은 쓰지 못한다.
      assert.equal((await plan(FIND.replace(open, ""), `'${a.seller}','${mine}'`)).length, mode === "force_custom_plan" ? 1 : 0, `${mode} 색인의 조건을 적지 않은 문장`); }
    await app.query("ROLLBACK"); assert.equal(await one(db, "SELECT attcollation::regcollation::text FROM pg_attribute WHERE attrelid='po_lines'::regclass AND attname='line_number'"), "\"C\"");
    ok("PN07 전체와 앞 네 글자 이상을 한 문장과 UNIQUE 색인 하나로 찾고, 끝난 줄의 번호로도 주문을 찾음. 남의 번호는 찾을 수도 있음을 알 수도 없음");
  }
  { // trigger를 끈 자리와 찾아보기의 읽는 양
    await begin(); const bare = `INSERT INTO po_lines(${COLUMNS}) SELECT $1,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'합성','합성','[]',1,gen_random_uuid() FROM generate_series(1,$2) RETURNING line_number`;
    const r = await attempt(db, () => replica(async () => [(await db.query(bare, [a.seller, 1])).rows[0].line_number, (await planted("C2345678"), await one(db, "SELECT count(*)::int FROM po_lines WHERE line_number='C2345678'"))])); assert.equal(r.error, undefined, r.error?.message); assert.match((r.value as string[])[0]!, FULL); assert.equal((r.value as unknown[])[1], 1);
    h.rejected((await bent("ALTER TABLE po_lines ENABLE TRIGGER po_line_number", () => attempt(db, () => replica(() => db.query(bare, [a.seller, 1]))))).error, "ALWAYS가 아닌 변이", { code: "23502" }); caught("trigger를 끈 자리에서도 도는 ALWAYS를 뺌");
    h.rejected((await mutant(ASSIGN, "current_setting('session_replication_role')='replica'", "false", () => raw("C2345678"))).error, "되살리는 번호를 거부하는 변이", { constraint: OWNER }); caught("되살리는 번호를 지키지 않음");
    // 줄이 몇 없을 때 세운 계획을 이어 쓰는 연결. 표를 처음부터 훑은 행 수를 센다.
    const scanned = () => attempt(db, () => replica(async () => { await db.query("TRUNCATE po_lines CASCADE; ANALYZE po_lines"); await db.query(bare, [a.seller, 20]); const at = () => one(db, "SELECT coalesce(seq_tup_read,0)::int FROM pg_stat_xact_user_tables WHERE relname='po_lines'") as Promise<number>, was = await at(); await db.query(bare, [a.seller, 1000]); return await at() - was; }));
    await t.pull(); same("천 줄을 넣는 동안 표를 훑은 행", 0, (await scanned()).value);
    const slow = (await mutant(ASSIGN, "SET enable_seqscan TO 'off'", "", scanned)).value as number; assert(slow > 100_000, `훑은 행 ${slow}`); caught(`줄이 적을 때의 계획(천 줄에 ${slow}행을 훑음)`); await db.query("ROLLBACK");
    // 줄이 적을 때 통계를 모은 표에서 외래 키 검사는 판매자 칸이 맨 앞인 색인 가운데 가장 나중에 만든 것을 고르곤 한다. 이 색인을 고르면 확정하는 COMMIT이 줄 수의 제곱으로 느려진다.
    // 무엇을 고르는지는 통계와 캐시에 따라 달라진다. 그래서 다른 색인을 모두 못 쓰게 한 표에서 이 색인을 쓸 수 있는지를 본다.
    // 같은 transaction에서 고친 줄이 있는 표에 색인을 새로 만들면 그 transaction은 그 색인을 쓰지 않는다(indcheckxmin). 변이가 만든 색인이 여기에 걸리지 않게 그 표시도 끈다.
    const checks = ["id=$2", "fulfillment_id=$2 AND id=$3", "batch_id=$2 AND order_item_id=$3 AND id=$4"], usable = async () => {
      await db.query("RESET ROLE"); assert((await db.query("UPDATE pg_index SET indisvalid=(indexrelid=$1::regclass),indcheckxmin=false WHERE indrelid='po_lines'::regclass", [ONCE])).rowCount! > 6); await db.query("SET LOCAL enable_seqscan=off"); const names: string[] = [], walk = (n: { "Index Name"?: string; Plans?: unknown[] }) => { if (n["Index Name"]) names.push(n["Index Name"]); for (const p of n.Plans ?? []) walk(p as typeof n); };
      for (const [n, where] of checks.entries()) { await db.query(`PREPARE fk AS SELECT 1 FROM ONLY po_lines x WHERE seller_id=$1 AND ${where} FOR KEY SHARE OF x`); walk((await db.query(`EXPLAIN (FORMAT JSON) EXECUTE fk(${Array(n + 2).fill(`'${a.seller}'`).join()})`)).rows[0]["QUERY PLAN"][0].Plan); await db.query("DEALLOCATE fk"); } return names; };
    await begin(); await t.pull(); same("조건 없는 색인을 쓰는 외래 키 검사", checks.map(() => ONCE), await bent(`DROP INDEX ${ONCE}; CREATE UNIQUE INDEX ${ONCE} ON po_lines(seller_id,line_number)`, usable)); caught("색인의 조건을 뺌(외래 키 검사 셋이 모두 이 색인을 판매자 칸만으로 훑을 수 있음)");
    same("지금 색인을 쓰는 외래 키 검사", [], await usable()); await db.query("ROLLBACK");
    ok("PN08 trigger를 끄고 자료를 넣는 자리에서도 번호가 붙고 적힌 번호는 그대로. 넣는 줄마다 표를 훑지 않고, 외래 키 검사는 번호의 색인을 쓸 수 없음");
  }
  process.stdout.write(`변이 ${kills}개 모두 잡힘\n`);
} finally { await t.e.close(); }
async function begin0(who: typeof b) { await t.as("app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]); }
