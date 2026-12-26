/** Warga Digital financial periods follow Jakarta's civil calendar. */
export const BUSINESS_TIME_ZONE = "Asia/Jakarta";

const partsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export interface BusinessDate {
  year: number;
  month: number; // 1-based
  day: number;
  date: string; // SQL DATE / YYYY-MM-DD, not a timestamp
}

export function getBusinessDate(now: Date = new Date()): BusinessDate {
  const parts = partsFormatter.formatToParts(now);
  const year = parts.find((part) => part.type === "year")!.value;
  const month = parts.find((part) => part.type === "month")!.value;
  const day = parts.find((part) => part.type === "day")!.value;
  return { year: Number(year), month: Number(month), day: Number(day), date: `${year}-${month}-${day}` };
}

/** Use UTC for arithmetic on already selected date-only calendar coordinates.
 * This does not convert any stored transaction dates or timestamps. */
export function calendarDate(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

export function calendarDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getMonthBounds(year: number, month: number) {
  return {
    start: calendarDateString(calendarDate(year, month, 1)),
    end: calendarDateString(calendarDate(year, month + 1, 0)),
    nextStart: calendarDateString(calendarDate(year, month + 1, 1)),
  };
}
