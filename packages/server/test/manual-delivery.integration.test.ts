import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import pgDriver from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { bench, day, type Order, type Who } from "../../db/scripts/cancel-close-fixture.ts";
import { blocked } from "../../db/scripts/g11-test-env.ts";
import { fixture } from "./pg-fixture.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";

type Owner = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
type Seller = { owner: Owner; who: Who };
type Kind = "shipment_resume_notice" | "send_back_to_customer";
let pg: Awaited<ReturnType<typeof fixture>>, app: pgDriver.Client, b: ReturnType<typeof bench>;
let seller: Seller, other: Seller, server: Server, base: string;
// 받는 사람과 고객이 쓴 글. 응답과 로그와 접수 기록 어디에도 나오면 안 된다.
const secrets = ["수취인비밀", "01099998888", "비밀주소", "고객이쓴사유"], typed = "고객이쓴옵션";
const logs: string[] = [];

async function asOwner<T>(who: { sellerId: string; userId: string }, work: () => Promise<T>): Promise<T> {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.sellerId, who.userId]);
    const value = await work(); await pg.setup.query("COMMIT"); return value;
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
async function open(label: string): Promise<Seller> {
  const owner = await pg.owner(label), [supplier, product, option, source] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await asOwner(owner, async () => {
    await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성 공급처','supplier','합성','manual','manual','합성')", [supplier, owner.sellerId]);
    await pg.setup.query("INSERT INTO products(id,seller_id,name,default_supplier_id) VALUES($1,$2,'제주 감귤',$3)", [product, owner.sellerId, supplier]);
    await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) VALUES($1,$2,$3,'5kg')", [option, owner.sellerId, product]);
    await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성')", [source, owner.sellerId]);
  });
  // bench가 읽는 값만 채운다.
  return { owner, who: { seller: owner.sellerId, user: owner.userId, source, option, product, supplier } as unknown as Who };
}

beforeAll(async () => {
  pg = await fixture();
  app = new pgDriver.Client({ connectionString: pg.appUrl }); await app.connect();
  b = bench(pg.setup, app); await b.load();
  seller = await open("직접 전하는 판매자"); other = await open("다른 판매자");
  await asOwner(seller.owner, () => pg.setup.query("UPDATE sellers SET business_name='귤상점' WHERE id=$1", [seller.owner.sellerId]));
  for (const name of ["error", "warn", "log", "info"] as const) vi.spyOn(console, name).mockImplementation((...values) => { logs.push(values.map(String).join(" ")); });
  server = createServer((incoming, outgoing) => { void (async () => {
    const init: RequestInit & { duplex?: "half" } = { method: incoming.method, headers: incoming.headers as Record<string, string> };
    if (incoming.method !== "GET") { init.body = incoming as unknown as BodyInit; init.duplex = "half"; }
    const response = await routeWebApi(new Request(`${base}${incoming.url}`, init), () => new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, base)));
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  })().catch(error => { outgoing.statusCode = 500; outgoing.end(String(error)); }); });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  vi.restoreAllMocks();
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await app?.end(); await pg?.close();
});

type Action = "manual-delivered" | "resume-delivered" | "sent-back";
type Extra = { key?: string; revision?: string | null; from?: Seller; headers?: Record<string, string>; body?: string };
const url = (claim: string, action: string) => `${base}/v1/claims/${claim}/${action}`;
async function read(response: Response) {
  const text = await response.text();
  for (const secret of secrets) expect(text).not.toContain(secret);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = JSON.parse(text);
  if (response.status !== 200) expect(schemaErrors("Problem", body)).toEqual([]);
  return { status: response.status, replayed: response.headers.get("idempotency-replayed"), body };
}
async function message(claim: string, from = seller) { return hidden(await read(await fetch(url(claim, "manual-message"), { headers: { cookie: `so_session=${from.owner.token}` } }))); }
/** 판매처 옵션 원문은 대표가 보는 Claim에는 있지만 공급처에 전할 문구에는 없다. */
function hidden<T>(result: T): T { expect(JSON.stringify(result)).not.toContain(typed); return result; }
async function press(claim: string, action: Action, revision: number, { key = randomUUID(), revision: header = String(revision), from = seller, headers = {}, body }: Extra = {}) {
  const result = await read(await fetch(url(claim, action), { method: "POST", ...(body === undefined ? {} : { body }), headers: {
    cookie: `so_session=${from.owner.token}`, origin: base, "x-csrf-token": from.owner.csrf, "idempotency-key": key, ...(header === null ? {} : { "x-expected-revision": header }), ...headers } }));
  if (result.status === 200) expect(schemaErrors(action === "manual-delivered" ? "Claim" : "ClaimFollowupResult", result.body)).toEqual([]);
  if (result.status === 409 && action !== "manual-delivered") expect(schemaErrors("ClaimFollowupConflict", result.body)).toEqual([]);
  return result;
}

