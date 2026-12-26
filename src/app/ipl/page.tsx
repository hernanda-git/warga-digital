/**
 * IPL Page (Server Component)
 *
 * Fetches the logged-in user's primary house block, queries real
 * Supabase transactions for that block in the current year, computes
 * monthly payment status, and renders the client component.
 */

import { getBusinessDate } from "@/lib/business-calendar";
import { allocateIplMonths, designatedIplAmounts, totalIplReceipts } from "@/lib/kas-rt-ipl";
import { requireAuth, getUserIplHouse, fetchIplTransactions, fetchIplOverrideMonths } from "./data";
import IplPageClient from "./IplPageClient";

const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export default async function IplPage() {
  const session = await requireAuth();
  const house = await getUserIplHouse(session.userId);
  const year = getBusinessDate().year;
  const [transactions, overrideMonths] = house
    ? await Promise.all([
        fetchIplTransactions(house.blokRumah, year).catch(() => null),
        fetchIplOverrideMonths(house.houseId, year).catch(() => null),
      ])
    : [[], []];
  const totalPaid = transactions ? totalIplReceipts(transactions) : null;
  const months = totalPaid === null || overrideMonths === null
    ? null
    : allocateIplMonths(totalPaid, overrideMonths, designatedIplAmounts(transactions ?? [])).map((entry) => ({
        ...entry,
        name: MONTH_NAMES[entry.month - 1],
      }));

  return (
    <IplPageClient
      blokRumah={house?.blokRumah ?? "—"}
      year={year}
      totalPaid={totalPaid}
      months={months}
      transactions={transactions}
    />
  );
}
