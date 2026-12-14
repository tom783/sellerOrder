import assert from "node:assert/strict";
export type MigrationChecksum = { file: string; sha256: string };

// Shared consumer format for the catalog checker and future approved operating checkers.
export function migrationChecksums(value: unknown): MigrationChecksum[] {
  assert(Array.isArray(value), "migration checksum은 file/sha256 배열이어야 합니다.");
  const rows: MigrationChecksum[] = [], seen = new Set<string>();
  for (const raw of value as unknown[]) {
    assert(raw && typeof raw === "object" && !Array.isArray(raw), "migration checksum 행 형식 오류");
    const row = raw as Record<string, unknown>;
    assert.deepEqual(Object.keys(row).sort(), ["file", "sha256"], "migration checksum 열 형식 오류");
    assert(typeof row.file === "string" && /^\d{14}_[a-z0-9_]+\.sql$/.test(row.file), "migration 파일명 형식 오류");
    assert(typeof row.sha256 === "string" && /^[0-9a-f]{64}$/.test(row.sha256), "migration SHA-256 형식 오류");
    assert(!seen.has(row.file), "migration 파일명 중복"); seen.add(row.file);
    rows.push({ file: row.file, sha256: row.sha256 });
  }
  assert.deepEqual(rows.map(r => r.file), rows.map(r => r.file).sort(), "migration 배열 정렬 오류");
  return rows;
}
