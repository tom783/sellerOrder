import assert from "node:assert/strict";
import { bench, day, said, type C, type Order, type Refused, type Run } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-286 기한이 지난 뒤의 "전달함"이 또 한 번의 누름이나 공급처의 답, 철회, 거부와 겹칠 때(DB.md §23.13). 먼저 commit하는 쪽과 격리 수준과 서버의 앞 잠금을 바꾼다. 격리 PG17 전용.
const e = await environment("claimfollowuprace");
try {
  await e.migrate(); const db = await e.client(), one = await e.client("sellerorder_app"), two = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, one); await b.load();
  const pid = async (c: C) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number, p1 = await pid(one), p2 = await pid(two);
  for (const c of [db, one, two]) await c.query("SET lock_timeout='20s'");
  type Iso = "READ COMMITTED" | "REPEATABLE READ"; const saved = "저장됨", serial = "40001 could not serialize access due to concurrent update", late = "23514 늦은 전달함은 전달함 없이 기한이 지난 취소에 한 번만 가능", moved = "ERR_ASSERTION TRN-CAN-47: 앞 상태가 아님";
  const start = async (iso: Iso) => { for (const c of [two, one]) { await c.query(`BEGIN ISOLATION LEVEL ${iso}; SET LOCAL ROLE sellerorder_app`); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await c.query("SELECT count(*) FROM order_items"); } };
  /** first가 쓰고 commit하지 않은 동안 second가 쓴다. 기다리지 않고 끝나면 실패한다. */
  async function race(iso: Iso, first: Run, second: Run): Promise<[string, string]> {
    await start(iso); await first(one); const run = outcome(second(two).then(() => two.query("COMMIT"))); await blocked(db, p2, p1);
    const r1 = await outcome(one.query("COMMIT")); if (r1.error) await one.query("ROLLBACK"); const r2 = await run; if (r2.error) await two.query("ROLLBACK"); return [said(r1.error as Refused), said(r2.error as Refused).split("\n")[0]!];
  }
  const press = (o: Order): Run => async c => { const ev = id(); await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: o.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(5), mark_event_id: ev }); await b.move(c, a, o.claim, "CAN-47", day(5), {}, { id: ev, actor_type: "owner", actor_id: a.user }); };
  const steps = (...names: string[]) => (o: Order): Run => async c => { for (const n of names) if (n === "송장") await b.ship(c, a, o.run, day(6)); else await b.move(c, a, n.startsWith("ORD") ? o.run : o.claim, n, day(6)); };
  const locked = (o: Order, run: Run): Run => async c => { await c.query("SELECT so_lock_mutation_roots($1,$2)", [["order_items"], [o.item]]); return run(c); };
  async function waiting() { const o = await b.make(a, "manual", "발주전송됨"); o.claim = await b.save(a, c => b.claim(c, a, o, day(2))); await b.save(a, async c => { await steps("ORD-12", "CAN-23", "CAN-27")(o)(c); }); return o; }
  const now = async (o: Order) => { const r = (await db.query("SELECT c.cancel_state s,c.version::int v,(SELECT count(*)::int FROM state_events x WHERE x.claim_id=c.id) events,(SELECT count(*)::int FROM delivery_attempts d WHERE d.claim_id=c.id) marks,(SELECT count(*)::int FROM state_events x WHERE x.claim_id=c.id AND x.transition_id='TRN-CAN-47') late FROM claims c WHERE c.id=$1", [o.claim])).rows[0]; assert.equal(r.v, r.events, "판마다 사건 하나"); assert.equal(r.marks, r.late, "표시와 사건은 1:1"); return `${r.s} 전달함 ${r.marks}`; };
  const pairs: [string, string, (o: Order) => Run][] = [["멈췄대요(CAN-07)", "판매처처리가능", steps("ORD-14", "CAN-07")], ["이미 보냈대요(CAN-08)", "출고됨", steps("송장", "ORD-15", "CAN-08")], ["고객 철회(CAN-30)", "고객철회됨", steps("ORD-30", "CAN-30")], ["판매처 거부(CAN-36)", "취소거부됨", steps("ORD-30", "CAN-36")]];
  let count = 0;
  for (const iso of ["READ COMMITTED", "REPEATABLE READ"] as const) for (const lock of [true, false]) {
    const wrap = (o: Order, run: Run) => lock ? locked(o, run) : run, label = (name: string) => `${name} ${iso} ${lock ? "앞 잠금" : "잠금 없음"}`, strict = iso === "REPEATABLE READ";
    const twice = await waiting(); assert.deepEqual(await race(iso, wrap(twice, press(twice)), wrap(twice, press(twice))), [saved, strict ? serial : late], label("동시에 두 번")); assert.equal(await now(twice), "판매자확인필요 전달함 1"); count++;
    for (const [name, state, other] of pairs) {
      const x = await waiting(); assert.deepEqual(await race(iso, wrap(x, press(x)), wrap(x, other(x))), [saved, strict ? serial : saved], label(`전달함 → ${name}`)); assert.equal(await now(x), strict ? "판매자확인필요 전달함 1" : `${state} 전달함 1`, label(name));
      const y = await waiting(); assert.deepEqual(await race(iso, wrap(y, other(y)), wrap(y, press(y))), [saved, strict ? serial : moved], label(`${name} → 전달함`)); assert.equal(await now(y), `${state} 전달함 0`, label(name)); count += 2;
    }
  }
  process.stdout.write(`통과 LR01 전달함 두 번, 전달함과 답(CAN-07·08)·철회(CAN-30)·거부(CAN-36)가 겹친 ${count}가지. 전달함은 한 번만 남고, 답이 먼저면 전달함이 거부되고, 전달함이 먼저면 답이 이어짐. 교착 없음\n`);

  // 먼저 누른 쪽이 되돌아가면 뒤의 누름이 저장된다.
  const undone = await waiting(); await start("READ COMMITTED"); await press(undone)(one); const run = outcome(press(undone)(two).then(() => two.query("COMMIT"))); await blocked(db, p2, p1); await one.query("ROLLBACK"); assert.equal(said((await run).error as Refused), saved); assert.equal(await now(undone), "판매자확인필요 전달함 1");
  process.stdout.write("통과 LR02 먼저 누른 쪽이 되돌아가면 뒤의 누름이 저장됨\n");

  // LR03 한쪽이 이행을 옮기고 클레임을 옮기기 전에 다른 쪽이 클레임의 판부터 올린다. 상품주문과 클레임을 엇갈려 잡으므로 서버의 앞 잠금이 없으면 교착한다.
  type Mark = "CAN-24" | "CAN-47";
  const claimFirst = (name: Mark) => (o: Order): Run => async c => { const ev = id(); await b.move(c, a, o.claim, name, day(5), {}, { id: ev, actor_type: "owner", actor_id: a.user }); await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: o.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(5), mark_event_id: ev }); };
  async function asking() { const o = await b.make(a, "manual", "발주전송됨"); o.claim = await b.save(a, c => b.claim(c, a, o, day(2))); await b.save(a, async c => { await steps("ORD-12", "CAN-23")(o)(c); }); return o; }
  async function crossed(iso: Iso, lock: boolean, o: Order, head: Run, tail: Run, second: Run): Promise<[string, string]> {
    await start(iso); if (lock) await locked(o, head)(one); else await head(one);
    const run = outcome((lock ? locked(o, second) : second)(two).then(() => two.query("COMMIT"))); await blocked(db, p2, p1);
    const r1 = await outcome(tail(one).then(() => one.query("COMMIT"))); if (r1.error) await one.query("ROLLBACK"); const r2 = await run; if (r2.error) await two.query("ROLLBACK"); return [said(r1.error as Refused).split("\n")[0]!, said(r2.error as Refused).split("\n")[0]!];
  }
  const answers: [mark: Mark, make: () => Promise<Order>, head: string[], tail: string, state: string, run: string][] = [["CAN-47", waiting, ["ORD-14"], "CAN-07", "판매처처리가능", "출고중지됨"], ["CAN-47", waiting, ["송장", "ORD-15"], "CAN-08", "출고됨", "송장수령"], ["CAN-47", waiting, ["ORD-30"], "CAN-30", "고객철회됨", "발주전송됨"], ["CAN-47", waiting, ["ORD-30"], "CAN-36", "취소거부됨", "발주전송됨"], ["CAN-24", asking, ["ORD-30"], "CAN-37", "고객철회됨", "발주전송됨"]];
  const left = async (o: Order) => { const r = (await db.query("SELECT c.cancel_state s,f.state f,c.version::int v,(SELECT count(*)::int FROM state_events x WHERE x.claim_id=c.id) events,(SELECT count(*)::int FROM delivery_attempts d WHERE d.claim_id=c.id) marks FROM claims c,fulfillment_runs f WHERE c.id=$1 AND f.id=$2", [o.claim, o.run])).rows[0]; assert.equal(r.v, r.events, "판마다 사건 하나"); return [r.s, r.f, r.marks]; };
  const dead = "40P01 deadlock detected"; let safe = 0, locks = 0;
  for (const iso of ["READ COMMITTED", "REPEATABLE READ"] as const) for (const [mark, make, head, tail, state, stands] of answers) {
    const strict = iso === "REPEATABLE READ", gone = strict ? serial : `ERR_ASSERTION TRN-${mark}: 앞 상태가 아님`, label = `${head.join("·")} → ${mark} → ${tail} ${iso}`;
    // 앞 잠금이 있으면 클레임부터 올리든 표시부터 적든 뒤가 기다렸다가 앞 결과를 본다.
    for (const second of [claimFirst(mark), ...(mark === "CAN-47" ? [press] : [])]) { const o = await make(); assert.deepEqual(await crossed(iso, true, o, steps(...head)(o), steps(tail)(o), second(o)), [saved, gone], `${label} 앞 잠금`); assert.deepEqual(await left(o), [state, stands, 0], label); safe++; }
    // 앞 잠금이 없으면 둘 가운데 하나가 40P01이다. 어느 쪽인지는 PostgreSQL이 고른다. 한쪽만 온전히 남는다. 교착마다 1초가 걸려 REPEATABLE READ는 두 가지만 본다.
    if (strict && tail !== "CAN-30" && tail !== "CAN-37") continue;
    const o = await make(), [r1, r2] = await crossed(iso, false, o, steps(...head)(o), steps(tail)(o), claimFirst(mark)(o)); assert.deepEqual([r1, r2].toSorted(), [dead, saved].toSorted(), `${label} 잠금 없음`);
    assert.deepEqual(await left(o), r1 === saved ? [state, stands, 0] : [mark === "CAN-24" ? "출고확인중" : "판매자확인필요", "출고중지요청", 1], label); locks++;
  }
  process.stdout.write(`통과 LR03 이행을 옮긴 뒤 클레임을 옮기기 전에 다른 쪽이 전달함(CAN-47, CAN-24)을 누름: so_lock_mutation_roots로 먼저 잠그면 ${safe}가지 모두 교착 없음, 빼면 ${locks}가지 모두 40P01이고 한쪽만 온전히 남음\n`);
} finally { await e.close(); }
