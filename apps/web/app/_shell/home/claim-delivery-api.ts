import { problemSchema } from "@sellerorder/contracts";
import { z } from "zod";
import { count } from "../api.ts";
import type { components, paths } from "../trade-api.generated.ts";

const routes = {
  manual: "/claims/{claimId}/manual-delivered",
  resume: "/claims/{claimId}/resume-delivered",
  back: "/claims/{claimId}/sent-back",
} as const satisfies Record<string, keyof paths>;
export type ClaimDeliveryAction = keyof typeof routes;
export const deliveryClaimSchema = z.object({
  revision: count, orderItemId: z.string().min(1),
}) satisfies z.ZodType<Pick<components["schemas"]["Claim"], "revision" | "orderItemId">>;
export const deliveryMessageSchema = z.object({
  message: z.string().min(1), supplierContact: z.string().min(1).nullable(),
  optionQuantity: count.nullable().optional(), listingQuantity: count.nullable().optional(),
});
const sessionSchema = z.object({ csrfToken: z.string().min(16).max(256) });
export const claimLoginPath = "/v1/auth/kakao/start";

export type DeliveryReply = { kind: "saved"; late: boolean }
  | { kind: "conflict" | "already" | "closed" | "notEligible" | "missing" | "changed" | "login" | "forbidden" | "failed" | "uncertain" }
  | { kind: "limited"; retryAt: number };
const fetchOptions = { credentials: "same-origin", cache: "no-store", referrerPolicy: "no-referrer" } as const;
const jsonHeaders = { accept: "application/json" };

async function rejected(response: Response, write: boolean): Promise<DeliveryReply> {
  const parsed = problemSchema.safeParse(await response.json().catch(() => null));
  const problem = parsed.success ? parsed.data : null;
  switch (response.status) {
    case 401: return { kind: "login" };
    case 403: return { kind: "forbidden" };
    case 404: return { kind: write ? "missing" : "failed" };
    case 409: {
      const reason = problem?.errors?.[0]?.code;
      if (reason === "FOLLOWUP_ALREADY_COMPLETED") return { kind: "already" };
      if (reason === "FOLLOWUP_AUTO_CLOSED") return { kind: "closed" };
      if (reason === "STATE_NOT_ELIGIBLE") return { kind: "notEligible" };
      return { kind: "conflict" };
    }
    case 412: return { kind: "changed" };
    case 429: {
      const header = response.headers.get("retry-after");
      const now = Date.now();
      const delay = !header ? 0 : /^\d+$/.test(header) ? Number(header) * 1000 : (Date.parse(header) - now) || 0;
      return { kind: "limited", retryAt: performance.now() + Math.max(delay, (problem?.retryAfterSeconds ?? 0) * 1000) };
    }
    default: return { kind: write && response.status >= 500 ? "uncertain" : "failed" };
  }
}

/** 판과 멱등 키는 호출자가 누른 의도와 묶는다. 세 요청에는 본문이 없다. */
export async function saveClaimDelivery(action: ClaimDeliveryAction, claimId: string, revision: number, key: string): Promise<DeliveryReply> {
  let offered = false;
  try {
    const session = await fetch("/v1/session", { ...fetchOptions, headers: jsonHeaders });
    if (!session.ok) return await rejected(session, false);
    const token = sessionSchema.safeParse(await session.json());
    if (!token.success) return { kind: "failed" };
    offered = true;
    const response = await fetch(`/v1${routes[action].replace("{claimId}", encodeURIComponent(claimId))}`, {
      ...fetchOptions, method: "POST",
      headers: { ...jsonHeaders, "X-CSRF-Token": token.data.csrfToken, "X-Expected-Revision": String(revision), "Idempotency-Key": key },
    });
    if (response.status !== 200) return await rejected(response, true);
    const claim = action === "manual" ? await response.json().catch(() => null) : null;
    return { kind: "saved", late: claim?.cancelState === "판매자확인필요" };
  } catch {
    return { kind: offered ? "uncertain" : "failed" };
  }
}
