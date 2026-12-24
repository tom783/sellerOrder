import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { awayBench, begin, committed, kst, testClock, type Order, type Seller } from "./home-visit-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-186 마지막으로 홈을 연 때와 자리를 비운 동안의 안내(DB.md §28). 격리 PG17 전용.
const target = "20261224060000_seller_home_visits.sql";
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
// 계약 문서의 SQL을 그대로 실행한다. 변이는 조건 하나를 바꾸며 바꿀 자리가 하나가 아니면 멈춘다.
function documented(label: string, names: string[] = ["seller"], change?: [from: string, to: string]) {
  const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label);
  let source = found[1]!.split("\n```")[0]!;
  if (change) { assert.equal(source.split(change[0]).length, 2, `변이 위치 하나 필요: ${change[0]}`); source = source.replace(change[0], () => change[1]); }
  const text = source.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(names.includes(key), key); return `$${names.indexOf(key) + 1}`; });
  return (client: pg.Client, ...values: unknown[]) => client.query(text, values);
}
const openHome = documented("home-open"), countHome = documented("home-count"), confirmHome = documented("home-confirm", ["seller", "notice_day"]), readHome = documented("home-read");
type Visit = { last_opened_at: Date; period_start_at: Date | null; period_end_at: Date | null; sent_day_counts: number[] | null; shipped_day_counts: number[] | null; confirmed_at: Date | null; notice_day: string | null; notice_state: string };
const e = await environment("homevisit"), empty = await environment("homevisitempty");
const before = await mkdtemp(join(tmpdir(), "sellerorder-home-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-home-through-"));
const sum = (days: number[] | null) => days!.reduce((x, y) => x + y, 0);
const pass = (text: string) => process.stdout.write(`통과 ${text}\n`);
const structureSql = ["SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1", "SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2", "SELECT conrelid::regclass::text t,conname,pg_get_constraintdef(oid) def FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2", "SELECT relname,relacl::text,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace ORDER BY 1", "SELECT indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1", "SELECT tablename,policyname,roles::text,cmd,qual,with_check FROM pg_policies ORDER BY 1,2"];
const structure = async (client: pg.Client) => { const all = []; for (const sql of structureSql) all.push((await client.query(sql)).rows); return all; };
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) { await copyFile(`migrations/${file}`, join(through, file)); if (file < target) await copyFile(`migrations/${file}`, join(before, file)); }
  await e.migrate(before);
  const db = await e.client(), app = await e.client("sellerorder_app"), other = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a0 = await fixture(db), b0 = await fixture(db); await db.query("COMMIT");
  const bench = await awayBench(db, app), a: Seller = { ...a0, toss: await bench.tossSource(a0) }, b: Seller = { ...b0, toss: await bench.tossSource(b0) };
  // 직전 판에서 보낸 주문. upgrade 뒤에도 같은 문장으로 세어진다.
  const old = await committed(app, a, async () => { const o = await bench.order(app, a, kst("2026-01-01 09:00")); await bench.send(app, a, [o], kst("2026-01-06 10:00")); return o; });
  const previous = await structure(db); await e.migrate(through); await db.query(testClock);

  const read = async (who: Seller, now: Date, client = app) => committed(client, who, async () => (await readHome(client, who.seller)).rows[0] as Visit | undefined, now);
  const open = async (who: Seller, now: Date, client = app) => { await committed(client, who, () => openHome(client, who.seller), now); return (await read(who, now, client))!; };
  const count = (who: Seller, now: Date, client = app, statement = countHome) => committed(client, who, async () => (await statement(client, who.seller)).rowCount, now);
  const confirm = (who: Seller, day: string | null, now: Date, client = app) => committed(client, who, async () => (await confirmHome(client, who.seller, day)).rowCount, now);
  const reset = () => db.query("DELETE FROM seller_home_visits");
  const period = (v: Visit) => [v.period_start_at, v.period_end_at];
  const upgraded = await (async () => { await open(a, kst("2026-01-05 09:00")); const now = kst("2026-01-08 09:00"); await open(a, now); await count(a, now); return (await read(a, now))!; })();
  assert.deepEqual(upgraded.sent_day_counts, [0, 0, 0, 0, 0, 1, 0, 0], "직전 판에서 보낸 주문"); assert(old.item);

  // HV01: 여는 날에 따라 안내의 기간이 생기는지. 앞은 마지막으로 연 때, 뒤는 지금이다.
  const opens: [label: string, last: string, now: string, away: boolean][] = [
    ["같은 날", "2025-12-24 00:00", "2025-12-24 23:59", false], ["어제", "2025-12-23 23:50", "2025-12-24 08:00", false], ["어제 자정 바로 뒤", "2025-12-23 00:00", "2025-12-24 23:59", false],
    ["그제 자정 바로 앞", "2025-12-22 23:59:59.999", "2025-12-24 00:00", true], ["24시간 조금 넘었지만 날짜로 이틀", "2025-12-22 23:50", "2025-12-24 00:10", true], ["금요일 뒤 월요일", "2025-12-19 18:00", "2025-12-22 09:00", true], ["일요일에 연 월요일", "2025-12-21 22:00", "2025-12-22 09:00", false],
    ["해가 바뀜", "2025-12-30 09:00", "2026-01-01 09:00", true], ["UTC로는 하루 차이", "2025-12-22 08:00", "2025-12-24 08:00", true], ["UTC로는 이틀 차이", "2025-12-23 08:00", "2025-12-24 10:00", false], ["몇 달", "2025-05-01 09:00", "2025-12-24 09:00", true]];
  for (const [label, last, now, away] of opens) {
    await reset(); const first = await open(a, kst(last)); assert.deepEqual([...period(first), first.notice_state, first.last_opened_at], [null, null, "안내없음", kst(last)], `${label}: 처음 엶`);
    const next = await open(a, kst(now)); assert.deepEqual(period(next), away ? [kst(last), kst(now)] : [null, null], label);
    assert.deepEqual([next.last_opened_at, next.notice_state], [kst(now), away ? "세지못함" : "안내없음"], label);
  }
  pass(`HV01 처음 여는 판매자는 안내 없음, 마지막으로 연 날이 그제 이전일 때만 [앞의 마지막으로 연 때, 지금) 기간이 생김: 날짜 경우 ${opens.length}가지`);

  // HV02: 24일 14:20 안내, 17:00 다시 엶, 27일 09:00 엶(SCN-AWAY-05). 확인한 때와 하지 않은 때.
  const start = kst("2025-12-21 18:30"), shown = kst("2025-12-24 14:20"), again = kst("2025-12-24 17:00");
  await committed(app, a, async () => { const o = await bench.order(app, a, kst("2025-12-20 09:00")); await bench.send(app, a, [o], kst("2025-12-22 10:00")); });
  for (const confirmed of [false, true]) {
    await reset(); await open(a, start); await open(a, shown); assert.equal(await count(a, shown), 1);
    const notice = (await read(a, shown))!; assert.deepEqual([...period(notice), notice.notice_state, notice.notice_day], [start, shown, "안내중", "2025-12-24"]);
    const pressed = kst("2025-12-24 15:00"); if (confirmed) assert.equal(await confirm(a, "2025-12-24", pressed), 1);
    const reopened = await open(a, again, other);
    assert.deepEqual({ ...reopened, last_opened_at: null }, { ...notice, last_opened_at: null, confirmed_at: confirmed ? pressed : null, notice_state: confirmed ? "안내없음" : "안내중" }); assert.deepEqual(reopened.last_opened_at, again);
    assert.equal((await read(a, kst("2025-12-24 23:59:59.999")))!.notice_state, confirmed ? "안내없음" : "안내중"); assert.equal((await read(a, kst("2025-12-25 00:00")))!.notice_state, "안내없음", "날이 바뀌면 끝난 것으로 읽음");
    const later = kst("2025-12-27 09:00"), next = await open(a, later);
    assert.deepEqual([...period(next), next.sent_day_counts, next.shipped_day_counts, next.confirmed_at, next.notice_state, next.notice_day], [again, later, null, null, null, "세지못함", "2025-12-27"]);
  }
  await reset(); await open(a, start); await open(a, shown); await count(a, shown); const nextDay = await open(a, kst("2025-12-25 09:00")); assert.deepEqual([...period(nextDay), nextDay.notice_state], [start, shown, "안내없음"], "확인하지 않고 다음 날 엶");
  pass("HV02 같은 날 다른 기기로 다시 열어도 기간·숫자·확인은 그대로이고 마지막으로 연 때만 바뀜, 24일 17:00부터 27일 09:00까지의 새 기간은 앞 안내와 잇지 않음, 날이 바뀌면 정리 없이 끝난 것으로 읽음");

  // HV03: 확인은 오늘 뜬 그 안내에만 적힌다.
  await reset(); await open(a, start); await open(a, shown); assert.equal(await confirm(a, "2025-12-24", shown), 0, "세지 못한 안내"); await count(a, shown);
  for (const day of ["2025-12-23", "2025-12-25", null]) assert.equal(await confirm(a, day, shown), 0, String(day));
  const p1 = kst("2025-12-24 14:21"), p2 = kst("2025-12-24 14:30"); assert.equal(await confirm(a, "2025-12-24", p1), 1); assert.equal(await confirm(a, "2025-12-24", p2, other), 1); assert.deepEqual((await read(a, p2))!.confirmed_at, p1, "처음 확인한 때");
  await reset(); await open(a, start); await open(a, shown); await count(a, shown); assert.equal(await confirm(a, "2025-12-24", kst("2025-12-25 00:00")), 0, "자정 뒤의 확인"); assert.equal(await confirm(a, "2025-12-24", kst("2025-12-24 23:59:59.999")), 1);
  await reset(); await open(a, start); await open(a, shown); await count(a, shown); const fresh = kst("2025-12-27 09:00"); await open(a, fresh); await count(a, fresh);
  assert.equal(await confirm(a, "2025-12-24", fresh), 0, "앞 안내를 켜 둔 화면"); assert.equal((await read(a, fresh))!.confirmed_at, null);
  assert.equal(await confirm(a, "2025-12-24", fresh, app), 0); assert.equal(await confirm(b, "2025-12-27", fresh), 0, "다른 판매자");
  pass("HV03 두 번 확인해도 처음 확인한 때 유지, 앞 안내를 켜 둔 화면의 확인·자정 뒤의 확인·세지 못한 안내의 확인은 0행");

  // HV04: 두 세션을 실제로 부딪힌다. 앞 세션의 transaction이 열려 있어 뒤 세션이 기다린다.
  const pid = async (client: pg.Client) => (await client.query("SELECT pg_backend_pid() pid")).rows[0].pid as number, appPid = await pid(app), otherPid = await pid(other);
  type Act = [run: (client: pg.Client) => Promise<unknown>, now: Date];
  async function race(prepare: () => Promise<unknown>, first: Act, second: Act, waits = true) {
    await reset(); await prepare(); await begin(app, a, first[1]); await first[0](app); await begin(other, a, second[1]);
    const waiting = second[0](other); if (waits) await blocked(db, otherPid, appPid); else await waiting; await app.query("COMMIT"); await waiting; await other.query("COMMIT");
    return (await read(a, new Date(Math.max(first[1].getTime(), second[1].getTime()))))!;
  }
  const o = (client: pg.Client) => openHome(client, a.seller), k = (client: pg.Client) => confirmHome(client, a.seller, "2025-12-24"), n = (client: pg.Client) => countHome(client, a.seller);
  const t = (ms: number) => new Date(shown.getTime() + ms), away = () => open(a, start), noticed = async () => { await away(); await open(a, shown); await count(a, shown); };
  let r = await race(async () => undefined, [o, t(0)], [o, t(5)]); assert.deepEqual([r.last_opened_at, ...period(r)], [t(5), null, null], "두 기기가 가입 뒤 처음 엶");
  r = await race(away, [o, t(0)], [o, t(5)]); assert.deepEqual([r.last_opened_at, ...period(r)], [t(5), start, t(0)], "비운 뒤 두 기기가 동시에 엶");
  r = await race(away, [o, t(5)], [o, t(0)]); assert.deepEqual([r.last_opened_at, ...period(r)], [t(5), start, t(5)], "먼저 누른 요청이 늦게 저장됨");
  for (const [label, first, second] of [["확인 뒤 열기", [k, t(10)], [o, t(20)]], ["열기 뒤 확인", [o, t(10)], [k, t(20)]]] as [string, Act, Act][]) { r = await race(noticed, first, second); assert.deepEqual([r.last_opened_at, ...period(r), r.confirmed_at, r.notice_state], [first[0] === o ? t(10) : t(20), start, t(0), first[0] === k ? t(10) : t(20), "안내없음"], label); }
  r = await race(noticed, [k, t(10)], [k, t(20)]); assert.deepEqual(r.confirmed_at, t(10), "확인 두 번");
  r = await race(async () => { await away(); await open(a, shown); }, [n, t(10)], [n, t(20)]); assert.deepEqual([sum(r.sent_day_counts), r.notice_state], [1, "안내중"], "두 기기가 동시에 셈");
  // 앞 안내의 확인은 날이 바뀌어 맞는 행이 없으므로 기다리지도 않고, 새 기간은 확인되지 않는다.
  const back = kst("2025-12-27 09:00"); r = await race(noticed, [o, back], [k, back], false); assert.deepEqual([...period(r), r.confirmed_at], [shown, back, null], "새 기간을 여는 중에 온 앞 안내의 확인");
  // 한국 자정 바로 앞뒤. 어느 쪽이 먼저 저장돼도 기간이 다시 만들어지지 않는다.
  const eve = kst("2025-12-24 23:59:59.990"), dawn = kst("2025-12-25 00:00:00.010");
  r = await race(away, [o, eve], [o, dawn]); assert.deepEqual([r.last_opened_at, ...period(r), r.notice_state], [dawn, start, eve, "안내없음"], "자정 앞이 먼저");
  r = await race(away, [o, dawn], [o, eve]); assert.deepEqual([r.last_opened_at, ...period(r), r.notice_state], [dawn, start, dawn, "세지못함"], "자정 뒤가 먼저");
  // 옛 시각을 든 요청. now()를 쓰는 변이는 잠금을 기다린 transaction의 시작 시각을 적는다.
  await reset(); await open(a, start); await open(a, shown); r = await open(a, kst("2025-12-23 10:00")); assert.deepEqual([r.last_opened_at, ...period(r)], [shown, start, shown], "늦게 도착한 옛 요청");
  await reset(); await begin(app, a); await app.query("SELECT now()"); await db.query("SELECT pg_sleep(0.02)"); await begin(other, a); await openHome(other, a.seller); await other.query("COMMIT");
  const newer = (await db.query("SELECT last_opened_at FROM seller_home_visits")).rows[0].last_opened_at as Date, began = (await app.query("SELECT now() at")).rows[0].at as Date; assert(began < newer);
  await openHome(app, a.seller); await app.query("COMMIT"); assert((await db.query("SELECT last_opened_at>=$1 ok FROM seller_home_visits", [newer])).rows[0].ok, "먼저 시작한 transaction이 나중에 엶");
  const regress = documented("home-open", ["seller"], ["greatest(v.last_opened_at, excluded.last_opened_at)", "excluded.last_opened_at"]);
  await reset(); await open(a, shown); await committed(app, a, () => regress(app, a.seller), start); assert.deepEqual((await read(a, shown))!.last_opened_at, start, "greatest를 빼면 뒤로 감");
  pass("HV04 두 세션 경합 10가지(처음 열기, 비운 뒤 열기, 열기와 확인 두 순서, 확인 두 번, 세기 두 번, 새 기간과 앞 안내의 확인, 자정 앞뒤 두 순서), 늦은 옛 요청에도 마지막으로 연 때가 뒤로 가지 않음");

  // HV05: 세는 것과 빼는 것. 경우마다 열흘씩 떨어진 창을 쓴다. 비움은 0일 18:30, 다시 엶은 3일 14:20이다.
  const auto = ["TRN-PO-01", "TRN-PO-03", "TRN-PO-06"], label = ["송장:trade_link", "TRN-ORD-10"], up = [...label, "TRN-ORD-20", "TRN-ORD-24"];
  type Time = (day: number, clock: string) => Date;
  type Fact = { label: string; want: [sent: number, shipped: number]; build: (at: Time) => Promise<unknown>; since?: Date; until?: Date };
  const tx = <T>(run: () => Promise<T>) => committed(app, a, run);
  const make = (at: Date, source?: string) => tx(() => bench.order(app, a, at, source)), send = (x: Order[], at: Date, path?: string[], more?: Record<string, unknown>) => tx(() => bench.send(app, a, x, at, path, more)), ship = (x: Order, at: Date, path?: string[]) => tx(() => bench.ship(app, a, x, at, path));
  const more = (batch: string, x: Order[], at: Date, path: string[]) => tx(() => bench.advance(app, a, batch, x, at, path)), reopen = (x: Order, at: Date) => tx(() => bench.reopen(app, a, x, at));
  const facts: Fact[] = [
    { label: "저절로 보내고 송장도 저절로 올라감", want: [1, 1], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00")); await ship(x, at(2, "10:00")); } },
    { label: "한 차수에 상품주문 셋(수량은 세지 않음)", want: [3, 0], build: async at => send([await make(at(0, "09:00")), await make(at(0, "09:00")), await make(at(0, "09:00"))], at(1, "10:00")) },
    { label: "비우기 전에 보낸 주문의 송장", want: [0, 1], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00")); } },
    { label: "보낸 뒤 취소됨", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00")); await tx(async () => { for (const step of ["TRN-ORD-12", "TRN-ORD-14"]) await bench.w.move(app, a, x.run, step, at(1, "12:00")); }); } },
    { label: "품절 뒤 다른 차수로 저절로 다시 보냄", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00")); await reopen(x, at(1, "12:00")); await send([x], at(2, "10:00"), auto, { supplier_id: a.secondSupplier }); } },
    { label: "비우기 전에 처음 보내고 비운 동안 다시 보냄", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await reopen(x, at(0, "12:00")); await send([x], at(1, "10:00"), auto, { supplier_id: a.secondSupplier }); } },
    { label: "무응답 뒤 같은 차수를 판매자가 다시 보냄(전달 시각이 바뀜)", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")), c = await send([x], at(1, "10:00")); await more(c, [x], at(2, "10:00"), ["TRN-PO-12", "TRN-PO-14!", "TRN-PO-06"]); } },
    { label: "재발송 이행까지 보내고 올림", want: [1, 1], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "09:00")); await ship(x, at(1, "10:00")); const y = await tx(() => bench.replacement(app, a, x, at(2, "09:00"))); await send([y], at(2, "10:00")); await ship(y, at(2, "11:00")); } },
    { label: "지금 발주(자동 공급처)", want: [0, 0], build: async at => send([await make(at(0, "09:00"))], at(1, "10:00"), ["TRN-PO-01!", "TRN-PO-03", "TRN-PO-06"]) },
    { label: "검토 후 전송", want: [0, 0], build: async at => send([await make(at(0, "09:00"))], at(1, "10:00"), ["TRN-PO-01", "TRN-PO-02", "TRN-PO-04!", "TRN-PO-06"], { mode_snapshot: "review" }) },
    { label: "검토 후 전송 차수는 행위자를 잘못 적어도 세지 않음", want: [0, 0], build: async at => send([await make(at(0, "09:00"))], at(1, "10:00"), ["TRN-PO-01", "TRN-PO-02", "TRN-PO-04", "TRN-PO-06"], { mode_snapshot: "review" }) },
    { label: "저절로 보내다 실패한 뒤 판매자가 다시 보냄", want: [0, 0], build: async at => send([await make(at(0, "09:00"))], at(1, "10:00"), ["TRN-PO-01", "TRN-PO-03", "TRN-PO-07", "TRN-PO-08!", "TRN-PO-06"]) },
    { label: "저절로 보내다 실패한 채 끝남", want: [0, 0], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00"), ["TRN-PO-01", "TRN-PO-03", "TRN-PO-07"]); } },
    { label: "파일로 전함", want: [0, 0], build: async at => send([await make(at(0, "09:00"))], at(1, "10:00"), ["TRN-PO-01", "TRN-PO-03", "TRN-PO-07", "TRN-PO-17!"], { channel_snapshot: "manual" }) },
    { label: "연결되지 않은 경로의 자동 차수", want: [0, 0], build: async at => send([await make(at(0, "09:00"))], at(1, "10:00"), auto, { channel_snapshot: "portal" }) },
    { label: "처음은 판매자가 눌러 보내고 나중에 저절로 다시 나감", want: [0, 0], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00"), ["TRN-PO-01!", "TRN-PO-03", "TRN-PO-06"]); await reopen(x, at(1, "12:00")); await send([x], at(2, "10:00"), auto, { supplier_id: a.secondSupplier }); } },
    { label: "처음은 저절로, 나중에 판매자가 눌러 다시 보냄", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00")); await reopen(x, at(1, "12:00")); await send([x], at(2, "10:00"), ["TRN-PO-01!", "TRN-PO-03", "TRN-PO-06"], { supplier_id: a.secondSupplier }); } },
    { label: "올렸지만 아직 확인하지 못함", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20", "TRN-ORD-25"]); } },
    { label: "확인하지 못했다가 비운 동안 재조회로 확인", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(0, "11:00"), [...label, "TRN-ORD-20", "TRN-ORD-25"]); await ship(x, at(2, "10:00"), ["TRN-ORD-27"]); } },
    { label: "이미 반영됐다고 판매자가 확인함", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20", "TRN-ORD-25", "TRN-ORD-27!"]); } },
    { label: "판매자가 다시 반영을 누름", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20", "TRN-ORD-25", "TRN-ORD-26!", "TRN-ORD-24"]); } },
    { label: "판매자가 클레임 거부를 확인하고 올림", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-21!", "TRN-ORD-24"]); } },
    { label: "판매자가 직접 넣은 송장", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), ["송장:seller", "TRN-ORD-10!", "TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "판매자가 올린 회신 파일의 송장", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), ["송장:file", "TRN-ORD-10!", "TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "공급사 송장이 틀려 공급사가 고쳐 올림", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-22", "송장:trade_link", "TRN-ORD-23", "TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "공급사 송장이 틀려 판매자가 고쳐 올림", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-22", "송장:seller", "TRN-ORD-23!", "TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "판매자가 넣은 송장이 틀려 공급사가 고치고 처음 확인됨", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), ["송장:seller", "TRN-ORD-10!", "TRN-ORD-22", "송장:trade_link", "TRN-ORD-23", "TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "확인한 뒤 판매자가 송장을 고침", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00")); await ship(x, at(2, "10:00"), ["송장:seller"]); } },
    { label: "처음은 직접 넣은 송장으로 확인되고 재발송이 저절로 확인됨", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), ["송장:seller", "TRN-ORD-10!", "TRN-ORD-20", "TRN-ORD-24"]); const y = await tx(() => bench.replacement(app, a, x, at(2, "09:00"))); await send([y], at(2, "10:00")); await ship(y, at(2, "11:00")); } },
    { label: "올릴 판매처가 없는 직접 입력 주문", want: [1, 0], build: async at => { const x = await make(at(0, "09:00"), a.source); await send([x], at(1, "10:00")); await ship(x, at(2, "10:00"), up); } },
    { label: "자체 출고", want: [0, 0], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00"), ["TRN-PO-01", "TRN-PO-30"], { channel_snapshot: "self" }); await tx(() => bench.w.move(app, a, x.run, "TRN-ORD-37", at(1, "10:00"))); await ship(x, at(1, "11:00"), ["송장:seller", "TRN-ORD-11!", "TRN-ORD-20", "TRN-ORD-24"]); } },
    // 기획 답 R313의 갈래
    { label: "공급처가 받은 발주 화면에서 파일로 올린 송장", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")), y = await make(at(0, "08:00")); await send([x, y], at(0, "10:00")); await ship(x, at(1, "10:00")); await ship(y, at(1, "10:00"), ["송장:file", "TRN-ORD-10!", "TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "클레임 보류가 정기 조회로 풀려 올라감", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), label); await tx(() => bench.hold(app, a, x, at(1, "11:00"))); await ship(x, at(1, "12:00"), ["TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "지금 확인을 눌렀지만 보류가 유지되고 정기 조회로 풀려 올라감", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), label); await tx(() => bench.hold(app, a, x, at(1, "11:00"), true)); await ship(x, at(1, "12:00"), ["TRN-ORD-20", "TRN-ORD-24"]); } },
    { label: "지금 확인으로 올라간 것을 시스템이 적음", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-21", "TRN-ORD-24"]); } },
    { label: "판매자가 반영을 눌러 시작함(TRN-ORD-20)", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20!", "TRN-ORD-24"]); } },
    { label: "결과를 몰랐다가 시스템이 스스로 다시 조회해 확인(TRN-JOB-16)", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20"]); await tx(() => bench.job(app, a, x, at(1, "11:00"), ["TRN-JOB-01", "TRN-JOB-15", "TRN-JOB-16"])); await ship(x, at(1, "11:00"), ["TRN-ORD-24"]); } },
    { label: "결과를 몰랐다가 판매자가 누른 재조회가 확인(TRN-ORD-24)", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20"]); await tx(() => bench.job(app, a, x, at(1, "11:00"), ["TRN-JOB-01", "TRN-JOB-15", "TRN-JOB-16!"])); await ship(x, at(1, "11:00"), ["TRN-ORD-24!"]); } },
    { label: "결과를 몰랐다가 시스템이 한 번 더 올림(TRN-JOB-17)", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20"]); await tx(() => bench.job(app, a, x, at(1, "11:00"), ["TRN-JOB-01", "TRN-JOB-15", "TRN-JOB-17", "TRN-JOB-07"])); await ship(x, at(1, "11:00"), ["TRN-ORD-24"]); } },
    { label: "다시 반영을 누른 뒤 이미 반영돼 있었음이 드러남", want: [0, 0], build: async at => { const x = await make(at(0, "08:00")); await send([x], at(0, "10:00")); await ship(x, at(1, "10:00"), [...label, "TRN-ORD-20", "TRN-ORD-25", "TRN-ORD-26!", "TRN-ORD-25", "TRN-ORD-27"]); } },
    { label: "지금 발주를 눌렀지만 재확인에서 모두 빠지고 다음 자동 차수로 처음 나감", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")), c = await send([x], at(1, "10:00"), ["TRN-PO-01!"]); await tx(async () => { await bench.exclude(app, a, c, x, at(1, "10:00")); await bench.advance(app, a, c, [], at(1, "10:00"), ["TRN-PO-15"]); await bench.release(app, x, at(1, "10:00")); }); await send([x], at(2, "10:00")); } },
    { label: "지금 발주에서 한 주문만 빠지고 다음 자동 차수로 처음 나감", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")), y = await make(at(0, "09:00")), c = await send([x, y], at(1, "10:00"), ["TRN-PO-01!"]); await tx(() => bench.exclude(app, a, c, y, at(1, "10:00"))); await more(c, [x], at(1, "10:00"), ["TRN-PO-03", "TRN-PO-06"]); await tx(() => bench.release(app, y, at(1, "10:00"))); await send([y], at(2, "10:00")); } },
    { label: "지금 발주를 눌렀지만 전달하지 못하고 다음 자동 차수로 처음 나감", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")); await send([x], at(1, "10:00"), ["TRN-PO-01!", "TRN-PO-03", "TRN-PO-07"]); await tx(() => bench.release(app, x, at(1, "11:00"))); await send([x], at(2, "10:00")); } },
    { label: "확인 없이 보내기로 자동 차수에 들어가 나감", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")), c = await send([x], at(1, "10:00"), ["TRN-PO-01"]); await tx(() => bench.exclude(app, a, c, x, at(1, "10:00"), true)); await more(c, [x], at(1, "10:00"), ["TRN-PO-03", "TRN-PO-06"]); } },
    { label: "확인 없이 보내기가 하나 든 자동 차수의 3건", want: [3, 0], build: async at => { const x = [await make(at(0, "09:00")), await make(at(0, "09:00")), await make(at(0, "09:00"))], c = await send(x, at(1, "10:00"), ["TRN-PO-01"]); await tx(() => bench.exclude(app, a, c, x[1]!, at(1, "10:00"), true)); await more(c, x, at(1, "10:00"), ["TRN-PO-03", "TRN-PO-06"]); } },
    { label: "판매자가 이대로 보내기를 눌렀지만 상태가 그대로인 자동 차수(TRN-PO-31)", want: [1, 0], build: async at => send([await make(at(0, "09:00"))], at(1, "10:00"), ["TRN-PO-31!", ...auto]) },
    { label: "확인 없이 보내기가 자동 차수가 나간 뒤라 지금 발주가 됨", want: [1, 0], build: async at => { const x = await make(at(0, "09:00")), y = await make(at(0, "09:00")), c = await send([x, y], at(1, "10:00"), ["TRN-PO-01"]); await tx(() => bench.exclude(app, a, c, y, at(1, "10:00"))); await more(c, [x], at(1, "10:00"), ["TRN-PO-03", "TRN-PO-06"]); await tx(() => bench.release(app, y, at(1, "11:00"))); await send([y], at(1, "11:00"), ["TRN-PO-01!", "TRN-PO-03", "TRN-PO-06"]); } },
    { label: "올린 송장도 기간 시작과 같은 시각은 넣고 끝과 같은 시각은 넣지 않음", want: [0, 1], build: async at => { const x = await make(at(0, "08:00")), y = await make(at(0, "08:00")); await send([x, y], at(0, "10:00")); await ship(x, at(0, "18:30")); await ship(y, at(3, "14:20")); } },
    { label: "기간 시작과 같은 시각은 넣고 끝과 같은 시각은 넣지 않음", want: [1, 0], build: async at => { await send([await make(at(0, "09:00"))], at(0, "18:30")); await send([await make(at(0, "09:00"))], at(3, "14:20")); } },
  ];
  // TRN-PO-31은 기획에 있지만 아직 전이 표에 없다. 이 시험 DB에만 넣고 HV13 전에 되돌린다.
  const rulesBody = (await db.query("SELECT pg_get_functiondef('so_transition_rules()'::regprocedure) body")).rows[0].body as string, withPo31 = rulesBody.replace("VALUES", () => "VALUES ('TRN-PO-31','batch','차수열림','차수열림','purchase_orders','state','batch_id'),");
  assert(!rulesBody.includes("'TRN-PO-31'"), "전이 표에 생겼으면 이 준비를 지운다"); assert.notEqual(withPo31, rulesBody); await db.query(withPo31); await bench.w.load();
  const origin = kst("2025-01-01 00:00").getTime();
  for (const [i, f] of facts.entries()) {
    const at: Time = (day, clock) => new Date(origin + (i * 10 + day) * 86400000 + (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))) * 60000);
    f.since = at(0, "18:30"); f.until = at(3, "14:20"); await f.build(at);
  }
  const counted = async (f: Fact, statement = countHome) => { await db.query("INSERT INTO seller_home_visits AS v(seller_id,last_opened_at,period_start_at,period_end_at) VALUES($1,$3,$2,$3) ON CONFLICT(seller_id) DO UPDATE SET (last_opened_at,period_start_at,period_end_at,sent_day_counts,shipped_day_counts)=($3,$2,$3,NULL,NULL)", [a.seller, f.since, f.until]); assert.equal(await count(a, f.until!, app, statement), 1); const v = (await read(a, f.until!))!; return [sum(v.sent_day_counts), sum(v.shipped_day_counts)]; };
  await db.query("ANALYZE"); // 통계가 없으면 세는 문장이 느린 계획을 골라 변이 시험이 길어진다.
  await reset(); for (const f of facts) assert.deepEqual(await counted(f), f.want, f.label);
  pass(`HV05 세는 것과 빼는 것 ${facts.length}가지: 상품주문마다 처음 한 번, 판매자가 누른 것·파일·실패·자체 출고·직접 넣은 송장·직접 입력 주문은 뺌`);

  // HV06: 세는 문장에서 조건을 하나씩 바꾸면 적어도 한 경우의 숫자가 틀린다.
  const mutations: [label: string, from: string, to: string][] = [
    ["보낸 주문의 처음", "e0.transition_id = 'TRN-ORD-08'", "false"], ["자동 차수", "b.mode_snapshot = 'automatic'", "true"], ["연결된 공급처", "b.channel_snapshot = 'trade_link'", "true"], ["같은 transaction의 전달", " AND d.transaction_id = e.transaction_id", ""], ["판매자가 누름", "o.actor_type = 'owner'", "false"], ["누른 때가 전달 앞", " AND o.aggregate_version <= d.aggregate_version", ""],
    ["기간 시작 포함(보낸 주문)", "e.transition_id = 'TRN-ORD-08'\n   AND e.occurred_at >= p.since", "e.transition_id = 'TRN-ORD-08'\n   AND e.occurred_at > p.since"], ["기간 끝 미포함(보낸 주문)", "e.occurred_at < p.until\n  JOIN", "e.occurred_at <= p.until\n  JOIN"],
    ["기간 시작 포함(올린 송장)", ">= p.since AND e.occurred_at < p.until AND e.actor_type", "> p.since AND e.occurred_at < p.until AND e.actor_type"], ["기간 끝 미포함(올린 송장)", "< p.until AND e.actor_type", "<= p.until AND e.actor_type"], ["상태가 그대로인 전이", "o.from_state <> o.to_state", "true"],
    ["판매자 확인 제외", " AND e.actor_type <> 'owner'", ""], ["직접 입력 주문", " AND c.kind <> 'manual'", ""], ["발송처리의 처음", "e0.to_state = '발송처리완료'", "false"], ["저절로 시작한 올리기", "up.transition_id = 'TRN-ORD-20'", "true"], ["올리기를 판매자가 누름", " AND up.actor_type <> 'owner'", ""], ["올릴 때의 송장", " AND s.created_at <= up.recorded_at", ""], ["송장 출처", "AND s.source IN ('trade_link', 'portal', 'platform')", ""]];
  for (const [name, from, to] of mutations) { const changed = documented("home-count", ["seller"], [from, to]); let wrong = ""; for (const f of facts) if (String(await counted(f, changed)) !== String(f.want)) { wrong = f.label; break; } assert(wrong, `${name}: 빼도 달라지는 경우가 없음`); process.stdout.write(`  변이 ${name}: 틀리는 경우 = ${wrong}
`); }
  pass(`HV06 세는 조건 ${mutations.length}개를 하나씩 바꾸면 HV05가 실패함`);

  // HV07: 날짜별 칸. 12월 1일에 보고 24일에 열면 18~24일이 하루씩, 그 앞이 한 칸이다(SCN-AWAY-03).
  const bucket = async (who: Seller, at: string, n: number) => committed(app, who, async () => { const list = []; for (let i = 0; i < n; i++) list.push(await bench.order(app, who, kst("2025-11-01 09:00"))); await bench.send(app, who, list, kst(at)); return list; });
  await bucket(b, "2025-12-01 08:59", 1); await bucket(b, "2025-12-01 09:00", 1); await bucket(b, "2025-12-17 23:59:59.999", 2); const eighteenth = await bucket(b, "2025-12-18 00:00", 3); await bucket(b, "2025-12-23 23:59:59.999", 4); await bucket(b, "2025-12-24 00:00", 5); await bucket(b, "2025-12-24 14:19:59.999", 1); await bucket(b, "2025-12-24 14:20", 7); await bucket(b, "2025-12-24 16:00", 1);
  for (const [i, x] of eighteenth.entries()) await committed(app, b, () => bench.ship(app, b, x, kst(i ? "2025-12-20 00:00" : "2025-12-19 23:59:59.999")));
  await reset(); await open(b, kst("2025-12-01 09:00")); await open(b, shown); await count(b, shown); const month = (await read(b, shown))!;
  assert.deepEqual([month.sent_day_counts, month.shipped_day_counts], [[3, 3, 0, 0, 0, 0, 4, 6], [0, 0, 1, 2, 0, 0, 0, 0]]);
  // 이어지는 두 기간의 경계(14:20)에 걸린 7건은 뒤 기간에만 있다. 같은 날 다시 연 적이 없으면 두 기간이 맞닿는다.
  const nextOpen = kst("2025-12-26 09:00"); await open(b, nextOpen); await count(b, nextOpen); assert.deepEqual((await read(b, nextOpen))!.sent_day_counts, [0, 0, 0, 0, 0, 8, 0, 0]);
  pass("HV07 날짜별 8칸은 한국 날짜로 나뉘고 합이 제목의 수와 같음, 맞닿은 두 기간의 경계 시각은 뒤 기간에 한 번만 셈");

  // HV08: 세지 못함과 0건, 그리고 처음 정한 기간으로 다시 세기(SCN-AWAY-04).
  const bare = kst("2024-03-04 09:00"), bareNow = kst("2024-03-08 09:00"); await reset(); await open(a, bare); await open(a, bareNow); assert.equal((await read(a, bareNow))!.notice_state, "세지못함");
  await count(a, bareNow); const zero = (await read(a, bareNow))!; assert.deepEqual([zero.sent_day_counts, zero.shipped_day_counts, zero.notice_state], [Array(8).fill(0), Array(8).fill(0), "안내없음"]);
  await reset(); await open(b, kst("2025-12-21 18:30")); await open(b, shown);
  await db.query("BEGIN; LOCK TABLE state_events IN ACCESS EXCLUSIVE MODE"); await begin(app, b, shown); await app.query("SET LOCAL statement_timeout='50ms'");
  const failed = await outcome(countHome(app, b.seller)); await app.query("ROLLBACK"); await db.query("ROLLBACK"); assert.equal(failed.error?.code, "57014");
  const three = kst("2025-12-24 15:00"); let v = await open(b, three); assert.deepEqual([...period(v), v.notice_state], [kst("2025-12-21 18:30"), shown, "세지못함"], "세다 실패해도 연 것은 남음");
  await count(b, three); v = (await read(b, three))!; assert.deepEqual([v.sent_day_counts, v.notice_state], [[0, 0, 0, 0, 0, 0, 4, 6], "안내중"], "15:00에 다시 세도 14:20까지");
  await bucket(b, "2025-12-23 10:00", 1); assert.equal(await count(b, three), 0); assert.deepEqual((await read(b, three))!.sent_day_counts, v.sent_day_counts, "한 번 센 숫자는 그대로");
  await reset(); await open(b, kst("2025-12-21 18:30")); await open(b, shown); assert.equal(await count(b, kst("2025-12-25 00:00")), 0, "날이 바뀌면 다시 세지 않음"); assert.equal((await read(b, kst("2025-12-25 00:00")))!.notice_state, "안내없음");
  pass("HV08 세지 못함(NULL)과 0건(0)이 구별됨, 세다 실패해도 연 것과 기간은 남고 그날 다시 열면 처음 정한 기간으로 셈, 센 숫자는 바뀌지 않음, 다음 날에는 세지 않음");

  // HV09: 보내는 transaction이 열려 있는 동안 홈을 연다. 다시 세면 숫자가 바뀌고 저장한 숫자는 그대로다.
  const pending = await committed(other, b, () => bench.order(other, b, kst("2025-12-20 09:00"))); await reset(); await open(b, kst("2025-12-21 18:30"));
  await begin(other, b); await bench.send(other, b, [pending], kst("2025-12-24 14:19")); await open(b, shown); await count(b, shown); const seen = (await read(b, shown))!; await other.query("COMMIT");
  await db.query("BEGIN"); await db.query("UPDATE seller_home_visits SET sent_day_counts=NULL,shipped_day_counts=NULL"); await db.query("SELECT set_config('test.now',$1,true)", [shown]); await db.query("SET LOCAL search_path=test_clock,pg_catalog,public"); await countHome(db, b.seller);
  const recount = (await db.query("SELECT sent_day_counts d FROM seller_home_visits")).rows[0].d as number[]; await db.query("ROLLBACK");
  assert.equal(sum(recount), sum(seen.sent_day_counts) + 1, "다시 세면 하나 늘어남"); await open(b, three); await count(b, three); assert.deepEqual((await read(b, three))!.sent_day_counts, seen.sent_day_counts);
  pass("HV09 끝 시각보다 앞선 시각의 보내기가 센 뒤에 commit되면 다시 센 값은 하나 늘지만 저장한 숫자는 그대로임");

  // HV10: 판매자 격리와 역할별 권한. 세는 문장은 다른 판매자의 사실을 세지 않는다.
  await reset(); await open(a, start); await open(b, start); await open(a, shown); await open(b, shown); await count(a, shown); await count(b, shown);
  assert.equal(sum((await read(a, shown))!.sent_day_counts), 1); assert(sum((await read(b, shown))!.sent_day_counts) > 1);
  await begin(app, a, shown); assert.equal((await app.query("SELECT 1 FROM seller_home_visits")).rowCount, 1); assert.equal((await readHome(app, b.seller)).rowCount, 0); assert.equal((await confirmHome(app, b.seller, "2025-12-24")).rowCount, 0); assert.equal((await countHome(app, b.seller)).rowCount, 0);
  assert.equal((await app.query("UPDATE seller_home_visits SET last_opened_at=clock_timestamp() WHERE seller_id=$1", [b.seller])).rowCount, 0); await app.query("ROLLBACK");
  const denied = async (role: string, seller: string | null, sql: string, values: unknown[] = []) => { await db.query(`BEGIN; SET LOCAL ROLE ${role}`); await db.query("SELECT set_config('app.seller_id',$1,true)", [seller ?? ""]); const x = await outcome(db.query(sql, values)); await db.query("ROLLBACK"); assert.equal(x.error?.code, "42501", `${role}: ${sql}`); };
  await denied("sellerorder_app", a.seller, "INSERT INTO seller_home_visits(seller_id,last_opened_at) VALUES($1,now())", [b.seller]); await denied("sellerorder_app", a.seller, "UPDATE seller_home_visits SET seller_id=$1", [b.seller]); await denied("sellerorder_app", a.seller, "DELETE FROM seller_home_visits"); await denied("sellerorder_app", null, "INSERT INTO seller_home_visits(seller_id,last_opened_at) VALUES($1,now())", [a.seller]);
  for (const role of ["sellerorder_auth", "sellerorder_connector", "sellerorder_delivery", "sellerorder_cleanup"]) await denied(role, a.seller, "SELECT 1 FROM seller_home_visits");
  await db.query("BEGIN; SET LOCAL ROLE sellerorder_app"); assert.equal((await db.query("SELECT 1 FROM seller_home_visits")).rowCount, 0, "판매자 문맥 없음"); await db.query("ROLLBACK");
  pass("HV10 다른 판매자의 행은 읽기·열기·확인·세기 모두 0행이거나 42501, 앱은 지우지 못하고 나머지 네 역할은 읽지 못함");

  // HV11: 표의 제약. 제약을 뺀 표에서는 같은 값이 저장된다.
  const eight = "{0,0,0,0,0,0,0,1}", base = { last_opened_at: shown, period_start_at: start, period_end_at: shown, sent_day_counts: eight, shipped_day_counts: eight, confirmed_at: null as Date | null };
  const bad: [constraint: string, label: string, change: Record<string, unknown>][] = [
    ["home_visit_period", "끝이 없음", { period_end_at: null, sent_day_counts: null, shipped_day_counts: null }], ["home_visit_period", "어제 연 기간", { period_start_at: kst("2025-12-23 00:00") }], ["home_visit_period", "거꾸로 된 기간", { period_start_at: kst("2025-12-27 09:00") }], ["home_visit_period", "마지막으로 연 때보다 늦은 끝", { last_opened_at: kst("2025-12-24 14:19") }],
    ["home_visit_counted", "한쪽만 셈", { shipped_day_counts: null }], ["home_visit_counted", "기간 없는 숫자", { period_start_at: null, period_end_at: null }],
    ...["sent", "shipped"].flatMap(x => [["7칸", "{0,0,0,0,0,0,0}"], ["빈 배열", "{}"], ["모르는 칸", "{0,0,0,NULL,0,0,0,0}"], ["음수", "{0,0,0,-1,0,0,0,0}"], ["2차원", "{{0,0,0,0},{0,0,0,0}}"], ["0부터 세는 배열", "[0:7]={0,0,0,0,0,0,0,0}"]].map(([l, d]) => [`home_visit_${x}_days`, `${x} ${l}`, { [`${x}_day_counts`]: d }] as [string, string, Record<string, unknown>])),
    ["home_visit_confirmed", "다음 날 확인", { confirmed_at: kst("2025-12-25 00:00") }], ["home_visit_confirmed", "세지 못한 안내의 확인", { confirmed_at: shown, sent_day_counts: null, shipped_day_counts: null }]];
  await reset(); const save = (row: Record<string, unknown>) => { const keys = Object.keys(row); return db.query(`INSERT INTO seller_home_visits(seller_id,${keys.join(",")}) VALUES($1,${keys.map((_, i) => `$${i + 2}`).join(",")})`, [a.seller, ...Object.values(row)]); };
  await db.query("BEGIN"); await save(base); await db.query("ROLLBACK");
  for (const [constraint, name, change] of bad) {
    await db.query("BEGIN"); const x = await outcome(save({ ...base, ...change })); await db.query("ROLLBACK"); assert.deepEqual([x.error?.code, (x.error as { constraint?: string } | undefined)?.constraint], ["23514", constraint], name);
    await db.query("BEGIN"); await db.query(`ALTER TABLE seller_home_visits DROP CONSTRAINT ${constraint}`); assert.equal((await outcome(save({ ...base, ...change }))).error, undefined, `${name}: 제약을 빼면 저장됨`); await db.query("ROLLBACK");
  }
  pass(`HV11 어긋난 값 ${bad.length}가지는 그 제약의 이름으로 23514, 그 제약만 빼면 저장됨`);

  // HV12: 탈퇴 파기. 행이 남으면 판매자를 지울 수 없고, 소유자가 이 행을 먼저 지우면 아무것도 막지 않는다.
  await db.query("BEGIN"); const lone = await fixture(db); await db.query("COMMIT"); const c: Seller = { ...lone, toss: "" }; await open(c, start);
  const child = (await db.query("SELECT confdeltype FROM pg_constraint WHERE conrelid='seller_home_visits'::regclass AND contype='f'")).rows; assert.deepEqual(child, [{ confdeltype: "a" }]); assert.equal((await db.query("SELECT 1 FROM pg_constraint WHERE confrelid='seller_home_visits'::regclass")).rowCount, 0);
  const others = (await db.query("SELECT conrelid::regclass::text t FROM pg_constraint WHERE contype='f' AND confrelid='sellers'::regclass AND conrelid<>'seller_home_visits'::regclass")).rows as { t: string }[];
  await db.query("BEGIN");
  // 다른 표의 참조는 이 시험의 대상이 아니므로 이 표의 참조 하나만 남겨 본다.
  for (const x of others) for (const y of (await db.query("SELECT conname FROM pg_constraint WHERE contype='f' AND confrelid='sellers'::regclass AND conrelid=$1::regclass", [x.t])).rows) await db.query(`ALTER TABLE ${x.t} DROP CONSTRAINT IF EXISTS ${y.conname}`);
  await db.query("SAVEPOINT kept"); const kept = await outcome(db.query("DELETE FROM sellers WHERE id=$1", [c.seller])); assert.deepEqual([kept.error?.code, (kept.error as { constraint?: string } | undefined)?.constraint], ["23503", "seller_home_visits_seller_id_fkey"]); await db.query("ROLLBACK TO kept");
  await db.query("SET LOCAL ROLE sellerorder_owner"); assert.equal((await db.query("DELETE FROM seller_home_visits WHERE seller_id=$1", [c.seller])).rowCount, 1); await db.query("RESET ROLE"); assert.equal((await db.query("DELETE FROM sellers WHERE id=$1", [c.seller])).rowCount, 1); await db.query("ROLLBACK");
  pass("HV12 이 행이 남으면 판매자 삭제가 23503으로 멈추고, 소유자가 이 행을 먼저 지우면 지워짐. 이 표를 가리키는 표는 없음");

  // HV13: down 뒤 다시 up, 빈 DB와 같은 구조.
  await db.query(rulesBody); await db.query("DROP SCHEMA test_clock CASCADE"); const now = await structure(db);
  const rollback = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
  await rollback(); assert.deepEqual(await structure(db), previous, "down 뒤 직전 판과 같음"); await e.migrate(through); assert.deepEqual(await structure(db), now); assert.equal((await db.query("SELECT 1 FROM seller_home_visits")).rowCount, 0);
  await empty.migrate(through); assert.deepEqual(await structure(await empty.client()), now, "빈 DB 구축과 upgrade");
  pass("HV13 직전 판 upgrade와 빈 DB 구축의 구조가 같음, 행이 있어도 down이 되고 직전 판과 같아지며 다시 up이 됨");

  // HV14(T277-184): 앞의 판에는 TRN-PO-41이 없어, 같은 DB를 가장 최근 판까지 올리고 실제 guard를 거쳐 옮긴다. 대표가 설정을 바꿨어도 새 발주서가 저절로 나갔으면 센다(DB.md §28).
  await e.migrate(); await db.query(testClock); await bench.w.load(); const moved = async (scheduled: Date) => {
    const since = kst("2024-03-01 18:30"), until = kst("2024-03-04 14:20"), x = await make(kst("2024-03-01 09:00")), first = await send([x], kst("2024-03-01 09:30"), [], { scheduled_at: scheduled });
    await tx(async () => { await bench.release(app, x, kst("2024-03-01 09:40")); await app.query("SELECT public.so_release_ended_assignment($1,$2)", [first, x.item]); await bench.w.move(app, a, first, "TRN-PO-41", kst("2024-03-02 09:00"), { slot_released: true }, { actor_type: "owner", actor_id: a.user, reason_code: "schedule_changed" }); });
    const second = await send([x], kst("2024-03-03 10:00")); return { got: await counted({ label: "옮김", want: [1, 0], build: async () => {}, since, until }), states: (await db.query("SELECT state,slot_released FROM purchase_orders WHERE id=ANY($1) ORDER BY id=$2 DESC", [[first, second], first])).rows };
  };
  const byChange = await moved(new Date(Date.now() + 40 * 864e5)); assert.deepEqual(byChange, { got: [1, 0], states: [{ state: "취소됨", slot_released: true }, { state: "전달됨", slot_released: false }] });
  pass("HV14 발주 시각을 바꿔 41로 취소한 발주서의 주문이 새 발주서로 저절로 나가면 1건");
} finally { await e.close(); await empty.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
