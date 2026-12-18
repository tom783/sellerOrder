import { redirectWorkPath, type WorkSearchParams } from "../../_shell/legacy-route.ts";
export default async function ShopPage({ searchParams }: { searchParams: WorkSearchParams }) {
  return redirectWorkPath("/products", searchParams);
}
