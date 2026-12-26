/**
 * Shared Kas-RT summary computation logic.
 * Used by both the API route and server-side data fetching.
 */

import { calendarDate, calendarDateString, getBusinessDate, type BusinessDate } from "@/lib/business-calendar";
import { createServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_TENANT_ID,
  DEFAULT_COMMUNITY_ID,
} from "@/lib/constants/seed-ids";
import { allocateIplMonths } from "@/lib/kas-rt-ipl";
import { fetchHouseStatusesWithOverrides } from "@/lib/kas-rt-house-status";
import type { KasRtSummaryResponse } from "@/types/kas-rt";

export interface FetchKasRtSummaryOptions {
  year: number;
  month: number; // 0-indexed
  now?: BusinessDate;
}

export async function fetchKasRtSummaryData({
  year,
  month,
  now = getBusinessDate(),
}: FetchKasRtSummaryOptions): Promise<KasRtSummaryResponse | null> {
  const tenantId = DEFAULT_TENANT_ID;
  const communityId = DEFAULT_COMMUNITY_ID;

  if (!tenantId || !communityId) {
    return null;
  }

  const targetYear = year;
  const targetMonth = month;

  if (!Number.isInteger(targetYear) || !Number.isInteger(targetMonth) || targetMonth < 0 || targetMonth > 11) {
    return null;
  }

  const selectedMonthStart = calendarDate(targetYear, targetMonth + 1, 1);
  const selectedMonthEnd = calendarDate(targetYear, targetMonth + 2, 0);
  const selectedMonthStartStr = calendarDateString(selectedMonthStart);
  const selectedMonthEndStr = calendarDateString(selectedMonthEnd);
  const selectedMonthLabel = selectedMonthStart.toLocaleDateString("id-ID", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  });

  const prevMonthStart = calendarDate(targetYear, targetMonth, 1);
  const prevMonthEnd = calendarDate(targetYear, targetMonth + 1, 0);
  const prevMonthStartStr = calendarDateString(prevMonthStart);
  const prevMonthEndStr = calendarDateString(prevMonthEnd);
  const prevMonthLabel = prevMonthStart.toLocaleDateString("id-ID", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  });

  const isCurrentYear = targetYear === now.year;
  const isFutureYear = targetYear > now.year;

  let trendMonths: { year: number; month: number }[] = [];

  if (isFutureYear) {
    trendMonths = [];
  } else if (isCurrentYear) {
    const currentMonth = now.month - 1;
    for (let m = 0; m <= currentMonth; m++) {
      trendMonths.push({ year: targetYear, month: m });
    }
  } else {
    for (let m = 0; m < 12; m++) {
      trendMonths.push({ year: targetYear, month: m });
    }
  }

  const supabase = createServerClient();

  const yearStartStr = calendarDateString(calendarDate(targetYear, 1, 1));
  // January's comparison needs the prior December, but yearlyTrend still
  // groups only months belonging to the selected year.
  const trendStartStr = isFutureYear
    ? selectedMonthEndStr
    : (prevMonthStartStr < yearStartStr ? prevMonthStartStr : yearStartStr);

  const [{ data: allTx, error: txError }, houseStatuses] = await Promise.all([
    supabase
      .from("kas_rt_transactions")
      .select("type, amount, date, category, reference, is_shadow")
      .eq("tenant_id", tenantId)
      .eq("community_id", communityId)
      .is("deleted_at", null)
      .gte("date", trendStartStr)
      .lte("date", selectedMonthEndStr),
    isFutureYear ? [] : fetchHouseStatusesWithOverrides(supabase, { year: targetYear }).catch(() => null),
  ]);

  if (txError) {
    return null;
  }

  const transactions = allTx ?? [];

  const selectedMonthTx = transactions.filter((tx) => {
    const txDateStr = tx.date;
    return (
      txDateStr >= selectedMonthStartStr && txDateStr <= selectedMonthEndStr
    );
  });

  let selectedMonthIncome = 0;
  let selectedMonthExpense = 0;
  const categoryMap = new Map<string, { amount: number; count: number }>();
  const dailyMap = new Map<string, { income: number; expense: number }>();

  for (const tx of selectedMonthTx) {
    const rawAmount = tx.amount;
    const amount =
      rawAmount != null && !isNaN(Number(rawAmount)) ? Number(rawAmount) : 0;
    const isShadow = tx.is_shadow === true;

    if (isShadow) {
      // Shadow transactions: signed amount affects net directly
      if (amount >= 0) {
        selectedMonthIncome += amount;
      } else {
        selectedMonthExpense += Math.abs(amount);
      }
    } else {
      if (tx.type === "income") {
        selectedMonthIncome += amount;
      } else {
        selectedMonthExpense += amount;
      }
    }

    const catKey = tx.category ?? "Lainnya";
    const existing = categoryMap.get(catKey) ?? { amount: 0, count: 0 };
    categoryMap.set(catKey, {
      amount: existing.amount + amount,
      count: existing.count + 1,
    });

    const dateKey = tx.date;
    const daily = dailyMap.get(dateKey) ?? { income: 0, expense: 0 };
    if (isShadow) {
      if (amount >= 0) {
        daily.income += amount;
      } else {
        daily.expense += Math.abs(amount);
      }
    } else if (tx.type === "income") {
      daily.income += amount;
    } else {
      daily.expense += amount;
    }
    dailyMap.set(dateKey, daily);
  }

  const selectedMonthNet = selectedMonthIncome - selectedMonthExpense;
  const selectedMonthTransactionCount = selectedMonthTx.length;

  const byCategory: KasRtSummaryResponse["selectedMonth"]["byCategory"] =
    Array.from(categoryMap.entries())
      .map(([category, data]) => ({
        category,
        amount: data.amount,
        count: data.count,
        percentage:
          selectedMonthIncome + selectedMonthExpense > 0
            ? (data.amount / (selectedMonthIncome + selectedMonthExpense)) * 100
            : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

  const dailyBreakdown = Array.from(dailyMap.entries())
    .map(([date, data]) => ({
      date,
      income: data.income,
      expense: data.expense,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const prevMonthTx = transactions.filter((tx) => {
    const txDateStr = tx.date;
    return txDateStr >= prevMonthStartStr && txDateStr <= prevMonthEndStr;
  });

  let prevMonthIncome = 0;
  let prevMonthExpense = 0;

  for (const tx of prevMonthTx) {
    const rawAmount = tx.amount;
    const amount =
      rawAmount != null && !isNaN(Number(rawAmount)) ? Number(rawAmount) : 0;
    const isShadow = tx.is_shadow === true;
    if (isShadow) {
      if (amount >= 0) prevMonthIncome += amount;
      else prevMonthExpense += Math.abs(amount);
    } else if (tx.type === "income") {
      prevMonthIncome += amount;
    } else {
      prevMonthExpense += amount;
    }
  }

  const prevMonthNet = prevMonthIncome - prevMonthExpense;

  const yearlyTrend: KasRtSummaryResponse["yearlyTrend"] = trendMonths.map(
    ({ year: y, month: m }) => {
      const monthStart = calendarDate(y, m + 1, 1);
      const monthEnd = calendarDate(y, m + 2, 0);
      const monthStartStr = calendarDateString(monthStart);
      const monthEndStr = calendarDateString(monthEnd);
      const monthLabel = monthStart.toLocaleDateString("id-ID", {
        timeZone: "UTC",
        month: "short",
      });

      const monthTx = transactions.filter((tx) => {
        const txDateStr = tx.date;
        return txDateStr >= monthStartStr && txDateStr <= monthEndStr;
      });

      let income = 0;
      let expense = 0;

      for (const tx of monthTx) {
        const rawAmount = tx.amount;
        const amount =
          rawAmount != null && !isNaN(Number(rawAmount))
            ? Number(rawAmount)
            : 0;
        const isShadow = tx.is_shadow === true;
        if (isShadow) {
          if (amount >= 0) income += amount;
          else expense += Math.abs(amount);
        } else if (tx.type === "income") {
          income += amount;
        } else {
          expense += amount;
        }
      }

      return {
        month: `${y}-${String(m + 1).padStart(2, "0")}`,
        label: monthLabel,
        income,
        expense,
      };
    },
  );

  // The obligation month can differ from the cash posting month. Use full-year
  // allocations here and leave all cash flow calculations in their posting month.
  let paidHouses = 0;
  let overridePaidHouses = 0;
  for (const house of houseStatuses ?? []) {
    const { status } = allocateIplMonths(house.total2026, house.overrideMonthNumbers, house.designatedIplAmounts)[targetMonth];
    if (status === "full" || status === "credited") paidHouses++;
    if (status === "credited") overridePaidHouses++;
  }
  const totalHouses = houseStatuses?.length ?? 0;
  const iplCollection: KasRtSummaryResponse["iplCollection"] = houseStatuses && {
    totalHouses,
    paidHouses,
    percentage: totalHouses > 0 ? Math.round((paidHouses / totalHouses) * 100) : 0,
    // Public-to-residents summary reports aggregates, not household debtor data.
    unpaidHouses: [],
    overridePaidHouses,
  };

  const daysWithTx = dailyBreakdown.length;
  const avgPerDay =
    daysWithTx > 0
      ? (selectedMonthIncome + selectedMonthExpense) / daysWithTx
      : 0;

  const dailyNet = dailyBreakdown.map((d) => ({
    date: d.date,
    net: d.income - d.expense,
  }));

  let bestDay: { date: string; amount: number } | null = null;
  let worstDay: { date: string; amount: number } | null = null;

  for (const day of dailyNet) {
    if (bestDay === null || day.net > bestDay.amount) {
      bestDay = { date: day.date, amount: day.net };
    }
    if (worstDay === null || day.net < worstDay.amount) {
      worstDay = { date: day.date, amount: day.net };
    }
  }

  const highestCategory =
    byCategory.length > 0
      ? { name: byCategory[0].category, amount: byCategory[0].amount }
      : { name: "Tidak ada", amount: 0 };

  const stats: KasRtSummaryResponse["stats"] = {
    avgPerDay,
    bestDay: bestDay ?? { date: "-", amount: 0 },
    worstDay: worstDay ?? { date: "-", amount: 0 },
    highestCategory,
  };

  return {
    selectedMonth: {
      year: targetYear,
      month: targetMonth + 1,
      label: selectedMonthLabel,
      income: selectedMonthIncome,
      expense: selectedMonthExpense,
      net: selectedMonthNet,
      transactionCount: selectedMonthTransactionCount,
      byCategory,
      dailyBreakdown,
    },
    previousMonth: {
      income: prevMonthIncome,
      expense: prevMonthExpense,
      net: prevMonthNet,
      label: prevMonthLabel,
    },
    yearlyTrend,
    iplCollection,
    stats,
  };
}
