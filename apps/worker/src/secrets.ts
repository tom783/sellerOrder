import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const SECRET_NAMES = ["TOSS_ACCESS_KEY", "TOSS_SECRET_KEY"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

/** 운영 Secret Manager 어댑터도 동일한 인터페이스를 구현한다. */
export interface SecretStore {
  getSecret(name: SecretName): Promise<string>;
}

export class LocalSafetyError extends Error {
  constructor(code: string, message: string) {
    super(`[${code}] ${message}`);
    this.name = "LocalSafetyError";
  }
}

export function isWithin(root: string, path: string): boolean {
  const part = relative(root, path);
  return part === "" || (part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part));
}

export async function assertOutsideGit(directory: string): Promise<void> {
  for (;;) {
    try {
      await lstat(join(directory, ".git"));
      throw new LocalSafetyError("LOCAL_REPOSITORY", "로컬 비밀·실데이터 위치는 다른 클론을 포함한 모든 Git 작업 트리 밖이어야 합니다.");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const parent = dirname(directory);
    if (parent === directory) return;
    directory = parent;
  }
}

export async function canonicalDirectory(path: string): Promise<string> {
  if (!isAbsolute(path)) throw new LocalSafetyError("LOCAL_PATH", "저장 위치는 절대 경로여야 합니다.");
  const canonical = await realpath(path);
  if (resolve(path) !== canonical || !(await lstat(canonical)).isDirectory()) {
    throw new LocalSafetyError("LOCAL_PATH", "저장 위치는 심볼릭 링크가 아닌 실제 디렉터리여야 합니다.");
  }
  return canonical;
}

/** OS/JSON 오류에는 경로·입력 본문이 들어갈 수 있으므로 외부로 전달하지 않는다. */
export async function readPrivateFile(path: string, storageRoot: string, repository: string): Promise<string> {
  try {
    const canonical = await realpath(path);
    await assertOutsideGit(dirname(canonical));
    const parent = await lstat(dirname(path));
    if (!isAbsolute(path) || canonical !== resolve(path) || !isWithin(storageRoot, canonical)
      || isWithin(repository, canonical) || parent.uid !== process.getuid?.() || (parent.mode & 0o777) !== 0o700) {
      throw new Error();
    }
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || (stat.mode & 0o777) !== 0o600 || stat.size > 1024 * 1024) {
        throw new Error();
      }
      return await file.readFile("utf8");
    } finally {
      await file.close();
    }
  } catch {
    throw new LocalSafetyError("LOCAL_PRIVATE_FILE", "비밀·점검 파일을 읽을 수 없습니다. 저장소 밖 실제 경로, 소유자, 디렉터리 700·파일 600을 확인하세요.");
  }
}

/** 값은 환경변수에 주입하지 않고 호출한 worker의 메모리에만 반환한다. */
export function localSecretStore(path: string, storageRoot: string, repository: string): SecretStore {
  return {
    async getSecret(name) {
      if (!SECRET_NAMES.includes(name)) throw new LocalSafetyError("LOCAL_SECRET_NAME", "허용하지 않은 비밀 이름입니다.");
      const body = await readPrivateFile(path, storageRoot, repository);
      let value: unknown;
      try {
        const document = JSON.parse(body) as Record<string, unknown>;
        value = document[name];
      } catch {
        throw new LocalSafetyError("LOCAL_SECRET_FORMAT", "비밀 파일은 이름별 문자열을 담은 JSON 객체여야 합니다.");
      }
      if (typeof value !== "string" || !value.trim()) {
        throw new LocalSafetyError("LOCAL_SECRET_MISSING", `필수 비밀 ${name}가 누락되었습니다.`);
      }
      return value;
    },
  };
}