const save = <T>(run: (c: pgDriver.Client) => Promise<T>, client = app) => b.save(seller.who, run, client);
/** 이행(ORD)이나 클레임을 차례대로 옮긴다. 송장은 이 이행의 송장을 넣는다. */
const walk = (o: Order, ...names: string[]) => async (c: pgDriver.Client) => {
  for (const name of names) if (name === "송장") await b.ship(c, seller.who, o.run, day(6));
  else if (name === "CAN-24" || name === "RET-18") {
    const event = randomUUID(), who = seller.who;
    await b.move(c, who, o.claim, name, day(6), {}, { id: event, actor_type: "owner", actor_id: who.user });
    await c.query("INSERT INTO delivery_attempts(seller_id,claim_id,channel,confirmation_kind,confirmed_by,confirmed_at,mark_event_id) VALUES($1,$2,'manual','seller_mark',$3,$4,$5)", [who.seller, o.claim, who.user, day(6), event]);
  } else await b.move(c, seller.who, name.startsWith("ORD") ? o.run : o.claim, name, day(6), ["RET-09", "RET-24", "RET-25"].includes(name) ? { closed_at: day(6) } : {});
};
async function sentOrder(): Promise<Order> {
  const o = await b.make(seller.who, "manual", "발주전송됨");
  await asOwner(seller.owner, async () => {
    await pg.setup.query("UPDATE order_items SET option_snapshot=$2 WHERE id=$1", [o.item, typed]);
    await pg.setup.query("UPDATE order_recipients SET encrypted_name=$2 WHERE order_item_id=$1", [o.item, Buffer.from("수취인비밀 01099998888 비밀주소")]);
  });
  return o;
}
/** 출고 중지를 전하기를 기다리는 취소. */
async function asking(...more: string[]): Promise<Order> {
  const o = await sentOrder();
  o.claim = await save(c => b.claim(c, seller.who, o, day(2)));
  await save(walk(o, "ORD-12", "CAN-23"));
  if (more.length) await save(walk(o, ...more));
  return o;
}
async function returned(kind: "return" | "exchange", ...more: string[]): Promise<Order> {
  const o = await b.make(seller.who, "manual", "발송처리완료");
  o.claim = await save(c => b.claim(c, seller.who, o, day(2), { kind, cancel_state: null, return_state: "접수감지" }));
  if (more.length) await save(walk(o, ...more));
  return o;
}
async function task(o: Order, kind: Kind, ...steps: string[]) {
  const id = await save(async c => {
    const made = (await c.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,$2,'claim',$3,'클레임',false,'열림') RETURNING id", [seller.who.seller, kind, o.claim])).rows[0].id as string;
    await c.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [seller.who.seller, made, o.item]); return made;
  });
  for (const step of steps) await save(c => b.move(c, seller.who, id, step, day(3)));
  return id;
}
/** 철회로 끝난 취소와 다시 보내 달라고 알리기. */
async function resumed(...steps: string[]) { const o = await asking("CAN-24", "ORD-30", "CAN-19"); return { o, task: await task(o, "shipment_resume_notice", ...steps) }; }
/** 도착한 뒤 철회된 반품과 돌려보내기. */
async function goingBack(...steps: string[]) { const o = await returned("return", "RET-17", "RET-18", "RET-02", "RET-24"); return { o, task: await task(o, "send_back_to_customer", ...steps) }; }
const version = async (claim: string) => Number((await pg.setup.query("SELECT version FROM claims WHERE id=$1", [claim])).rows[0].version);
const events = async (column: "claim_id" | "exception_id", id: string) => (await pg.setup.query(`SELECT transition_id FROM state_events WHERE ${column}=$1 ORDER BY aggregate_version`, [id])).rows.map(row => (row.transition_id as string).slice(4));
const marks = async (claim: string) => (await pg.setup.query("SELECT d.channel,d.confirmation_kind,d.confirmed_by,d.confirmed_at=e.occurred_at same,e.actor_type,e.actor_id,e.transition_id,abs(extract(epoch FROM e.recorded_at-e.occurred_at))<5 recorded FROM delivery_attempts d JOIN state_events e ON e.id=d.mark_event_id WHERE d.claim_id=$1", [claim])).rows;
const receipts = async () => (await pg.setup.query("SELECT count(*)::int n FROM command_receipts WHERE seller_id=$1", [seller.who.seller])).rows[0].n as number;
/** 클레임을 뺀 나머지: 이행, 차수, 받는 사람은 누른 뒤에도 그대로다. */
const around = async (o: Order) => (await pg.setup.query("SELECT f.state,f.version::int fv,p.state batch,p.version::int pv,r.encrypted_name,r.masked_at,r.mask_due_at FROM fulfillment_runs f JOIN purchase_orders p ON p.id=$2 JOIN order_recipients r ON r.order_item_id=f.order_item_id WHERE f.id=$1", [o.run, o.batch])).rows[0];

