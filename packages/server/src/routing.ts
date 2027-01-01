import { ApiError, problemResponse } from "./problem.ts";
import type { OwnerApi } from "./owner-api.ts";

export function apiProcess(pathname: string): "web" | "worker" {
  return pathname.startsWith("/v1/runner/") || pathname.startsWith("/v1/webhooks/") ? "worker" : "web";
}

export async function routeWebApi(request: Request, api: () => OwnerApi): Promise<Response> {
  const url = new URL(request.url);
  if (apiProcess(url.pathname) !== "web") return problemResponse(new ApiError("NOT_FOUND"));
  if (url.pathname === "/v1/seller/business-name" && (request.method === "GET" || request.method === "PUT")) {
    try { return await api().businessName(request, request.method === "PUT"); }
    catch (error) { return problemResponse(error); }
  }
  const itemName = /^\/v1\/sales-options\/([^/]+)\/supplier-item-names\/([^/]+)$/.exec(url.pathname);
  if (itemName && (request.method === "GET" || request.method === "PUT")) {
    try {
      const option = decodeURIComponent(itemName[1]!), supplier = decodeURIComponent(itemName[2]!);
      return request.method === "GET" ? await api().getSupplierItemName(request, option, supplier) : await api().saveSupplierItemName(request, option, supplier);
    } catch (error) { return problemResponse(error instanceof URIError ? new ApiError("BAD_REQUEST") : error); }
  }
  const oneClaim = /^\/v1\/claims\/([^/]+)$/.exec(url.pathname);
  if (oneClaim && request.method === "GET") {
    try { return await api().getClaim(request, decodeURIComponent(oneClaim[1]!)); }
    catch (error) { return problemResponse(error instanceof URIError ? new ApiError("BAD_REQUEST") : error); }
  }
  const claim = /^\/v1\/claims\/([^/]+)\/(manual-message|manual-delivered|resume-delivered|sent-back)$/.exec(url.pathname);
  if (claim && request.method === (claim[2] === "manual-message" ? "GET" : "POST")) {
    try {
      if (url.search) throw new ApiError("BAD_REQUEST");
      const id = decodeURIComponent(claim[1]!);
      const method = ({ "manual-message": "getClaimManualMessage", "manual-delivered": "markClaimManualDelivered",
        "resume-delivered": "markClaimResumeDelivered", "sent-back": "markClaimItemSentBack" } as const)[claim[2] as "sent-back"];
      return await api()[method](request, id);
    } catch (error) { return problemResponse(error instanceof URIError ? new ApiError("BAD_REQUEST") : error); }
  }
  const template = /^\/v1\/suppliers\/([^/]+)\/template(?:\/(preview|inspect))?$/.exec(url.pathname);
  if (template) {
    try {
      const supplier = decodeURIComponent(template[1]!);
      if (!template[2] && request.method === "GET") return await api().getSupplierTemplate(request, supplier);
      if (!template[2] && request.method === "PUT") return await api().saveSupplierTemplate(request, supplier);
      if (template[2] === "preview" && request.method === "POST") return await api().previewSupplierTemplate(request, supplier);
      if (template[2] === "inspect" && request.method === "POST") return await api().inspectSupplierTemplate(request, supplier);
    } catch (error) { return problemResponse(error instanceof URIError ? new ApiError("BAD_REQUEST") : error); }
  }
  if (request.method === "GET" && url.pathname === "/v1/dashboard") {
    try { return await api().getDashboard(request); }
    catch (error) { return problemResponse(error); }
  }
  const away = {
    "POST /v1/home/open": "openHome",
    "GET /v1/home/away-notice": "readAway", "POST /v1/home/away-notice/confirm": "confirmAway",
  } as const;
  const awayMethod = away[`${request.method} ${url.pathname}` as keyof typeof away];
  if (awayMethod) {
    try {
      if (url.search) throw new ApiError("BAD_REQUEST");
      return await api()[awayMethod](request);
    } catch (error) { return problemResponse(error); }
  }
  if (request.method === "GET" && ["/v1/products", "/v1/listing-connection-rows"].includes(url.pathname)) {
    try { return await (url.pathname === "/v1/products" ? api().listProducts(request) : api().listConnectionRows(request)); }
    catch (error) { return problemResponse(error); }
  }
  const product = /^\/v1\/products\/([^/]+)$/.exec(url.pathname);
  if (request.method === "GET" && product) {
    try { return await api().getProduct(request, decodeURIComponent(product[1]!)); }
    catch (error) { return problemResponse(error instanceof URIError ? new ApiError("BAD_REQUEST") : error); }
  }
  const homeProductDispatches = /^\/v1\/home\/products\/([^/]+)\/dispatches$/.exec(url.pathname);
  if (request.method === "GET" && homeProductDispatches) {
    try { return await api().listHomeProductDispatches(request, decodeURIComponent(homeProductDispatches[1]!)); }
    catch (error) { return problemResponse(error instanceof URIError ? new ApiError("BAD_REQUEST") : error); }
  }
  const homeRoute = {
    "/v1/home/summary": "getHomeSummary", "/v1/home/tasks": "listHomeTasks",
    "/v1/home/menu-summary": "getHomeMenuSummary",
    "/v1/home/dispatches": "listHomeDispatches", "/v1/home/product-sales": "listHomeProductSales",
  } as const;
  const homeMethod = homeRoute[url.pathname as keyof typeof homeRoute];
  if (request.method === "GET" && homeMethod) {
    try { return await api()[homeMethod](request); }
    catch (error) { return problemResponse(error); }
  }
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
