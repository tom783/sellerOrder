import { notFound } from "next/navigation";
import { sectionPages } from "../../../_shell/navigation.ts";
export default async function SettingsPage({ params }: { params: Promise<{ view?: string[] }> }) {
  const { view = ["connections"] } = await params;
  if (view.length !== 1 || !sectionPages.settings.some(page => page.href === `/settings/${view[0]}`)) notFound();
  return <div data-content-slot={view[0]} />;
}
