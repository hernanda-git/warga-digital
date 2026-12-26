"use server";

import { getBusinessDate } from "@/lib/business-calendar";
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { getSessionFromCookie } from "@/lib/auth/session";
import { fetchHouseStatusesWithOverrides } from "@/lib/kas-rt-house-status";
import { fetchKasRtPermissions } from "@/app/kas-rt/data";

/**
 * GET /api/kas-rt/house-statuses
 *
 * Per-house IPL status for a year. Money fields (`total2026`,
 * `monthlyStatuses`) come from real kas_rt_transactions only; `overrideMonths`
 * and `isSettled` additionally reflect active house_payment_overrides, which
 * credit months without creating money.
 *
 * Optional `?year=YYYY` selects the report year (defaults to the current year).
 */
export async function GET(request: Request) {
  try {
    const session = await getSessionFromCookie();
    if (!session) {
      return NextResponse.json(
        { message: "Anda harus masuk." },
        { status: 401 },
      );
    }

    const permissions = await fetchKasRtPermissions(session.userId);
    if (!permissions.canSubmitTransaction) {
      return NextResponse.json({ message: "Akses Status IPL terbatas untuk pengurus Kas RT." }, { status: 403 });
    }
    const { searchParams } = new URL(request.url);
    const rawYear = parseInt(searchParams.get("year") ?? "", 10);
    const year =
      Number.isFinite(rawYear) && rawYear >= 2020 && rawYear <= 2100
        ? rawYear
        : getBusinessDate().year;

    const supabase = createServerClient();
    const statuses = await fetchHouseStatusesWithOverrides(supabase, { year });

    return NextResponse.json(statuses, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[kas-rt/house-statuses] GET failed:", error);
    return NextResponse.json(
      { message: "Terjadi kesalahan tak terduga." },
      { status: 500 },
    );
  }
}
