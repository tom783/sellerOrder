import { ProductDetail } from "../../../../_shell/product-detail.tsx";
export default async function ProductView({ params }: { params: Promise<{ id: string }> }) {
  return <ProductDetail productId={(await params).id} view="fulfillment" />;
}
