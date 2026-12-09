/**
 * Shared IPL (Iuran Pemeliharaan Lingkungan) constants for the Kas RT module.
 *
 * These amounts decide what "Lunas" means on /kas-rt/house-status and in the
 * summary. They were previously duplicated as bare literals (120000 / 1440000)
 * across the house-status page, the vertical card, and the summary library —
 * single-sourced here so the money rules cannot drift apart.
 */

/** Monthly IPL installment per house. */
export const IPL_MONTHLY_AMOUNT = 120000;

/** Months in an IPL year. */
export const IPL_MONTHS_PER_YEAR = 12;

/** A full year of IPL for one house. */
export const IPL_ANNUAL_TARGET = IPL_MONTHLY_AMOUNT * IPL_MONTHS_PER_YEAR;

// Receipt amounts are stored as NUMERIC(14,2). Round each receipt to integer
// minor units before adding, so reading the same rows in a different order
// does not move a house across the installment threshold.
const MINOR_UNITS = 100;
export function iplMinorUnits(amount: number | string): bigint {
  const cents = Math.round(Number(amount) * MINOR_UNITS);
  return Number.isSafeInteger(cents) ? BigInt(cents) : BigInt(0);
}

export function iplRupiah(cents: bigint): number {
  return Number(cents) / MINOR_UNITS;
}

export function totalIplReceipts(receipts: readonly { amount: number | string }[]): number {
  return iplRupiah(receipts.reduce((sum, { amount }) => sum + iplMinorUnits(amount), BigInt(0)));
}

function allocatableMinorUnits(amount: number): number {
  // Amounts above the annual target cannot affect additional months. Bound
  // before conversion so even totals larger than a safe integer stay settled.
  return Math.round(Math.max(0, Math.min(amount, IPL_ANNUAL_TARGET)) * MINOR_UNITS) || 0;
}

/**
 * Number of fully-covered months implied by a rupiah amount.
 * Amounts below one installment count as zero complete months.
 */
function completeMonthsForAmount(amount: number): number {
  return Math.floor(allocatableMinorUnits(amount) / (IPL_MONTHLY_AMOUNT * MINOR_UNITS));
}

/** Remainder rupiah after the last complete month. */
function remainderForAmount(amount: number): number {
  return (allocatableMinorUnits(amount) % (IPL_MONTHLY_AMOUNT * MINOR_UNITS)) / MINOR_UNITS;
}


// ── Explicit calendar months ────────────────────────────────────────────────
//
// A count of months is January-anchored and cannot express "NOV + DES" or
// "up to October". An override may therefore name the exact months it covers.

/** Normalise a month list to sorted, unique, valid 1..12 values. */
export function normalizeMonthNumbers(
  months: readonly number[] | null | undefined,
): number[] {
  if (!months?.length) return [];
  const clean = months
    .map((m) => Number(m))
    .filter((m) => Number.isInteger(m) && m >= 1 && m <= IPL_MONTHS_PER_YEAR);
  return Array.from(new Set(clean)).sort((a, b) => a - b);
}

/** Prefer explicit months, with a January-anchored fallback for legacy overrides. */
export function resolveOverrideMonthNumbers(
  months: readonly number[] | null | undefined,
  count: number | null | undefined,
): number[] {
  const explicit = normalizeMonthNumbers(months);
  if (explicit.length > 0 || !Number.isInteger(count) || !count || count < 0) {
    return explicit;
  }
  return Array.from({ length: Math.min(count, IPL_MONTHS_PER_YEAR) }, (_, i) => i + 1);
}

export interface IplMonthAllocation {
  month: number;
  status: "full" | "partial" | "credited" | "unpaid";
  paidAmount: number;
}

type IplReceiptPeriod = { amount: number | string; reference?: string | null; details?: string | null };

const MONTH_ALIASES = ["jan januari", "feb februari", "mar maret", "apr april", "mei", "jun juni", "jul juli", "agu ags agt aug agustus", "sep sept september", "okt oktober", "nov november", "des desember"];
const MONTH_BY_NAME = new Map(MONTH_ALIASES.flatMap((aliases, index) =>
  aliases.split(" ").map((alias) => [alias, index + 1] as const),
));