describe("보낼 문구", () => {
  const order = async (o: Order) => (await pg.setup.query("SELECT o.external_order_id n FROM orders o JOIN order_items i ON i.order_id=o.id WHERE i.id=$1", [o.item])).rows[0].n as string;
  it("출고 중지·취소 완료·회수·교환·다시 보내기를 COPY 글자대로 주고 저장하지 않는다", async () => {
    const stop = await asking(), before = await version(stop.claim), n = await order(stop), rest = "아직 보내지 않으셨으면 출고를 멈추고 알려 주세요. 이미 보내셨으면 택배사와 송장번호를 알려 주세요";
    const first = await message(stop.claim);
    expect(schemaErrors("ClaimManualMessage", first.body)).toEqual([]);
    expect(first).toMatchObject({ status: 200, body: { message: `귤상점입니다. 주문 ${n} 제주 감귤 5kg 1개에 취소 요청이 왔습니다. ${rest}`, supplierContact: null } });
    await save(walk(stop, "CAN-27")); expect((await message(stop.claim)).body.message).toBe(first.body.message);
    await save(c => b.collect(c, stop.item, day(7), true));
    expect((await message(stop.claim)).body.message).toBe(`귤상점입니다. 주문 ${n} 제주 감귤 5kg 1개는 취소됐습니다. ${rest}`);
    expect(await version(stop.claim)).toBe(before + 1);
    for (const [kind, word] of [["return", "반품"], ["exchange", "교환"]] as const) {
      const back = await returned(kind, "RET-17");
      expect((await message(back.claim)).body.message).toBe(`귤상점입니다. 주문 ${await order(back)} 제주 감귤 5kg 1개에 ${word} 요청이 왔습니다. 물건이 도착하면 상태를 확인해 사진과 함께 알려 주세요`);
    }
    const refused = await asking("CAN-24", "ORD-30", "CAN-34"); await task(refused, "shipment_resume_notice");
    for (const o of [(await resumed()).o, (await resumed("EXC-08")).o, refused]) expect((await message(o.claim)).body.message).toBe(`귤상점입니다. 출고 중지를 부탁드린 주문 ${await order(o)} 제주 감귤 5kg 1개는 취소가 없어졌습니다. 다시 보내 주세요`);
  });
  it("상점명이 없으면 인사만 빼고, 상품 연결이 없으면 판매처 상품명만 쓴다", async () => {
    const o = await asking();
    await asOwner(seller.owner, () => pg.setup.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=$1", [o.item]));
    expect((await message(o.claim)).body.message).toContain(" 감귤 1개에 취소 요청이 왔습니다.");
    const mine = await b.make(other.who, "manual", "발주전송됨");
    mine.claim = await b.save(other.who, c => b.claim(c, other.who, mine, day(2)));
    await b.save(other.who, async c => { await b.move(c, other.who, mine.run, "ORD-12", day(6)); await b.move(c, other.who, mine.claim, "CAN-23", day(6)); });
    expect((await message(mine.claim, other)).body.message).toMatch(/^주문 \S+ 제주 감귤 5kg 1개에 취소 요청이 왔습니다\./);
  });
  describe("품목명은 발주를 받은 공급처의 것이다", () => {
    let first: string, second: string;
    const said = async (o: Order) => /품목명은 (.*?)입니다\. /.exec((await message(o.claim)).body.message)?.[1] ?? null;
    const name = (supplier: string, value: string) => asOwner(seller.owner, () => pg.setup.query("INSERT INTO sale_option_supplier_items(seller_id,sale_option_id,supplier_id,item_name,confirmed_by_user_id) VALUES($1,$2,$3,$4,$5)", [seller.who.seller, seller.who.option, supplier, value, seller.owner.userId]));
    const forget = () => asOwner(seller.owner, () => pg.setup.query("DELETE FROM sale_option_supplier_items WHERE seller_id=$1", [seller.who.seller]));
    beforeAll(async () => { await save(async c => { first = await b.supplier(c, seller.who, "manual"); second = await b.supplier(c, seller.who, "manual", "대체"); }); });
    afterEach(forget);
    it("출고 중지, 회수, 다시 보내기에 모두 붙고, 상품의 공급처를 바꿔도 받은 공급처의 것이다", async () => {
      const orders = [await asking(), await returned("return", "RET-17"), await returned("exchange", "RET-17"), (await resumed()).o];
      await name(first, "투쁠감귤 x 2"); await name(second, "대체 감귤"); await name(seller.who.supplier, "기본 감귤");
      await asOwner(seller.owner, () => pg.setup.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [seller.who.product, second]));
      for (const o of orders) expect(await said(o)).toBe("투쁠감귤 x 2");
      expect((await message(orders[0]!.claim)).body.message).toContain("1개에 취소 요청이 왔습니다. 품목명은 투쁠감귤 x 2입니다. 아직 보내지");
      await asOwner(seller.owner, () => pg.setup.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [seller.who.product, seller.who.supplier]));
    });
    it("대체 공급처로 보낸 주문은 대체 공급처의 것이고, 그 이름이 없으면 앞 공급처의 것을 쓰지 않는다", async () => {
      const o = await b.make(seller.who, "manual", "공급사불가");
      await save(async c => {
        await b.free(c, o); await b.move(c, seller.who, o.run, "ORD-18", day(2), { supplier_id: second });
        Object.assign(o, await b.place(c, seller.who, o, "manual", second)); await b.send(c, seller.who, o, "manual", day(3));
      });
      o.claim = await save(c => b.claim(c, seller.who, o, day(4))); await save(walk(o, "ORD-12", "CAN-23"));
      await name(first, "투쁠감귤 x 2"); expect(await said(o)).toBeNull();
      await name(second, "대체 감귤"); expect(await said(o)).toBe("대체 감귤");
    });
    it("다른 공급처에 맡긴 교환 재발송을 아직 보내지 않았으면 물건을 보낸 공급처의 것이다", async () => {
      const o = await b.make(seller.who, "manual", "발송처리완료");
      await save(async c => {
        await b.free(c, o); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [o.run]);
        const swap = await b.claim(c, seller.who, o, day(6), { kind: "exchange", cancel_state: null, return_state: "접수감지" }), run = randomUUID();
        await c.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,supplier_id,kind,replacement_claim_id,prior_run_id,option_snapshot,components_snapshot,state) VALUES($1,$2,$3,$4,'replacement',$5,$6,'{}','[]','신규')", [run, seller.who.seller, o.item, second, swap, o.run]);
        await b.move(c, seller.who, run, "ORD-01", day(6)); await b.place(c, seller.who, { item: o.item, run }, "manual", second);
      });
      o.claim = await save(async c => b.claim(c, seller.who, o, day(7), { kind: "return", cancel_state: null, return_state: "접수감지" })); await save(walk(o, "RET-17"));
      await name(first, "투쁠감귤 x 2"); await name(second, "대체 감귤"); expect(await said(o)).toBe("투쁠감귤 x 2");
    });
    describe("둘째 공급처의 차수가 전달됐어도, 그 줄이 전달된 것이어야 그 공급처의 것이다", () => {
      const later = (days: number, hours = 0) => new Date(day(days).getTime() + hours * 3_600_000);
      /** 차수만 보낸다. 줄과 이행은 그대로다. */
      const arrive = async (c: pgDriver.Client, batch: string, at: Date) => {
        const event = randomUUID();
        const attempt = (await c.query("INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at) VALUES($1,$2,'portal','합성',$3,'webhook',$4) RETURNING id", [seller.who.seller, batch, randomUUID(), at])).rows[0].id as string;
        await b.move(c, seller.who, batch, "PO-06", at, { delivered_at: at, delivery_evidence_event_id: event, delivery_attempt_id: attempt }, { id: event });
      };
      const end = async (c: pgDriver.Client, o: Order, at: Date) => {
        await c.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [o.line, at]); await c.query("SELECT so_release_ended_assignment($1,$2)", [o.batch, o.item]);
      };
      const exclude = (c: pgDriver.Client, o: Order, back = false) => c.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at,override_by,override_at) VALUES($1,$2,$3,$4,'재조회 실패',$5,$6,$7)",
        [seller.who.seller, o.batch, o.item, o.line, day(6), back ? seller.owner.userId : null, back ? day(6) : null]);
      /** 처음 공급처가 보낸 주문의 교환 재발송을 둘째 공급처의 차수에 넣고, 그 뒤에 들어온 반품의 회수 안내를 읽는다. */
      it.each<[string, string, boolean, (c: pgDriver.Client, o: Order) => Promise<void>]>([
        // 전송 중인 줄은 DB가 끝내지 못하게 하므로, 보내기 전에 끝난 줄이다.
        ["전달 전에 끝남", "투쁠감귤 x 2", false, async (c, o) => { await end(c, o, day(6)); await b.sending(c, seller.who, o.batch, later(6, 1)); await arrive(c, o.batch, later(6, 2)); }],
        ["전달과 같은 시각에 끝남", "투쁠감귤 x 2", false, async (c, o) => { await end(c, o, day(6)); await b.sending(c, seller.who, o.batch, day(6)); await arrive(c, o.batch, day(6)); }],
        ["확정할 때 제외됨", "투쁠감귤 x 2", false, async (c, o) => { await exclude(c, o); await b.sending(c, seller.who, o.batch, day(6)); await arrive(c, o.batch, later(6, 1)); }],
        ["확정할 때 제외되고 전달 뒤에 끝남", "투쁠감귤 x 2", false, async (c, o) => { await exclude(c, o); await b.sending(c, seller.who, o.batch, day(6)); await arrive(c, o.batch, later(6, 1)); await end(c, o, later(6, 2)); }],
        ["제외를 되살려 전달됨", "대체 감귤", false, async (c, o) => { await exclude(c, o, true); await b.send(c, seller.who, o, "manual", day(6)); }],
        ["전달 뒤에 제외를 적고 끝남", "대체 감귤", true, async (c, o) => { await exclude(c, o); await end(c, o, later(6, 1)); }],
        ["앞 공급처의 줄이 제외됐던 적이 있음", "대체 감귤", false, async (c, o) => {
          await c.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at) SELECT seller_id,batch_id,order_item_id,id,'재조회 실패',$3 FROM po_lines WHERE order_item_id=$1 AND id<>$2", [o.item, o.line, day(6)]);
          await b.send(c, seller.who, o, "manual", day(6));
        }],
        ["전달 뒤에 끝남", "대체 감귤", true, (c, o) => end(c, o, later(6, 1))],
        ["전달 뒤에 끝나고 차수를 다시 전달함", "대체 감귤", true, async (c, o) => { await end(c, o, later(6, 1)); for (const name of ["PO-12", "PO-14"]) await b.move(c, seller.who, o.batch, name, later(6, 2)); await arrive(c, o.batch, later(6, 3)); }],
      ])("%s: %s", async (_name, want, sent, run) => {
        const o = await b.make(seller.who, "manual", "발송처리완료");
        const again = await save(c => b.reship(c, seller.who, o, second, day(6), sent)); await save(c => run(c, again));
        again.claim = await save(c => b.claim(c, seller.who, o, day(7), { kind: "return", cancel_state: null, return_state: "접수감지" })); await save(walk(again, "RET-17"));
        await name(first, "투쁠감귤 x 2"); await name(second, "대체 감귤"); expect(await said(again)).toBe(want);
      });
      it("양식을 고정한 차수는 제외 기록이 아니라 고정본에 든 줄로 가린다", async () => {
        const [left, kept] = [await b.make(seller.who, "manual", "발송처리완료"), await b.make(seller.who, "manual", "발송처리완료")];
        await name(first, "투쁠감귤 x 2"); await name(second, "대체 감귤");
        for (const [o, printed] of [[left, false], [kept, true]] as const) {
          const again = await save(c => b.reship(c, seller.who, o, second));
          // 고정본을 만드는 데 드는 양식과 파일은 이 판단과 상관없어, 두 표의 줄만 심는다.
          await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
          const snapshot = randomUUID();
          await pg.setup.query("UPDATE purchase_orders SET template_snapshot_id=$2 WHERE id=$1", [again.batch, snapshot]);
          if (printed) {
            await pg.setup.query("INSERT INTO batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,order_quantity_text) VALUES($1,$2,$3,$4,$5,'1')", [seller.who.seller, again.batch, snapshot, again.line, again.item]);
            await exclude(pg.setup, again); await pg.setup.query("UPDATE po_exclusions SET created_at=$2 WHERE line_id=$1", [again.line, day(0)]);
          }
          await pg.setup.query("COMMIT");
          again.claim = await save(c => b.claim(c, seller.who, o, day(7), { kind: "return", cancel_state: null, return_state: "접수감지" })); await save(walk(again, "RET-17"));
          expect(await said(again)).toBe(printed ? "대체 감귤" : "투쁠감귤 x 2");
        }
      });
    });
    it("교환 재발송을 다른 공급처가 보낸 뒤의 반품은 그 공급처의 것이다", async () => {
      const o = await b.make(seller.who, "manual", "발송처리완료");
      const again = await save(c => b.reship(c, seller.who, o, second));
      again.claim = await save(async c => b.claim(c, seller.who, o, day(7), { kind: "return", cancel_state: null, return_state: "접수감지" })); await save(walk(again, "RET-17"));
      await name(first, "투쁠감귤 x 2"); await name(second, "대체 감귤"); expect(await said(again)).toBe("대체 감귤");
    });
    it("적어 두지 않았거나 찍히는 이름과 같으면 붙이지 않는다", async () => {
      const o = await asking(); expect(await said(o)).toBeNull();
      await name(first, "제주 감귤 5kg"); expect(await said(o)).toBeNull();
    });
  });
  describe("{n}개는 판매처 주문 수량에 그 주문이 따르는 연결의 배수를 곱한다(R466)", () => {
    let listing: string, revision = 0;
    beforeAll(async () => {
      listing = randomUUID();
      await asOwner(seller.owner, () => pg.setup.query("INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,$3,'배수','배수','감귤 묶음','묶음','발견됨')", [listing, seller.who.seller, seller.who.source]));
    });
    /** 지금 규칙을 물리고 새 배수의 규칙을 활성으로 둔다. */
    const rule = (multiplier: number) => asOwner(seller.owner, async () => {
      await pg.setup.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE listing_id=$1 AND retired_at IS NULL", [listing]);
      return (await pg.setup.query("INSERT INTO mapping_rules(seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) VALUES($1,$2,$3,'배수','묶음',$4,$5,$6,$7,clock_timestamp()) RETURNING id", [seller.who.seller, listing, seller.who.source, seller.who.option, multiplier, ++revision, seller.owner.userId])).rows[0].id as string;
    });
    const link = (o: Order, id: string | null, quantity = 1) => asOwner(seller.owner, () => pg.setup.query("UPDATE order_items SET listing_id=$2,mapping_rule_id=$3,quantity=$4 WHERE id=$1", [o.item, listing, id, quantity]));
    const count = async (o: Order) => /(\d+)개/.exec((await message(o.claim)).body.message)![1];
    const every = async () => [await asking(), await returned("return", "RET-17"), await returned("exchange", "RET-17"), (await resumed()).o];
    it.each([[1, 3, "3"], [2, 1, "2"], [2, 3, "6"]])("배수 %i, 주문 %i개", async (multiplier, quantity, want) => {
      const id = await rule(multiplier); for (const o of await every()) { await link(o, id, quantity); expect(await count(o)).toBe(want); }
    });
    it("발주한 뒤 새 배수의 규칙으로 바뀌어도 발주할 때의 배수다", async () => {
      const id = await rule(2), orders = await every(); for (const o of orders) await link(o, id);
      await rule(5); for (const o of orders) expect(await count(o)).toBe("2");
    });
    it("연결되지 않은 주문과 규칙이 없는 주문은 판매처 주문 수량이다", async () => {
      await rule(4); const [plain, unlinked] = [await asking(), await asking()];
      await link(plain, null, 3); expect(await count(plain)).toBe("3");
      await link(unlinked, null, 3); await asOwner(seller.owner, () => pg.setup.query("UPDATE order_items SET sale_option_id=NULL WHERE id=$1", [unlinked.item])); expect(await count(unlinked)).toBe("3");
    });
  });
  it("전할 때가 아니면 409, 남의·없는 클레임은 404, 세션이 없으면 401", async () => {
    const o = await asking("CAN-24");
    expect(await message(o.claim)).toMatchObject({ status: 409, body: { code: "INVALID_TRANSITION", currentState: "출고확인중", currentStateDomain: "cancel" } });
    await save(walk(o, "CAN-06")); expect((await message(o.claim)).status).toBe(409);
    expect((await message((await resumed("EXC-04")).o.claim)).status).toBe(409);
    for (const [claim, from] of [[o.claim, other], [randomUUID(), seller], ["없는-클레임", seller]] as const) expect(await message(claim, from)).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
    expect((await read(await fetch(url(o.claim, "manual-message")))).status).toBe(401);
  });
});

