import { chmod, link, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initKeyFile, readKeyFile } from "./keys.ts";

const sentinel = ["synthetic", "key", "sentinel"].join("-");
let folder: string;
let directory: string;
let file: string;

beforeEach(async () => {
  // macOS 의 /var → /private/var 링크를 피하려고 실제 경로를 쓴다.
  folder = await realpath(await mkdtemp(join(tmpdir(), "sellerorder-toss-poc-")));
  directory = join(folder, ".sellerorder");
  file = join(directory, "toss-poc-keys.json");
});
afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

describe("키 파일 준비(init)", () => {
  it("디렉터리 700·파일 600 으로 빈 칸만 있는 파일을 만든다", async () => {
    expect(await initKeyFile(file)).toBe("created");
    expect((await stat(directory)).mode & 0o777).toBe(0o700);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ TOSS_ACCESS_KEY: "", TOSS_SECRET_KEY: "" });
    expect((await readKeyFile(file, { allowEmpty: true })).status.filled).toEqual({ TOSS_ACCESS_KEY: false, TOSS_SECRET_KEY: false });
  });

  it("이미 있는 파일은 덮어쓰지 않는다", async () => {
    await initKeyFile(file);
    await writeFile(file, JSON.stringify({ TOSS_ACCESS_KEY: sentinel, TOSS_SECRET_KEY: sentinel }));
    expect(await initKeyFile(file)).toBe("exists");
    expect(JSON.parse(await readFile(file, "utf8")).TOSS_ACCESS_KEY).toBe(sentinel);
  });

  it("Git 작업 트리 안에는 만들지 않는다", async () => {
    await mkdir(join(folder, ".git"));
    await expect(initKeyFile(file)).rejects.toThrow("KEY_FILE");
  });
});

describe("키 파일 읽기", () => {
  beforeEach(async () => { await initKeyFile(file); });
  const fill = () => writeFile(file, JSON.stringify({ TOSS_ACCESS_KEY: sentinel, TOSS_SECRET_KEY: sentinel }));

  it("채운 값은 메모리로만 돌려주고 상태에는 채움 여부만 있다", async () => {
    await fill();
    const result = await readKeyFile(file);
    expect(result.credentials).toEqual({ accessKey: sentinel, secretKey: sentinel });
    expect(JSON.stringify(result.status)).not.toContain(sentinel);
  });

  it("빈 칸이면 실행을 거부한다", async () => {
    await expect(readKeyFile(file)).rejects.toThrow("키 칸이 비어 있습니다");
  });

  it("파일 권한이 600 이 아니면 거부하고 오류에 값·경로를 넣지 않는다", async () => {
    await fill();
    await chmod(file, 0o644);
    const error = await readKeyFile(file).then(() => new Error("성공하면 안 됨"), (e: unknown) => e as Error);
    expect(error.message).toContain("KEY_FILE");
    expect(error.message).not.toContain(sentinel);
    expect(error.message).not.toContain(folder);
  });

  it("디렉터리 권한이 700 이 아니면 거부한다", async () => {
    await fill();
    await chmod(directory, 0o755);
    await expect(readKeyFile(file)).rejects.toThrow("700");
  });

  it("파일·디렉터리 심볼릭 링크를 거부한다", async () => {
    await fill();
    const linkedFile = join(directory, "alias.json");
    await symlink(file, linkedFile);
    await expect(readKeyFile(linkedFile)).rejects.toThrow("KEY_FILE");
    const linkedDir = join(folder, "linked");
    await symlink(directory, linkedDir);
    await expect(readKeyFile(join(linkedDir, "toss-poc-keys.json"))).rejects.toThrow("심볼릭 링크");
  });

  it("하드링크(링크 수 2 이상)는 원래 이름·다른 이름 모두 거부하고 오류에 값·경로가 없다", async () => {
    await fill();
    const alias = join(directory, "hardlink.json");
    await link(file, alias);
    for (const path of [file, alias]) {
      const error = await readKeyFile(path).then(() => new Error("성공하면 안 됨"), (e: unknown) => e as Error);
      expect(error.message).toContain("링크 1개");
      expect(error.message).not.toContain(sentinel);
      expect(error.message).not.toContain(folder);
    }
    await rm(alias);
    expect((await readKeyFile(file)).credentials?.accessKey).toBe(sentinel);
  });

  it("상대 경로·JSON 이 아닌 본문을 거부한다", async () => {
    await expect(readKeyFile("relative/keys.json")).rejects.toThrow("절대 경로");
    await writeFile(file, "not json");
    await expect(readKeyFile(file)).rejects.toThrow("JSON 객체");
  });
});
