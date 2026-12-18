import { notFound } from "next/navigation";
import { sectionPages } from "../../../_shell/navigation.ts";
import { OrdersRead, BatchesRead, ExceptionsRead } from "../../../_shell/work-lists.tsx";
export default async function SalesPage({ params }: { params: Promise<{ view?: string[] }> }) {
  const { view = ["orders"] } = await params;
  const path = `/sales/${view[0]}`;
  if (view.length > 2 || !sectionPages.sales.some(page => page.href === path) || (view.length === 2 && view[0] === "intake")) notFound();
  if (view.length === 2) return <div data-content-slot={view[0]} />;
  return view[0] === "orders" ? <OrdersRead /> : view[0] === "batches" ? <BatchesRead /> : view[0] === "exceptions" ? <ExceptionsRead /> : <div data-content-slot={view[0]} />;
}
