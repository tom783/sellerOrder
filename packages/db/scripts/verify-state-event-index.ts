import assert from "node:assert/strict";
import type pg from "pg";
import { id } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { body, install } from "./state-event-fixture.ts";

// 상태 변경의 사건 검사(so_state_event_required)가 색인을 타게 고친 판(DB.md §27.11, T277-245). 전의 함수와 뒤의 함수에 같은 저장을 넣어 결과를 견주고, 색인·함수·CHECK·trigger가 함께 바뀌는지와 실제로 색인을 타는지를 본다. 격리 PG17 전용.
/** 대상 열. 색인이나 함수에서 읽어 견주면 둘 다 빠져도 통과하므로 여기에 적는다. 늘리는 차례는 DB.md §19.27.3. */
const COLUMNS = ["connection_id", "job_id", "fulfillment_id", "batch_id", "claim_id", "exception_id", "intake_id", "listing_id", "ai_task_id", "device_id", "registration_id", "sale_option_id"];
/** 이 함수를 쓰는 trigger: [이름, 표, 상태 열, domain, 대상 열] */
const TRIGGERS = [
  ["ai_task_event", "ai_tasks", "state", "ai_task", "ai_task_id"], ["batch_event", "purchase_orders", "state", "batch", "batch_id"], ["cancel_event", "claims", "cancel_state", "cancel", "claim_id"], ["connection_event", "channel_connections", "state", "connection", "connection_id"],
  ["device_event", "runner_devices", "state", "device", "device_id"], ["exception_event", "exceptions", "state", "exception", "exception_id"], ["fulfillment_event", "fulfillment_runs", "state", "fulfillment", "fulfillment_id"], ["intake_event", "intakes", "state", "intake", "intake_id"],
  ["job_event", "jobs", "state", "job", "job_id"], ["listing_event", "sales_listings", "mapping_state", "listing", "listing_id"], ["registration_event", "runner_registrations", "state", "registration", "registration_id"], ["return_event", "claims", "return_state", "return", "claim_id"]
] as const;
/** 이 함수를 쓰지 않는 domain. 상태 열이 없어 값이 바뀌었는지는 so_event_guard가 따로 본다. */
const OUTSIDE = ["sale_option"];
const NAME = "so_state_event_required", MESSAGE = "상태 변경과 같은 transaction의 사건 필요", INDEX = "state_event_version_once", LANES = 4;
const ok = (text: string) => process.stdout.write(`통과 ${text}\n`), lit = (v: unknown) => v === null ? "NULL" : `'${String(v).replaceAll("'", "''")}'`;
type Trigger = { name: string; table: string; column: string; domain: string; key: string };
type Move = Trigger & { transition: string; from: string; to: string };
type Result = { saved: boolean; code?: string; message?: string; by?: string; constraint?: string };
const triggers: Trigger[] = TRIGGERS.map(([name, table, column, domain, key]) => ({ name, table, column, domain, key })), tables = [...new Set(triggers.map(t => t.table))];
const e = await environment("stateevent"); await e.migrate(); const db = await e.client(), lanes: pg.Client[] = []; for (let n = 0; n < LANES; n++) lanes.push(await e.client());

