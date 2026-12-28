import assert from "node:assert/strict";
import { bench, begin, day, flush, judge, kinds, said, without, type C, type Change, type Kind, type Order, type Refused, type Run } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-253 회수와 교환이 끝난 주문, 확인 필요로 남은 교환의 가림 30일과 기록 5년(DB.md §32.5). 실제로 가리고 파기까지 돌린다. 격리 PG17 전용.
const e = await environment("exchangeretention");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const { yes, killed } = judge(db, b, a), hour = 3600000;
  type Swap = Order & { swap: string };
  const plus30 = (d: Date) => new Date(d.getTime() + 720 * hour), years = (d: Date) => { const x = new Date(d); x.setUTCFullYear(x.getUTCFullYear() + 5); return x; }, five = (d: Date) => years(plus30(d)), iso = (d: Date | null) => d?.toISOString() ?? null;
  const first = {} as Record<Kind, string>; for (const k of kinds) await b.save(a, async c => { first[k] = await b.supplier(c, a, k); });
  const reship = async (k: Kind = "manual", at = day(6), sent = true): Promise<Swap> => { const o = await b.make(a, k, "발송처리완료"); return b.save(a, c => b.reship(c, a, o, first[k], at, sent)); };
  const claims = async (kind: "return" | "exchange", path: string[]): Promise<Swap> => { const o = await b.make(a, "manual", "발송처리완료"); return b.save(a, async c => { const swap = await insert(c, "claims", { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: day(3), return_state: "접수감지" }); for (const n of path) await b.move(c, a, swap, n, day(4)); return { ...o, swap }; }); };
  const write = (o: { swap: string }, value: string | null, at: Date | null = null): Run => c => c.query("UPDATE claims SET exchange_outcome=$2,exchange_outcome_at=$3 WHERE id=$1", [o.swap, value, at]);
  const none = { exchange_outcome: null, exchange_outcome_at: null };
  /** 이름을 차례로 한 transaction에 저장한다. RET-07은 두 열을 함께 비운다. */
  const steps = (o: Swap, at: Date, ...names: string[]): Run => async c => { for (const n of names) if (n.startsWith("=")) await write(o, n.slice(1) || null, n === "=" ? null : at)(c); else if (n === "송장") await b.ship(c, a, o.run, at); else await b.move(c, a, n.startsWith("ORD") ? o.run : o.swap, n.startsWith("ORD") ? b.step(o.kind, n) ?? n : n, at, n === "RET-07" || n === "RET-08" ? none : {}); };
  const go = (o: Swap, at: Date, ...names: string[]) => b.save(a, steps(o, at, ...names));
  const due = async (o: Order, want: Date | null, label: string) => { const f = await b.facts(o); assert.equal(iso(f.mask_due_at), iso(want), `${label}: 가림 기한`); assert.equal(iso(f.record_purge_due_at), iso(want && years(want)), `${label}: 5년`); };
  const personal = async (o: Order) => (await db.query("SELECT num_nonnulls(encrypted_name,encrypted_phone,encrypted_address,encrypted_postcode,encrypted_memo,phone_kind)::int n,privacy_state,masked_at,mask_due_at FROM order_recipients WHERE order_item_id=$1", [o.item])).rows[0];
  const masking = async (o: Order) => { try { await b.mask(a, o.item); return "가림"; } catch (x) { return said(x as Refused); } }, late = "23514 PII 파기 기한/원 사건 미도래";
  const masked = async (o: Order, label: string) => { assert.equal(await masking(o), "가림", label); assert.deepEqual([(await personal(o)).n, (await personal(o)).privacy_state], [0, "가림"], label); };
  const pass = async (label: string, o: Order) => assert.equal(said(await b.purge(a, o.item)), "저장됨", label), blocked = async (label: string, o: Order, code: string) => { const r = await b.purge(a, o.item); assert.equal(r?.code, code, `${label}: ${said(r)}`); return said(r); };

  // ER01: 끝난 길마다의 기한.
  let paths = 0;
  for (const k of kinds) {
    { const o = await reship(k); await due(o, null, "재발송을 기다림"); assert.equal(await masking(o), late); await go(o, day(9), "송장", "ORD-10"); await go(o, day(10), "RET-07", "ORD-45"); await due(o, day30(10), `${k} 정상 종료`); await masked(o, "정상 종료"); await pass("정상 종료의 파기", o); paths++; }
    for (const n of ["RET-05", "RET-09", "RET-25"]) { const o = await reship(k); await go(o, day(8), "ORD-16", "RET-08"); await due(o, null, "품절로 돌아옴"); await go(o, day(11), n, "ORD-42"); await due(o, day30(11), `${k} ${n}+ORD-42`); await masked(o, n); await pass(`${n}의 파기`, o); paths++; }
    for (const v of ["rejected", "returned", "withdrawn", "done"]) {
      const o = await reship(k); await go(o, day(12), `=${v}`); await due(o, day30(12), `${k} 확인 필요 ${v}`); const f = await b.facts(o); assert.deepEqual(f.retention_basis.map((x: { kind: string }) => x.kind).sort(), ["exchange_outcome", "fulfillment"]); await masked(o, `확인 필요 ${v}`); assert.deepEqual([f.state, (await b.facts(o)).state], Array(2).fill(k === "self" ? "공급사확인" : "발주전송됨"), "재발송 건은 그대로"); assert.equal((await db.query("SELECT return_state r FROM claims WHERE id=$1", [o.swap])).rows[0].r, "재발송대기"); await pass(`${v}인 채 파기`, o); paths++;
    }
  }
  for (const n of ["RET-15", "RET-17 RET-23", "RET-01 RET-16", "RET-01 RET-02 RET-24", "RET-01 RET-02 RET-03 RET-25", "RET-01 RET-02 RET-03 RET-09", "RET-01 RET-02 RET-03 RET-05"]) for (const kind of ["return", "exchange"] as const) { const o = await claims(kind, []); await due(o, null, "회수가 열림"); await go(o, day(13), ...n.split(" ")); await due(o, day30(13), `${kind} ${n}`); await masked(o, n); await pass(n, o); paths++; }
  // 늦은 송장: 확인 필요의 기한이 실제로 끝난 때로 옮겨간다. 값이 바뀌면 그 값의 시각이다.
  { const o = await reship(); await go(o, day(12), "=rejected"); await go(o, day(14), "=done"); await due(o, day30(14), "값이 바뀜"); await go(o, day(18), "송장", "ORD-10"); await due(o, day30(14), "늦은 송장을 받음"); await go(o, day(20), "RET-07", "ORD-45"); await due(o, day30(20), "늦은 송장의 정상 종료"); await masked(o, "늦은 송장"); await pass("늦은 송장의 파기", o); }
  // 승인으로 돌아오면 아직 지나지 않은 기한을 비운다. 이미 지난 기한은 서버가 같은 transaction에서 먼저 가린 뒤에 승인을 저장한다(DB.md §32.10). 그 결과는 ER02가 본다.
  { const o = await reship(), [two, one, half] = [48, 24, 12].map(h => new Date(Date.now() - h * hour)) as [Date, Date, Date]; await go(o, two, "=done"); await due(o, plus30(two), "지나지 않은 기한"); await go(o, one, "="); await due(o, null, "기한이 지나기 전에 승인으로 돌아옴"); assert.equal(await masking(o), late); await go(o, one, "=rejected"); await due(o, plus30(one), "다시 끝남"); await go(o, half, "=done"); await go(o, half, "송장", "ORD-10"); await go(o, half, "RET-07", "ORD-45"); await due(o, plus30(half), "돌아온 뒤의 정상 종료"); }
  // 원 주문에 다른 열린 클레임이 있으면 그 종결까지 기다린다. 예외는 확인 필요로 남은 그 교환뿐이다.
  { const o = await reship(); await go(o, day(12), "=rejected"); await go(o, day(13), "송장", "ORD-10"); const k = await b.save(a, c => b.claim(c, a, o, day(13))); await due(o, null, "다른 취소가 열림"); assert.equal(await masking(o), late); await b.save(a, async c => { await b.move(c, a, k, "CAN-42", day(14)); }); await due(o, null, "출고됨"); await b.save(a, async c => { await b.move(c, a, k, "CAN-38", day(17)); }); await due(o, day30(17), "그 취소의 종결부터"); await masked(o, "취소 뒤"); await pass("취소 뒤의 파기", o); }
  // 처음 한 시간 앞과 뒤. 정상 종료, 확인 필요, 재발송만 이행중단.
  for (const [label, ...names] of [["정상 종료", "RET-07", "ORD-45"], ["확인 필요", "=rejected"], ["이행중단", "RET-09", "ORD-42"]] as const) for (const [h, want] of [[1, late], [-1, "가림"]] as const) { const o = await reship(); await go(o, day(8), ...(label === "이행중단" ? ["ORD-16", "RET-08"] : ["송장", "ORD-10"])); await go(o, new Date(Date.now() - 720 * hour + h * hour), ...names); assert.equal(await masking(o), want, `${label} ${h}시간`); assert.equal((await personal(o)).n > 0, h > 0, label); }
  process.stdout.write(`통과 ER01 끝난 길 ${paths}가지의 가림 기한과 5년, 늦은 송장·바뀐 값·승인 복귀·다른 열린 클레임, 기한 한 시간 앞은 거부하고 뒤에는 지움\n`);

  // ER02: 이미 가린 주문. 지운 것은 되살리지 않고 기록의 5년만 실제로 끝난 때부터 다시 센다.
  const record = async (o: Order) => iso((await b.facts(o)).record_purge_due_at), want5 = (n: number) => iso(five(day(n)));
  for (const k of kinds) {
    const o = await reship(k); await go(o, day(12), "=rejected"); await masked(o, "가림"); const p = await personal(o), base = iso((await b.facts(o)).retention_base_at); assert.equal(await record(o), want5(12));
    const same = async (label: string) => { assert.deepEqual(await personal(o), p, label); assert.equal(iso((await b.facts(o)).retention_base_at), base, label); };
    await go(o, day(40), "="); assert.equal(await record(o), null); await same("승인 복귀"); await blocked("승인 복귀 뒤 파기", o, "23514"); await assert.rejects(b.save(a, async c => { await c.query("UPDATE order_recipients SET mask_due_at=NULL WHERE order_item_id=$1", [o.item]); }), /미도래 가림 완료 금지/);
    await go(o, day(45), "=done"); assert.equal(await record(o), want5(45)); await same("다시 끝남"); await go(o, day(48), "송장", "ORD-10"); await go(o, day(50), "RET-07", "ORD-45"); assert.equal(await record(o), want5(50)); await same("늦은 정상 종료"); await pass(`${k} 가린 뒤 정상 종료의 파기`, o);
    // 가린 뒤 재발송이 품절로 돌아와 끝난 길.
    const s = await reship(k); await go(s, day(12), "=withdrawn"); await masked(s, "가림"); await go(s, day(20), "ORD-16", "RET-08"); assert.equal(await record(s), null); await go(s, day(22), "RET-25", "ORD-42"); assert.equal(await record(s), want5(22)); await pass("가린 뒤 철회의 파기", s);
  }
  // 기한이 지났는데 아직 가리지 않은 주문: 한 transaction에서 먼저 가리고 승인으로 돌아온 값을 저장한다. 가린 채, 기한 그대로다.
  { const o = await reship(); await go(o, day(12), "=rejected"); const was = await personal(o); assert(was.n > 0 && was.mask_due_at < new Date()); await begin(db, a, "sellerorder_cleanup"); await db.query("SELECT so_purge_pii('order_item',$1)", [o.item]); await db.query("SET LOCAL ROLE sellerorder_app"); await write(o, null)(db); await db.query("COMMIT"); const p = await personal(o); assert.deepEqual([p.n, p.privacy_state, iso(p.mask_due_at), p.masked_at !== null], [0, "가림", iso(was.mask_due_at), true]); assert.equal(await record(o), null); }
  // 확인 필요가 근거가 아니었던 이미 가린 주문은 지금대로다. 새 교환이 열려 있는 동안 파기만 멈춘다.
  { const o = await b.make(a, "manual", "발송 뒤 가림"), was = await b.facts(o), k = await b.save(a, c => b.claim(c, a, o, day(40))); const stop = await blocked("열린 취소", o, "55000"); await b.save(a, async c => { await b.move(c, a, k, "CAN-42", day(41)); await b.move(c, a, k, "CAN-38", day(42)); }); assert.deepEqual([await record(o), (await b.facts(o)).retention_basis], [iso(was.record_purge_due_at), was.retention_basis]); await pass("닫힌 뒤", o);
    const x = await reship(); await go(x, day(12), "=rejected"); await masked(x, "가림"); for (const more of [{}, { kind: "return", cancel_state: null, return_state: "접수감지" }, { kind: "exchange", cancel_state: null, return_state: "접수감지" }]) { await begin(app, a); await b.claim(app, a, x, day(40), more); await app.query("COMMIT"); assert.equal(await blocked("다른 열린 클레임", x, "55000"), stop); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM claims WHERE order_item_id=$1 AND id<>$2", [x.item, x.swap]); await db.query("COMMIT"); } await pass("그 클레임이 없으면", x);
  }
  // 파기는 새 이력 표의 줄까지 함께 지운다.
  { const o = await reship(); await go(o, day(12), "=rejected"); await go(o, day(13), "=done"); await masked(o, "가림"); await begin(db, a, "sellerorder_owner"); const n = async () => (await db.query("SELECT (SELECT count(*) FROM claim_exchange_outcomes WHERE claim_id=$1)::int h,(SELECT count(*) FROM claims WHERE id=$1)::int c", [o.swap])).rows[0]; assert.deepEqual(await n(), { h: 2, c: 1 }); await db.query("SELECT so_purge_record_primitive('order_item',$1)", [o.item]); await flush(db); assert.deepEqual(await n(), { h: 0, c: 0 }); await db.query("ROLLBACK"); }
  // 가리기를 다시 돌려도 같은 단계다. 값이 바뀌기 전의 근거로 두 번째 단계를 만들지 않는다.
  { const o = await reship(); await go(o, day(12), "=rejected"); await masked(o, "가림"); const count = async () => (await db.query("SELECT count(*)::int n FROM retention_steps WHERE target_id=$1 AND stage='pii_db'", [o.item])).rows[0].n; assert.equal(await count(), 1); await masked(o, "다시"); assert.equal(await count(), 1); }
  // 받는 사람 정보가 없는 주문.
  { const o = await reship(); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM order_recipients WHERE order_item_id=$1", [o.item]); await db.query("COMMIT"); await go(o, day(12), "=rejected"); await b.mask(a, o.item); assert.equal(await record(o), want5(12)); await go(o, day(40), "="); assert.equal(await record(o), null); await go(o, day(41), "=done"); assert.equal(await record(o), want5(41)); await pass("받는 사람 정보가 없는 주문", o); }
  process.stdout.write("통과 ER02 이미 가린 주문: 지운 것을 되살리지 않음, 승인 복귀면 5년을 비우고 실제로 끝난 때부터 다시 셈(공급처 3종), 다른 열린 클레임이 있으면 55000, 파기가 이력까지 지움\n");

  // ER03: 기한을 읽는 함수를 하나씩만 되돌린 변이.
  const refresh = "so_refresh_order_retention", guard = "so_recipient_retention_guard", purge = "so_purge_record_primitive", pii = "so_purge_pii";
  const dueIs = async (c: C, o: Order, want: Date | null) => { await flush(c); const m = (await c.query("SELECT mask_due_at m,record_purge_due_at r FROM order_recipients JOIN order_items i ON i.id=order_item_id WHERE order_item_id=$1", [o.item])).rows[0]; if (iso(m.m) !== iso(want)) throw Object.assign(new Error(`기한 ${iso(m.m)}`), { code: "기한" }); };
  const caught = async (label: string, run: Run, want: RegExp, ...changes: Change[]) => { await yes(label, run); const r = said(await b.attempt(a, run, async () => { for (const m of changes) await without(db, ...m); })); assert.match(r, want, `${label}: 변이`); killed(1); };
  const live = await reship(), value: Run = async c => { await write(live, "rejected", day(12))(c); await dueIs(c, live, day30(12)); };
  await caught("값이 있는 교환을 열린 것으로 세는 변이", value, /^기한 기한 null$/, [refresh, " AND exchange_outcome IS NULL) THEN", ") THEN"]);
  await caught("값의 시각을 빼는 변이", value, /^기한 기한 2019-07-02/, [refresh, "AND c.order_item_id=i.id AND c.exchange_outcome IS NOT NULL", "AND c.order_item_id=i.id AND false"]);
  const hidden = await reship(); await go(hidden, day(12), "=rejected"); await masked(hidden, "가림");
  const again = async (c: C, want: string | null) => { await flush(c); const r = iso((await c.query("SELECT record_purge_due_at r FROM order_items WHERE id=$1", [hidden.item])).rows[0].r); if (r !== want) throw Object.assign(new Error(`5년 ${r}`), { code: "기한" }); };
  await caught("가린 뒤 5년을 다시 세지 않는 변이", async c => { await write(hidden, null)(c); await again(c, null); }, /^기한 5년 2024/, [refresh, "UPDATE order_items SET record_purge_due_at=again WHERE id=i.id AND record_purge_due_at IS DISTINCT FROM again;\n    END IF;\n    RETURN;", "END IF;\n    RETURN;"]);
  await caught("가린 뒤 그 교환이 끝나지 않은 것을 보지 않는 변이", async c => { await write(hidden, null)(c); await again(c, null); }, /^기한 5년 2024/, ["so_exchange_retention_end", "CASE WHEN bool_or(x.kind='exchange_outcome' AND x.at IS NULL) THEN NULL ELSE max(x.at) END", "max(x.at)"]);
  await caught("가린 뒤 다시 적은 받는 사람의 기한", async c => { await c.query("UPDATE order_recipients SET encrypted_name=$2,privacy_state='보관',masked_at=NULL WHERE order_item_id=$1", [hidden.item, Buffer.from("합성")]); await dueIs(c, hidden, day30(12)); }, /^(기한|23514) /, [guard, " AND exchange_outcome IS NULL) THEN expected:=NULL;", ") THEN expected:=NULL;"]);
  const mutated = async (o: Order, ...m: Change) => { await db.query("BEGIN"); try { await without(db, ...m); await db.query("SET LOCAL ROLE sellerorder_owner"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await db.query("SELECT so_purge_record_primitive('order_item',$1)", [o.item]); return "저장됨"; } catch (x) { return said(x as Refused); } finally { await db.query("ROLLBACK"); } };
  await pass("파기", hidden); assert.match(await mutated(hidden, purge, " AND c.exchange_outcome IS NULL)", ")"), /^55000 /); killed(1);
  // 종결 사건이 원 이행의 것 하나뿐이라, 이력 줄을 근거에서 빼면 원 이행만으로 만든 단계와 이름이 같아진다.
  { const o = await reship(); await go(o, day(12), "=rejected"); await db.query("BEGIN"); const key = async (m?: Change) => { await db.query("SAVEPOINT x"); if (m) await without(db, ...m); await db.query("SET LOCAL ROLE sellerorder_cleanup"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await db.query("SELECT so_purge_pii('order_item',$1)", [o.item]); await db.query("RESET ROLE"); const r = (await db.query("SELECT basis_event_key k FROM retention_steps WHERE target_id=$1 AND stage='pii_db'", [o.item])).rows[0].k; await db.query("ROLLBACK TO x"); return r; }; assert.notEqual(await key(), await key([pii, "AND x.order_item_id=p_id AND x.exchange_outcome IS NOT NULL) e;", "AND false) e;"])); await db.query("ROLLBACK"); killed(1); }
  // 5년의 기한을 따로 둘 수 있는 것은 확인 필요가 근거였던 가린 주문뿐이다.
  const plain = await b.make(a, "manual", "발송 뒤 가림"), clock = async (o: Order) => { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); try { await db.query("UPDATE order_items SET record_purge_due_at=NULL WHERE id=$1", [o.item]); return "저장됨"; } catch (x) { return said(x as Refused); } finally { await db.query("ROLLBACK"); } };
  assert.equal(await clock(hidden), "저장됨"); assert.match(await clock(plain), /^23514 .*retention_order_clock/);
  process.stdout.write("통과 ER03 기한을 읽는 함수 다섯을 하나씩 되돌린 변이, 5년의 기한을 따로 두는 것은 확인 필요가 근거였던 주문만\n");
  process.stdout.write(`통과 변이 ${killed()}종이 모두 드러남\n`);
  function day30(n: number) { return plus30(day(n)); }
} finally { await e.close(); }
