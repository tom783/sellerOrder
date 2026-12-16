import { redirectWorkPath, type WorkSearchParams } from "../../_shell/legacy-route.ts";
export default async function PurchasesPage({ searchParams }: { searchParams: WorkSearchParams }) {
  return redirectWorkPath("/sales/batches", searchParams);
}
