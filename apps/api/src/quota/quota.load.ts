import type { PrismaService } from '../prisma.service';
import { toJson } from '../merch/merch.common';

const KEY = 'quota.files';
type Stored = { kind: string; data: unknown; uploadedAt: Date; reportDate: string };
/**
 * Brings the quota file and Planning's Month & Buyer Wise Order Summary into the quota tables.
 * A file is taken once: what is corrected on the Quota page afterwards stays until a newer file is given.
 */
export async function loadQuotaFiles(prisma: PrismaService, stored: Stored[], by: string | null) {
  const seen = ((await prisma.factorySetting.findUnique({ where: { key: KEY } }))?.value || {}) as Record<string, string>, fresh = (kind: string) => { const f = stored.find((x) => x.kind === kind); return f && seen[kind] !== f.uploadedAt.toISOString() ? f : null; };
  const quota = fresh('QUOTA'), summary = fresh('ORDER_SUMMARY'); if (!quota && !summary) return;
  await prisma.$transaction(async (tx) => {
    if (quota) {
      const rows = quota.data as any[]; let position = 0;
      for (const r of rows) { const data = { team: r.team || '', leader: r.leader || '', buyers: r.buyers || [], monthQty: r.monthQty ?? null, devQuota: r.dev ?? null, smsQuota: r.sms ?? null, otherQuota: r.other ?? null, position: ++position, active: true, updatedByName: by }; await tx.quotaLine.upsert({ where: { name: r.name }, update: data, create: { name: r.name, ...data } }); }
      await tx.quotaLine.updateMany({ where: { name: { notIn: rows.map((r) => r.name) } }, data: { active: false } });
    }
    if (summary) {
      const rows = (summary.data as any[]).filter((r) => r.name), targets = (summary.data as any[]).filter((r) => r.target), months = [...new Set([...rows, ...targets].map((r) => r.month))];
      await tx.quotaMonth.deleteMany({ where: { month: { in: months } } }); await tx.quotaMonth.createMany({ data: rows.map((r) => ({ month: r.month, name: r.name, projected: r.projected ?? null, confirmed: r.confirmed ?? null, updatedByName: by, updatedAt: new Date() })) });
      for (const t of targets) await tx.quotaTarget.upsert({ where: { month: t.month }, update: { target: t.target }, create: { month: t.month, target: t.target } });
    }
    const value = toJson({ ...seen, ...(quota && { QUOTA: quota.uploadedAt }), ...(summary && { ORDER_SUMMARY: summary.uploadedAt, summaryDate: summary.reportDate }) });
    await tx.factorySetting.upsert({ where: { key: KEY }, update: { value, updatedByName: by }, create: { key: KEY, value, updatedByName: by } });
  }, { timeout: 60_000 });
}
export async function summaryDate(prisma: Pick<PrismaService, 'factorySetting'>) { return String(((await prisma.factorySetting.findUnique({ where: { key: KEY } }))?.value as any)?.summaryDate || ''); }
