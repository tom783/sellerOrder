import { describe, expect, it } from "vitest";
import { JOB_CONTRACT_VERSION, jobContractVersionSchema } from "./index.ts";

describe("job contract version", () => {
  it("is a semver triple", () => {
    expect(jobContractVersionSchema.safeParse(JOB_CONTRACT_VERSION).success).toBe(true);
    expect(jobContractVersionSchema.safeParse("v1").success).toBe(false);
  });
});
