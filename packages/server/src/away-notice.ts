import { sql, type RawBuilder } from "kysely";
import type { TenantContext } from "./transaction.ts";
import { awaySql } from "./away-sql.ts";

type Statement = keyof typeof awaySql;

// Only placeholders are bound; the statements themselves are the DB contract.
function statement(name: Statement, seller: string, noticeDay?: string): RawBuilder<unknown> {
  const pieces = awaySql[name].split(/(:seller|:notice_day)/g).map(part => {
    if (part === ":seller") return sql`${seller}`;
    if (part === ":notice_day") return sql`${noticeDay}`;
    return sql.raw(part);
  });
  return sql.join(pieces, sql``);
}

interface VisitRow {
  period_start_at: Date | null;
  period_end_at: Date | null;
  sent_day_counts: number[] | null;
  shipped_day_counts: number[] | null;
  notice_day: string | null;
  notice_state: "안내없음" | "세지못함" | "안내중";
}

export async function openHome(context: TenantContext): Promise<void> {
  await statement("home-open", context.sellerId).execute(context.tx);
}

export async function countAway(context: TenantContext): Promise<void> {
  await statement("home-count", context.sellerId).execute(context.tx);
}

export async function confirmAway(context: TenantContext, day: string): Promise<void> {
  await statement("home-confirm", context.sellerId, day).execute(context.tx);
}

export async function readAway(context: TenantContext) {
  const result = await statement("home-read", context.sellerId).execute(context.tx);
  const row = result.rows[0] as VisitRow | undefined;
  if (!row || row.notice_state === "안내없음") return { state: "none" as const };
  if (row.notice_state === "세지못함") return { state: "unavailable" as const };
  if (!row.period_start_at || !row.period_end_at || !row.notice_day || !row.sent_day_counts || !row.shipped_day_counts) {
    throw new Error("안내 저장값이 불완전합니다.");
  }
  const sent = row.sent_day_counts, shipped = row.shipped_day_counts;
  const days: { day: string | null; sent: number; shipped: number }[] = [];
  if (sent[0]! || shipped[0]!) days.push({ day: null, sent: sent[0]!, shipped: shipped[0]! });
  const end = Date.parse(`${row.notice_day}T00:00:00Z`);
  for (let i = 1; i < 8; i++) {
    if (sent[i]! || shipped[i]!) days.push({ day: new Date(end - (7 - i) * 86_400_000).toISOString().slice(0, 10), sent: sent[i]!, shipped: shipped[i]! });
  }
  return { state: "visible" as const, noticeDay: row.notice_day,
    periodStart: row.period_start_at.toISOString(), periodEnd: row.period_end_at.toISOString(),
    sent: sent.reduce((a, b) => a + b, 0), shipped: shipped.reduce((a, b) => a + b, 0), days };
}