/** Accept only a whole, amount-matched period, not month mentions in free text. */
export function readIplReceiptMonths(receipt: IplReceiptPeriod): number[] {
  const details = receipt.details?.trim().toLowerCase() ?? "";
  const explicit = /^periode\s+ipl:\s*(.+)$/.exec(details);
  const block = /^pembayaran\s+ipl\s+untuk\s+blok\s+(\S+)\s+(.+)$/.exec(details);
  const legacy = block?.[1] === receipt.reference?.trim().toLowerCase() ? block?.[2] : undefined;
  const list = explicit?.[1] ?? legacy;
  if (!list) return [];
  const tokens = list.trim().split(/\s*,\s*dan\s+|\s*(?:[,/+&]|\bdan\b)\s*|\s+/);
  const months = tokens.map((token) => MONTH_BY_NAME.get(token) ?? 0);
  if (months.length < (explicit ? 1 : 2) || months.includes(0) || new Set(months).size !== months.length ||
    iplMinorUnits(receipt.amount) !== iplMinorUnits(months.length * IPL_MONTHLY_AMOUNT)) return [];
  return months;
}

export function designatedIplAmounts(receipts: readonly IplReceiptPeriod[]): number[] {
  const amounts = Array<number>(IPL_MONTHS_PER_YEAR).fill(0);
  for (const receipt of receipts) {
    for (const month of readIplReceiptMonths(receipt)) amounts[month - 1] += IPL_MONTHLY_AMOUNT;
  }
  return amounts;
}

/** Reserve explicitly paid months, then allocate only undesignated cash from January. */
export function allocateIplMonths(
  realAmount: number,
  overrideMonthNumbers: readonly number[] | null | undefined,
  designatedAmounts: readonly number[] = [],
): IplMonthAllocation[] {
  const credited = new Set(normalizeMonthNumbers(overrideMonthNumbers));
  const remaining = realAmount - designatedAmounts.reduce((sum, amount) => sum + amount, 0);
  let installments = completeMonthsForAmount(remaining);
  let remainder = remainderForAmount(remaining);
  return Array.from({ length: IPL_MONTHS_PER_YEAR }, (_, i) => {
    const month = i + 1;
    if ((designatedAmounts[i] ?? 0) >= IPL_MONTHLY_AMOUNT) {
      return { month, status: "full", paidAmount: IPL_MONTHLY_AMOUNT };
    }
    if (credited.has(month)) return { month, status: "credited", paidAmount: 0 };
    if (installments > 0) {
      installments--;
      return { month, status: "full", paidAmount: IPL_MONTHLY_AMOUNT };
    }
    const paidAmount = remainder;
    remainder = 0;
    return { month, status: paidAmount > 0 ? "partial" : "unpaid", paidAmount };
  });
}

/** Only complete installments and credited months are covered. */
export function coveredMonthNumbers(
  realAmount: number,
  overrideMonthNumbers: readonly number[] | null | undefined,
  designatedAmounts?: readonly number[],
): number[] {
  return allocateIplMonths(realAmount, overrideMonthNumbers, designatedAmounts)
    .filter(({ status }) => status === "full" || status === "credited")
    .map(({ month }) => month);
}

export function overrideOnlyMonthNumbers(
  realAmount: number,
  overrideMonthNumbers: readonly number[] | null | undefined,
): number[] {
  return allocateIplMonths(realAmount, overrideMonthNumbers)
    .filter(({ status }) => status === "credited")
    .map(({ month }) => month);
}

/** True when the override (money + named months) covers the whole year. */
export function isSettledByMonths(
  realAmount: number,
  overrideMonthNumbers: readonly number[] | null | undefined,
  designatedAmounts?: readonly number[],
): boolean {
  return (
    coveredMonthNumbers(realAmount, overrideMonthNumbers, designatedAmounts).length >=
    IPL_MONTHS_PER_YEAR
  );
}

/** Indonesian short month labels, indexed 1..12 (index 0 unused). */
export const IPL_MONTH_LABELS_ID = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;
