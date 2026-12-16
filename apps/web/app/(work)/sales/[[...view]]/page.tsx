import { notFound } from "next/navigation";
import { sectionPages } from "../../../_shell/navigation.ts";
export default async function SalesPage({ params }: { params: Promise<{ view?: string[] }> }) {
  const { view = ["orders"] } = await params;
  const path = `/sales/${view[0]}`;
  if (view.length > 2 || !sectionPages.sales.some(page => page.href === path) || (view.length === 2 && view[0] === "intake")) notFound();
  return <div data-content-slot={view[0]} />;
}
