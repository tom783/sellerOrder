import { redirectWorkPath, type WorkSearchParams } from "../../_shell/legacy-route.ts";
export default async function ConnectionsPage({ searchParams }: { searchParams: WorkSearchParams }) {
  return redirectWorkPath("/settings/connections", searchParams);
}
