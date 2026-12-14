import { it, expect } from "vitest";
import { nextTlsSmoke } from "./next-tls-smoke.ts";

it("운영 route와 분리된 실제 Next 쓰기를 TLS 종단 뒤 검증한다", async () => {
  const evidence = await nextTlsSmoke(); expect(evidence).toContain("저장 효과1");
  process.stdout.write(`통과: ${evidence}\n`);
}, 90_000);
