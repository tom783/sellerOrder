import { randomBytes } from "node:crypto";
import type pg from "pg";

// 서버가 쓸 두 entry를 시험 자료에서도 그대로 부른다. 직접 INSERT는 이 판 전의 자료를 만들 때만 쓴다.
export const catalog = "file-inspection-v1";
export const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export type Registered = { id: string; object_key: string | null; local_temp_ref: string | null; content_hash: string };
type Registration = { purpose: string; object_key: string | null; local_temp_ref: string | null; content_hash: string; contains_pii: boolean; delete_due_at: Date | null };
type Completion = { object_key: string | null; local_temp_ref: string | null; content_hash: string; state: string; media: string | null; size: number | null; ref: string | null; codes: (string | null)[] | null; paths: (string | null)[] | null };
export const hash = () => randomBytes(32).toString("hex");
export async function registerFile(db: pg.Client, more: Partial<Registration> = {}): Promise<Registered> {
  const x = { purpose: "batch_export", object_key: `synthetic/${hash()}`, local_temp_ref: null, content_hash: hash(), contains_pii: true, delete_due_at: null, ...more };
  const id = (await db.query("SELECT so_register_quarantined_file($1,$2,$3,$4,$5,$6) id", [x.purpose, x.object_key, x.local_temp_ref, x.content_hash, x.contains_pii, x.delete_due_at])).rows[0].id as string;
  return { id, object_key: x.object_key, local_temp_ref: x.local_temp_ref, content_hash: x.content_hash };
}
export async function completeFile(db: pg.Client, file: Registered, more: Partial<Completion> = {}): Promise<string> {
  const x = { ...file, state: "사용가능", media: xlsx, size: 1, ref: catalog, codes: [], paths: [], ...more };
  return (await db.query("SELECT so_complete_file_inspection($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)::text checked", [file.id, x.object_key, x.local_temp_ref, x.content_hash, x.state, x.media, x.size, x.ref, x.codes, x.paths])).rows[0].checked as string;
}
export async function usableFile(db: pg.Client, more: Partial<Registration> = {}, result: Partial<Completion> = {}) {
  const file = await registerFile(db, more); await completeFile(db, file, result); return file.id;
}