// ---- 1. 목록: 색인 식 · 함수의 식 · CHECK · trigger · 표의 열을 위에 적은 것과 저마다 견준다
const names = (text: string) => [...text.matchAll(/\b(?:e\.)?([a-z_]+_id)\b/g)].map(m => m[1]!);
async function pins(c: pg.Client = db): Promise<string[]> {
  const bad: string[] = [], see = (what: string, run: () => void) => { try { run(); } catch { bad.push(what); } };
  const index = (await c.query("SELECT pg_get_indexdef(i.indexrelid) def,i.indisunique u,i.indisvalid v,pg_get_indexdef(i.indexrelid,3,true) expr FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname=$1", [INDEX])).rows[0];
  see("색인", () => { assert(index?.u && index.v); assert.deepEqual(names(index.expr), COLUMNS); assert.equal(index.def, `CREATE UNIQUE INDEX ${INDEX} ON public.state_events USING btree (seller_id, domain, COALESCE(${COLUMNS.join(", ")}), aggregate_version) WHERE (aggregate_version IS NOT NULL)`); });
  const source = (await c.query("SELECT prosrc FROM pg_proc WHERE oid=$1::regproc", [NAME])).rows[0].prosrc as string, found = [...source.replace(/--.*$/gm, "").matchAll(/COALESCE\(([^)]*)\)\s*=\s*NEW\.id/g)];
  see("함수", () => { assert.equal(found.length, 1); assert.equal(found[0]![1]!.replace(/\s/g, ""), COLUMNS.map(x => `e.${x}`).join(",")); });
  const check = (await c.query("SELECT pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid='state_events'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%num_nonnulls%'")).rows;
  see("CHECK", () => { assert.equal(check.length, 1); assert.equal(check[0].def, `CHECK ((num_nonnulls(${COLUMNS.join(", ")}) = 1))`); });
  // 행마다, 고친 뒤에, commit까지 미루고, WHEN도 열 목록도 없이, 켜져 있는 모양까지 본다.
  const actual = (await c.query("SELECT t.tgname||' '||pg_get_triggerdef(t.oid)||' '||t.tgenabled::text d FROM pg_trigger t WHERE t.tgfoid=$1::regproc AND NOT t.tgisinternal ORDER BY 1", [NAME])).rows.map(r => r.d as string);
  see("trigger", () => assert.deepEqual(actual, triggers.map(t => `${t.name} CREATE CONSTRAINT TRIGGER ${t.name} AFTER UPDATE ON public.${t.table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${NAME}('${t.column}', '${t.domain}', '${t.key}') O`).sort()));
  const uuids = (await c.query(`SELECT attname n FROM pg_attribute
    WHERE attrelid='state_events'::regclass AND attnum>0 AND NOT attisdropped AND atttypid='uuid'::regtype
      AND attname<>ALL(ARRAY['id','seller_id','actor_id','correlation_id','stop_delivery_event_id'])
    ORDER BY attnum`)).rows.map(r => r.n);
  see("표의 열", () => assert.deepEqual(uuids, COLUMNS)); return bad;
}

