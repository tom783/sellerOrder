import { ApiError, problemResponse } from "./problem.ts";
import type { OwnerApi } from "./owner-api.ts";

export function apiProcess(pathname: string): "web" | "worker" {
  return pathname.startsWith("/v1/runner/") || pathname.startsWith("/v1/webhooks/") ? "worker" : "web";
}

export async function routeWebApi(request: Request, api: () => OwnerApi): Promise<Response> {
  const url = new URL(request.url);
  if (apiProcess(url.pathname) !== "web") return problemResponse(new ApiError("NOT_FOUND"));
  const command = /^\/v1\/commands\/([^/]+)$/.exec(url.pathname);
  if (request.method === "GET" && command) {
    let id: string;
    try { id = decodeURIComponent(command[1]!); }
    catch { return problemResponse(new ApiError("BAD_REQUEST")); }
    try { return await api().getCommand(request, id); }
    catch (error) { return problemResponse(error); }
  }
  return problemResponse(new ApiError("NOT_FOUND"));
}
