import { NextResponse, type NextRequest } from "next/server";
import { tryDecodeProductId } from "./app/_shell/product-id.ts";

export function proxy(request: NextRequest) {
  const product = /^\/products\/([^/]+)(?:\/(?:sales|fulfillment))?\/?$/.exec(request.nextUrl.pathname);
  if (product && tryDecodeProductId(product[1]!) === null) {
    // Next의 동적 경로 해석 전에 표준 not-found 경계로 보낸다.
    const missing = request.nextUrl.clone();
    missing.pathname = "/_not-found";
    missing.search = "";
    return NextResponse.rewrite(missing, { status: 404 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/products/:path*" };
