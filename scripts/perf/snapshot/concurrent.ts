// 홈을 저장하는 동안 다른 거래가 원천을 고칠 때 main과 시제품이 같은지 본다. reject.ts가 만든 perf_src의 바탕 행을 쓴다.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const pg = createRequire(new URL("../../../packages/server/package.json", import.meta.url))("pg");
type Client = { query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>; connect(): Promise<void>; end(): Promise<void> };
const config = JSON.parse(readFileSync(process.env.PERF_REJECT_STATE!, "utf8")) as { adminUrl: string; arms: Record<string, string>; sellers: { sellerId: string; userId: string }[] }, [A] = config.sellers as [{ sellerId: string; userId: string }];
const open = async (name: string) => { const url = new URL(config.adminUrl); url.pathname = "/" + name; const db = new pg.Client({ connectionString: url.href }) as Client; await db.connect(); await db.query("SET lock_timeout='2s'"); return db; };
const order = { read_snapshot_products: "product_id", read_snapshot_tasks: "position", read_snapshot_dispatches: "batch_id", read_snapshot_dispatch_items: "batch_id,order_item_id" };
const begin = async (db: Client) => { await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [A.sellerId, A.userId]); await db.query("SELECT 1 FROM public.products LIMIT 1"); };
async function home(db: Client, sends: boolean) {
  const root = async (kind: string, token: unknown) => (await db.query("INSERT INTO public.read_snapshots(seller_id,actor_user_id,kind,visibility_digest,connection_token_id,request_fingerprint_salt) VALUES($1,$2,$3,sha256('x'),$4,sha256(convert_to(gen_random_uuid()::text,'UTF8'))) RETURNING id", [A.sellerId, A.userId, kind, token])).rows[0]!.id;
  const connection = await root("connection_rows", null), token = (await db.query("INSERT INTO public.read_snapshot_tokens(seller_id,snapshot_id,kind) VALUES($1,$2,'listing_connection_rows') RETURNING id", [A.sellerId, connection])).rows[0]!.id, id = await root("home", token);
  for (const [table, by] of Object.entries(order)) { const columns = (await db.query("SELECT string_agg(quote_ident(attname::text),',' ORDER BY attnum) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attname NOT IN ('id','snapshot_id') AND ($2 OR attname NOT IN ('remaining','archived'))", ["public." + table, sends])).rows[0]!.c as string;
    await db.query(`INSERT INTO public.${table}(snapshot_id,${columns}) SELECT '${id}'::uuid,${columns} FROM perf_src.${table} ORDER BY ${by}`); }
}
const attempt = async (run: () => Promise<unknown>) => { const t = performance.now(); try { await run(); return { code: "통과", ms: Math.round(performance.now() - t) }; } catch (error) { const e = error as { code?: string; message: string }; return { code: `${e.code} ${e.message}`, ms: Math.round(performance.now() - t) }; } };
// 열쇠가 아닌 열을 고치는 평소의 업무 저장. 원천 표 전부의 이 판매자 행을 고친다.
const touch = ["products SET updated_at=updated_at", "sale_options SET updated_at=updated_at", "order_items SET updated_at=updated_at", "exceptions SET updated_at=updated_at", "claims SET updated_at=updated_at", "purchase_orders SET updated_at=updated_at", "po_lines SET updated_at=updated_at", "sales_listings SET updated_at=updated_at", "suppliers SET updated_at=updated_at"];
const business = async (db: Client) => { await db.query("SET LOCAL session_replication_role=replica"); for (const sql of touch) await db.query(`UPDATE public.${sql} WHERE seller_id=$1`, [A.sellerId]); };
const out: Record<string, Record<string, unknown>> = {};
await Promise.all(Object.entries(config.arms).map(async ([arm, name]) => {
  const a = await open(name), b = await open(name), sends = !["main", "p1", "p2old"].includes(arm), row: Record<string, unknown> = {};
  try {
    // 1) 다른 거래가 원천을 고치고 아직 끝내지 않았을 때 홈 저장이 기다리지 않는다.
    await b.query("BEGIN"); await business(b); await begin(a); row["업무 저장이 안 끝난 사이의 홈"] = await attempt(() => home(a, sends)); await a.query("ROLLBACK"); await b.query("ROLLBACK");
    // 2) 홈 저장이 안 끝났을 때 업무 저장이 기다리지 않는다.
    await begin(a); await home(a, sends); row["홈이 쥔 잠금"] = (await a.query("SELECT string_agg(DISTINCT c.relname||' '||l.mode,', ' ORDER BY c.relname||' '||l.mode) v FROM pg_locks l JOIN pg_class c ON c.oid=l.relation WHERE l.pid=pg_backend_pid() AND c.relkind='r' AND c.relnamespace='public'::regnamespace")).rows[0]!.v;
    await b.query("BEGIN"); row["홈이 안 끝난 사이의 업무 저장"] = await attempt(() => business(b)); await b.query("ROLLBACK"); await a.query("ROLLBACK");
    // 3) 홈이 읽기 시작한 뒤에 끝난 저장은 보지 않는다(고정 MVCC). 뒤에 연 홈이 옛 값을 저장하면 거부한다.
    const revise = (n: number) => b.query(`BEGIN; SET LOCAL session_replication_role=replica; UPDATE public.order_items SET mutation_revision=mutation_revision+(${n}) WHERE seller_id='${A.sellerId}'; COMMIT`);
    await begin(a); await revise(1);
    try { row["읽기 시작한 뒤에 바뀐 판"] = await attempt(() => home(a, sends)); await a.query("ROLLBACK"); await begin(a); row["바뀐 뒤에 연 홈의 옛 판"] = await attempt(() => home(a, sends)); await a.query("ROLLBACK"); } finally { await a.query("ROLLBACK"); await revise(-1); }
    // 4) 같은 판매자의 홈 둘을 동시에 저장한다.
    await begin(a); await begin(b); row["동시에 여는 홈 둘"] = await Promise.all([attempt(() => home(a, sends)), attempt(() => home(b, sends))]); await a.query("ROLLBACK"); await b.query("ROLLBACK");
  } finally { await a.end(); await b.end(); }
  out[arm] = row;
}));
writeFileSync(process.env.PERF_REJECT_OUT!, JSON.stringify(out, null, 1)); const strong = (v: unknown) => String(v).split(", ").filter(x => !x.endsWith(" AccessShareLock")).join(", "), locks = strong(out.main!["홈이 쥔 잠금"]);
// AccessShareLock은 읽은 표의 잠금이라 DDL과만 부딪친다. 나머지가 쓰기·행 잠금이다.
for (const [arm, row] of Object.entries(out)) console.log(arm, JSON.stringify({ ...row, "홈이 쥔 잠금": strong(row["홈이 쥔 잠금"]) === locks ? "쓰기·행 잠금이 main과 같음" : strong(row["홈이 쥔 잠금"]) })); console.log("main의 쓰기·행 잠금:", locks);
