import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { migrationChecksums } from "./migration-checksums.ts";

const snapshot = JSON.parse(await readFile(new URL("../schema-security.json", import.meta.url), "utf8")) as { migrationChecksums: unknown };
const rows = migrationChecksums(snapshot.migrationChecksums);
const files = (await readdir(new URL("../migrations/", import.meta.url))).filter(f => f.endsWith(".sql")).sort();
assert.deepEqual(rows.map(r => r.file), files);
for (const row of rows) assert.equal(createHash("sha256").update(await readFile(new URL(`../migrations/${row.file}`, import.meta.url))).digest("hex"), row.sha256);
assert.throws(() => migrationChecksums(Object.fromEntries(rows.map(r => [r.file, r.sha256]))), /배열/);
assert.throws(() => migrationChecksums([rows[0], rows[0]]), /중복/);
assert.throws(() => migrationChecksums([...rows].reverse()), /정렬/);
assert.throws(() => migrationChecksums([{ ...rows[0], file: "../outside.sql" }]), /파일명/);
assert.throws(() => migrationChecksums([{ ...rows[0], sha256: "broken" }]), /SHA-256/);
process.stdout.write(`통과 SUM01 file/sha256 배열 ${rows.length}개·실제 SQL 바이트 일치, 구 객체/중복/역순/경로/잘못된 digest 거부\n`);
