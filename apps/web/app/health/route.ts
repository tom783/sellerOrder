import { JOB_CONTRACT_VERSION } from "@sellerorder/contracts";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ status: "ok", service: "web", jobContractVersion: JOB_CONTRACT_VERSION });
}
