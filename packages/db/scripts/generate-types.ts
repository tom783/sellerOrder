import { readFile, writeFile } from "node:fs/promises";
import pg from "pg";

// SQL 마이그레이션이 원본이다. 적용한 PostgreSQL catalog에서 Kysely 행 타입을 투영한다.
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
type Column = {
  table_name: string;
  column_name: string;
  type_name: string;
  view: boolean;
  not_null: boolean;
  has_default: boolean;
  generated: boolean;
  checks: string[] | null;
};
const immutable = new Set([
  "state_events", "user_consent_events", "option_cost_versions",
  "job_attempts", "job_write_permits", "ai_submissions",
  "job_input_snapshots", "job_input_statuses", "job_input_targets", "job_target_observations", "exception_job_evidence", "batch_preview_assets",
  "auth_consent_snapshots", "auth_consent_head",
  "local_identity_verifications", "supplier_template_versions", "batch_template_snapshots", "batch_template_line_snapshots", "po_exclusion_template_columns",
]);
const typeNames: Record<string, string> = {
  _uuid: "string[]", uuid: "string", text: "string", int8: "string", xid8: "string", numeric: "string",
  int2: "number", int4: "number", bool: "boolean", timestamptz: "Date", date: "Date", time: "string",
  _text: "string[]", bytea: "Buffer", jsonb: "JsonValue", name: "string", oid: "number", _int4: "number[]",
};
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const { rows } = await client.query<Column>(`
    SELECT c.relname AS table_name,a.attname AS column_name,t.typname AS type_name,c.relkind='v' AS view,
      a.attnotnull AS not_null,a.atthasdef AS has_default,a.attgenerated<>'' AS generated,
      (SELECT array_agg(pg_get_constraintdef(k.oid)) FROM pg_constraint k
       WHERE k.conrelid=c.oid AND k.contype='c' AND k.conkey=ARRAY[a.attnum]) AS checks
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid JOIN pg_type t ON t.oid=a.atttypid
    WHERE n.nspname='public' AND c.relkind IN ('r','v') AND c.relname<>'schema_migrations'
      AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum
  `);
  if (rows.length === 0) throw new Error("적용한 업무 스키마가 없습니다.");
  const groups = Map.groupBy(rows, (row) => row.table_name);
  const lines = [
    "// PostgreSQL catalog에서 생성. 수정: 마이그레이션 → db:types. 직접 편집하지 않는다.",
    'import type { ColumnType, Generated } from "kysely";',
    'import type { Buffer } from "node:buffer";',
    "",
    "export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };",
    "// pg 기본 codec: bigint/numeric/xid8는 string, timestamptz는 Date. Number 변환 금지.",
    "",
  ];
  const interfaceName = (name: string) => name.split("_").map((part) => part[0]!.toUpperCase() + part.slice(1)).join("") + "Table";
  for (const [table, columns] of groups) {
    lines.push(`export interface ${interfaceName(table)} {`);
    for (const col of columns) {
      let selected = typeNames[col.type_name];
      if (!selected) throw new Error(`미지원 DB 타입: ${col.type_name}`);
      if (col.type_name === "text") {
        const enumCheck = col.checks?.find((check) => check.includes("ANY (ARRAY["));
        if (enumCheck) {
          const values = [...enumCheck.matchAll(/'((?:[^']|'')*)'::text/g)].map((match) => JSON.stringify(match[1]!.replaceAll("''", "'")));
          if (values.length > 0) selected = values.join(" | ");
        }
      }
      if (!col.not_null) selected += " | null";
      // view는 읽기만 한다. catalog에는 view 열의 NOT NULL이 남지 않아 모두 NULL 허용으로 나온다.
      if (col.view) selected = `ColumnType<${selected}, never, never>`;
      else if (table === "read_snapshots" && ["as_of", "expires_at", "work_from", "work_to", "connection_row_count", "build_xid", "mvcc_snapshot", "forget_at", "payload_purged_at", "request_fingerprint_version"].includes(col.column_name)) {
        selected = `ColumnType<${selected}, undefined, never>`;
      } else if ((table === "read_snapshot_tokens" && ["expires_at", "forget_at", "scope_digest", "request_fingerprint_version"].includes(col.column_name)) || (table === "read_snapshot_tasks" && ["target_key", "listing_source_id", "listing_external_product_id", "listing_product_name", "option_name"].includes(col.column_name)) || (table === "read_snapshot_excluded_orders" && ["listing_source_id", "listing_external_product_id", "listing_product_name", "option_name"].includes(col.column_name)) || (table === "read_snapshot_products" && col.column_name === "archived") || (table === "read_snapshot_connection_rows" && col.column_name === "key_digest")) {
        selected = `ColumnType<${selected}, undefined, never>`;
      } else if (table === "read_snapshots" && ["actor_user_id", "visibility_digest"].includes(col.column_name)) {
        selected = `ColumnType<${selected}, ${col.column_name === "actor_user_id" ? "string" : "Buffer"}, never>`;
      } else if (table === "read_snapshots" && col.column_name === "request_fingerprint_salt") {
        selected = `ColumnType<${selected}, Buffer, never>`;
      } else if (table === "read_snapshot_connection_rows" && col.column_name === "external_product_id") {
        selected = `ColumnType<${selected}, string | null, never>`;
      } else if (table.startsWith("read_snapshot")) {
        selected = `ColumnType<${selected}, ${selected}${col.has_default || !col.not_null ? " | undefined" : ""}, never>`;
      } else if (["supplier_template_versions", "sale_option_supplier_items", "batch_template_snapshots", "batch_template_line_snapshots"].includes(table)) {
        selected = `ColumnType<${selected}, never, never>`;
      } else if (col.generated) {
        selected = `ColumnType<${selected}, never, never>`;
      } else if (col.column_name === "mutation_revision" || col.column_name === "submission_transaction_id" || col.column_name === "template_transaction_id" || col.column_name === "write_transaction_id" || (table === "po_lines" && ["left_unsent", "line_number"].includes(col.column_name)) || col.column_name === "last_override_by" || col.column_name === "last_override_at" || (table === "order_form_lines" && col.column_name.startsWith("selected_")) || col.column_name === "enqueue_transaction_id" || (table === "runner_commands" && col.column_name === "check_sequence")) {
        selected = `ColumnType<${selected}, undefined, never>`;
      } else if (table === "local_identity_verifications" && ["verified_at", "consumed_at", "transaction_id", "verification_revision"].includes(col.column_name)) {
        selected = `ColumnType<${selected}, undefined, never>`;
      } else if (immutable.has(table)) {
        selected = `ColumnType<${selected}, ${selected}${col.has_default || !col.not_null ? " | undefined" : ""}, never>`;
      } else if (col.has_default) selected = `Generated<${selected}>`;
      lines.push(`  ${col.column_name}: ${selected};`);
    }
    lines.push("}", "");
  }
  lines.push("export interface Database {");
  for (const table of groups.keys()) lines.push(`  ${table}: ${interfaceName(table)};`);
  lines.push("}", "");
  const output = lines.join("\n");
  const path = new URL("../src/database.ts", import.meta.url);
  if (process.argv.includes("--check")) {
    if (await readFile(path, "utf8") !== output) throw new Error("DB catalog와 Kysely 타입이 다릅니다. db:types로 갱신하세요.");
    process.stdout.write(`Kysely 타입 ${groups.size}개 테이블 일치\n`);
  } else {
    await writeFile(path, output);
    process.stdout.write(`Kysely 타입 ${groups.size}개 테이블 생성\n`);
  }
  await client.query("ROLLBACK");
} finally {
  await client.end();
}
