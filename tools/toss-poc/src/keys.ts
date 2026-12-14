// 토스 키 파일: 저장소 밖 고정 위치, 디렉터리 700·파일 600, 소유자 본인, 심볼릭 링크 거부.
// 이 패키지에서 파일을 만드는 곳은 init 하나뿐이고, 응답·토큰은 어디에도 쓰지 않는다.
import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { PocError } from "./client.ts";
import type { Credentials } from "./client.ts";

export const DEFAULT_KEY_FILE = join(homedir(), ".sellerorder", "toss-poc-keys.json");
/** 화면에는 홈 경로 대신 이 표기만 쓴다(사용자 이름을 출력하지 않음). */
export const DISPLAY_KEY_FILE = "~/.sellerorder/toss-poc-keys.json";
export const KEY_NAMES = ["TOSS_ACCESS_KEY", "TOSS_SECRET_KEY"] as const;
const EMPTY = `${JSON.stringify({ TOSS_ACCESS_KEY: "", TOSS_SECRET_KEY: "" }, null, 2)}\n`;

const fail = (message: string): never => { throw new PocError("KEY_FILE", message); };
const uid = () => process.getuid?.();

async function assertOutsideGit(directory: string): Promise<void> {
  for (let current = directory; ; current = dirname(current)) {
    const found = await lstat(join(current, ".git")).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
      throw error;
    });
    if (found) fail("키 파일은 모든 Git 작업 트리 밖에 있어야 합니다.");
    if (dirname(current) === current) return;
  }
}

/** 경로의 모든 단계가 심볼릭 링크가 아닌지 본다. */
async function assertNoSymlink(path: string): Promise<void> {
  for (let current = path; dirname(current) !== current; current = dirname(current)) {
    const stat = await lstat(current).catch(() => undefined);
    if (stat?.isSymbolicLink()) fail("키 파일 경로에 심볼릭 링크가 있습니다. 실제 경로를 쓰세요.");
  }
}

async function checkDirectory(directory: string): Promise<void> {
  const stat = await lstat(directory).catch(() => fail("키 디렉터리가 없습니다. 먼저 pnpm toss-poc:init 을 실행하세요."));
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail("키 디렉터리는 실제 디렉터리여야 합니다.");
  if (stat.uid !== uid()) fail("키 디렉터리 소유자가 현재 사용자가 아닙니다.");
  if ((stat.mode & 0o777) !== 0o700) fail("키 디렉터리 권한은 700이어야 합니다(chmod 700).");
}

function validatePath(path: string): string {
  if (!isAbsolute(path) || resolve(path) !== path) fail("키 파일 경로는 정규화된 절대 경로여야 합니다.");
  return path;
}

/** 빈 칸만 있는 키 파일을 만든다. 이미 있으면 덮어쓰지 않고 권한만 점검한다. */
export async function initKeyFile(path = DEFAULT_KEY_FILE): Promise<"created" | "exists"> {
  validatePath(path);
  const directory = dirname(path);
  await assertNoSymlink(directory);
  await assertOutsideGit(directory);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await checkDirectory(directory);
  try {
    const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { await file.writeFile(EMPTY, "utf8"); } finally { await file.close(); }
    return "created";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") fail("키 파일을 만들지 못했습니다.");
    await readKeyFile(path, { allowEmpty: true });
    return "exists";
  }
}

export type KeyStatus = { filled: Record<(typeof KEY_NAMES)[number], boolean> };

/** 키 값은 반환값(메모리)으로만 넘긴다. 오류 문구에 경로·값·OS 원문을 넣지 않는다. */
export async function readKeyFile(path = DEFAULT_KEY_FILE, options: { allowEmpty?: boolean } = {}): Promise<{ credentials?: Credentials; status: KeyStatus }> {
  validatePath(path);
  await assertNoSymlink(path);
  await assertOutsideGit(dirname(path));
  await checkDirectory(dirname(path));
  let body = "";
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== uid() || (stat.mode & 0o777) !== 0o600 || stat.size > 64 * 1024) throw new Error();
      body = await file.readFile("utf8");
    } finally { await file.close(); }
  } catch {
    fail("키 파일을 읽을 수 없습니다. 실제 파일·현재 사용자 소유·권한 600·링크 1개인지 확인하세요.");
  }
  let document: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    document = parsed as Record<string, unknown>;
  } catch {
    fail("키 파일은 TOSS_ACCESS_KEY·TOSS_SECRET_KEY 문자열을 담은 JSON 객체여야 합니다.");
  }
  const filled = Object.fromEntries(KEY_NAMES.map((name) => [name, typeof document[name] === "string" && (document[name] as string).trim() !== ""])) as KeyStatus["filled"];
  if (!filled.TOSS_ACCESS_KEY || !filled.TOSS_SECRET_KEY) {
    if (options.allowEmpty) return { status: { filled } };
    fail(`키 칸이 비어 있습니다(${KEY_NAMES.filter((name) => !filled[name]).join(", ")}). 키 파일을 채운 뒤 다시 실행하세요.`);
  }
  return { credentials: { accessKey: (document.TOSS_ACCESS_KEY as string).trim(), secretKey: (document.TOSS_SECRET_KEY as string).trim() }, status: { filled } };
}