// ---- 2. 전수 비교
const rules = (await db.query("SELECT transition_id t,domain d,from_state f,to_state o,target_table r,state_column c,event_column k FROM so_transition_rules() ORDER BY 1")).rows;
const moves: Move[] = rules.filter(r => !OUTSIDE.includes(r.d)).map(r => { const t = triggers.find(t => t.domain === r.d); assert(t, `${r.t}: 이 domain의 trigger가 목록에 없음`); assert.deepEqual([r.r, r.c, r.k], [t.table, t.column, t.key], r.t); return { ...t, transition: r.t, from: r.f, to: r.o }; });
/** 다른 검사가 먼저 거부하면 견준 뜻이 없다. 이 함수의 trigger 12개만 남기고 표 11개와 사건 표의 다른 trigger·외래 키와, 표 11개의 CHECK·NOT NULL을 뗀다. 사건 표의 CHECK와 색인은 그대로 둔다. */
async function bare() {
  for (const t of [...tables, "state_events"]) await db.query(`ALTER TABLE ${t} DISABLE TRIGGER ALL; ALTER TABLE ${t} SET (autovacuum_enabled=false)`);
  for (const t of tables) { const x = (await db.query("SELECT (SELECT string_agg(format('DROP CONSTRAINT %I',conname),',') FROM pg_constraint WHERE conrelid=$1::regclass AND contype='c') c,(SELECT string_agg(format('ALTER %I DROP NOT NULL',attname),',') FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attnotnull AND attname NOT IN ('id','seller_id','version')) n", [t])).rows[0]; for (const part of [x.c, x.n]) if (part) await db.query(`ALTER TABLE ${t} ${part}`); }
  // TRN-ORD-60·62가 합쳐 한 번인 규칙(DB.md §36.3)은 이 함수의 것이 아니다. 같은 전이의 사건을 둘 넣는 사례를 막으므로 뺀다.
  await db.query("DROP INDEX state_events_not_shipped_once");
  for (const t of triggers) await db.query(`ALTER TABLE ${t.table} ENABLE TRIGGER ${t.name}`);
}
type Subject = { id: string; seller: string };
type Case = { name: string; saved: boolean; start?: string | null; other?: string; code?: string; only?: (m: Move) => boolean; steps: (m: Move, s: Subject) => string[] };
const SNAP = JSON.stringify(Object.fromEntries(["from", "to"].map((k, n) => [k, { supplier_id: `00000000-0000-4000-8000-00000000000${n}`, supplier_name: `공급처 ${n}` }]))), V = 5;
type Over = { key?: string; target?: string; seller?: string; domain?: string; from?: string; to?: string; v?: number | null };
const event = (m: Move, s: Subject, o: Over = {}) => `INSERT INTO state_events(seller_id,domain,${o.key ?? m.key},transition_id,from_state,to_state,actor_type,actor_id,reason_code,occurred_at,policy_revision,correlation_id,aggregate_version,switch_snapshot) VALUES(${[o.seller ?? s.seller, o.domain ?? m.domain, o.target ?? s.id, m.transition, o.from ?? m.from, o.to ?? m.to, "owner", s.id, "supplier_changed"].map(lit).join(",")},clock_timestamp(),'T277-245',gen_random_uuid(),${o.v === undefined ? V + 1 : lit(o.v)},${["TRN-ORD-46", "TRN-ORD-47"].includes(m.transition) ? lit(SNAP) : "NULL"})`;
const update = (m: Move, s: Subject, set: Record<string, unknown> = {}) => `UPDATE ${m.table} SET ${Object.entries({ [m.column]: m.to, version: V + 1, ...set }).map(([k, v]) => `${k}=${lit(v)}`).join(",")} WHERE id='${s.id}'`;
const other = (m: Move) => triggers[(triggers.findIndex(t => t.name === m.name) + 1) % triggers.length]!.domain, twin = (m: Move) => triggers.find(t => t.table === m.table && t.name !== m.name)!, both = (m: Move) => m.table === "claims", real = (m: Move) => m.from !== m.to;
/** 결과를 적는 이름. 같은 전이 ID가 두 domain에 있어(DEV-01~03) ID만으로는 덮인다. */
const label = (m: Move, c: { name: string }) => `${m.domain} ${m.transition} ${m.from}→${m.to} · ${c.name}`;
const COMMIT = "COMMIT; BEGIN", now = (m: Move) => `SET CONSTRAINTS ${m.name} IMMEDIATE`, later = (m: Move) => `SET CONSTRAINTS ${m.name} DEFERRED`;
const CASES: Case[] = [
  { name: "맞는 사건", saved: true, steps: (m, s) => [event(m, s), update(m, s)] },
  { name: "맞는 사건을 저장 뒤에 남김", saved: true, steps: (m, s) => [update(m, s), event(m, s)] },
  { name: "사건 없음", saved: false, steps: (m, s) => [update(m, s)] },
  { name: "from_state 다름", saved: false, steps: (m, s) => [event(m, s, { from: "없는상태" }), update(m, s)] },
  { name: "to_state 다름", saved: false, steps: (m, s) => [event(m, s, { to: "없는상태" }), update(m, s)] },
  { name: "판이 하나 작음", saved: false, steps: (m, s) => [event(m, s, { v: V }), update(m, s)] },
  { name: "판이 하나 큼", saved: false, steps: (m, s) => [event(m, s, { v: V + 2 }), update(m, s)] },
  { name: "판이 NULL", saved: false, steps: (m, s) => [event(m, s, { v: null }), update(m, s)] },
  { name: "domain 다름", saved: false, steps: (m, s) => [event(m, s, { domain: other(m) }), update(m, s)] },
  { name: "다른 판매자", saved: false, steps: (m, s) => [event(m, s, { seller: id() }), update(m, s)] },
  { name: "앞 transaction의 사건", saved: false, steps: (m, s) => [event(m, s), COMMIT, update(m, s)] },
  { name: "다른 행의 ID", saved: false, steps: (m, s) => [event(m, s, { target: id() }), update(m, s)] },
  ...COLUMNS.map(key => ({ name: `다른 대상 열(${key})에 같은 ID`, saved: false, only: (m: Move) => m.key !== key, steps: (m: Move, s: Subject) => [event(m, s, { key }), update(m, s)] })),
  { name: "맞는 사건과 다른 열의 같은 ID를 함께", saved: false, code: "23505", steps: (m, s) => [event(m, s), event(m, s, { key: COLUMNS.find(c => c !== m.key)! }), update(m, s)] },
  { name: "version만 오름, 같은 상태의 사건", saved: true, steps: (m, s) => [event(m, s, { to: m.from }), update(m, s, { [m.column]: m.from })] },
  { name: "version만 오름, 사건 없음", saved: false, steps: (m, s) => [update(m, s, { [m.column]: m.from })] },
  { name: "version만 오름, 상태를 옮긴 사건", saved: false, only: real, steps: (m, s) => [event(m, s), update(m, s, { [m.column]: m.from })] },
  { name: "상태만 바뀜, 지금 판의 사건", saved: true, only: real, steps: (m, s) => [event(m, s, { v: V }), update(m, s, { version: V })] },
  { name: "상태만 바뀜, 사건 없음", saved: false, only: real, steps: (m, s) => [update(m, s, { version: V })] },
  { name: "version이 줄고 그 판의 사건", saved: true, steps: (m, s) => [event(m, s, { v: V - 1 }), update(m, s, { version: V - 1 })] },
  { name: "아무것도 바뀌지 않음", saved: true, steps: (m, s) => [update(m, s, { [m.column]: m.from, version: V })] },
  { name: "NULL에서 값으로", saved: false, start: null, steps: (m, s) => [event(m, s, { from: "" }), update(m, s)] },
  { name: "값에서 NULL로", saved: false, steps: (m, s) => [event(m, s, { to: "" }), update(m, s, { [m.column]: null })] },
  { name: "NULL인 채 version만 오름", saved: true, start: null, steps: (m, s) => [update(m, s, { [m.column]: null })] },
  { name: "두 번 바꾸고 사건 둘", saved: true, steps: (m, s) => [event(m, s), update(m, s), event(m, s, { from: m.to, to: m.from, v: V + 2 }), update(m, s, { [m.column]: m.from, version: V + 2 })] },
  { name: "두 번 바꾸고 첫 사건만", saved: false, steps: (m, s) => [event(m, s), update(m, s), update(m, s, { [m.column]: m.from, version: V + 2 })] },
  { name: "두 번 바꾸고 마지막 사건만", saved: false, steps: (m, s) => [update(m, s), event(m, s, { from: m.to, to: m.from, v: V + 2 }), update(m, s, { [m.column]: m.from, version: V + 2 })] },
  { name: "먼저 당김, 맞는 사건", saved: true, steps: (m, s) => [event(m, s), update(m, s), now(m)] },
  { name: "먼저 당김, 사건이 저장 뒤", saved: false, steps: (m, s) => [now(m), update(m, s), event(m, s)] },
  { name: "먼저 당김, 사건이 저장 앞", saved: true, steps: (m, s) => [now(m), event(m, s), update(m, s)] },
  { name: "모두 당긴 뒤 다시 미루고 사건 없이 또 바꿈", saved: false, steps: (m, s) => [event(m, s), update(m, s), now(m), later(m), update(m, s, { [m.column]: m.from, version: V + 2 })] },
  { name: "되돌린 savepoint의 사건", saved: false, steps: (m, s) => ["SAVEPOINT x", event(m, s), "ROLLBACK TO x", update(m, s)] },
  { name: "끝낸 savepoint의 사건", saved: true, steps: (m, s) => ["SAVEPOINT x", event(m, s), "RELEASE x", update(m, s)] },
  { name: "id를 바꾸고 새 id의 사건", saved: true, steps: (m, s) => { const next = id(); return [event(m, s, { target: next }), update(m, s, { id: next })]; } },
  { name: "id를 바꾸고 옛 id의 사건", saved: false, steps: (m, s) => [event(m, s), update(m, s, { id: id() })] },
  { name: "한 행의 두 상태: 이쪽 사건만", saved: false, only: both, other: "그대로", steps: (m, s) => [event(m, s), update(m, s)] },
  { name: "한 행의 두 상태: 두 사건", saved: true, only: both, other: "그대로", steps: (m, s) => [event(m, s), event({ ...m, domain: twin(m).domain }, s, { from: "그대로", to: "그대로" }), update(m, s)] },
  { name: "한 행의 두 상태를 함께 바꾸고 이쪽 사건만", saved: false, only: both, other: "그대로", steps: (m, s) => [event(m, s), update(m, s, { [twin(m).column]: "바뀜" })] }
];
/** 갈래마다 연결 하나로 저장 하나를 한 transaction씩 돌린다. 끝까지 COMMIT한다. */
async function run(list: Move[], cases = CASES): Promise<Map<string, Result>> {
  const out = new Map<string, Result>(), work = list.flatMap(m => cases.filter(c => c.only?.(m) ?? true).map(c => ({ m, c, s: { id: id(), seller: id() } })));
  for (const t of tables) { const rows = work.filter(w => w.m.table === t); for (let n = 0; n < rows.length; n += 500) await db.query(`INSERT INTO ${t}(id,seller_id,version,${[...new Set(triggers.filter(x => x.table === t).map(x => x.column))].join(",")}) VALUES ${rows.slice(n, n + 500).map(({ m, c, s }) => `('${s.id}','${s.seller}',${V},${[...new Set(triggers.filter(x => x.table === t).map(x => x.column))].map(k => lit(k === m.column ? c.start === undefined ? m.from : c.start : c.other ?? null)).join(",")})`).join(",")}`); }
  await Promise.all(lanes.map(async (c, lane) => {
    await c.query("SET synchronous_commit=off; SET plan_cache_mode=auto");
    for (let n = lane; n < work.length; n += LANES) { const w = work[n]!; let r: Result = { saved: true }; try { await c.query(`BEGIN; ${w.c.steps(w.m, w.s).join("; ")}; COMMIT`); } catch (x) { const f = x as pg.DatabaseError; r = { saved: false, code: f.code, message: f.message.replaceAll(/[0-9a-f-]{36}/g, "ID"), by: /function (?:public\.)?(\w+)\(/.exec(f.where ?? "")?.[1], constraint: f.constraint }; await c.query("ROLLBACK"); } out.set(label(w.m, w.c), r); }
  })); assert.equal(out.size, work.length, "결과가 덮임"); return out;
}
const differ = (x: Map<string, Result>, y: Map<string, Result>) => { assert.deepEqual([...x.keys()].sort(), [...y.keys()].sort()); return [...x].filter(([k, r]) => JSON.stringify(r) !== JSON.stringify(y.get(k))).map(([k]) => k); };
const calls = async () => { for (const c of [...lanes, db]) await c.query("SELECT pg_stat_force_next_flush()"); await db.query("SELECT 1"); return Number((await db.query("SELECT coalesce(sum(calls),0) n FROM pg_stat_user_functions WHERE funcname=$1", [NAME])).rows[0].n); };

// ---- 3. 실행 계획
type Plan = { "Node Type": string; "Index Name"?: string; "Index Cond"?: string; Plans?: Plan[] };
const scans = (p: Plan): Plan[] => [...(p["Node Type"].includes("Scan") ? [p] : []), ...(p.Plans ?? []).flatMap(scans)];
const SELLER = id();
/** 상태를 바꾼 한 번마다 함수 안 문장이 색인을 네 열 모두로 탔는지. 아니면 무엇을 탔는지 준다. */
async function plans(mode: string, times: number, list = triggers): Promise<string[]> {
  const c = await e.client(), bad: string[] = [], seen: Plan[] = []; let count = 0;
  c.on("notice", n => { const text = n.message ?? "", at = text.indexOf("{"); if (at < 0 || !new RegExp(`function (public\\.)?${NAME}\\(`).test(n.where ?? "")) return; const j = JSON.parse(text.slice(at)) as { "Query Text": string; Plan: Plan }; if (j["Query Text"].includes("FROM state_events")) seen.push(j.Plan); });
  await c.query(`LOAD 'auto_explain'; SET auto_explain.log_min_duration=0; SET auto_explain.log_nested_statements=on; SET auto_explain.log_format=json; SET client_min_messages=log; SET plan_cache_mode=${mode}`);
  for (const t of list) { const m: Move = { ...t, transition: "TRN-시험", from: "앞", to: "뒤" }; for (let n = 0; n < times; n++) {
    const s = { id: id(), seller: SELLER }; await c.query(`INSERT INTO ${t.table}(id,seller_id,version,${t.column}) VALUES('${s.id}','${s.seller}',${V},'앞')`); seen.length = 0; await c.query(`BEGIN; ${event(m, s)}; ${update(m, s)}; COMMIT`); await c.query(`DELETE FROM ${t.table} WHERE id='${s.id}'`); count++;
    assert.equal(seen.length, 1, `${t.name}: 함수 안 문장의 실행 계획 ${seen.length}개`); const [scan, ...rest] = scans(seen[0]!), cond = scan?.["Index Cond"] ?? "";
    if (rest.length || scan?.["Node Type"] !== "Index Scan" || scan["Index Name"] !== INDEX || !["(seller_id = ", "(domain = ", `(COALESCE(${COLUMNS.join(", ")}) = `, "(aggregate_version = "].every(x => cond.includes(x))) bad.push(`${t.name} ${n + 1}번째: ${scan?.["Node Type"]} ${scan?.["Index Name"] ?? ""} ${cond.length > 90 ? `${cond.slice(0, 90)}…` : cond}`);
  } }
  assert.equal(count, list.length * times); return bad;
}

try {
  assert.deepEqual(await pins(), []); ok(`IX01 색인 식·함수의 식·CHECK·표의 대상 열이 적어 둔 ${COLUMNS.length}개와 순서까지 같고, 이 함수의 trigger가 적어 둔 ${TRIGGERS.length}개(표 ${tables.length}개)와 같음`);
  const facts = async () => (await db.query("SELECT pg_get_userbyid(proowner) owner,prosecdef,proconfig,proacl::text,provolatile,proparallel,proisstrict,proleakproof,procost,prolang,prorettype,proretset FROM pg_proc WHERE oid=$1::regproc", [NAME])).rows[0], text = async () => (await db.query("SELECT prosrc FROM pg_proc WHERE oid=$1::regproc", [NAME])).rows[0].prosrc as string;
  const settings = await facts(), source = await text(); await install(db, "전"); assert.deepEqual(await facts(), settings); const old = await text(); assert.notEqual(old, source); assert.equal(settings.owner, "sellerorder_owner"); assert.equal(settings.prosecdef, true); assert.deepEqual(settings.proconfig, ["search_path=pg_catalog, public, pg_temp"]);
  await install(db, "뒤"); assert.equal(await text(), source); ok("IX02 전과 뒤의 소유자·SECURITY DEFINER·search_path·권한이 같음");

  await bare(); await db.query(`ALTER DATABASE ${e.target.pathname.slice(1)} SET track_functions='pl'`); for (const c of [...lanes, db]) await c.query("SET track_functions='pl'");
  const covered = new Set(moves.map(m => m.domain)); assert.deepEqual([...covered].sort(), triggers.map(t => t.domain).sort()); assert.equal(moves.length + rules.filter(r => OUTSIDE.includes(r.d)).length, rules.length);
  const zero = await calls(); await install(db, "전"); const before = await run(moves), one = await calls(); await install(db, "뒤"); const after = await run(moves), two = await calls();
  assert.deepEqual(differ(before, after), [], "전과 뒤의 결과가 다름");
  // 이 함수까지 이르렀다는 근거: 전이마다 맞는 사건은 저장되고, 사건이 없으면 바로 이 함수가 거부한다.
  const reached = moves.filter(m => before.get(label(m, { name: "맞는 사건" }))!.saved && before.get(label(m, { name: "사건 없음" }))!.by === NAME); assert.equal(reached.length, moves.length, `이 함수에 이르지 못한 전이: ${moves.filter(m => !reached.includes(m)).map(m => m.transition).join(" ")}`);
  for (const m of moves) for (const c of CASES.filter(c => c.only?.(m) ?? true)) { const r = before.get(label(m, c))!; if (c.saved) assert(r.saved, `${label(m, c)}: ${r.message}`); else if (c.code) assert.deepEqual([r.code, r.constraint], [c.code, INDEX], label(m, c)); else assert.deepEqual([r.code, r.message, r.by], ["23514", MESSAGE, NAME], label(m, c)); }
  assert.equal(two - one, one - zero, "두 함수의 거부하지 않고 끝난 호출 수가 다름"); const all = [...before.values()], saved = all.filter(r => r.saved).length;
  for (const t of triggers) process.stdout.write(`  ${t.name}(${t.table}): ${moves.filter(m => m.name === t.name).map(m => m.transition.replace("TRN-", "")).join(" ")}\n`);
  ok(`IX03 전이 ${moves.length}개(전이 표 ${rules.length}개 가운데 ${OUTSIDE.join()} ${rules.length - moves.length}개는 이 함수를 쓰지 않음)마다 저장을 전과 뒤에 넣음: ${all.length}건씩, 저장 ${saved}, 거부 ${all.length - saved}(이 함수 ${all.filter(r => r.by === NAME).length}, 색인의 UNIQUE ${all.filter(r => r.code === "23505").length}), 이 함수가 판정한 저장 ${all.length - all.filter(r => r.code === "23505").length}, 거부하지 않고 끝난 호출 ${one - zero}번씩, 이 함수에 이른 전이 ${reached.length}개, 다른 것 0`);

  // 사건 한 종류에 500건씩. 통계가 없을 때와 있을 때를 보려고 autovacuum은 bare에서 껐다.
  await db.query("TRUNCATE state_events CASCADE"); for (const t of triggers) await db.query(`INSERT INTO state_events(seller_id,domain,${t.key},transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version) SELECT $1,$2,gen_random_uuid(),'TRN-시험','앞','뒤','system',clock_timestamp(),'T277-245',gen_random_uuid(),1 FROM generate_series(1,500)`, [SELLER, t.domain]);
  const modes = ["force_custom_plan", "force_generic_plan"], stats = async () => Number((await db.query("SELECT count(*) n FROM pg_stats WHERE tablename='state_events'")).rows[0].n); assert.equal(await stats(), 0);
  for (const analyzed of [false, true]) { if (analyzed) { await db.query("ANALYZE state_events"); assert(await stats() > 0); } for (const mode of modes) assert.deepEqual(await plans(mode, 1), [], `${mode}, 통계 ${analyzed ? "있음" : "없음"}`); assert.deepEqual(await plans("auto", 12), [], `auto, 통계 ${analyzed ? "있음" : "없음"}`); }
  ok(`IX04 trigger ${triggers.length}개 모두 통계가 없을 때와 있을 때, custom·generic 계획, 한 연결에서 12번 이어 부를 때 ${INDEX}를 네 열로 탐`);
  await install(db, "전"); assert.equal((await plans("force_custom_plan", 1)).length, triggers.length, "전의 함수는 색인을 네 열로 타지 못해야 함"); await install(db, "뒤");

  // ---- 4. 변이. 목록은 transaction 안에서 바꿔 보고 되돌린다.
  const expr = `COALESCE(${COLUMNS.join(", ")})`, reindex = (cols: string[]) => `DROP INDEX ${INDEX}; CREATE UNIQUE INDEX ${INDEX} ON state_events(seller_id,domain,COALESCE(${cols.join(",")}),aggregate_version) WHERE aggregate_version IS NOT NULL`, swapped = [COLUMNS[1]!, COLUMNS[0]!, ...COLUMNS.slice(2)], up = (await body("뒤")).replace(/^SET LOCAL .*$/gm, "");
  const edit = (from: string, to: string) => { assert.equal(up.split(from).length, 2, from); return up.replace(from, () => to); }, recheck = (cols: string[]) => `ALTER TABLE state_events DROP CONSTRAINT state_events_check, ADD CONSTRAINT state_events_check CHECK (num_nonnulls(${cols.join(",")})=1)`;
  const listed: [string, string, string[], number][] = [
    ["색인에서 열 하나를 뺌", reindex(COLUMNS.filter(c => c !== "listing_id")), ["색인"], 12], ["색인 식의 순서만 바꿈", reindex(swapped), ["색인"], 12], ["색인에 열을 더함", `ALTER TABLE state_events ADD supplier_id uuid; ${reindex([...COLUMNS, "supplier_id"])}`, ["색인", "표의 열"], 12],
    ["색인의 UNIQUE를 뺌", `DROP INDEX ${INDEX}; CREATE INDEX ${INDEX} ON state_events(seller_id,domain,${expr},aggregate_version) WHERE aggregate_version IS NOT NULL`, ["색인"], 0], ["함수 식에서 열 하나를 뺌", edit(",e.sale_option_id", ""), ["함수"], 12], ["함수 식의 순서만 바꿈", edit("e.connection_id,e.job_id", "e.job_id,e.connection_id"), ["함수"], 12],
    ["CHECK에 열을 더함", `ALTER TABLE state_events ADD supplier_id uuid; ${recheck([...COLUMNS, "supplier_id"])}`, ["CHECK", "표의 열"], 0], ["색인과 CHECK만 함께 늘림(DB.md §19.27.3을 함수 없이 함)", `ALTER TABLE state_events ADD supplier_id uuid; ${reindex([...COLUMNS, "supplier_id"])}; ${recheck([...COLUMNS, "supplier_id"])}`, ["색인", "CHECK", "표의 열"], 12],
    ["새 표에 이 trigger를 더함", `CREATE CONSTRAINT TRIGGER option_event AFTER UPDATE ON sale_options DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${NAME}('name','sale_option','sale_option_id')`, ["trigger"], 0], ["trigger 하나를 뺌", "DROP TRIGGER intake_event ON intakes", ["trigger"], 0], ["trigger의 인자를 바꿈", `DROP TRIGGER return_event ON claims; CREATE CONSTRAINT TRIGGER return_event AFTER UPDATE ON claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${NAME}('return_state','cancel','claim_id')`, ["trigger"], 0]
  ];
  for (const [label, sql, want, slow] of listed) {
    await db.query("BEGIN"); await db.query(sql); assert.deepEqual(await pins(), want, label); await db.query("ROLLBACK");
    if (slow) { const undo = !sql.includes("FUNCTION public."); await db.query(sql); assert.equal((await plans("force_custom_plan", 1)).length, slow, label); if (undo) { if (sql.includes("supplier_id")) await db.query(`${sql.includes("num_nonnulls") ? `${recheck(COLUMNS)};` : ""} ALTER TABLE state_events DROP supplier_id CASCADE; CREATE UNIQUE INDEX ${INDEX} ON state_events(seller_id,domain,${expr},aggregate_version) WHERE aggregate_version IS NOT NULL`); else await db.query(reindex(COLUMNS)); } else await install(db, "뒤"); assert.deepEqual(await pins(), [], `${label}: 되돌리지 못함`); }
    process.stdout.write(`변이 ${label}: 목록(${want.join(", ")})${slow ? `과 실행 계획(${slow}개)` : ""}이 잡음\n`);
  }
  assert.deepEqual(await pins(), []); assert.deepEqual(await plans("force_custom_plan", 1), []);
  // 규칙을 뺀 변이는 trigger마다 전이 하나로 전의 함수와 견준다.
  const few = triggers.map(t => moves.find(m => m.name === t.name && real(m))!), base = new Map([...before].filter(([k]) => few.some(m => k.startsWith(label(m, { name: "" }))))); assert.deepEqual(differ(base, await run(few)), []);
  for (const [label, from, to] of [
    ["to_jsonb 조건을 뺌", "\n      AND to_jsonb(e)->>TG_ARGV[2]=NEW.id::text", ""], ["transaction_id 조건을 뺌", "\n      AND e.transaction_id=pg_current_xact_id()", ""], ["from_state 조건을 뺌", "e.from_state=before_value AND ", ""], ["to_state 조건을 뺌", "e.to_state=after_value AND ", ""], ["판 조건을 뺌", " AND e.aggregate_version=NEW.version", ""],
    ["domain 조건을 뺌", "\n      AND e.domain=TG_ARGV[1]", ""], ["판매자 조건을 뺌", "e.seller_id=NEW.seller_id\n      AND ", ""], ["판이 같거나 큰 사건도 받음", "e.aggregate_version=NEW.version", "e.aggregate_version>=NEW.version"], ["판만 오른 저장을 보지 않음", " OR NEW.version IS DISTINCT FROM OLD.version", ""], ["함수 식에서 쓰는 열을 뺌", ",e.claim_id", ""]
  ] as const) { await db.query(edit(from, to)); const wrong = differ(base, await run(few)); assert(wrong.length, `변이 ${label}: 살아남음`); process.stdout.write(`변이 ${label}: ${wrong.length}건이 달라짐(${[...new Set(wrong.map(k => k.split(" · ")[1]!.replace(/\(\w+_id\)/, "")))].slice(0, 4).join(", ")})\n`); }
  await install(db, "뒤"); assert.equal(await text(), source); ok(`IX05 목록 변이 ${listed.length}가지와 규칙 변이 10가지를 모두 잡음`);
} finally { await e.close(); }
