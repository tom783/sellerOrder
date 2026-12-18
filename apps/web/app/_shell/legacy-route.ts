import { redirect } from "next/navigation";

export type WorkSearchParams = Promise<Record<string, string | string[] | undefined>>;
export async function redirectWorkPath(path: string, searchParams: WorkSearchParams) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    if (["q", "cursor", "snapshot"].includes(name)) continue;
    if (Array.isArray(value)) for (const entry of value) query.append(name, entry);
    else if (value !== undefined) query.set(name, value);
  }
  redirect(`${path}${query.size ? `?${query}` : ""}`);
}
