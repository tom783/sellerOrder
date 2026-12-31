/**
 * Job contract shared by web, worker and local (TECH_SPEC M3, ADR-0003 3-2).
 *
 * Placeholder only: the Job envelope fields come from docs/contracts/API.md
 * and are added in a later PR. Do not add fields here without the contract.
 */
import { z } from "zod";
export * from "./http.ts";
export * from "./file-inspection.ts";
export * from "./home-task-check.ts";

/** Version reported in build-info / health (CI_PLAN 2·4). */
export const JOB_CONTRACT_VERSION = "0.0.0" as const;

export const jobContractVersionSchema = z.string().regex(/^\d+\.\d+\.\d+$/);
