import { JOB_CONTRACT_VERSION } from "@sellerorder/contracts";

export interface HealthBody {
  status: "ok";
  service: "worker";
  jobContractVersion: string;
}

export function healthBody(): HealthBody {
  return { status: "ok", service: "worker", jobContractVersion: JOB_CONTRACT_VERSION };
}
