import { readFile } from "node:fs/promises";
import { ALL, one, stage, type Line } from "./dispatch-calendar-fixture.ts";

// T277-184 완료 기준 ①~④·⑧·⑪: 발주 시각과 쉬는 날의 저장, 쓰는 값의 view, 변경 번호, 준비 상태, 발주 발생(DB.md §27.2~§27.4). 격리 PG17 전용.
const t = await stage("calendar"), { db, app, a, b, day, same, deny, allow, killed, ok, as, begin } = t;
const doc = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
/** 문서의 질의를 읽어 그대로 돌린다. 이름은 하나만 있어야 한다. */
function documented(name: string, names: string[]) { const parts = doc.split(`<!-- sql:${name} -->\n\`\`\`sql\n`); if (parts.length !== 2) throw new Error(`문서의 SQL 하나 필요: ${name}`); return names.reduce((s, n, i) => s.replaceAll(`:${n}`, `$${i + 1}`), parts[1]!.split("\n```")[0]!); }
const missing = documented("schedule-missing", ["seller", "on_sale_options"]), dispatchOn = documented("supplier-dispatch-on", ["seller", "supplier"]);
const ready = async (options: string[]) => new Map((await db.query(missing, [a.seller, options])).rows.map(r => [r.option_id as string, !r.schedule_missing]));
const owner = { by: "so_dispatch_owner_guard" }, registered = { by: "so_dispatch_registered_guard" }, mine = { code: "42501", by: "so_dispatch_owner_guard", message: "공급처가 등록한 발주 시각과 쉬는 날은 고칠 수 없음" };
const check = (constraint: string) => ({ constraint }), rls = { code: "42501", message: "row-level security" };
const revision = (s: string) => one(db, "SELECT mutation_revision::int FROM suppliers WHERE id=$1", [s]) as Promise<number>;
const workplace = (lines: Line[]) => t.hours(db, { workplace: true }, lines);
try {
  await begin();
  { // ① 일정과 줄
    const s = await t.supplier(), h = await t.hours(db, { supplier_id: s }, [["16:00", 31], ["11:00", 32]]);
    for (const [name, rule, line] of [["요일 0", check("schedule_slots_weekdays"), ["10:00", 0]], ["요일 128", check("schedule_slots_weekdays"), ["10:00", 128]], ["초 단위", check("schedule_slots_minute"), ["10:00:30", 31]], ["24:00", check("schedule_slots_minute"), ["24:00", 31]], ["같은 줄 두 번", { code: "23505", constraint: "schedule_slots_line_once" }, ["16:00", 31]]] as const) await deny(`① 줄: ${name}`, rule, () => t.slot(db, h, line as unknown as Line));
    await allow("① 같은 시각이라도 요일이 다르면 됨", () => t.slot(db, h, ["16:00", 32])); await allow("① 모든 요일의 00:00", () => t.slot(db, h, ["00:00", ALL]));
    await deny("① 요일을 빠뜨림", { code: "23502" }, () => db.query("INSERT INTO schedule_slots(seller_id,schedule_id,local_time) VALUES($1,$2,'10:00')", [a.seller, h]));
    for (const v of ["infinity", "-infinity"]) await deny(`① 줄을 끝낸 때 ${v}`, check("schedule_slots_retired"), () => db.query("UPDATE schedule_slots SET retired_at=$2 WHERE schedule_id=$1", [h, v]));
    await allow("① 끝낸 줄과 같은 줄을 다시 넣음", async () => { await t.retire(db, "schedule_slots", "schedule_id=$1", [h]); await t.slot(db, h, ["16:00", 31]); });
    await deny("① 끝난 줄을 되살림", { ...owner, message: "끝난 발주 시각과 쉬는 날은 고치지 않음" }, async () => { await t.retire(db, "schedule_slots", "schedule_id=$1", [h]); await db.query("UPDATE schedule_slots SET retired_at=NULL WHERE schedule_id=$1", [h]); });
    await deny("① 공급처의 일정은 하나", { code: "23505", constraint: "product_schedules_supplier_once" }, () => t.hours(db, { supplier_id: s }, []));
    await deny("① 주인이 둘(상품과 공급처)", check("product_schedules_owner"), async () => t.hours(db, { supplier_id: await t.supplier(), product_id: a.product }, []));
    await deny("① 주인이 둘(내 사업장과 공급처)", check("product_schedules_owner"), async () => t.hours(db, { supplier_id: await t.supplier(), workplace: true }, [["10:00", ALL]]));
    await deny("① 주인이 없음", check("product_schedules_owner"), () => t.hours(db, {}, []));
    await deny("① 주인을 바꿈", { ...owner, message: "일정과 쉬는 날의 주인 변경 금지" }, async () => db.query("UPDATE product_schedules SET supplier_id=$2 WHERE id=$1", [h, await t.supplier()]));
    await deny("① 줄을 다른 일정으로 옮김", { ...owner, message: "일정과 쉬는 날의 주인 변경 금지" }, async () => db.query("UPDATE schedule_slots SET schedule_id=$2 WHERE schedule_id=$1", [h, await t.hours(db, { supplier_id: await t.supplier() }, [])]));
    await deny("① 공급처 일정은 줄로만 끔", check("product_schedules_line_switch"), () => db.query("UPDATE product_schedules SET enabled=false WHERE id=$1", [h]));
    await deny("① 상품 일정을 받아 둔 값으로", check("product_schedules_set_by"), async () => { await as("owner"); await t.hours(db, { product_id: a.product, set_by: "counterparty" }, []); });
    await deny("① 모르는 set_by", check("product_schedules_set_by"), async () => t.hours(db, { supplier_id: await t.supplier(), set_by: "system" }, []));
    await deny("① 상품이 공급처 일정을 자기 것으로 가리킴", { code: "23503" }, () => db.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [h, a.product]));
    same("① 정한 적 없음", null, (await t.uses(await t.supplier())).times); await t.retire(db, "schedule_slots", "schedule_id=$1", [h]); same("① 마지막 줄을 지워도 모두 끔으로 남음", [], (await t.uses(s)).times);
    ok("① 일정의 주인, 줄의 요일과 시각, 켜짐과 끝");
  }
  { // ② 쉬는 날
    const s = await t.supplier();
    for (const v of [{ day_rule: "month_day", month_day: 1 }, { day_rule: "month_day", month_day: 31 }, { day_rule: "month_last_day" }, { day_rule: "month_weekday", week_ordinal: 1, weekday: 1 }, { day_rule: "month_weekday", week_ordinal: -1, weekday: 7 }, t.dates(2), t.dates(2, 9, { name: "연말" }), t.dates(2, 2, { name: "가".repeat(40) })]) await allow(`② 맞는 값 ${JSON.stringify(v)}`, () => t.closed(db, v));
    for (const v of [{ day_rule: "month_day" }, { day_rule: "month_day", month_day: 0 }, { day_rule: "month_day", month_day: 32 }, { day_rule: "month_day", month_day: 1, weekday: 1 }, { day_rule: "month_last_day", month_day: 31 }, { day_rule: "month_weekday", weekday: 1 }, { day_rule: "month_weekday", week_ordinal: 5, weekday: 1 }, { day_rule: "month_weekday", week_ordinal: 1, weekday: 8 }, { day_rule: "month_weekday", week_ordinal: 1, weekday: 1, starts_on: day(2) },
      { day_rule: "dates", starts_on: day(2) }, t.dates(3, 2), { day_rule: "dates", starts_on: day(2), ends_on: "infinity" }, { day_rule: "dates", starts_on: "-infinity", ends_on: day(2) }, { ...t.dates(2), month_day: 1 }, { day_rule: "yearly" }]) await deny(`② 틀린 값 ${JSON.stringify(v)}`, check("supplier_closed_days_rule"), () => t.closed(db, v));
    for (const name of ["", " ", " 앞", "뒤 ", "가".repeat(41)]) await deny(`② 이름 '${name.length}자'`, check("supplier_closed_days_name"), () => t.closed(db, t.dates(2, 2, { name })));
    await deny("② 모르는 범위", check("supplier_closed_days_scope"), () => t.closed(db, t.dates(2, 2, { scope: "everyone" })));
    const k = await t.rest(db, s, 2), twice = { code: "23505", constraint: "supplier_closed_day_targets_once" };
    for (const v of ["infinity", "-infinity"]) { await deny(`② 쉬는 날을 끝낸 때 ${v}`, check("supplier_closed_days_retired"), () => db.query("UPDATE supplier_closed_days SET retired_at=$2 WHERE id=$1", [k, v])); await deny(`② 대상을 끝낸 때 ${v}`, check("supplier_closed_day_targets_retired"), () => db.query("UPDATE supplier_closed_day_targets SET retired_at=$2 WHERE closed_day_id=$1", [k, v])); }
    await deny("② 같은 공급처를 두 번", twice, () => t.target(db, k, s)); await allow("② 공급처를 뺐다가 다시 넣음", async () => { await t.retire(db, "supplier_closed_day_targets", "closed_day_id=$1", [k]); await t.target(db, k, s); });
    await deny("② 끝난 대상을 되살림", { ...owner, message: "끝난 발주 시각과 쉬는 날은 고치지 않음" }, async () => { await t.retire(db, "supplier_closed_day_targets", "closed_day_id=$1", [k]); await db.query("UPDATE supplier_closed_day_targets SET retired_at=NULL WHERE closed_day_id=$1", [k]); });
    await deny("② 끝난 쉬는 날을 되살림", { ...owner, message: "끝난 발주 시각과 쉬는 날은 고치지 않음" }, async () => { await t.retire(db, "supplier_closed_days", "id=$1", [k]); await db.query("UPDATE supplier_closed_days SET retired_at=NULL WHERE id=$1", [k]); });
    const dead = async () => { await t.retire(db, "supplier_closed_days", "id=$1", [k]); await t.target(db, k, await t.supplier()); };
    await deny("② 끝난 쉬는 날에 공급처를 더함", { ...owner, message: "끝난 쉬는 날에 공급처를 더하지 않음" }, dead); await killed("끝난 쉬는 날의 대상", "so_dispatch_owner_guard", "IF c.retired_at IS NOT NULL THEN", "IF false THEN", dead);
    await allow("② 끝난 쉬는 날의 대상을 끝냄", async () => { await t.retire(db, "supplier_closed_days", "id=$1", [k]); await t.retire(db, "supplier_closed_day_targets", "closed_day_id=$1", [k]); });
    await deny("② 범위를 바꿈", { ...owner, message: "일정과 쉬는 날의 주인 변경 금지" }, () => db.query("UPDATE supplier_closed_days SET scope='all_suppliers' WHERE id=$1", [k])); await deny("② 대상의 공급처를 바꿈", { code: "42501", message: "permission denied" }, async () => db.query("UPDATE supplier_closed_day_targets SET supplier_id=$2 WHERE closed_day_id=$1", [k, await t.supplier()]));
    const all = await t.closed(db, { day_rule: "month_last_day", scope: "all_suppliers" }); await deny("② 모든 공급처의 쉬는 날에 대상 행", { code: "23503", constraint: "supplier_closed_day_targets_day" }, () => t.target(db, all, s)); await t.retire(db, "supplier_closed_days", "id=$1", [all]);
    ok("② 쉬는 날의 네 규칙, 이름 1~40자, 대상의 넣고 빼기");
  }
  { // 판매자 경계: 다른 판매자의 공급처, 이름, 자료. 앱 역할의 삭제
    const s = await t.supplier(), some = await t.closed(db, t.dates(2)); await t.hours(db, { supplier_id: s }, [["16:00", ALL]]);
    await deny("다른 판매자 공급처의 발주 시각", { code: "23503", constraint: "product_schedules_supplier" }, () => t.hours(db, { supplier_id: b.supplier }, [])); await deny("다른 판매자 공급처를 고른 공급처로", { code: "23503", constraint: "supplier_closed_day_targets_supplier" }, () => t.target(db, some, b.supplier));
    await deny("다른 판매자 이름으로 쉬는 날", rls, () => t.closed(db, t.dates(2), b)); await deny("다른 판매자 이름으로 대상", { code: "42501" }, () => t.target(db, some, b.supplier, b)); await deny("다른 판매자 이름으로 일정", rls, () => t.hours(db, { supplier_id: b.supplier }, [], b));
    for (const table of ["supplier_closed_days", "supplier_closed_day_targets", "schedule_slots", "product_schedules"]) await deny(`앱 역할의 삭제 ${table}`, { code: "42501", message: "permission denied" }, () => db.query(`DELETE FROM ${table}`));
    await db.query("COMMIT"); await begin(app, b);
    for (const table of ["supplier_closed_days", "supplier_closed_day_targets"]) same(`다른 판매자에게 안 보임 ${table}`, 0, await one(app, `SELECT count(*)::int FROM ${table}`));
    for (const view of ["supplier_dispatch_sources", "supplier_dispatch_closed_days"]) same(`다른 판매자에게 안 보임 ${view}`, 0, await one(app, `SELECT count(*)::int FROM ${view} WHERE seller_id=$1`, [a.seller]));
    same("다른 판매자의 규칙은 빈 값", { own: null, closed: [], supplier: null }, await one(app, "SELECT so_dispatch_rules($1,$2,NULL)", [a.seller, s])); await app.query("ROLLBACK");
    for (const role of ["auth", "connector", "delivery", "cleanup"]) { await db.query(`BEGIN; SET LOCAL ROLE sellerorder_${role}`); for (const x of ["supplier_closed_days", "supplier_closed_day_targets", "supplier_dispatch_sources", "supplier_dispatch_closed_days"]) await deny(`${role} 역할은 못 읽음 ${x}`, { code: "42501", message: "permission denied" }, () => db.query(`SELECT 1 FROM ${x}`)); await deny(`${role} 역할은 달력을 못 잠금`, { code: "42501", message: "permission denied" }, () => db.query("SELECT so_lock_dispatch_calendar(true)")); await db.query("ROLLBACK"); }
    same("③ view는 부르는 사람의 권한으로 읽음", [["security_invoker=true"], ["security_invoker=true"]], (await db.query("SELECT reloptions o FROM pg_class WHERE relname LIKE 'supplier_dispatch_%' AND relkind='v'")).rows.map(r => r.o));
    same("두 표의 RLS와 FORCE", [[true, true], [true, true]], (await db.query("SELECT relrowsecurity r,relforcerowsecurity f FROM pg_class WHERE relname IN ('supplier_closed_days','supplier_closed_day_targets')")).rows.map(r => [r.r, r.f]));
    ok("판매자 경계, 역할마다의 권한, view의 권한"); await begin();
  }
  await t.retire(db, "supplier_closed_days", "true", []);
  { // ①③⑪ 내 사업장과 쓰는 값. SCN-PO-40·41
    const blank = await t.supplier(db, "self"); same("③ 내 발주 시각이 없는 자체 출고", { source: "workplace", times: null, closed: [] }, await t.uses(blank)); const empty = { ...registered, message: "등록한 발주 시각은 하나는 켜져 있어야 함" };
    await deny("① 내 쉬는 날만 먼저", empty, () => t.closed(db, { day_rule: "month_last_day", scope: "workplace" })); await deny("① 내 발주 시각에 줄이 없음", empty, () => workplace([])); await deny("① 내 발주 시각이 모두 끔", empty, () => workplace([["10:00", 31, false]]));
    const w = await workplace([["10:00", ALL], ["16:00", ALL]]); await t.flush(db);
    await deny("① 내 발주 시각이 둘", { code: "23505", constraint: "product_schedules_workplace_once" }, () => workplace([["10:00", ALL]])); await deny("① 등록을 일정에서 끔", check("product_schedules_line_switch"), () => db.query("UPDATE product_schedules SET enabled=false WHERE id=$1", [w]));
    await deny("① 등록을 공급처 일정으로 돌려 없앰", { ...owner, message: "일정과 쉬는 날의 주인 변경 금지" }, async () => db.query("UPDATE product_schedules SET workplace=false,supplier_id=$2 WHERE id=$1", [w, await t.supplier()]));
    await allow("① 둘 가운데 하나를 끔", () => db.query("UPDATE schedule_slots SET enabled=false WHERE schedule_id=$1 AND local_time='10:00'", [w])); await deny("SCN-PO-40 하나뿐인 켜진 시각을 끔", empty, () => t.enable(db, w, false)); await deny("① 하나뿐인 켜진 시각을 지움", empty, () => t.retire(db, "schedule_slots", "schedule_id=$1", [w]));
    await killed("켜진 줄 하나", "so_dispatch_registered_guard", "RAISE EXCEPTION '등록한 발주 시각은 하나는 켜져 있어야 함'", "RETURN NULL; RAISE EXCEPTION '등록한 발주 시각은 하나는 켜져 있어야 함'", () => t.enable(db, w, false));
    await allow("① 시각을 바꿈: 옛 줄을 끝내고 새 줄", async () => { await t.retire(db, "schedule_slots", "schedule_id=$1", [w]); await t.slot(db, w, ["11:00", 1]); });
    const x = await t.supplier(db, "self"), y = await t.supplier(db, "self"), out = await t.supplier(), lpl = await t.supplier(db, "3pl"), hx = await t.hours(db, { supplier_id: out }, [["16:00", ALL]]); await t.hours(db, { supplier_id: lpl }, [["16:00", ALL]]);
    await deny("① 자체 출고에 공급처 일정을 새로 만듦", { ...owner, message: "자체 출고는 내 발주 시각을 씀" }, () => t.hours(db, { supplier_id: x }, [["10:00", ALL]]));
    const rest = await t.closed(db, t.dates(3, 3, { scope: "workplace", name: "정기 휴무" })), all = await t.closed(db, t.dates(4, 4, { scope: "all_suppliers" })), some = await t.rest(db, out, 5);
    for (const s of [x, y]) same("SCN-PO-41 내 쉬는 날 하나가 자체 출고 둘에 함께 걸림", { source: "workplace", times: ["10:00", "16:00"], closed: [day(3)] }, await t.uses(s));
    same("③ 직접 정하는 공급처", { source: "seller", times: ["16:00"], closed: [day(4), day(5)] }, await t.uses(out)); same("③ 3PL도 직접 정하는 공급처", { source: "seller", times: ["16:00"], closed: [day(4)] }, await t.uses(lpl)); same("③ 나중에 더한 공급처에도 걸림", [day(4)], (await t.uses(await t.supplier())).closed);
    const wrong = { ...owner, message: "그 공급처가 쓰는 값이 아닌 쉬는 날" }; await deny("SCN-PO-40 자체 출고를 고른 공급처로", wrong, () => t.target(db, some, x)); await deny("② 내 쉬는 날에 대상 행", { code: "23503", constraint: "supplier_closed_day_targets_day" }, () => t.target(db, rest, out));
    // ① 받아 둔 값은 앱 역할이 만들지도 고치지도 못한다. SCN-PO-38·39
    await deny("① 앱 역할이 받아 둔 일정을 만듦", mine, async () => t.hours(db, { supplier_id: await t.supplier(), set_by: "counterparty" }, [["10:00", ALL]])); await deny("① 앱 역할이 받아 둔 쉬는 날을 만듦", mine, () => t.closed(db, t.dates(6, 6, { set_by: "counterparty" }))); await deny("① 앱 역할이 정한 사람을 바꿈", mine, () => db.query("UPDATE product_schedules SET set_by='counterparty' WHERE id=$1", [hx]));
    await as("owner"); const differ = { ...registered, message: "발주 시각과 쉬는 날을 정한 사람이 다름" };
    await deny("② SCN-PO-38 받아 둔 쉬는 날에 이름", check("supplier_closed_days_set_by"), () => t.closed(db, t.dates(6, 6, { set_by: "counterparty", name: "여름휴가" }))); await deny("② 받아 둔 쉬는 날을 모든 공급처에", check("supplier_closed_days_set_by"), () => t.closed(db, t.dates(6, 6, { set_by: "counterparty", scope: "all_suppliers" })));
    await deny("① 내 사업장을 받아 둔 값으로", check("product_schedules_set_by"), () => db.query("UPDATE product_schedules SET set_by='counterparty' WHERE id=$1", [w]));
    const early = () => db.query("UPDATE product_schedules SET set_by='counterparty' WHERE id=$1", [hx]); await deny("① 판매자의 쉬는 날을 끝내지 않고 등록을 받음", differ, early); await killed("정한 사람 일치", "so_dispatch_registered_guard", "c.set_by<>coalesce(p.set_by,'seller')", "false", early);
    await deny("① 받아 둔 값에 켜진 줄이 없음", empty, async () => t.hours(db, { supplier_id: await t.supplier(), set_by: "counterparty" }, [["10:00", ALL, false]])); await as("app");
    const old = await one(db, "SELECT id FROM schedule_slots WHERE schedule_id=$1", [hx]), occurrence = await t.insert(db, "schedule_occurrences", { seller_id: a.seller, schedule_id: hx, slot_id: old, scheduled_at: t.kst(2, "16:00"), collect_at: t.kst(2, "15:15"), revision: 0 });
    same("SCN-PO-39 등록 전에는 판매자의 값", ["seller", ["16:00"]], await t.uses(out).then(u => [u.source, u.times])); const [copy] = await t.register(out, [["10:00", ALL]], [t.dates(7)]); await t.flush(db);
    same("SCN-PO-39·40 등록한 뒤 공급처의 값만 쓰고 모든 공급처의 쉬는 날은 걸리지 않음", { source: "counterparty", times: ["10:00"], closed: [day(7)] }, await t.uses(out));
    same("① 등록 뒤에도 발주 발생이 가리키는 옛 줄이 남음", true, await one(db, "SELECT q.retired_at IS NOT NULL FROM schedule_occurrences o JOIN schedule_slots q ON q.id=o.slot_id AND q.schedule_id=o.schedule_id WHERE o.id=$1", [occurrence]));
    for (const [n, run] of [["시각을 끔", () => t.enable(db, hx, false)], ["줄을 더함", () => t.slot(db, hx, ["09:00", 1])], ["정한 사람을 자기로", () => db.query("UPDATE product_schedules SET set_by='seller' WHERE id=$1", [hx])], ["쉬는 날을 끝냄", () => t.retire(db, "supplier_closed_days", "id=$1", [copy])], ["대상을 끝냄", () => t.retire(db, "supplier_closed_day_targets", "closed_day_id=$1", [copy])]] as [string, () => Promise<unknown>][]) await deny(`SCN-PO-38 받아 둔 값을 고침: ${n}`, mine, run);
    await killed("앱 역할이 받아 둔 값을 고침", "so_dispatch_owner_guard", "IF copied AND current_user<>'sellerorder_owner' THEN", "IF false THEN", () => t.enable(db, hx, true).then(() => t.slot(db, hx, ["09:00", 1])));
    await deny("② 등록한 공급처를 고른 공급처로", wrong, () => t.target(db, some, out)); await killed("쓰는 값이 아닌 쉬는 날", "so_dispatch_owner_guard", "IF src<>c.set_by THEN", "IF false THEN", () => t.target(db, some, x)); same("SCN-PO-38 받아 둔 쉬는 날의 이름은 없음", null, await one(db, "SELECT name FROM supplier_closed_days WHERE id=$1", [copy]));
    await as("owner"); await deny("② 받아 둔 쉬는 날에 공급처를 더함", wrong, () => t.target(db, copy!, lpl)); const more = async () => { await t.register(lpl, [["09:00", ALL]], []); await as("owner"); await t.target(db, copy!, lpl); }; await deny("② 받아 둔 쉬는 날의 공급처는 하나", { ...owner, message: "받아 둔 쉬는 날의 공급처는 하나" }, more); await killed("받아 둔 쉬는 날의 공급처 하나", "so_dispatch_owner_guard", "IF copied AND EXISTS(", "IF false AND EXISTS(", more);
    // 쉬는 날만 판매자의 것으로 돌리는 길은 dispatch_registered_set_by 하나가 막는다. trigger를 빼면 저장된다
    const dayOnly = () => db.query("UPDATE supplier_closed_days SET set_by='seller' WHERE id=$1", [copy]); await deny("① 쉬는 날만 판매자의 것으로 돌림", differ, dayOnly);
    await db.query("SAVEPOINT bare"); await t.flush(db); await db.query("DROP TRIGGER dispatch_registered_set_by ON supplier_closed_days"); await allow("변이 dispatch_registered_set_by 없음: 저장됨", dayOnly); await db.query("ROLLBACK TO SAVEPOINT bare"); process.stdout.write("변이 쉬는 날의 정한 사람: 저장됨\n");
    await deny("① 일정만 판매자의 것으로 돌림", differ, () => db.query("UPDATE product_schedules SET set_by='seller' WHERE id=$1", [hx])); await as("app");
    await t.disconnect(out); await t.flush(db); same("③ 끊은 뒤: 쓰던 값이 남고 모든 공급처의 쉬는 날이 다시 걸림", { source: "seller", times: ["10:00"], closed: [day(4), day(7)] }, await t.uses(out)); await allow("③ 이제 판매자가 고침", async () => { await t.enable(db, hx, false); await t.retire(db, "supplier_closed_days", "id=$1", [copy]); await t.target(db, some, lpl); });
    await db.query("UPDATE suppliers SET kind='self' WHERE id=$1", [lpl]); same("③ 외부 → 자체 출고: 내 값", { source: "workplace", times: ["10:00", "16:00"], closed: [day(3)] }, await t.uses(lpl)); await db.query("UPDATE suppliers SET kind='3pl' WHERE id=$1", [lpl]); same("③ 돌아오면 그 공급처에 정한 값", { source: "seller", times: ["16:00"], closed: [day(4)] }, await t.uses(lpl));
    ok("①②③ SCN-PO-38~41 내 사업장, 받아 둔 값, 쓰는 값");

    // ④ 내 사업장의 변경 번호와 공급처의 판
    const number = () => one(db, "SELECT revision::int FROM product_schedules WHERE id=$1", [w]) as Promise<number>, rises = async (name: string, up: boolean, run: () => Promise<unknown>) => { await db.query("SAVEPOINT r"); const n = await number(); await run(); same(`④ ${name}`, up, (await number()) > n); await db.query("ROLLBACK TO SAVEPOINT r"); };
    await rises("줄을 더함", true, () => t.slot(db, w, ["08:00", 1])); await rises("줄을 끔", true, () => db.query("UPDATE schedule_slots SET enabled=false WHERE schedule_id=$1 AND local_time='10:00'", [w])); await rises("줄을 끝냄", true, () => t.retire(db, "schedule_slots", "schedule_id=$1 AND local_time='10:00'", [w])); await rises("같은 값을 다시 씀", false, () => db.query("UPDATE schedule_slots SET enabled=enabled WHERE schedule_id=$1", [w]));
    await rises("내 쉬는 날을 더함", true, () => t.closed(db, t.dates(8, 8, { scope: "workplace" }))); await rises("내 쉬는 날을 끝냄", true, () => t.retire(db, "supplier_closed_days", "id=$1", [rest])); await rises("내 쉬는 날의 날짜를 고침", true, () => db.query("UPDATE supplier_closed_days SET ends_on=ends_on+1 WHERE id=$1", [rest])); await rises("내 쉬는 날의 이름만 고침", false, () => db.query("UPDATE supplier_closed_days SET name='여름휴가' WHERE id=$1", [rest]));
    await rises("모든 공급처의 쉬는 날", false, () => t.closed(db, t.dates(8, 8, { scope: "all_suppliers" }))); await rises("공급처의 줄", false, () => t.slot(db, hx, ["08:00", 1]));
    const lifted = async (name: string, up: string[], down: string[], run: () => Promise<unknown>) => { const at = new Map<string, number>(); for (const s of [...up, ...down]) at.set(s, await revision(s)); await run(); for (const s of up) same(`공급처의 판: ${name}(오름)`, true, (await revision(s)) > at.get(s)!); for (const s of down) same(`공급처의 판: ${name}(그대로)`, at.get(s), await revision(s)); };
    await lifted("내 발주 시각", [x, y], [out, lpl], () => t.slot(db, w, ["07:00", 1])); await lifted("내 쉬는 날", [x, y], [out, lpl], () => t.closed(db, t.dates(9, 9, { scope: "workplace" }))); await lifted("모든 공급처의 쉬는 날", [out, lpl], [x, y], () => t.closed(db, t.dates(9, 9, { scope: "all_suppliers" }))); await lifted("고른 쉬는 날과 발주 시각", [out], [lpl, x], async () => { await t.rest(db, out, 9); await t.slot(db, hx, ["07:00", 1]); }); await t.flush(db);
    ok("④ 내 사업장의 변경 번호와 공급처의 판"); void all;
  }
  await db.query("ROLLBACK"); await begin();
  { // 준비 상태 진리표(§27.3). 문서의 SQL이다. 쉬는 날은 보지 않는다.
    const options: [string, string, boolean, string, string][] = [];
    for (const [sup, own, want] of [["정한 적 없음", "같게", false], ["정한 적 없음", "따로 켬", true], ["정한 적 없음", "따로 끔", false], ["모두 끔", "같게", false], ["모두 끔", "따로 켬", false], ["모두 끔", "따로 끔", false], ["켬", "같게", true], ["켬", "따로 켬", true], ["켬", "따로 끔", false]] as const) {
      const s = await t.supplier(), o = await t.option(db, s); if (sup !== "정한 적 없음") await t.hours(db, { supplier_id: s }, [["16:00", 31, sup === "켬"]]); if (own !== "같게") await t.own(db, o.product, [["12:00", 32, own === "따로 켬"]]); options.push([`공급처 ${sup} / 상품 ${own}`, o.option, want, s, o.product]);
    }
    const self = await t.supplier(db, "self"), so = await t.option(db, self); options.push(["자체 출고, 내 발주 시각 없음", so.option, false, self, so.product]); const read = async () => { const r = await ready(options.map(o => o[1])); return options.map(o => [o[0], r.get(o[1])]); }, want = options.map(o => [o[0], o[2]]);
    same("⑩ 준비 상태 진리표", want, await read()); const holiday = await t.closed(db, t.dates(0, 30, { scope: "all_suppliers" })); same("쉬는 날은 준비 상태를 바꾸지 않음", want, await read()); await t.retire(db, "supplier_closed_days", "id=$1", [holiday]);
    for (const o of options) same(`계산과 같은 뜻: ${o[0]}`, o[2], (await one(db, "SELECT so_next_dispatch(so_dispatch_rules(so_seller_id(),$1,(SELECT default_schedule_id FROM products WHERE id=$2)),now(),now())", [o[3], o[4]])) !== null);
    // §20.5 사업자명을 받는 때. 자체 출고는 언제나 거짓이다.
    const on = (s: string) => one(db, dispatchOn, [a.seller, s]); for (const o of options.slice(0, 9)) same(`§20.5 켜진 스케줄: ${o[0]}`, /켬/.test(o[0]), await on(o[3]));
    await workplace([["10:00", ALL]]); same("내 발주 시각을 넣은 자체 출고: 준비됨", true, (await ready([so.option])).get(so.option)); same("§20.5 자체 출고는 묻지 않음", false, await on(self)); ok("준비 상태 9칸과 자체 출고, 사업자명을 받는 때(문서의 SQL)");
  }
  await db.query("ROLLBACK"); await begin();
  { // ⑧ 발주 발생을 남기는 줄(§27.4). 2026-12-28은 월요일이다.
    await t.retire(db, "schedule_slots", "true", []); const D = "2026-12-28", s = await t.supplier(), never = await t.supplier(), names = new Map([[await t.hours(db, { supplier_id: s }, [["10:00", 31], ["16:00", 31]]), "공급처"]]), own = async (name: string, who: string, lines: Line[]) => { names.set(await t.own(db, (await t.option(db, who)).product, lines), name); };
    const rows = async () => (await db.query("SELECT o.*,to_char(q.local_time,'HH24:MI') t FROM so_dispatch_occurrences_on(so_seller_id(),$1) o JOIN schedule_slots q ON q.id=o.slot_id AND q.schedule_id=o.schedule_id", [D])).rows, seen = async () => (await rows()).map(r => `${names.get(r.schedule_id)} ${r.t}`).sort(), base = ["공급처 10:00", "공급처 16:00"];
    same("⑧ 공급처 시각만", base, await seen()); await own("늦음", s, [["17:00", 31], ["18:00", 31]]); same("⑧ 당겨진 시각은 공급처의 마지막 줄에만", base, await seen()); await own("같음", s, [["16:00", 31]]); same("⑧ 상품이 같은 시각이어도 한 행", base, await seen());
    await own("토요일만", s, [["12:00", 32]]); same("⑧ 대신하는 날은 공급처의 첫 줄에", base, await seen()); await own("따로", s, [["14:00", 31]]); await own("정한 적 없음", never, [["11:00", 31]]); same("⑧ 상품만 가진 시각과 정한 적 없는 공급처는 상품 줄에", [...base, "따로 14:00", "정한 적 없음 11:00"], await seen());
    const w = await workplace([["09:30", 31]]); names.set(w, "내 사업장"); await t.supplier(db, "self"); await t.supplier(db, "self"); names.set(await t.hours(db, { supplier_id: await t.supplier() }, [["16:00", 31]]), "둘째"); const all = await rows(); same("⑧ 자체 출고 둘이 한 일정이면 한 행", 1, all.filter(r => r.schedule_id === w).length);
    for (const r of all) await t.insert(db, "schedule_occurrences", { seller_id: a.seller, schedule_id: r.schedule_id, slot_id: r.slot_id, scheduled_at: r.scheduled_at, collect_at: new Date(+r.scheduled_at - 45 * 60e3), revision: 0 }); await t.flush(db);
    same("⑧ 공급처 둘이 같은 시각: 발생은 두 행, 수집 시각은 하나", { n: 2, c: 1 }, (await db.query("SELECT count(*)::int n,count(DISTINCT collect_at)::int c FROM schedule_occurrences WHERE scheduled_at=$1", [`${D} 16:00+09`])).rows[0]);
    await t.closed(db, { day_rule: "dates", starts_on: D, ends_on: D, scope: "all_suppliers" }); same("⑧ 모든 공급처의 쉬는 날에는 내 사업장만", ["내 사업장 09:30"], await seen());
    // 09:00 수집: 판매자마다 KST 하루 한 건이고 그날 발주가 없을 때만
    const occ = (v: Record<string, unknown>) => t.insert(db, "schedule_occurrences", { seller_id: a.seller, revision: 0, ...v }), slot = await one(db, "SELECT id FROM schedule_slots WHERE schedule_id=$1", [w]), kind = check("schedule_occurrences_kind"), at = (hm: string, d = "2026-12-29") => `${d} ${hm}+09`, daily = { kind: "daily_collect" };
    await allow("⑧ 발주 발생은 45분 전 수집", () => occ({ schedule_id: w, slot_id: slot, scheduled_at: at("09:30"), collect_at: at("08:45") })); await deny("⑧ 45분 전이 아닌 수집", kind, () => occ({ schedule_id: w, slot_id: slot, scheduled_at: at("09:30"), collect_at: at("09:00") })); await deny("⑧ 일정 없는 발주 발생", kind, () => occ({ scheduled_at: at("16:00"), collect_at: at("15:15") }));
    await deny("⑧ 줄이 있는 하루 수집", kind, () => occ({ ...daily, schedule_id: w, slot_id: slot, scheduled_at: at("09:00"), collect_at: at("09:00") })); await deny("⑧ 09:00이 아닌 하루 수집", kind, () => occ({ ...daily, scheduled_at: at("10:00"), collect_at: at("10:00") })); await deny("⑧ UTC 09:00의 하루 수집", kind, () => occ({ ...daily, scheduled_at: "2026-12-29T09:00Z", collect_at: "2026-12-29T09:00Z" })); await deny("⑧ 모르는 종류", kind, () => occ({ kind: "weekly", scheduled_at: at("09:00"), collect_at: at("09:00") }));
    for (const v of ["infinity", "-infinity"]) { await deny(`⑧ 하루 수집 ${v}`, kind, () => occ({ ...daily, scheduled_at: v, collect_at: v })); await deny(`⑧ 발주 발생 ${v}`, kind, () => occ({ schedule_id: w, slot_id: slot, scheduled_at: v, collect_at: v })); }
    await deny("⑧ 하루 수집은 하루 한 건", { code: "23505", constraint: "schedule_occurrences_daily_once" }, async () => { for (const n of [1, 2]) { void n; await occ({ ...daily, scheduled_at: at("09:00"), collect_at: at("09:00") }); } });
    const collect = async (d: string) => (await db.query("INSERT INTO schedule_occurrences(seller_id,kind,scheduled_at,collect_at,revision) SELECT so_seller_id(),'daily_collect',x,x,0 FROM (SELECT ($1::date+time '09:00') AT TIME ZONE 'Asia/Seoul' x) q WHERE NOT so_has_dispatch_on(so_seller_id(),$1::date) ON CONFLICT DO NOTHING", [d])).rowCount;
    same("⑧ 발주가 있는 화요일 0, 없는 일요일 1, 두 번째는 0", [0, 1, 0], [await collect("2026-12-29"), await collect("2027-01-03"), await collect("2027-01-03")]);
    await db.query("ROLLBACK"); await begin(db, b); same("⑧ 발주 시각을 정하지 않은 판매자도 하루 한 번", [1, 0], [await collect("2026-12-29"), await collect("2026-12-29")]); ok("⑧ 발주 발생을 남기는 줄과 09:00 수집");
  }
  await db.query("ROLLBACK"); process.stdout.write(`발주 달력의 저장 ${t.total()}건 통과\n`);
} finally { await t.e.close(); }
