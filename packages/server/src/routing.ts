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
    try { return await api().getCommand(request, decodeURIComponent(command[1]!)); }
    catch (error) { return problemResponse(error); }
  }
  return problemResponse(new ApiError("NOT_FOUND"));
}
