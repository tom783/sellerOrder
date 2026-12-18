import { notFound } from "next/navigation";
import { tryDecodeProductId } from "./product-id.ts";

export function decodeProductRouteId(id: string): string {
  const decoded = tryDecodeProductId(id);
  if (decoded === null) notFound();
  return decoded;
}
