import { redirectWorkPath, type WorkSearchParams } from "../../_shell/legacy-route.ts";
export default async function OrdersPage({ searchParams }: { searchParams: WorkSearchParams }) {
  return redirectWorkPath("/sales/orders", searchParams);
}
