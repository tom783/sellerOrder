/* global process, console */
import { readFileSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// 골격 단계에 한해 허용한 미구현 명령이다. 앱 작성자가 구현하면 자동으로 실제 명령을 실행한다.
const pending = new Set(['ci:integration', 'ci:contract', 'ci:image-smoke', 'ci:e2e-smoke']);
const script = process.argv[2];
const { scripts = {} } = JSON.parse(readFileSync('package.json', 'utf8'));
if (!scripts[script]) {
  if (!pending.has(script)) throw new Error(`앱 명령이 없습니다: ${script}`);
  console.log(`::warning::미구현 앱 명령 ${script}: 앱 작성자 후속 전까지 이 검사만 보류합니다.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- 미구현: \`pnpm ${script}\` — 실제 앱 동작은 검증하지 않았습니다.\n`);
  }
} else {
  const result = spawnSync('pnpm', ['run', script], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
