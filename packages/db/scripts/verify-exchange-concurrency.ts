import assert from "node:assert/strict";
import { bench, day, said, weave, without, type C, type Change, type Kind, type Order, type Refused, type Run } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { download, mark, type Batch } from "./manual-handoff-fixture.ts";
import { sender, words } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-253 교환을 끝내는 저장과 재발송을 옮기는 저장이 겹칠 때(DB.md §32.8). 먼저 commit하는 쪽과 격리 수준을 바꾼다. 격리 PG17 전용.
const e = await environment("exchangerace");
try {
  await e.migrate(); const db = await e.client(), one = await e.client("sellerorder_app"), two = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, one); await b.load(); const t = sender(db, b, a), at = day(8), late = day(9);
  const pid = async (c: C) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number, p1 = await pid(one), p2 = await pid(two);
  // 두 세션이 어긋나면 열린 transaction이 뒤의 ALTER를 막아 시험이 끝나지 않는다. 기다림은 20초까지만 둔다.
  for (const c of [db, one, two]) await c.query("SET lock_timeout='20s'");
  type Iso = "READ COMMITTED" | "REPEATABLE READ"; const isos: Iso[] = ["READ COMMITTED", "REPEATABLE READ"], ok = "저장됨", serial = "40001 could not serialize access due to concurrent update", no = (m: string) => `23514 ${m}`;
  type Swap = Order & { swap: string }; const first = {} as Record<Kind, string>, next = {} as Record<Kind, string>; for (const k of ["manual", "trade_link"] as const) await b.save(a, async c => { first[k] = await b.supplier(c, a, k); next[k] = await b.supplier(c, a, k, "다음"); });
  /** first가 쓰고 commit하지 않은 동안 second가 쓴다. 기다리지 않고 끝나면 실패한다. */
  async function race(iso: Iso, x: Run, y: Run): Promise<[string, string]> {
    for (const c of [two, one]) { await c.query(`BEGIN ISOLATION LEVEL ${iso}; SET LOCAL ROLE sellerorder_app`); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await c.query("SELECT count(*) FROM order_items"); }
    const r1 = await outcome(x(one)), run = outcome(y(two).then(() => two.query("COMMIT"))); if (r1.error) { await one.query("ROLLBACK"); await run; await two.query("ROLLBACK"); throw r1.error; }
    await blocked(db, p2, p1); const c1 = await outcome(one.query("COMMIT")); if (c1.error) await one.query("ROLLBACK"); const r2 = await run; if (r2.error) await two.query("ROLLBACK"); return [said(c1.error as Refused), said(r2.error as Refused)];
  }
  /** 서버가 잠그는 차례(§23.7): 공급처, 상품주문, 차수. */
  const locked = (o: Order, run: Run): Run => async c => { await c.query("SELECT so_lock_mutation_roots($1,$2)", [["suppliers", "order_items", "purchase_orders"], [o.supplier, o.item, o.batch]]); return run(c); };
  const steps = (o: Swap, ...names: string[]): Run => async c => { for (const n of names) {
    if (n.startsWith("=")) await c.query("UPDATE claims SET exchange_outcome=$2,exchange_outcome_at=$3 WHERE id=$1", [o.swap, n.slice(1).replace("@", "") || null, n === "=" ? null : n.endsWith("@") ? late : at]);
    else if (n.startsWith("비우며 ")) await b.move(c, a, o.swap, n.slice(4), at, { exchange_outcome: null, exchange_outcome_at: null }); else if (n.startsWith("RET")) await b.move(c, a, o.swap, n, at);
    else if (n === "송장") await b.ship(c, a, o.run, at); else if (n.startsWith("ORD")) await b.move(c, a, o.run, n, at); else await t.play(o, n)(c); } };
  const handed = (o: Swap) => ({ ...a, batch: o.batch, supplier: o.supplier, items: [{ item: o.item, run: o.run, line: o.line }] }) as unknown as Batch, marking = (o: Swap): Run => c => mark(c, handed(o));
  const facts = async (o: Swap) => (await db.query("SELECT c.return_state claim,c.exchange_outcome outcome,f.state run,p.state batch,(SELECT count(*)::int FROM po_lines l WHERE l.batch_id=p.id AND l.ended_at IS NULL) lines,(SELECT mask_due_at IS NULL FROM order_recipients r WHERE r.order_item_id=c.order_item_id) open FROM claims c,fulfillment_runs f,purchase_orders p WHERE c.id=$1 AND f.id=$2 AND p.id=$3", [o.swap, o.run, o.batch])).rows[0] as { claim: string; outcome: string | null; run: string; batch: string; lines: number; open: boolean };
  /** 어느 쪽이 먼저여도 지켜야 할 것. 교환이 끝났으면 재발송도 끝났고, 확인 필요인데 보내지 않은 재발송은 멈춰 있고, 정상 종료는 양쪽이 함께다. */
  const sound = async (o: Swap, label: string) => { const f = await facts(o), over = ["처리완료", "거부완료", "고객철회됨"].includes(f.claim), stopped = ["발송처리완료", "이행중단"].includes(f.run); assert.equal(over, stopped, `${label}: ${JSON.stringify(f)}`); assert(!(f.outcome && f.run === "발주대기" && !["전송중", "전달실패"].includes(f.batch)), `${label}: ${JSON.stringify(f)}`); assert.equal(f.open, !over && !f.outcome, `${label}: 기한`); };
  const hold = no("확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함"), start = no("보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음"), close = no("판매처가 교환 완료가 아닌 결과를 알린 교환은 정상 종료로 닫을 수 없음"), check = no('new row for relation "claims" violates check constraint "claims_exchange_outcome"'), state = "앞 상태가 아님";
  /** left와 right의 이름, 준비(한 칸이 한 transaction), 먼저 저장한 쪽이 left / right일 때 나중 쪽의 결과. */
  type Pair = { name: string; base: string[]; sent?: boolean; left: (o: Swap) => Run; right: (o: Swap) => Run; want: [string, string] };
  const say = (...n: string[]) => (o: Swap) => steps(o, ...n), pairs: Pair[] = [
    { name: "교환 종결(품절·거부) ↔ 재발송 송장 받기", base: [], sent: true, left: say("ORD-16", "RET-08", "RET-09", "ORD-42"), right: say("송장", "ORD-10"), want: [state, state] },
    { name: "교환 종결(품절로 돌아온 뒤 철회) ↔ 대체 공급처", base: ["ORD-16 RET-08"], sent: true, left: say("RET-25", "ORD-42"), right: o => async c => { await b.free(c, o); await steps(o, "RET-21")(c); await b.move(c, a, o.run, "ORD-18", at, { supplier_id: next[o.kind] }); }, want: [state, state] },
    { name: "확인 필요(이미 보냄) ↔ 재발송 송장 받기", base: [], sent: true, left: say("=withdrawn"), right: say("송장", "ORD-10"), want: [ok, ok] },
    { name: "확인 필요와 보류 ↔ 보내기 시작", base: ["PO-01"], left: say("=rejected", "ORD-05"), right: say("PO-03"), want: [start, no(words.hold)] },
    { name: "확인 필요, 보류, 빼기 ↔ 보내기 시작", base: ["PO-01", "PO-02"], left: say("=rejected", "ORD-05", "빼기"), right: say("PO-04"), want: [ok, no(words.hold)] },
    { name: "확인 필요만 ↔ 보내기 시작", base: ["PO-01"], left: say("PO-03"), right: say("=rejected"), want: [ok, "먼저 거부"] },
    { name: "확인 필요 ↔ 확실한 실패", base: ["PO-01", "PO-03"], left: say("=rejected"), right: say("PO-07:post_failed"), want: [hold, hold] },
    { name: "늦은 송장의 정상 종료 ↔ 판매처 값이 거부로 바뀜", base: ["송장 ORD-10", "=done"], sent: true, left: say("비우며 RET-07", "ORD-45"), right: say("=rejected@"), want: [check, close] },
    { name: "늦은 송장의 정상 종료 ↔ 승인 복귀", base: ["송장 ORD-10", "=done"], sent: true, left: say("비우며 RET-07", "ORD-45"), right: say("="), want: [ok, ok] },
    { name: "'이미 전했어요' ↔ 승인 복귀", base: ["PO-01", "PO-03", "PO-07:post_failed", "받기", "=rejected"], left: marking, right: say("="), want: [ok, ok] },
    { name: "재개 ↔ 다시 확인 필요", base: ["=rejected ORD-05 빼기", "="], left: say("ORD-06"), right: say("=done"), want: [hold, no("멈출 까닭이 남은 재발송 건은 다시 발주대기로 갈 수 없음")] },
    { name: "같은 결과를 두 번 읽음", base: [], sent: true, left: say("=rejected"), right: say("=rejected"), want: [ok, ok] },
    { name: "같은 결과를 다른 시각으로 두 번 읽음", base: [], sent: true, left: say("=rejected"), right: say("=rejected@"), want: Array(2).fill(no("같은 결과를 다시 읽어도 교환 결과의 시각은 바뀌지 않음")) as [string, string] },
  ];
  const lay = async (k: "manual" | "trade_link", p: Pair) => { const was = await b.make(a, k, "발송처리완료"), o = await b.save(a, c => b.reship(c, a, was, first[k], day(6), p.sent ?? false)); for (const n of p.base) await b.save(a, n === "받기" ? c => download(c, handed(o)) : steps(o, ...n.split(" "))); return o; };
  let ran = 0;
  for (const p of pairs) for (const k of ["manual", "trade_link"] as const) for (const iso of k === "manual" ? isos : isos.slice(0, 1)) for (const [n, leftFirst] of [[0, true], [1, false]] as const) {
    const want = p.want[n]; if (want === "먼저 거부" || p.base.includes("받기") && k !== "manual") continue; const o = await lay(k, p), l = locked(o, p.left(o)), r = locked(o, p.right(o)), label = `${p.name} / ${k} / ${iso} / ${leftFirst ? "앞" : "뒤"}쪽 먼저`;
    const got = await race(iso, leftFirst ? l : r, leftFirst ? r : l); assert.equal(got[0], ok, label); if (iso === "REPEATABLE READ") assert.equal(got[1], serial, label); else if (want === state) assert.match(got[1], /앞 상태가 아님|허용 전이/, label); else assert.equal(got[1], want, label); await sound(o, label); ran++;
  }
  process.stdout.write(`통과 XC01 짝 ${pairs.length}개를 먼저 저장하는 쪽과 격리 수준을 바꿔 ${ran}번. 어긋난 모습 0건, 먼저 잠가 40P01 0건, REPEATABLE READ의 나중 쪽은 40001\n`);

  // XC05: 취소 감지와 재발송만 끝내기(DB.md §32.6). 취소가 먼저면 재발송만 끝낼 수 없다. 재발송이 먼저면 그 취소는 끝난 뒤에 읽힌 취소라 저장된다. 먼저 잠그지 않아도 같다.
  let alone = 0; for (const k of ["manual", "trade_link"] as const) for (const iso of isos) for (const claimFirst of [true, false]) for (const root of [true, false]) {
    const o = await lay(k, { name: "", base: ["ORD-12", "ORD-14"], sent: true, left: say(), right: say(), want: [ok, ok] }), wrap = (r: Run) => root ? locked(o, r) : r, seen = wrap(t.play(o, "감지")), stop = wrap(t.play(o, "확인", "ORD-28")), label = `취소 감지와 재발송만 끝내기 / ${k} / ${iso} / ${claimFirst ? "취소" : "재발송"} 먼저 / 잠금 ${root}`;
    const got = await race(iso, claimFirst ? seen : stop, claimFirst ? stop : seen); assert.deepEqual(got, [ok, iso === "REPEATABLE READ" ? serial : claimFirst ? no("이행중단과 함께 처리하지 않은 취소가 남음") : ok], label);
    const f = (await db.query("SELECT (SELECT state FROM fulfillment_runs WHERE id=$1) run,(SELECT count(*)::int FROM claims WHERE order_item_id=$2 AND kind='cancel') cancels", [o.run, o.item])).rows[0]; assert.deepEqual(f, claimFirst ? { run: "출고중지됨", cancels: 1 } : { run: "이행중단", cancels: iso === "REPEATABLE READ" ? 0 : 1 }, label); alone++;
  }
  process.stdout.write(`통과 XC05 취소 감지와 재발송만 끝내기를 ${alone}번: 취소가 먼저면 끝내기를 거부, 재발송이 먼저면 둘 다 저장, REPEATABLE READ의 나중 쪽은 40001\n`);

  // XC02: 취소 감지와 회수 종결. 둘 다 저장되고, 취소가 열려 있으므로 기한은 비어 있다. 같은 클레임을 두 수집이 함께 읽으면 한 줄만 남는다.
  let both = 0; for (const kind of ["return", "exchange"] as const) for (const iso of isos) for (const claimFirst of [true, false]) {
    const o = await b.make(a, "manual", "발송처리완료"), row = { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, origin: "channel", kind, external_status_raw: "합성", observed_at: at, return_state: "접수감지" }, key = await b.save(a, async c => { const k = await insert(c, "claims", { ...row, external_claim_key: id() }); await b.move(c, a, k, "RET-01", at); return k; });
    const detect: Run = c => b.claim(c, a, o, at), end: Run = c => b.move(c, a, key, "RET-16", at), got = await race(iso, claimFirst ? detect : end, claimFirst ? end : detect); assert.deepEqual(got, [ok, iso === "READ COMMITTED" ? ok : serial], `${kind} ${iso}`);
    const due = (await b.facts(o)).mask_due_at; assert.equal(due === null, iso === "READ COMMITTED" || claimFirst, `${kind} ${iso} ${claimFirst}: 기한`);
    const same = { ...row, external_claim_key: `K${o.item}` }, twice = await race(iso, c => insert(c, "claims", same), c => insert(c, "claims", same)); assert.deepEqual(twice, [ok, iso === "READ COMMITTED" ? '23505 duplicate key value violates unique constraint "claims_channel_round_key"' : serial]); both++;
  }
  // 앞 물건을 돌려보내라는 할 일을 두 세션이 함께 연다.
  const G = "so_send_back_guard", task = (o: Order, cause: string): Run => async c => { const x = await insert(c, "exceptions", { seller_id: a.seller, kind: "send_back_to_customer", cause_domain: "claim", cause_id: cause, category: "클레임", immediate_action: false, state: "열림" }); await insert(c, "exception_targets", { seller_id: a.seller, exception_id: x, order_item_id: o.item }); };
  const pair = async () => { const o = await b.make(a, "manual", "발송처리완료"), keys = await b.save(a, async c => { const all: string[] = []; for (const kind of ["return", "exchange"]) { const k = await insert(c, "claims", { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: at, return_state: "접수감지" }); for (const n of ["RET-01", "RET-02", "RET-24"]) await b.move(c, a, k, n, at); all.push(k); } return all; }); return { o, keys }; };
  { const x = await pair(), roots = (run: Run): Run => async c => { await c.query("SELECT so_lock_mutation_roots(ARRAY['order_items'],ARRAY[$1]::uuid[])", [x.o.item]); return run(c); }; assert.deepEqual(await race("READ COMMITTED", roots(task(x.o, x.keys[0]!)), roots(task(x.o, x.keys[1]!))), [ok, no("돌려보내기는 상품주문에 하나만 열림")]); }
  process.stdout.write(`통과 XC02 취소 감지와 회수 종결 ${both}번 모두 저장되고 기한은 열린 취소를 기다림, 같은 클레임은 한 줄만 남음, 돌려보내기는 하나만 열림\n`);

  // XC03: 서버가 상품주문을 먼저 잠그지 않아도 검사가 스스로 잠근다. 잠금을 뺀 변이에서는 어긋난 모습이 저장된다.
  const LOCK = "PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=c.order_item_id FOR UPDATE;";
  /** 두 세션이 모두 쓴 뒤 하나씩 commit한다. 서로 보지 못한 채 commit까지 간다. */
  async function crossing(x: Run, y: Run, change?: Change) { const was = change && (await db.query("SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1", [change[0]])).rows[0].d as string; if (change) await without(db, ...change);
    try { for (const c of [one, two]) { await c.query("BEGIN; SET LOCAL ROLE sellerorder_app"); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); } await x(one); await y(two); const c1 = outcome(one.query("SET CONSTRAINTS ALL IMMEDIATE")); await c1; const c2 = outcome(two.query("COMMIT")); await new Promise(r => setTimeout(r, 200)); const r1 = await outcome(one.query("COMMIT")), r2 = await c2; for (const [c, r] of [[one, r1], [two, r2]] as const) if (r.error) await c.query("ROLLBACK"); return [said(r1.error as Refused), said(r2.error as Refused)]; } finally { if (was) await db.query(was); } }
  const x = await pair(), got = await crossing(task(x.o, x.keys[0]!), task(x.o, x.keys[1]!)); assert.deepEqual(got, [ok, no("돌려보내기는 상품주문에 하나만 열림")]);
  const y = await pair(); assert.deepEqual(await crossing(task(y.o, y.keys[0]!), task(y.o, y.keys[1]!), [G, LOCK, ""]), [ok, ok]);
  process.stdout.write("통과 XC03 상품주문을 먼저 잠그지 않은 두 세션도 하나만 저장되고, 잠금을 뺀 변이에서는 둘 다 저장됨\n");

  // XC04: 줄을 서지 않고 엇갈리는 차례. A가 재발송 이행을 옮기고, B가 같은 교환을 고치고, A가 그 교환을 옮긴다. 상품주문을 먼저 잠그면 B가 기다리고, 잠그지 않으면 서로 기다려 한쪽이 40P01이다.
  const seen = { first: 0, bare: 0 }; for (const k of ["manual", "trade_link"] as const) for (const [name, move, after] of [["품절", ["ORD-16"], ["RET-08"]], ["정상 종료", ["송장", "ORD-10", "ORD-45"], ["RET-07"]]] as const) for (const touch of ["다시 읽음", "다른 결과"]) for (const root of [true, false]) {
    const o = await lay(k, { ...pairs[0]!, base: [] }), read: Run = touch === "다시 읽음" ? c => c.query("UPDATE claims SET external_status_raw='다시 읽음' WHERE id=$1", [o.swap]) : steps(o, "=done"), got = await weave(db, one, two, a, steps(o, ...move), steps(o, ...after), read, root ? locked(o, async () => {}) : undefined), label = `${name} ↔ ${touch} / ${k} / ${root ? "먼저 잠금" : "잠그지 않음"}`;
    if (root) { assert.deepEqual(got, [ok, touch === "다시 읽음" ? ok : check], label); seen.first++; } else { assert.equal(got.filter(x => x.startsWith("40P01")).length, 1, `${label}: ${got}`); seen.bare++; } await sound(o, label);
  }
  process.stdout.write(`통과 XC04 이행과 클레임을 엇갈려 쓰면 상품주문을 먼저 잠근 ${seen.first}번은 교착이 없고, 잠그지 않은 ${seen.bare}번은 한쪽이 40P01이며 어긋난 저장은 없음\n`);
} finally { await e.close(); }
