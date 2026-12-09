"use server";

import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { getSessionFromCookie } from "@/lib/auth/session";
import { normalizeMonthNumbers } from "@/lib/kas-rt-ipl";
import {
  DEFAULT_TENANT_ID,
  DEFAULT_COMMUNITY_ID,
  ROLE_IDS_CAN_SUBMIT_KAS_RT,
} from "@/lib/constants/seed-ids";

/**
 * DELETE /api/kas-rt/house-payment-overrides/[id]
 *
 * Soft-revokes an override: is_active → false, revoked_by/revoked_at stamped.
 * The row is never deleted, so the audit trail of who marked what survives.
 * The house's money totals were never touched by the override, so revoking it
 * simply returns the house to what its real payments say.
 *
 * Roles: ROLE_IDS_CAN_SUBMIT_KAS_RT (RT_ADMIN, RT_BENDAHARA).
 */

type SupabaseClient = ReturnType<typeof createServerClient>;

async function requireKasRtManager(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data: tenantUser } = await supabase
    .from("tenant_users")
    .select("id")
    .eq("tenant_id", DEFAULT_TENANT_ID)
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (!tenantUser) return false;

  const { data: roleRows } = await supabase
    .from("tenant_user_roles")
    .select("id")
    .eq("tenant_user_id", tenantUser.id)
    .in("role_id", ROLE_IDS_CAN_SUBMIT_KAS_RT)
    .is("revoked_at", null)
    .limit(1);

  return !!roleRows?.length;
}

