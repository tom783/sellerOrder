// 코드 경로 검사: 쓰기·상태 변경 호출과 디스크 저장 경로가 소스에 없음을 시험으로 고정한다.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const folder = fileURLToPath(new URL(".", import.meta.url));
const sources = readdirSync(folder).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
const read = (name: string) => readFileSync(join(folder, name), "utf8").replace(/^\s*\/\/.*$/gm, "");

describe("소스에 쓰기 호출 경로가 없다", () => {
  it("검사 대상 소스가 있다", () => {
    expect(sources).toEqual(expect.arrayContaining(["cli.ts", "client.ts", "endpoints.ts", "keys.ts", "mock.ts", "probes.ts", "shape.ts"]));
  });

  it.each(sources)("%s: PUT·PATCH·DELETE 메서드와 토스 쓰기 경로 문자열이 없다", (name) => {
    const code = read(name);
    expect(code).not.toMatch(/["'`](PUT|PATCH|DELETE)["'`]/);
    expect(code).not.toMatch(/\/orders\/products\/(status|delivery)\b/);
    expect(code).not.toMatch(/\/products\/remove|\/claims?\/[^"'`]*\/(approve|reject|complete|collect)/);
  });

  it("POST 는 토큰 발급 한 곳(client.ts)에만 있다", () => {
    const hits = sources.flatMap((name) => [...read(name).matchAll(/method: "POST"/g)].map(() => name));
    expect(hits).toEqual(["client.ts"]);
  });

  it("허용 메서드 타입은 GET·POST 뿐이다", () => {
    expect(read("client.ts")).toContain('method: "GET" | "POST"');
  });
});

describe("응답·토큰을 디스크·로그에 남기는 경로가 없다", () => {
  it("파일 시스템은 keys.ts 만 쓰고, 쓰기는 빈 키 파일 생성(O_EXCL) 한 곳뿐이다", () => {
    const fsUsers = sources.filter((name) => /from "node:fs/.test(read(name)));
    expect(fsUsers).toEqual(["keys.ts"]);
    const keys = read("keys.ts");
    expect([...keys.matchAll(/writeFile\(/g)].length).toBe(1);
    expect(keys).toContain("O_EXCL");
    expect(keys).not.toMatch(/appendFile|createWriteStream|writeFileSync/);
  });

  it("console 출력은 cli.ts 에만 있다(보고서·고정 문구)", () => {
    expect(sources.filter((name) => /console\./.test(read(name)))).toEqual(["cli.ts"]);
  });

  it("DB·로그 모듈·worker 실데이터 모드를 가져오지 않는다", () => {
    for (const name of sources) {
      const code = read(name);
      expect(code).not.toMatch(/@sellerorder\/(db|server|worker)|EXTERNAL_SERVICES_MODE|pino|winston/);
    }
  });
});