describe("전달함", () => {
  it.each<[string, () => Promise<Order>, string, string, string]>([
    ["출고 중지", () => asking(), "CAN-24", "출고확인중", "cancelState"],
    ["전하지 않은 채 기한이 지남", () => asking("CAN-27"), "CAN-47", "판매자확인필요", "cancelState"],
    ["회수 안내", () => returned("return", "RET-17"), "RET-18", "회수진행", "returnState"],
  ])("%s: 상태와 표시를 한 번 남기고, 재생은 같은 답이고, 다시 누르면 409다", async (_name, make, transition, state, column) => {
    const o = await make(), at = await version(o.claim), before = await around(o), key = randomUUID();
    const done = await press(o.claim, "manual-delivered", at, { key });
    expect(done).toMatchObject({ status: 200, replayed: "false", body: { id: o.claim, orderItemId: o.item, revision: at + 1, [column]: state, reason: "", collectionTracking: null, occurredAt: null, observedAt: day(2).toISOString() } });
    expect(await marks(o.claim)).toEqual([{ channel: "manual", confirmation_kind: "seller_mark", confirmed_by: seller.owner.userId, same: true, actor_type: "owner", actor_id: seller.owner.userId, transition_id: `TRN-${transition}`, recorded: true }]);
    expect((await events("claim_id", o.claim)).at(-1)).toBe(transition);
    expect(await around(o)).toEqual(before);
    expect(await press(o.claim.toUpperCase(), "manual-delivered", at, { key })).toEqual({ ...done, replayed: "true" });
    // 이미 누른 것은 판이 맞든 틀리든 409다.
    for (const revision of [at, at + 1]) expect(await press(o.claim, "manual-delivered", revision)).toMatchObject({ status: 409, body: { code: "INVALID_TRANSITION" } });
    expect(await version(o.claim)).toBe(at + 1); expect(await marks(o.claim)).toHaveLength(1);
  });
  it("재생은 명령 결과의 판과 상태를 보존하고 판매처 상태, 이름, 시각, 기한은 최신을 낸다", async () => {
    const o = await asking(), at = await version(o.claim), key = randomUUID(), done = await press(o.claim, "manual-delivered", at, { key });
    expect(done).toMatchObject({ status: 200, replayed: "false", body: { occurredAt: null, observedAt: day(2).toISOString() } });
    await asOwner(seller.owner, async () => {
      await pg.setup.query("UPDATE order_items SET name_snapshot='새 상품', option_snapshot='새 옵션' WHERE id=$1", [o.item]);
      await pg.setup.query("UPDATE claims SET external_status_raw='새 상태', external_created_at=$2, observed_at=$3, deadline_at=$4, deadline_date_only=false WHERE id=$1", [o.claim, day(1), day(4), day(7)]);
    });
    await save(walk(o, "ORD-30", "CAN-19"));
    expect(await press(o.claim, "manual-delivered", at, { key })).toEqual({ ...done, replayed: "true", body: { ...done.body,
      productName: "새 상품", optionName: "새 옵션", rawState: "새 상태", occurredAt: day(1).toISOString(), observedAt: day(4).toISOString(), dueAt: day(7).toISOString(),
    } });
  });
  it("마지막 사건은 일어난 시각이 아니라 판으로 가린다", async () => {
    const o = await asking(); await save(c => b.move(c, seller.who, o.claim, "CAN-27", day(5)));
    expect((await press(o.claim, "manual-delivered", await version(o.claim))).status).toBe(200);
    const late = await asking("CAN-24"); await save(c => b.move(c, seller.who, late.claim, "CAN-06", day(5)));
    expect((await press(late.claim, "manual-delivered", await version(late.claim))).status).toBe(409);
  });
  it("전한 뒤 기한이 지난 것(CAN-06)과 자체 출고의 확인 필요(CAN-28)는 받지 않는다", async () => {
    const late = await asking("CAN-24", "CAN-06");
    const own = await b.make(seller.who, "self", "발주전송됨"); own.claim = await save(c => b.claim(c, seller.who, own, day(2))); await save(walk(own, "ORD-13", "CAN-28"));
    for (const o of [late, own]) {
      const at = await version(o.claim), before = await marks(o.claim);
      expect(await press(o.claim, "manual-delivered", at)).toMatchObject({ status: 409, body: { currentState: "판매자확인필요" } });
      expect(await version(o.claim)).toBe(at); expect(await marks(o.claim)).toEqual(before);
    }
  });
});

