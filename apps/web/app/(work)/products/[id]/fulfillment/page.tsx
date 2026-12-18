import { ProductDetail } from "../../../../_shell/product-detail.tsx";
import { decodeProductRouteId } from "../../../../_shell/product-route.ts";
export default async function ProductView({ params }: { params: Promise<{ id: string }> }) {
  return <ProductDetail productId={decodeProductRouteId((await params).id)} view="fulfillment" />;
}
