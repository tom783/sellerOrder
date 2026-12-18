import { ProductDetail } from "../../../_shell/product-detail.tsx";
export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  return <ProductDetail productId={decodeURIComponent((await params).id)} />;
}
