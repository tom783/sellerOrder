// 공용 screen-lint의 규칙은 그대로 두고 검사 뷰포트만 한 폭씩 지정한다.
// 기본 --work 실행은 1024와 320에서 넘침만 검사하므로 두 폭의 전체 규칙도 실행한다.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const sourcePath = process.argv[2];
const url = process.argv[3];
if (!sourcePath || !url) throw new Error('사용법: node screen-lint-두폭.mjs <공용 lint.mjs 절대 경로> <HTML URL>');
const original = readFileSync(sourcePath, 'utf8');
const sourceDir = dirname(resolve(sourcePath));
const outputDir = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'T236-86-screen-lint-'));
console.log(`공용 검사기 sha256: ${createHash('sha256').update(original).digest('hex')}`);
let failed = false;
try {
  for (const [width, height] of [[1024, 768], [320, 568]]) {
    const views = /const VIEWS = \[[\s\S]*?\];\n  if \(opts\.work\) VIEWS\.push\([^\n]+\);/;
    if (!views.test(original)) throw new Error('공용 검사기의 뷰포트 선언이 바뀌었습니다. 원본을 확인하세요.');
    const source = original
      .replace("'../contrast/deps.mjs'", JSON.stringify(pathToFileURL(resolve(sourceDir, '../contrast/deps.mjs')).href))
      .replace('const HERE = path.dirname(fileURLToPath(import.meta.url));', `const HERE = ${JSON.stringify(sourceDir)};`)
      .replace(views, `const VIEWS = [{ w: ${width}, h: ${height}, full: true, small: true, overflow: true }];`);
    const target = join(tmp, `${width}.mjs`);
    writeFileSync(target, source);
    const result = spawnSync(process.execPath, [target, '--url', url, '--work', '--json', join(outputDir, `screen-lint-${width}.json`)], { encoding: 'utf8' });
    writeFileSync(join(outputDir, `screen-lint-${width}.txt`), result.stdout + result.stderr);
    process.stdout.write(result.stdout + result.stderr);
    if (result.status !== 0) failed = true;
  }
} finally {
  rmSync(tmp, { recursive: true });
}
process.exitCode = failed ? 1 : 0;
