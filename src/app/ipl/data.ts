/**
 * IPL Page Server Data Layer
 */

import { redirect } from "next/navigation";
import { getSessionFromCookie } from "@/lib/auth/session";
import { createServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_TENANT_ID,
  DEFAULT_COMMUNITY_ID,
} from "@/lib/constants/seed-ids";
import type { TransactionItem } from "@/types/kas-rt";
import { resolveOverrideMonthNumbers } from "@/lib/kas-rt-ipl";

export async function requireAuth() {
  const session = await getSessionFromCookie();
  if (!session) {
    redirect("/auth/login");
  }
  return session;
}

export async function getUserIplHouse(userId: string): Promise<{ houseId: string; blokRumah: string } | null> {
  const { data, error } = await createServerClient()
    .from("user_houses")
    .select("house_id, houses!inner(blok_rumah)")
    .eq("user_id", userId)
    .eq("tenant_id", DEFAULT_TENANT_ID)
    .eq("is_primary", true)
    .eq("status", "ACTIVE")
    .eq("houses.tenant_id", DEFAULT_TENANT_ID)
    .eq("houses.community_id", DEFAULT_COMMUNITY_ID)
    .eq("houses.is_active", true)
    .maybeSingle();
  if (error) throw new Error("Gagal memuat rumah untuk IPL.");
  const house = Array.isArray(data?.houses) ? data.houses[0] : data?.houses;
  return data && house?.blok_rumah ? { houseId: data.house_id, blokRumah: house.blok_rumah } : null;
}

export async function fetchIplOverrideMonths(houseId: string, year: number): Promise<number[]> {
  const { data, error } = await createServerClient()
    .from("house_payment_overrides")
    .select("credited_months, credited_month_numbers")
    .eq("tenant_id", DEFAULT_TENANT_ID)
    .eq("community_id", DEFAULT_COMMUNITY_ID)
    .eq("house_id", houseId)
    .eq("year", year)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new Error("Gagal memuat penyesuaian IPL.");
  return resolveOverrideMonthNumbers(data?.credited_month_numbers, data?.credited_months);
}

/**
 * Fetch IPL (income) transactions for a specific house block in the current year.
 * Lightweight: no attachment signed URLs to keep it fast.
 */
export async function fetchIplTransactions(
  blokRumah: string,
  year: number,
): Promise<TransactionItem[]> {
  const supabase = createServerClient();

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year + 1}-01-01`;

  const history: TransactionItem[] = [];
  const pageSize = 500;
  let afterId: string | undefined;
  for (;;) {
    const page = supabase
      .from("kas_rt_transactions")
      .select(
        "id, title, amount, type, date, created_at, created_by, reference, details, category, created_by_user:users!kas_rt_transactions_created_by_fkey(full_name)",
      )
      .eq("tenant_id", DEFAULT_TENANT_ID)
      .eq("community_id", DEFAULT_COMMUNITY_ID)
      .eq("reference", blokRumah)
      .eq("type", "income")
      .eq("category", "IPL")
      .is("deleted_at", null)
      .eq("is_shadow", false)
      .gte("date", yearStart)
      .lt("date", yearEnd)
      .order("id")
      .limit(pageSize);
    const { data: rows, error } = await (afterId ? page.gt("id", afterId) : page);

    if (error) throw new Error("Gagal memuat transaksi IPL.");

    for (const tx of rows ?? []) {
      const createdByUser = Array.isArray(tx.created_by_user)
        ? tx.created_by_user[0]
        : tx.created_by_user;

      history.push({
        id: tx.id,
        title: tx.title,
        amount: Number(tx.amount),
        type: tx.type,
        date: tx.date,
        created_at: tx.created_at,
        created_by: tx.created_by,
        created_by_full_name: createdByUser?.full_name ?? null,
        reference: tx.reference ?? "",
        details: tx.details ?? "",
        category: tx.category ?? null,
        attachments: [],
        transaction_details: [],
      });
    }
    if (!rows || rows.length < pageSize) break;
    afterId = rows[rows.length - 1].id;
  }
  // Date.parse resolves timezone offsets but discards PostgreSQL microseconds.
  return history.map((tx) => ({
    tx,
    millis: Date.parse(tx.created_at ?? "") || 0,
    micros: Number((tx.created_at?.match(/:\d{2}\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6)),
  })).sort((a, b) =>
    b.tx.date.localeCompare(a.tx.date) || b.millis - a.millis ||
    b.micros - a.micros || b.tx.id.localeCompare(a.tx.id),
  ).map(({ tx }) => tx);
}
