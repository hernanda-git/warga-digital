import "server-only";
import { getBusinessDate } from "@/lib/business-calendar";
import { allocateIplMonths, designatedIplAmounts, totalIplReceipts } from "@/lib/kas-rt-ipl";
import { getUserIplHouse, fetchIplTransactions, fetchIplOverrideMonths } from "@/app/ipl/data";

export async function loadPrototypeIpl(userId: string) {
  const year = getBusinessDate().year;
  const houseResult = await getUserIplHouse(userId).then(house => ({ house, failed: false as const })).catch(() => ({ house: null, failed: true as const }));
  if (!houseResult.house) return { ...houseResult, year, totalPaid: null, months: null, transactions: null };
  const house = houseResult.house;
  const [transactions, overrides] = await Promise.all([
    fetchIplTransactions(house.blokRumah, year).catch(() => null),
    fetchIplOverrideMonths(house.houseId, year).catch(() => null),
  ]);
  const totalPaid = transactions === null ? null : totalIplReceipts(transactions);
  return {
    house, failed: false as const, year, totalPaid, transactions,
    months: totalPaid === null || overrides === null ? null : allocateIplMonths(totalPaid, overrides, designatedIplAmounts(transactions ?? [])),
  };
}
export type PrototypeIpl = Awaited<ReturnType<typeof loadPrototypeIpl>>;
