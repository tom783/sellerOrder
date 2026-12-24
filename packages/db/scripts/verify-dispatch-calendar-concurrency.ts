import assert from "node:assert/strict";
import type pg from "pg";
import { flush } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import { ALL, one, pid, stage, type Session } from "./dispatch-calendar-fixture.ts";

// T277-184 완료 기준 ②·④·⑤·⑧·⑩의 두 세션 시험(DB.md §27.2·§27.4·§27.6). 앞선 쪽의 잠금을 뒤가 실제로 기다린 것을 본 뒤 commit한다. 순서를 바꿔 둘 다 돈다. 격리 PG17 전용.
const t = await stage("calendarrace"), { db, app, rival, a, b, day, kst, same, ok, begin, race } = t;
const actor = { actor_type: "owner", actor_id: a.user };
const setup = async <T>(run: () => Promise<T>) => { await begin(app); const v = await run(); await app.query("COMMIT"); return v; };
/** 며칠을 쉬게 해 발주 시각이 넉넉히 뒤인 공급처와 그 발주서, 주문 하나 */
const scene = () => setup(async () => { const s = await t.supplier(app), h = await t.hours(app, { supplier_id: s }, [["16:00", ALL]]), o = await t.option(app, s); await t.rest(app, s, 0, 3); const x = await t.open(app, s, kst(4, "16:00")); return { s, h, o, x, i: await t.order(app, s, x, o.option) }; });
const sellers = async (c: pg.Client, source = "seller") => (await c.query("SELECT supplier_id s FROM supplier_dispatch_sources WHERE source=$1 ORDER BY 1", [source])).rows.map(r => r.s as string);
/** 두 순서로 돌린다. 이름은 앞선 쪽이다. */
async function both<A, B>(names: [string, string], make: () => Promise<{ x: (c: pg.Client) => Promise<A>; y: (c: pg.Client) => Promise<B>; check: (x: A, y: B, first: string) => Promise<void> }>) {
  for (const first of names) { const { x, y, check } = await make(); const r = first === names[0] ? await race(x, y) : await race(y, x); assert.equal(r.error, undefined, `${first} 먼저: ${r.error?.code} ${r.error?.message}`); await check((first === names[0] ? r.first : r.second) as A, (first === names[0] ? r.second : r.first) as B, first); ok(`${names.join(" ↔ ")}: ${first} 먼저`); }
}
/** 기다리지 않는 두 transaction을 겹친다. 잠금을 뺐을 때 틀린 결과가 나는지 보는 데만 쓴다. */
async function overlap(first: Session, second: Session, who = a) { await begin(app, who); await begin(rival, who); try { await first(app); await second(rival); await app.query("COMMIT"); await rival.query("COMMIT"); } finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); } }
/** 달력을 잠그지 않는 판. 시험하는 동안만 commit해 두고 되돌린다. */
async function unlocked(run: () => Promise<void>, name = "so_supplier_calendar_lock", from = "PERFORM public.so_lock_dispatch_calendar(false);", to = "") {
  const def = await one(db, "SELECT pg_get_functiondef($1::regproc)", [name]) as string, bare = def.replace(from, () => to); assert.equal(def.split(from).length, 2, from);
  await db.query(bare); try { await run(); } finally { await db.query(def); }
}
const clear = async () => { await setup(async () => { await t.retire(app, "supplier_closed_days", "scope<>'suppliers'", []); }); };
try {
  { // ⑤ 같은 시각의 차수를 두 세션이 함께 만들면 하나만 남는다
    const { s } = await scene(), at = kst(8, "16:00"), r = await race(c => t.open(c, s, at), c => t.open(c, s, at)); same("⑤ 뒤는 거부", ["23505", "purchase_orders_slot_once", 1], [r.error?.code, (r.error as { constraint?: string }).constraint, await one(db, "SELECT count(*)::int FROM purchase_orders WHERE supplier_id=$1 AND scheduled_at=$2", [s, at])]);
    const v = await scene(), again = await race(async c => { await t.release(c, v.x, v.i.item); await t.change41(c, v.x, actor); return t.open(c, v.s, kst(4, "16:00")); }, c => t.open(c, v.s, kst(4, "16:00"))); same("⑤ 41로 비운 시각을 함께 다시 열어도 하나", ["23505", 1], [again.error?.code, await one(db, "SELECT count(*)::int FROM purchase_orders WHERE supplier_id=$1 AND scheduled_at=$2 AND state='차수열림'", [v.s, kst(4, "16:00")])]); ok("⑤ 같은 시각을 두 세션이 함께 엶");
  }
  // ⑩ 설정 저장과 보내기, 파일 받기
  for (const kind of ["보내기", "발주 파일 받기"]) await both(["설정 저장", kind], async () => {
    const { s, x, i } = await scene();
    return { x: c => t.save(c, s, () => t.rest(c, s, 4)), y: async c => { const r = await t.press(c, s, x); if (r === "보냄" && kind !== "보내기") await t.receive(c, x); return r; }, check: async (moved, sent, first) => {
      if (first === "설정 저장") same(`${kind}: 옮겨진 것을 알고 보내지 않음`, [1, "취소됨", `${day(5)} 16:00`], [moved, sent, await t.where(i.item)]);
      else same(`${kind}: 보낸 발주서는 옮기지 않음`, [0, "보냄", kind === "보내기" ? "전송전확인" : "전달실패", x], [moved, sent, await t.state(x), await t.batchOf(i.item)]); } };
  });
  await both(["설정 저장", "새 주문 모으기"], async () => { const { s, o, i } = await scene(); return { x: c => t.save(c, s, () => t.rest(c, s, 4)), y: c => t.collect(c, s, o.option), check: async (_, n) => same("옛 주문과 새 주문이 같은 다음 발주에", [`${day(5)} 16:00`, `${day(5)} 16:00`], [await t.where(i.item), await t.where(n.item)]) }; });
  await both(["설정 저장", "보류 해제"], async () => {
    const { s, o, i } = await scene(), held = await setup(async () => { const k = await t.order(app, s, null, o.option); await t.move(app, k.run, "ORD-05"); return k; });
    return { x: c => t.save(c, s, () => t.rest(c, s, 4)), y: async c => { await t.lock(c, "suppliers", [s]); await t.lock(c, "order_items", [held.item]); await t.move(c, held.run, "ORD-06"); await t.place(c, s, await one(c, "SELECT so_order_dispatch_at(so_seller_id(),$1,NULL,clock_timestamp(),clock_timestamp())::text", [s]), held); }, check: async () => same("보류가 풀린 주문도 같은 다음 발주에, 줄은 하나", [`${day(5)} 16:00`, `${day(5)} 16:00`, 1], [await t.where(i.item), await t.where(held.item), await one(db, "SELECT count(*)::int FROM po_lines WHERE order_item_id=$1 AND ended_at IS NULL", [held.item])]) };
  });
  { // 두 공급처를 거꾸로 적은 두 저장: 공급처를 늘 id 순서로 잠가 교착이 없다
    const v = await scene(), w = await scene(), r = await race(c => t.save(c, [v.s, w.s], () => t.rest(c, v.s, 4)), c => t.save(c, [w.s, v.s], () => t.rest(c, w.s, 4))); same("⑩ 공급처를 거꾸로 적은 두 저장", [undefined, `${day(5)} 16:00`, `${day(5)} 16:00`], [r.error?.code, await t.where(v.i.item), await t.where(w.i.item)]); ok("⑩ 여러 공급처를 함께 저장");
  }
  { // ⑩ 모든 공급처의 쉬는 날과 새 공급처, 종류 변경, 보내기. 달력을 먼저 잠근다
    const holiday = (n: number) => async (c: pg.Client) => { await c.query("SELECT so_lock_dispatch_calendar(true)"); const list = await sellers(c); await t.save(c, list, () => t.closed(c, t.dates(n, n, { scope: "all_suppliers" }))); return list; };
    const born = async (c: pg.Client) => { const s = await t.supplier(c), o = await t.option(c, s); await t.hours(c, { supplier_id: s }, [["16:00", ALL]]); await t.rest(c, s, 0, 3); return { s, i: await t.collect(c, s, o.option) }; };
    await both(["모든 공급처의 쉬는 날", "새 공급처 만들기"], async () => { await clear(); return { x: holiday(4), y: born, check: async (list, n, first) => same("새 공급처의 주문도 쉬는 날에 나가지 않음", [first !== "모든 공급처의 쉬는 날", `${day(5)} 16:00`], [list.includes(n.s), await t.where(n.i.item)]) }; });
    // 변이: 새 공급처가 달력을 잠그지 않으면 서로를 못 봐 쉬는 날에 발주서가 남는다
    await clear(); await unlocked(async () => { for (const first of ["쉬는 날", "공급처"]) { let n: Awaited<ReturnType<typeof born>>; const make = async (c: pg.Client) => { n = await born(c); }; await overlap(...(first === "쉬는 날" ? [holiday(4), make] : [make, holiday(4)]) as [Session, Session]); same(`변이 달력 잠금 없음(${first} 먼저): 쉬는 날에 나갈 발주서가 남음`, `${day(4)} 16:00`, await t.where(n!.i.item)); await clear(); } }); process.stdout.write("변이 새 공급처의 달력 잠금: 틀린 결과가 저장됨\n");
    // 달력을 따로 잠그지 않고 쉬는 날부터 넣어도 쉬는 날의 trigger가 잠근다. 빼면 서로를 못 봐 쉬는 날에 발주서가 남는다
    const bare = async (c: pg.Client) => { await t.closed(c, t.dates(4, 4, { scope: "all_suppliers" })); const list = await sellers(c); await t.save(c, list); return list; };
    await both(["쉬는 날부터 넣는 저장", "새 공급처 만들기"], async () => { await clear(); return { x: bare, y: born, check: async (list, n, first) => same("쉬는 날을 넣는 순간부터 새 공급처가 기다림", [first === "새 공급처 만들기", `${day(5)} 16:00`], [list.includes(n.s), await t.where(n.i.item)]) }; });
    await clear(); await unlocked(async () => { let n: Awaited<ReturnType<typeof born>>; await overlap(bare, async c => { n = await born(c); }); same("변이 쉬는 날의 달력 잠금 없음: 쉬는 날에 나갈 발주서가 남음", `${day(4)} 16:00`, await t.where(n!.i.item)); await clear(); }, "so_dispatch_owner_guard", "IF NEW.scope<>'suppliers' THEN", "IF false THEN"); process.stdout.write("변이 쉬는 날의 달력 잠금: 틀린 결과가 저장됨\n");
    await both(["모든 공급처의 쉬는 날", "공급처 종류 변경"], async () => {
      await clear(); const s = await setup(async () => { const k = await t.supplier(app, "self"); return k; });
      return { x: holiday(4), y: async c => { await t.lock(c, "suppliers", [s]); await c.query("UPDATE suppliers SET kind='supplier' WHERE id=$1", [s]); await t.hours(c, { supplier_id: s }, [["16:00", ALL]]); await t.rest(c, s, 0, 3); return t.collect(c, s, (await t.option(c, s)).option); }, check: async (list, i, first) => same("종류를 바꾼 공급처에도 걸림", [first !== "모든 공급처의 쉬는 날", `${day(5)} 16:00`], [list.includes(s), await t.where(i.item)]) };
    });
    await both(["모든 공급처의 쉬는 날", "보내기"], async () => { await clear(); const v = await scene(); return { x: holiday(4), y: c => t.press(c, v.s, v.x), check: async (_, sent, first) => same("한쪽만 이김", first === "보내기" ? ["보냄", "전송전확인"] : ["취소됨", "취소됨"], [sent, await t.state(v.x)]) }; }); await clear();
  }
  { // ② 끝난 쉬는 날에 공급처를 더하지 않는다
    const make = () => setup(async () => { const s = await t.supplier(app), other = await t.supplier(app); return { s, other, k: await t.rest(app, s, 4) }; }), end = (k: string): Session => c => t.retire(c, "supplier_closed_days", "id=$1", [k]);
    const v = await make(), r = await race(end(v.k), c => t.target(c, v.k, v.other)); same("② 끝내는 쪽이 먼저면 대상 추가를 거부", ["23514", "끝난 쉬는 날에 공급처를 더하지 않음", 0], [r.error?.code, r.error?.message, await one(db, "SELECT count(*)::int FROM supplier_closed_day_targets WHERE closed_day_id=$1 AND supplier_id=$2", [v.k, v.other])]);
    const w = await make(), q = await race(c => t.target(c, w.k, w.other), end(w.k)); same("② 더하는 쪽이 먼저면 끝내는 쪽이 기다렸다가 함께 끝남", [undefined, 1, 0], [q.error?.code, q.second, await one(db, "SELECT count(*)::int FROM supplier_dispatch_closed_days WHERE closed_day_id=$1", [w.k])]); ok("② 끝난 쉬는 날과 대상 추가");
    // 두 화면에서 같은 쉬는 날을 고침: 뒤는 0행을 보고 새 행을 넣지 않는다
    const z = await scene(), k = await setup(() => t.rest(app, z.s, 6)), edit = (to: number) => async (c: pg.Client) => { await t.lock(c, "suppliers", [z.s]); if (!await t.retire(c, "supplier_closed_days", "id=$1", [k])) return "이미 바뀜"; await t.rest(c, z.s, to); return "저장"; }, e = await race(edit(7), edit(8)); await begin(app); same("⑩ 두 화면에서 같은 쉬는 날을 고침", ["저장", "이미 바뀜", [day(0), day(7)]], [e.first, e.second, (await t.uses(z.s, app)).closed]); await app.query("ROLLBACK"); ok("⑩ 두 화면에서 같은 쉬는 날을 고침");
  }
  { // ①④ 내 사업장: 변경 번호, 마지막 시각, 새 자체 출고
    const w = await setup(() => t.hours(app, { workplace: true }, [["10:00", ALL], ["16:00", ALL]])), revision = () => one(db, "SELECT revision::int FROM product_schedules WHERE id=$1", [w]) as Promise<number>; let was = 0;
    await both(["내 쉬는 날", "내 발주 시각"], async () => { was = await revision(); return { x: c => t.closed(c, t.dates(9, 9, { scope: "workplace" })), y: async c => { await t.retire(c, "schedule_slots", "schedule_id=$1 AND local_time='16:00'", [w]); await t.slot(c, w, ["16:00", ALL]); }, check: async () => same("④ 두 저장이 번호를 저마다 올림(쉬는 날 1, 줄 2)", was + 3, await revision()) }; });
    // 달력을 잡은 쉬는 날 저장과 줄 넣기: 줄도 달력부터 잡아 차례로 끝난다. 줄이 일정 행을 먼저 잡으면 서로를 기다려 교착이 난다
    const cross = async (time: string) => { await begin(app); await begin(rival); const p1 = await pid(app), p2 = await pid(rival); try {
      await app.query("SELECT so_lock_dispatch_calendar(true)"); const line = outcome((async () => { await t.slot(rival, w, [time, ALL]); await rival.query("COMMIT"); })()); await blocked(t.e.control, p2, p1);
      const rest = await outcome((async () => { await t.closed(app, t.dates(9, 9, { scope: "workplace" })); await app.query("COMMIT"); })()); if (rest.error) await app.query("ROLLBACK"); return [rest.error?.code, (await line).error?.code].filter(Boolean); } finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); } };
    same("④ 내 쉬는 날과 줄 넣기를 함께: 교착 없음", [], await cross("11:00")); await unlocked(async () => same("변이 줄의 달력 잠금 없음: 교착", ["40P01"], await cross("11:30")), "so_dispatch_owner_guard", "AND workplace) THEN PERFORM public.so_lock_dispatch_calendar(true); END IF;", "AND workplace) THEN NULL; END IF;"); process.stdout.write("변이 줄의 달력 잠금: 교착(40P01)\n"); await setup(async () => { await t.retire(app, "schedule_slots", "schedule_id=$1 AND local_time IN ('11:00','11:30')", [w]); }); ok("④ 내 쉬는 날과 줄 넣기");
    const off = (time: string): Session => c => c.query("UPDATE schedule_slots SET enabled=false WHERE schedule_id=$1 AND local_time=$2 AND retired_at IS NULL", [w, time]);
    for (const [x, y] of [["10:00", "16:00"], ["16:00", "10:00"]] as const) { const r = await race(off(x), off(y)); same("① 두 세션이 서로 다른 마지막 시각을 끔: 뒤는 commit에서 거부", ["23514", "등록한 발주 시각은 하나는 켜져 있어야 함", 1], [r.error?.code, r.error?.message, await one(db, "SELECT count(*)::int FROM schedule_slots WHERE schedule_id=$1 AND enabled AND retired_at IS NULL", [w])]); await setup(async () => { await t.enable(app, w, true); }); } ok("① 마지막 켜진 시각을 두 세션이 끔");
    await clear(); await setup(() => t.closed(app, t.dates(0, 3, { scope: "workplace" })));
    const born = async (c: pg.Client) => { const s = await t.supplier(c, "self"), o = await t.option(c, s); return { s, i: await t.collect(c, s, o.option) }; }, shut = (n: number) => async (c: pg.Client) => { await c.query("SELECT so_lock_dispatch_calendar(true)"); const list = await sellers(c, "workplace"); await t.save(c, list, () => t.closed(c, t.dates(n, n, { scope: "workplace" }))); return list; };
    let n = 4; await both(["내 쉬는 날", "새 자체 출고"], async () => ({ x: shut(n), y: born, check: async (list, v, first) => { same("⑩ 새 자체 출고의 주문도 쉬는 날에 나가지 않음", [first === "새 자체 출고", `${day(n + 1)} 10:00`], [list.includes(v.s), await t.where(v.i.item)]); n++; } }));
  }
  { // ⑧ 09:00 수집: 두 worker가 함께 돌아도 하루 한 건. 발주 시각이 없는 판매자
    const daily = (d: string) => (c: pg.Client) => c.query("INSERT INTO schedule_occurrences(seller_id,kind,scheduled_at,collect_at,revision) SELECT so_seller_id(),'daily_collect',t,t,0 FROM (SELECT ($1::date+time '09:00') AT TIME ZONE 'Asia/Seoul' t) x WHERE NOT so_has_dispatch_on(so_seller_id(),$1::date) ON CONFLICT DO NOTHING", [d]).then(r => r.rowCount), r = await race(daily(day(2)), daily(day(2)), b); same("⑧ 09:00 수집은 하루 한 건", [undefined, 1, 0], [r.error?.code, r.first, r.second]); ok("⑧ 09:00 수집을 두 worker가 함께 넣음");
  }
  await db.query("BEGIN"); await flush(db); await db.query("ROLLBACK"); process.stdout.write(`발주 달력 경합 ${t.total()}건 통과\n`);
} finally { await t.e.close(); }