describe("getClaim과 전달함은 같은 Claim을 낸다", () => {
  const look = async (claim: string) => { const result = await read(await fetch(`${base}/v1/claims/${claim}`, { headers: { cookie: `so_session=${seller.owner.token}` } })); expect(schemaErrors("Claim", result.body)).toEqual([]); return result; };
  /** 받은 접수 없이 회신의 줄만 심는다. 이 판단에는 줄의 값만 쓴다. */
  const later = async (work: () => Promise<unknown>) => { await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica"); await work(); await pg.setup.query("COMMIT"); };
  const reply = (o: Order, kind: string, result: string, photo: string | null = null) => pg.setup.query("INSERT INTO supplier_replies(seller_id,claim_id,order_item_id,receipt_id,reply_kind,reply_source,client_request_uuid,request_digest,occurred_at,result,reason,photo_asset_id) VALUES($1,$2,$3,$4,$5,'합성',$6,'합성',$7,$8,'고객이쓴사유',$9)",
    [seller.who.seller, o.claim, o.item, randomUUID(), kind, randomUUID(), day(6), result, photo]);
  const synthetic = async () => { const o = await sentOrder(); o.claim = await save(c => b.claim(c, seller.who, o, day(2), { external_claim_key: `order-state-cancel:${o.item}` })); await save(walk(o, "ORD-12", "CAN-23")); return o; };
  it.each<[string, () => Promise<Order>, string]>([["취소", () => asking(), "CANCEL"], ["기한이 지난 취소", () => asking("CAN-27"), "CANCEL"], ["주문 상태로 안 취소", synthetic, "ORDER_CANCELED"], ["반품", () => returned("return", "RET-17"), "RETURN"], ["교환", () => returned("exchange", "RET-17"), "EXCHANGE"]])("%s: 읽은 판으로 전달함이 되고, 직후의 두 응답이 같다", async (_name, make, kind) => {
    const o = await make(), first = await look(o.claim); expect(first).toMatchObject({ status: 200, body: { kind, orderItemId: o.item } });
    const done = await press(o.claim, "manual-delivered", first.body.revision); expect(done).toMatchObject({ status: 200, body: { revision: first.body.revision + 1 } });
    expect((await look(o.claim)).body).toEqual(done.body);
    // 앞에서 읽은 판은 이제 낡았다. 기한이 지난 취소는 두 번 누를 수 없다는 사유가 먼저다.
    expect([409, 412]).toContain((await press(o.claim, "manual-delivered", first.body.revision)).status);
  });
  it("전달함 뒤에 회신, 검수, 사진, 재발송이 생겨도 같은 키의 재생은 처음 결과이고 getClaim은 지금 값이다", async () => {
    const stop = await asking(), back = await returned("exchange", "RET-17"), photo = randomUUID();
    const marks = [] as { o: Order; key: string; at: number; done: Awaited<ReturnType<typeof press>> }[];
    for (const o of [stop, back]) { const key = randomUUID(), at = await version(o.claim); marks.push({ o, key, at, done: await press(o.claim, "manual-delivered", at, { key }) }); }
    // 회신만 오고 클레임의 판은 그대로일 때도 섞이지 않는다.
    await later(() => reply(stop, "stop", "중지함")); await later(() => reply(back, "arrival", "도착", photo));
    for (const { o, key, at, done } of marks) { expect(await version(o.claim)).toBe(at + 1); expect(await press(o.claim, "manual-delivered", at, { key })).toEqual({ ...done, replayed: "true" }); }
    await save(walk(stop, "ORD-14", "CAN-04")); await save(walk(back, "RET-19"));
    await later(async () => { await reply(back, "inspection", "정상"); await pg.setup.query("UPDATE claims SET replacement_run_id=$2 WHERE id=$1", [back.claim, back.run]); });
    for (const { o, key, at, done } of marks) expect(await press(o.claim, "manual-delivered", at, { key })).toEqual({ ...done, replayed: "true" });
    expect((await look(stop.claim)).body).toMatchObject({ cancelState: "판매처처리가능", supplierResponse: "중지함", supplierRespondedAt: day(6).toISOString() });
    expect((await look(back.claim)).body).toMatchObject({ returnState: "판매처처리대기", supplierResponse: "정상", inspection: "정상", photoFileIds: [photo], replacementOrderItemId: back.item });
  });
});

it("끝난 취소의 전달 조치는 거부하고 같은 주문에 다시 생긴 전달은 따로 받는다", async () => {
  const o = await asking(), revision = await version(o.claim), key = randomUUID(), action = "manual-delivered";
  const first = await press(o.claim, action, revision, { key });
  expect(first.status).toBe(200);
  await save(walk(o, "ORD-30", "CAN-19"));
  const before = [await around(o), await marks(o.claim), await events("claim_id", o.claim), await receipts()];
  expect(await press(o.claim, action, await version(o.claim))).toMatchObject({ status: 409, body: { code: "INVALID_TRANSITION" } });
  expect(await press(o.claim, action, revision, { key })).toEqual({ ...first, replayed: "true" });
  expect([await around(o), await marks(o.claim), await events("claim_id", o.claim), await receipts()]).toEqual(before);
  const next = { ...o, claim: await save(c => b.claim(c, seller.who, o, day(7))) };
  await save(walk(next, "ORD-12", "CAN-23"));
  expect(await press(next.claim, action, await version(next.claim))).toMatchObject({ status: 200, replayed: "false" });
  expect(await events("claim_id", next.claim)).toContain("CAN-24");
});

describe("클레임이 끝난 뒤의 할 일", () => {
  const cases: [Action, Kind, (...steps: string[]) => Promise<{ o: Order; task: string }>][] = [["resume-delivered", "shipment_resume_notice", resumed], ["sent-back", "send_back_to_customer", goingBack]];
  describe.each(cases)("%s", (action, kind, make) => {
    it.each<[string, string[], string[]]>([["열림", [], ["EXC-01", "EXC-02"]], ["긴급", ["EXC-05"], ["EXC-06", "EXC-02"]], ["미룸", ["EXC-08"], ["EXC-09", "EXC-01", "EXC-02"]], ["담당중", ["EXC-01"], ["EXC-02"]]])("%s에서 닫고 누른 시각과 사람을 한 번 남긴다", async (_state, steps, added) => {
      const { o, task: id } = await make(...steps), at = await version(o.claim), before = [await around(o), await marks(o.claim)], key = randomUUID();
      const done = await press(o.claim, action, at, { key });
      expect(done).toMatchObject({ status: 200, replayed: "false", body: { claimId: o.claim, orderItemId: o.item, revision: at, taskKind: kind } });
      expect(await events("exception_id", id)).toEqual([...steps, ...added]);
      const row = (await pg.setup.query("SELECT x.state,x.assignee_id,x.snoozed_until,x.resolved_at=e.occurred_at same,e.actor_id,e.occurred_at=$2::timestamptz answered FROM exceptions x JOIN state_events e ON e.exception_id=x.id AND e.transition_id='TRN-EXC-02' WHERE x.id=$1", [id, done.body.completedAt])).rows;
      expect(row).toEqual([{ state: "해결됨", assignee_id: seller.owner.userId, snoozed_until: null, same: true, actor_id: seller.owner.userId, answered: true }]);
      expect(await version(o.claim)).toBe(at); expect([await around(o), await marks(o.claim)]).toEqual(before);
      expect(await press(o.claim, action, at, { key })).toEqual({ ...done, replayed: "true" });
      expect(await press(o.claim, action, at + 5)).toMatchObject({ status: 409, body: { errors: [{ path: "/claimId", code: "FOLLOWUP_ALREADY_COMPLETED" }] } });
      expect(await events("exception_id", id)).toHaveLength(steps.length + added.length);
    });
    it("저절로 닫힌 할 일은 기록하지 않고, 열린 적이 없으면 다른 사유다", async () => {
      const { o, task: id } = await make("EXC-04"), at = await version(o.claim);
      for (const revision of [at, at + 1]) expect(await press(o.claim, action, revision)).toMatchObject({ status: 409, body: { errors: [{ code: "FOLLOWUP_AUTO_CLOSED" }] } });
      expect(await events("exception_id", id)).toEqual(["EXC-04"]);
      expect((await pg.setup.query("SELECT resolved_at,assignee_id FROM exceptions WHERE id=$1", [id])).rows).toEqual([{ resolved_at: null, assignee_id: null }]);
      const never = await asking();
      expect(await press(never.claim, action, await version(never.claim))).toMatchObject({ status: 409, body: { errors: [{ code: "STATE_NOT_ELIGIBLE" }] } });
    });
    it("저절로 닫힌 조치는 거부하고 같은 근거가 다시 열리면 한 번만 처리한다", async () => {
      const { o, task: closed } = await make("EXC-04"), at = await version(o.claim), count = await receipts();
      const before = [await around(o), await marks(o.claim), await events("exception_id", closed)];
      expect(await press(o.claim, action, at)).toMatchObject({ status: 409, body: { errors: [{ code: "FOLLOWUP_AUTO_CLOSED" }] } });
      expect([await around(o), await marks(o.claim), await events("exception_id", closed)]).toEqual(before);
      expect(await receipts()).toBe(count);
      const reopened = await task(o, kind), key = randomUUID();
      const result = await press(o.claim, action, at, { key });
      expect(result).toMatchObject({ status: 200, replayed: "false" });
      expect(await press(o.claim, action, at, { key })).toEqual({ ...result, replayed: "true" });
      expect(await events("exception_id", reopened)).toEqual(["EXC-01", "EXC-02"]);
    });
    it("다른 종류의 할 일은 닫지 않는다", async () => {
      const { o, task: id } = await make(), wrong = action === "sent-back" ? "resume-delivered" : "sent-back";
      expect(await press(o.claim, wrong, await version(o.claim))).toMatchObject({ status: 409, body: { errors: [{ code: "STATE_NOT_ELIGIBLE" }] } });
      expect(await events("exception_id", id)).toEqual([]);
    });
  });
});

describe("다시 보내 달라는 글은 그 취소의 할 일이 열려 있을 때만 준다", () => {
  it("한 주문에 취소가 둘이면 앞 취소의 요청은 뒤 취소의 할 일을 닫거나 그 문구를 읽지 않는다", async () => {
    const o = await asking("CAN-24", "ORD-30", "CAN-19"), before = o.claim;
    const after = { ...o, claim: await save(c => b.claim(c, seller.who, o, day(6))) };
    await save(walk(after, "ORD-12", "CAN-23", "CAN-24", "ORD-30", "CAN-19")); const id = await task(after, "shipment_resume_notice");
    expect(await message(before)).toMatchObject({ status: 409, body: { code: "INVALID_TRANSITION", currentState: "고객철회됨" } });
    expect(await press(before, "resume-delivered", await version(before))).toMatchObject({ status: 409, body: { errors: [{ code: "STATE_NOT_ELIGIBLE" }] } });
    expect(await events("exception_id", id)).toEqual([]);
    expect((await message(after.claim)).body.message).toContain("취소가 없어졌습니다. 다시 보내 주세요");
    expect((await press(after.claim, "resume-delivered", await version(after.claim))).status).toBe(200);
    expect(await events("exception_id", id)).toEqual(["EXC-01", "EXC-02"]);
  });
  it("다시 보내 달라고 전달한 뒤에는 문구가 409다", async () => {
    const { o } = await resumed(); expect((await message(o.claim)).status).toBe(200);
    expect((await press(o.claim, "resume-delivered", await version(o.claim))).status).toBe(200);
    expect(await message(o.claim)).toMatchObject({ status: 409, body: { code: "INVALID_TRANSITION", currentState: "고객철회됨", currentStateDomain: "cancel" } });
  });
});

it.each([["판매처가 거부함(RET-09)", ["RET-17", "RET-18", "RET-19", "RET-09"]], ["검수한 뒤 철회(RET-25)", ["RET-17", "RET-18", "RET-02", "RET-03", "RET-25"]]] as const)("돌려보냈어요: %s도 닫는다", async (_name, steps) => {
  const o = await returned("exchange", ...steps), id = await task(o, "send_back_to_customer");
  expect((await press(o.claim, "sent-back", await version(o.claim))).status).toBe(200); expect(await events("exception_id", id)).toEqual(["EXC-01", "EXC-02"]);
});

describe("권한·판·멱등의 순서", () => {
  const cases: [Action, () => Promise<{ claim: string }>][] = [["manual-delivered", () => asking()], ["resume-delivered", async () => (await resumed()).o], ["sent-back", async () => (await goingBack()).o]];
  it.each(cases)("%s: 다른 클레임에 쓴 멱등 키는 409이고 그 클레임에 아무것도 남기지 않는다", async (action, make) => {
    const [mine, next] = [await make(), await make()], at = await version(mine.claim), key = randomUUID();
    // 판이 같아야 대상만 다른 요청이다.
    expect(await version(next.claim)).toBe(at);
    expect((await press(mine.claim, action, at, { key })).status).toBe(200);
    const count = await receipts();
    expect(await press(next.claim, action, at, { key })).toMatchObject({ status: 409, body: { code: "IDEMPOTENCY_KEY_REUSED" } });
    expect(await receipts()).toBe(count); expect(await version(next.claim)).toBe(at);
    expect((await press(next.claim, action, at)).status).toBe(200);
  });
  it.each(cases)("%s: 거절한 요청은 아무것도 남기지 않는다", async (action, make) => {
    const { claim } = await make(), at = await version(claim), count = await receipts(), send = (extra: Extra, revision = at) => press(claim, action, revision, extra);
    expect((await send({ headers: { cookie: "" } })).status).toBe(401);
    expect(await send({ headers: { "x-csrf-token": "wrong" } })).toMatchObject({ status: 403 });
    expect((await send({ headers: { origin: "https://other.invalid" } })).status).toBe(403);
    expect(await send({ from: other })).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
    expect((await press(randomUUID(), action, at)).status).toBe(404);
    expect((await press("없는-클레임", action, at)).status).toBe(404);
    expect(await send({ revision: null })).toMatchObject({ status: 428, body: { code: "PRECONDITION_REQUIRED" } });
    expect((await send({ revision: "01" })).status).toBe(400);
    expect((await send({ body: "{}" })).status).toBe(400);
    expect((await send({ key: "" })).status).toBe(400);
    expect(await send({}, at + 1)).toMatchObject({ status: 412, body: { code: "VERSION_CONFLICT", currentRevision: at } });
    expect(await receipts()).toBe(count); expect(await version(claim)).toBe(at);
    const key = randomUUID(); expect((await send({ key })).status).toBe(200);
    expect(await send({ key }, at + 1)).toMatchObject({ status: 409, body: { code: "IDEMPOTENCY_KEY_REUSED" } });
    expect(await send({ key, from: other })).toMatchObject({ status: 404 });
  });
});

describe("두 요청이 겹침", () => {
  const pid = async (c: pgDriver.Client) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number;
  /** first가 상품주문을 잠그고 다 쓴 뒤 commit하지 않은 동안 누른다. 실제로 기다리는 것을 보고 commit한다. */
  async function behind(o: Order, first: (c: pgDriver.Client) => Promise<unknown>, tail: (c: pgDriver.Client) => Promise<unknown>, second: () => ReturnType<typeof press>, owner = false) {
    try {
      await app.query("BEGIN");
      // 대표의 요청은 인증 때 users 행을 먼저 잠근다.
      if (owner) { await app.query("SET LOCAL ROLE sellerorder_auth"); await app.query("SELECT set_config('app.user_id',$1,true),set_config('app.consent_manifest_digest',$2,true)", [seller.who.user, pg.manifestDigest]); await app.query("SELECT so_assert_auth_access($1,'owner')", [seller.owner.sessionId]); }
      await app.query("SET LOCAL ROLE sellerorder_app"); await app.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller.who.seller, seller.who.user]);
      await app.query("SELECT so_lock_mutation_roots(ARRAY['order_items'],ARRAY[$1::uuid])", [o.item]); await first(app);
      const pressed = second(), blocker = await pid(app);
      let waiter: number | undefined;
      for (let n = 0; waiter === undefined && n < 200; n++) waiter = (await pg.setup.query("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid)) AND query LIKE $2", [blocker, owner ? "%so_assert_auth_access%" : "%so_lock_mutation_roots%"])).rows[0]?.pid ?? (await new Promise<undefined>(resolve => setTimeout(resolve, 10)));
      expect(waiter, "누른 쪽은 다른 쓰기보다 먼저 상품주문에서 기다려야 한다").toBeDefined(); await blocked(pg.setup, waiter!, blocker);
      const written = (await pg.setup.query("SELECT DISTINCT relation::regclass::text t FROM pg_locks WHERE pid=$1 AND mode='RowExclusiveLock' AND relation IN ('command_receipts'::regclass,'claims'::regclass,'exceptions'::regclass,'state_events'::regclass,'delivery_attempts'::regclass)", [waiter])).rows;
      expect(written, "기다리는 동안 아직 아무 표에도 쓰지 않았다").toEqual([]);
      await tail(app); await app.query("COMMIT"); return await pressed;
    } catch (error) { await app.query("ROLLBACK"); throw error; }
  }
  /** 누른 쪽이 상품주문을 잠근 채 클레임에서 멈춰 있는 동안 다른 요청이 온다. */
  async function ahead(o: Order, first: () => ReturnType<typeof press>, then: (c: pgDriver.Client) => Promise<unknown>) {
    await pg.setup.query("BEGIN"); let held = true;
    try {
      await pg.setup.query("SELECT id FROM claims WHERE id=$1 FOR UPDATE", [o.claim]);
      const pressed = first(), holder = await pid(pg.setup), find = async (blocker: number) => {
        for (let n = 0; n < 200; n++) {
          const { rows } = await pg.setup.query<{ pid: number }>("SELECT pid FROM pg_locks WHERE NOT granted AND $1=ANY(pg_blocking_pids(pid))", [blocker]);
          if (rows[0]) return rows[0].pid;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        throw new Error("기다리는 요청이 없습니다.");
      };
      const presser = await find(holder);
      const later = save(async c => { await c.query("SELECT so_lock_mutation_roots(ARRAY['order_items'],ARRAY[$1::uuid])", [o.item]); await then(c); });
      later.catch(() => {}); expect(await find(presser)).toBe(appPid);
      await pg.setup.query("COMMIT"); held = false;
      const result = await pressed; await later; return result;
    } finally { if (held) await pg.setup.query("ROLLBACK"); }
  }
  let appPid: number;
  beforeAll(async () => { appPid = await pid(app); });
  const statuses = (results: { status: number }[]) => results.map(result => result.status).toSorted();

  it.each<[Action, () => Promise<Order>]>([["manual-delivered", () => asking()], ["manual-delivered", () => asking("CAN-27")], ["manual-delivered", () => returned("return", "RET-17")], ["resume-delivered", async () => (await resumed()).o], ["sent-back", async () => (await goingBack()).o]])("%s: 다른 키 둘은 하나만, 같은 키 둘은 한 번 저장하고 재생한다", async (action, make) => {
    const a = await make(), at = await version(a.claim), count = await receipts();
    expect(statuses(await Promise.all([press(a.claim, action, at), press(a.claim, action, at)]))).toEqual([200, 409]); expect(await receipts()).toBe(count + 1);
    const same = await make(), key = randomUUID(), revision = await version(same.claim), [x, y] = await Promise.all([press(same.claim, action, revision, { key }), press(same.claim, action, revision, { key })]);
    expect([x!.replayed, y!.replayed].toSorted()).toEqual(["false", "true"]); expect(x!.body).toEqual(y!.body); expect(await receipts()).toBe(count + 2);
    if (action === "manual-delivered") expect(await marks(same.claim)).toHaveLength(1);
  });

  it.each<[string, string[], string[], string, string]>([
    ["멈췄대요", ["CAN-27"], ["ORD-14"], "CAN-07", "판매처처리가능"],
    ["고객 철회", ["CAN-27"], ["ORD-30"], "CAN-30", "고객철회됨"], ["판매처 거부", ["CAN-27"], ["ORD-30"], "CAN-36", "취소거부됨"], ["전하기 전의 철회", [], ["ORD-30"], "CAN-37", "고객철회됨"],
  ])("이행을 옮기는 요청(%s)이 먼저면 교착 없이 기다렸다가 409다", async (_name, more, head, tail, state) => {
    const o = await asking(...more), at = await version(o.claim);
    // 이행을 옮기고 클레임을 옮기기 전에 누른다. 앞 잠금이 없으면 서로 기다린다(40P01).
    const pressed = await behind(o, walk(o, ...head), walk(o, tail), () => press(o.claim, "manual-delivered", at));
    expect(pressed).toMatchObject({ status: 409, body: { code: "INVALID_TRANSITION", currentState: state } });
    expect(await marks(o.claim)).toEqual([]); expect(await version(o.claim)).toBe(at + 1);
  });
  it("대표가 송장을 적은 것(이미 보냈대요)이 먼저면 인증에서 기다렸다가 409다", async () => {
    const o = await asking("CAN-27"), at = await version(o.claim);
    const pressed = await behind(o, walk(o, "송장", "ORD-15"), walk(o, "CAN-08"), () => press(o.claim, "manual-delivered", at), true);
    expect(pressed).toMatchObject({ status: 409, body: { currentState: "출고됨" } }); expect(await marks(o.claim)).toEqual([]);
  });
  // 송장을 넣는 저장은 commit 때 submitted_by의 외래 키로 users를 확인한다. 인증이 쥔 users 행을 기다리지 않으므로(DB.md §35) 교착하지 않는다.
  it("대표 인증 없이 넣은 송장(이미 보냈대요)이 먼저면 교착 없이 기다렸다가 409고 아무것도 남지 않는다", async () => {
    const o = await asking("CAN-27"), at = await version(o.claim), key = randomUUID(), count = await receipts();
    const pressed = await behind(o, walk(o, "송장", "ORD-15"), walk(o, "CAN-08"), () => press(o.claim, "manual-delivered", at, { key }));
    expect(pressed).toMatchObject({ status: 409, body: { code: "INVALID_TRANSITION", currentState: "출고됨" } });
    expect(await marks(o.claim)).toEqual([]); expect(await receipts()).toBe(count); expect((await events("claim_id", o.claim)).at(-1)).toBe("CAN-08");
    expect(logs.splice(0)).toEqual([]);
    expect(await press(o.claim, "manual-delivered", at, { key })).toMatchObject({ status: 409, body: { currentState: "출고됨" } });
  });
  it("전달함이 먼저면 공급처의 답이 이어서 저장된다", async () => {
    const o = await asking("CAN-27"), at = await version(o.claim);
    expect((await ahead(o, () => press(o.claim, "manual-delivered", at), walk(o, "ORD-14", "CAN-07"))).status).toBe(200);
    expect((await events("claim_id", o.claim)).slice(-2)).toEqual(["CAN-47", "CAN-07"]);
  });
  it.each<[string, Action, typeof resumed]>([["돌려보냈어요와 다시 들어온 반품", "sent-back", goingBack], ["다시 보내 달라고 전달함과 다시 온 취소", "resume-delivered", resumed]])("%s: 다시 온 것이 먼저면 저절로 닫힌 것으로 답한다", async (_name, action, make) => {
    const { o, task: id } = await make(), at = await version(o.claim);
    const again = async (c: pgDriver.Client) => { await b.claim(c, seller.who, o, day(7), action === "sent-back" ? { kind: "return", cancel_state: null, return_state: "접수감지" } : {}); };
    const pressed = await behind(o, again, c => b.move(c, seller.who, id, "EXC-04", day(7)), () => press(o.claim, action, at));
    expect(pressed).toMatchObject({ status: 409, body: { errors: [{ code: "FOLLOWUP_AUTO_CLOSED" }] } });
    expect(await events("exception_id", id)).toEqual(["EXC-04"]);
  });
  it("돌려보냈어요가 먼저면 반품이 다시 들어와도 돌려보낸 기록이 남는다", async () => {
    const { o, task: id } = await goingBack(), at = await version(o.claim);
    const pressed = await ahead(o, () => press(o.claim, "sent-back", at), async c => {
      await b.claim(c, seller.who, o, day(7), { kind: "return", cancel_state: null, return_state: "접수감지" });
      expect((await c.query("SELECT state FROM exceptions WHERE id=$1", [id])).rows[0].state).toBe("해결됨");
    });
    expect(pressed.status).toBe(200); expect(await events("exception_id", id)).toEqual(["EXC-01", "EXC-02"]);
  });
  it("먼저 잡은 쪽이 되돌아가면 누른 것이 저장된다", async () => {
    const o = await asking("CAN-27"), at = await version(o.claim);
    const pressed = await behind(o, async c => { await c.query("SAVEPOINT s"); await walk(o, "ORD-14", "CAN-07")(c); }, c => c.query("ROLLBACK TO s"), () => press(o.claim, "manual-delivered", at));
    expect(pressed.status).toBe(200); expect(await marks(o.claim)).toHaveLength(1);
  });
});

it("로그와 접수 기록에 문구와 받는 사람과 고객이 쓴 글이 없다", async () => {
  const stored = JSON.stringify((await pg.setup.query("SELECT response_ref,operation_kind FROM command_receipts")).rows);
  for (const secret of [...secrets, typed, "귤상점", "제주 감귤"]) { expect(logs.join("\n")).not.toContain(secret); expect(stored).not.toContain(secret); }
  expect(logs).toEqual([]);
});
