import { createDb } from "@sellerorder/db";
import { OwnerApi, routeWebApi } from "@sellerorder/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Next development reloads modules; the pool and stateless services survive each reload.
const processServices = globalThis as typeof globalThis & { sellerOrderOwnerApi?: OwnerApi };
function ownerApi(): OwnerApi {
  if (!processServices.sellerOrderOwnerApi) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL 설정이 필요합니다.");
    processServices.sellerOrderOwnerApi = new OwnerApi(createDb(url));
  }
  return processServices.sellerOrderOwnerApi;
}

export const GET = (request: Request) => routeWebApi(request, ownerApi);
export const POST = GET;
export const PUT = GET;
export const PATCH = GET;
export const DELETE = GET;
