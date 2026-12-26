/**
 * Shared Kas-RT house status computation.
 *
 * Single source of truth for /kas-rt/house-status. Previously the same
 * aggregation was duplicated in `src/app/kas-rt/data.ts` (server component
 * path) and `src/app/api/kas-rt/house-statuses/route.ts` (client refetch
 * path), which had already drifted apart (one used the current year, the
 * other a hardcoded 2026).
 *
 * Money rule (the whole point of this module):
 *   • `total2026` and `monthlyStatuses` come from real kas_rt_transactions ONLY.
 *   • An active house_payment_override credits *months*, never rupiah.
 *   • So a house can read as "Lunas" while every cash figure stays truthful.
 */

import { getBusinessDate } from "@/lib/business-calendar";
import { createServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_TENANT_ID,
  DEFAULT_COMMUNITY_ID,
} from "@/lib/constants/seed-ids";
import {
  IPL_MONTHS_PER_YEAR,
  designatedIplAmounts,
  iplMinorUnits,
  iplRupiah,
  isSettledByMonths,
  resolveOverrideMonthNumbers,
} from "@/lib/kas-rt-ipl";
import type { HouseTransactionStatus } from "@/types/kas-rt";

type SupabaseClient = ReturnType<typeof createServerClient>;

export interface FetchHouseStatusesOptions {
  /** IPL year to report on. Defaults to the current year. */
  year?: number;
}

type IplReceipt = { amount: number | string; date: string; reference: string | null; details: string | null };

async function fetchIplReceipts(supabase: SupabaseClient, blocks: string[], year: number) {
  const pageSize = 500;
  const receipts: IplReceipt[] = [];
  let afterId: string | undefined;
  for (;;) {
    const page = supabase
      .from("kas_rt_transactions")
      .select("id, amount, date, reference, details")
      .eq("tenant_id", DEFAULT_TENANT_ID)
      .eq("community_id", DEFAULT_COMMUNITY_ID)
      .eq("type", "income")
      .eq("category", "IPL")
      .eq("is_shadow", false)
      .is("deleted_at", null)
      .gte("date", `${year}-01-01`)
      .lt("date", `${year + 1}-01-01`)
      .in("reference", blocks)
      .order("id")
      .limit(pageSize);
    // A fixed receipt ID is not shifted by concurrent inserts or deletes.
    const { data, error } = await (afterId ? page.gt("id", afterId) : page);
    if (error) throw new Error("Gagal memuat transaksi IPL.");
    receipts.push(...(data ?? []));
    if (!data || data.length < pageSize) return receipts;
    afterId = data[data.length - 1].id;
  }
}

/** Shared annual IPL status for the house list, refetch API, and summary. */
export async function fetchHouseStatusesWithOverrides(
  supabase: SupabaseClient,
  { year = getBusinessDate().year }: FetchHouseStatusesOptions = {},
): Promise<HouseTransactionStatus[]> {
  const tenantId = DEFAULT_TENANT_ID;
  const communityId = DEFAULT_COMMUNITY_ID;

  if (!tenantId || !communityId) return [];

  const { data: houses, error: housesError } = await supabase
    .from("houses")
    .select("id, name, blok_rumah, status")
    .eq("tenant_id", tenantId)
    .eq("community_id", communityId)
    .eq("is_active", true)
    .order("blok_rumah");

  if (housesError) throw new Error("Gagal memuat daftar rumah untuk IPL.");
  if (!houses?.length) return [];

  const blokList = houses.map((h) => h.blok_rumah).filter(Boolean);
  if (blokList.length === 0) return [];

  const [receipts, overrideResult] = await Promise.all([
    fetchIplReceipts(supabase, blokList, year),
    supabase
      .from("house_payment_overrides")
      .select("id, house_id, credited_months, credited_month_numbers, reason, notes, marked_at")
      .eq("tenant_id", tenantId)
      .eq("community_id", communityId)
      .eq("year", year)
      .eq("is_active", true),
  ]);

  if (overrideResult.error) throw new Error("Gagal memuat penyesuaian IPL.");
  const overrideByHouse = new Map((overrideResult.data ?? []).map((row) => [row.house_id, row]));

  // ── Seed one entry per active house, keyed by blok ────────────────────────
  const houseMap = new Map<string, HouseTransactionStatus>();
  const cashByBlock = new Map<string, bigint[]>();
  const receiptsByBlock = new Map<string, IplReceipt[]>();

  for (const h of houses) {
    if (!h.blok_rumah) continue;
    const override = overrideByHouse.get(h.id);
    const overrideMonthNumbers = resolveOverrideMonthNumbers(override?.credited_month_numbers, override?.credited_months);

    houseMap.set(h.blok_rumah, {
      blokRumah: h.blok_rumah,
      name: h.name,
      status: (h.status as "PRIBADI" | "KONTRAKAN") ?? "PRIBADI",
      total2026: 0,
      monthlyStatuses: Array(IPL_MONTHS_PER_YEAR).fill(0),
      overrideMonths: overrideMonthNumbers.length,
      overrideMonthNumbers,
      isSettled: isSettledByMonths(0, overrideMonthNumbers),
      overrideReason: override?.reason ?? null,
      overrideNotes: override?.notes ?? null,
      overrideId: override?.id ?? null,
      overrideVersion: override?.marked_at ?? null,
      houseId: h.id,
    });
    cashByBlock.set(h.blok_rumah, Array.from({ length: IPL_MONTHS_PER_YEAR }, () => BigInt(0)));
  }

  // Accumulate minor units; convert to rupiah at the existing response boundary.
  for (const tx of receipts) {
    if (!tx.reference) continue;
    const postingTotals = cashByBlock.get(tx.reference);
    if (!postingTotals) continue;
    const amount = iplMinorUnits(tx.amount);
    // A SQL DATE must not move across months in the host timezone.
    const month = Number(tx.date.slice(5, 7)) - 1;
    if (!Number.isInteger(month) || month < 0 || month >= IPL_MONTHS_PER_YEAR) continue;
    postingTotals[month] += amount;
    const blockReceipts = receiptsByBlock.get(tx.reference) ?? [];
    blockReceipts.push(tx);
    receiptsByBlock.set(tx.reference, blockReceipts);
  }

  // ── Settled flag is money + override credit; money totals stay untouched ──
  const statuses: HouseTransactionStatus[] = [];
  for (const house of houseMap.values()) {
    const postingTotals = cashByBlock.get(house.blokRumah) ?? [];
    const total2026 = iplRupiah(postingTotals.reduce((sum, amount) => sum + amount, BigInt(0)));
    const designated = designatedIplAmounts(receiptsByBlock.get(house.blokRumah) ?? []);
    statuses.push({
      ...house,
      total2026,
      monthlyStatuses: postingTotals.map(iplRupiah),
      designatedIplAmounts: designated,
      isSettled: isSettledByMonths(total2026, house.overrideMonthNumbers, designated),
    });
  }

  return statuses.sort((a, b) => a.blokRumah.localeCompare(b.blokRumah));
}
