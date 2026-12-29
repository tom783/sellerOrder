import assert from "node:assert/strict";
import { id } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { DAY, ground, INDEXES, plan, plans, statements, type Plan, type Statement, type Statements } from "./home-history-fixture.ts";

// 홈과 상품 목록이 오늘 할 일을 찾는 색인(T277-385). 서버의 조회를 실제로 불러 답이 기대와 같은지, 이력이 12배여도 읽는 행이 늘지 않는지 본다. 시간은 보지 않는다. 격리 PG17 전용.
const ok = (label: string) => process.stdout.write(`통과 ${label}\n`), SMALL = 4_000, TIMES = 12, OPEN = 200;
const e = await environment("homehistory");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app"), names = Object.keys(INDEXES) as (keyof typeof INDEXES)[];
  for (const table of ["state_events", "order_items", "purchase_orders", "po_lines", "claims", "fulfillment_runs"]) await db.query(`ALTER TABLE ${table} SET (autovacuum_enabled=false)`);
  const a = await ground(db), b = await ground(db);

  // HI01 경계 값. 기대하는 답을 여기에 적는다.
  const [twice, excluded, first, late, before, next] = [id(), id(), id(), id(), id(), id()];
  await a.delivered([[twice, "TRN-PO-06", "2026-12-30T01:00:00.000002Z"], [twice, "TRN-PO-06", "2026-12-30T01:00:00.000001Z"], [twice, "TRN-PO-37", "2026-12-30T00:00:00Z"],
    [excluded, "TRN-PO-37", "2026-12-30T02:00:00Z"], [excluded, "TRN-PO-40", "2026-12-30T03:00:00Z"], [first, "TRN-PO-06", DAY[0]], [late, "TRN-PO-06", "2026-12-30T14:59:59.999999Z"],
    [before, "TRN-PO-06", "2026-12-29T14:59:59.999999Z"], [next, "TRN-PO-06", DAY[1]]]);
  const canceled = ([["오늘 시작", DAY[0], true], ["오늘 시작 1µs 앞", "2026-12-29T14:59:59.999999Z", false], ["내일", DAY[1], true], ["먼 미래", "2030-01-01T00:00:00Z", true], ["infinity", "infinity", true], ["-infinity", "-infinity", true], ["없음", null, false]] as const).map(([, at, found]) => ({ id: id(), at, found }));
  const states = ["차수열림", "전송전확인", "검토대기", "전송중", "사람확인대기", "전달실패", "전달됨", "무응답", "확인완료", "취소됨"];
  const batches = states.flatMap(state => ["manual", "self"].flatMap(channel => [null, DAY[0]].map(at => ({ id: id(), state, channel, at, found: channel !== "self" && state !== "취소됨" && (at === null || state === "전달실패") }))));
  const claims = ([[null, false, true], [DAY[0], false, false], ["infinity", false, false], ["-infinity", false, false], [DAY[0], true, true]] as const).map(([at, pointed, found]) => ({ claim: id(), id: id(), at, pointed, found }));
  await a.canceled(canceled.map(x => [x.id, x.at])); await a.batches(batches.map(x => [x.id, x.state, x.channel, x.at])); await a.claims(claims.map(x => [x.claim, x.id, x.at])); await a.sold([[a.options[0]!, a.manual], [a.options[0]!, a.manual], [a.options[1]!, id()]]);
  // 다른 판매자의 같은 자료는 하나도 나오지 않는다.
  await b.delivered([[id(), "TRN-PO-06", "2026-12-30T01:00:00Z"]]); await b.canceled([[id(), DAY[0]], [id(), "-infinity"]]); await b.batches([[id(), "차수열림", "manual", null]]); await b.claims([[id(), id(), null]]); await b.sold([[a.options[2]!, a.manual]]);
  const pointed = claims.filter(x => x.pointed).map(x => x.claim), s = await statements(app, a, pointed);
  const want = { delivered: [`${twice} 2026-12-30 01:00:00.000001+00`, `${first} 2026-12-29 15:00:00+00`, `${late} 2026-12-30 14:59:59.999999+00`].sort(), chosen: [a.item, ...[...canceled, ...batches, ...claims].filter(x => x.found).map(x => x.id)].sort(), direct: [`${a.options[0]} ${a.manual}`, `${a.option} ${a.source}`].sort() };
  const same = async () => { for (const how of ["그대로", "훑기"] as const) for (const k of ["delivered", "chosen", "direct"] as const) assert.deepEqual((await plan(app, a, s[k], how)).rows, want[k], `${k} ${how}`); };
  await same(); ok("HI01 전달의 제외 전이와 마이크로초와 하루의 양 끝, 무한대의 취소, 발주서의 상태 열과 보내는 길과 전달 시각의 40가지, 클레임 다섯, 다른 판매처와 다른 판매자에서 색인을 쓴 답과 훑은 답이 기대와 같음");

  // HI02 이력이 12배여도 표마다 읽은 행이 같은 한도 안이다. 한도는 오늘 할 일의 수로만 정한다.
  const orders = 1 + canceled.length, sent = 7, waiting = batches.length + 1, limit = { delivered: { state_events: sent }, chosen: { order_items: orders, purchase_orders: waiting, po_lines: OPEN + waiting, claims: claims.length, fulfillment_runs: 4 }, direct: { order_items: a.options.length + 1 } };
  type Seen = Record<keyof Statements, Plan>; const over = (p: Seen) => Object.entries(limit).flatMap(([k, tables]) => Object.entries(tables).filter(([t, max]) => (p[k as keyof Statements].read[t] ?? 0) > max).map(([t]) => `${k}.${t}=${p[k as keyof Statements].read[t]}`));
  const used = (p: Seen) => names.filter(n => Object.values(p).some(x => x.indexes.includes(n)));
  const show = (p: Seen) => Object.values(p).map(x => Object.entries(x.read).map(([t, n]) => `${t} ${n}`).join(", ")).join(" / ");
  await a.history(SMALL, OPEN); await db.query("VACUUM ANALYZE"); const small = await plans(app, a, s);
  await a.history(SMALL * (TIMES - 1)); const stale = await plans(app, a, s); assert.deepEqual(over(stale), [], "이력 12배, 예전 통계");
  await db.query("VACUUM ANALYZE"); const large = await plans(app, a, s); assert.deepEqual(over(large), [], "이력 12배"); assert.deepEqual(used(large), names, "쓰이지 않은 색인"); await same();
  ok(`HI02 이력 ${SMALL}건과 ${SMALL * TIMES}건에서 읽은 행이 같은 한도 안이고 답도 그대로임. ${show(small)} → ${show(large)}`);

  // HI03 색인을 하나씩 떼거나 조건을 어긋나게 바꾸면, 또는 서버의 문장이 색인의 조건과 어긋나면 위의 검사가 실패한다.
  const defs = new Map((await db.query("SELECT indexname n,indexdef d FROM pg_indexes WHERE indexname=ANY($1)", [names])).rows.map(r => [r.n as string, r.d as string])); assert.equal(defs.size, names.length);
  const swap = (n: string, from: string, to: string) => { const d = defs.get(n)!; assert(d.includes(from), d); return d.replace(from, to); };
  const broken: [string, keyof typeof INDEXES, string][] = [...names.map(n => ["없음", n, ""] as [string, typeof n, string]),
    ["시각이 없음", "state_events_batch_delivered", swap("state_events_batch_delivered", "seller_id, occurred_at, batch_id", "seller_id, batch_id")],
    ["다른 상태", "state_events_batch_delivered", swap("state_events_batch_delivered", "'전달됨'", "'전송중'")],
    ["유한한 시각만", "order_items_cancel_confirmed", swap("order_items_cancel_confirmed", "(cancel_confirmed_at IS NOT NULL)", "isfinite(cancel_confirmed_at)")],
    ["전달실패가 빠짐", "purchase_orders_undelivered", swap("purchase_orders_undelivered", "'전달실패'", "'무응답'")]];
  const caught: string[] = [];
  for (const [how, name, make] of broken) {
    await db.query(`BEGIN; DROP INDEX ${name}; ${make}`); await db.query("COMMIT"); const got = over(await plans(app, a, s)); caught.push(`${name} ${how}: ${got.join(" ") || "못 잡음"}`);
    await db.query(`DROP INDEX IF EXISTS ${name}; ${defs.get(name)}`);
  }
  const drift: [string, keyof Statements, string, string][] = [["전달 상태를 넓힘", "delivered", "e.to_state='전달됨'", "e.to_state in ('전달됨','전송중')"], ["보낼 발주서의 조건을 넓힘", "chosen", "b.state='전달실패')", "b.state in ('전달실패','사람확인대기'))"], ["취소 시각을 식으로 감쌈", "chosen", "i.cancel_confirmed_at>=", "coalesce(i.cancel_confirmed_at,'-infinity'::timestamptz)>="]];
  for (const [how, k, from, to] of drift) { assert(s[k].sql.includes(from), `${how}: 서버의 문장이 바뀜`); const moved: Statement = { ...s[k], sql: s[k].sql.replace(from, to) }; const got = over({ ...large, [k]: await plan(app, a, moved) }); caught.push(`서버 문장 ${how}: ${got.join(" ") || "못 잡음"}`); }
  assert(!caught.some(x => x.endsWith("못 잡음")), caught.join("\n")); assert.deepEqual(over(await plans(app, a, s)), []);
  ok(`HI03 색인의 변이 ${broken.length}종과 서버 문장의 변이 ${drift.length}종을 모두 잡음\n  ${caught.join("\n  ")}`);
} finally { await e.close(); }