const EDIT_FIELDS = "id, house_id, year, credited_months, credited_month_numbers, reason, notes, is_active, marked_at, marked_by";
const REASONS = new Set(["PEMBEBASAN", "KOREKSI", "TITIP_BAYAR", "KEBIJAKAN_RT", "LAINNYA"]);
const conflict = () => NextResponse.json({ message: "Penyesuaian sudah berubah. Muat ulang Status IPL, lalu coba lagi." }, { status: 409 });

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = await request.json().catch(() => null);
    const months = body?.credited_month_numbers;
    const reason = typeof body?.reason === "string" ? body.reason.trim().toUpperCase() : "";
    const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
    const version = body?.version;
    if (!Array.isArray(months) || months.length < 1 || months.length > 12 ||
      !months.every((month) => Number.isInteger(month) && month >= 1 && month <= 12) ||
      !REASONS.has(reason) || !notes || notes.length > 2000 ||
      typeof version !== "string" || version.length > 64 || !Number.isFinite(Date.parse(version))) {
      return NextResponse.json({ message: "Pilih bulan yang valid dan isi alasan serta catatan (maks. 2.000 karakter)." }, { status: 400 });
    }
    const session = await getSessionFromCookie();
    if (!session) return NextResponse.json({ message: "Anda harus masuk." }, { status: 401 });
    const supabase = createServerClient();
    if (!await requireKasRtManager(supabase, session.userId)) {
      return NextResponse.json({ message: "Anda tidak memiliki izin mengubah penyesuaian." }, { status: 403 });
    }
    const { id } = await params;
    const scoped = () => supabase.from("house_payment_overrides");
    const { data: before, error: readError } = await scoped().select(EDIT_FIELDS)
      .eq("id", id).eq("tenant_id", DEFAULT_TENANT_ID).eq("community_id", DEFAULT_COMMUNITY_ID).maybeSingle();
    if (readError) throw new Error("adjustment read failed");
    if (!before) return NextResponse.json({ message: "Penyesuaian tidak ditemukan." }, { status: 404 });
    if (!before.is_active || before.marked_at !== version) return conflict();

    const monthNumbers = normalizeMonthNumbers(months);
    const markedAt = new Date(Math.max(Date.now(), Date.parse(before.marked_at) + 1)).toISOString();
    const { data: after, error } = await scoped().update({
      credited_months: monthNumbers.length, credited_month_numbers: monthNumbers,
      reason, notes, marked_at: markedAt, marked_by: session.userId,
    }).eq("id", id).eq("tenant_id", DEFAULT_TENANT_ID).eq("community_id", DEFAULT_COMMUNITY_ID)
      .eq("is_active", true).eq("marked_at", before.marked_at).select(EDIT_FIELDS).maybeSingle();
    if (error) throw new Error("adjustment update failed");
    if (!after) return conflict();

    await supabase.from("audit_logs").insert({
      action: "house_payment_override_updated", user_id: session.userId,
      entity_type: "house_payment_override", entity_id: id,
      details: { houseId: before.house_id, year: before.year, previous: before, current: after },
    }).then(({ error: auditError }) => {
      if (auditError) console.error("[house-payment-overrides] adjustment edit audit unavailable");
    }, () => console.error("[house-payment-overrides] adjustment edit audit unavailable"));
    return NextResponse.json(after);
  } catch {
    return NextResponse.json({ message: "Gagal mengubah penyesuaian." }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json(
        { message: "ID penyesuaian tidak valid." },
        { status: 400 },
      );
    }

    const session = await getSessionFromCookie();
    if (!session) {
      return NextResponse.json({ message: "Anda harus masuk." }, { status: 401 });
    }

    const supabase = createServerClient();
    const isManager = await requireKasRtManager(supabase, session.userId);
    if (!isManager) {
      return NextResponse.json(
        { message: "Anda tidak memiliki izin membatalkan penyesuaian." },
        { status: 403 },
      );
    }
    const version = new URL(request.url).searchParams.get("version");
    if (!version || version.length > 64 || !Number.isFinite(Date.parse(version))) {
      return NextResponse.json({ message: "Muat ulang Status IPL sebelum membatalkan penyesuaian." }, { status: 428 });
    }

    const { data: existing, error: fetchError } = await supabase
      .from("house_payment_overrides")
      .select("id, house_id, year, credited_months, reason, is_active, marked_at")
      .eq("id", id)
      .eq("tenant_id", DEFAULT_TENANT_ID)
      .eq("community_id", DEFAULT_COMMUNITY_ID)
      .maybeSingle();

    if (fetchError) {
      return NextResponse.json(
        { message: "Gagal memverifikasi penyesuaian." },
        { status: 500 },
      );
    }

    if (!existing) {
      return NextResponse.json(
        { message: "Penyesuaian tidak ditemukan." },
        { status: 404 },
      );
    }

    if (!existing.is_active) {
      return NextResponse.json(
        { message: "Penyesuaian ini sudah dibatalkan." },
        { status: 409 },
      );
    }

    const revokedAt = new Date().toISOString();
    if (version !== existing.marked_at) return conflict();

    const { data: revoked, error: updateError } = await supabase
      .from("house_payment_overrides")
      .update({
        is_active: false,
        revoked_by: session.userId,
        revoked_at: revokedAt,
      })
      .eq("id", id)
      .eq("tenant_id", DEFAULT_TENANT_ID)
      .eq("community_id", DEFAULT_COMMUNITY_ID)
      .eq("is_active", true)
      .eq("marked_at", existing.marked_at)
      .select("id").maybeSingle();

    if (updateError) {
      console.error("[house-payment-overrides/id] revoke failed:", updateError);
      return NextResponse.json(
        { message: "Gagal membatalkan penyesuaian." },
        { status: 500 },
      );
    }

    if (!revoked) return conflict();

    await supabase
      .from("audit_logs")
      .insert({
        action: "house_payment_override_revoked",
        user_id: session.userId,
        entity_type: "house_payment_override",
        entity_id: id,
        details: {
          houseId: existing.house_id,
          year: existing.year,
          creditedMonths: existing.credited_months,
          reason: existing.reason,
          revokedAt,
        },
      })
      .then(
        () => undefined,
        () => undefined,
      );

    return NextResponse.json({
      revoked: true,
      id,
      revoked_at: revokedAt,
    });
  } catch (error) {
    console.error("[house-payment-overrides/id] DELETE failed:", error);
    return NextResponse.json(
      { message: "Terjadi kesalahan saat membatalkan penyesuaian." },
      { status: 500 },
    );
  }
}
