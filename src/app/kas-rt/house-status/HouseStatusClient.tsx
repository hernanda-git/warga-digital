"use client";

import { useState, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ArrowPathIcon } from "@heroicons/react/24/outline";
import { HouseTransactionStatusCardVertical } from "@/components/kas-rt/HouseTransactionStatusCardVertical";
import {
  IPL_ANNUAL_TARGET,
  IPL_MONTHS_PER_YEAR,
  allocateIplMonths,
  IPL_MONTH_LABELS_ID,
  isSettledByMonths,
} from "@/lib/kas-rt-ipl";
import type { HouseTransactionStatus } from "@/types/kas-rt";

type ActiveOverride = {
  id: string;
  credited_months: number;
  credited_month_numbers: number[];
  reason: string | null;
  notes: string | null;
  marked_at: string;
};

/** Apply a mutation response to one house without refetching the whole page. */
function applyOverride(
  house: HouseTransactionStatus,
  override: ActiveOverride | null,
): HouseTransactionStatus {
  const monthNumbers = override?.credited_month_numbers ?? [];
  return {
    ...house,
    overrideId: override?.id ?? null,
    overrideVersion: override?.marked_at ?? null,
    overrideMonths: override?.credited_months ?? 0,
    overrideMonthNumbers: monthNumbers,
    overrideReason: override?.reason ?? null,
    overrideNotes: override?.notes ?? null,
    isSettled: isSettledByMonths(house.total2026, monthNumbers, house.designatedIplAmounts),
  };
}

interface HouseStatusClientProps {
  year: number;
  communityName: string;
  canView: boolean;
  canManage: boolean;
  initialStatuses: HouseTransactionStatus[];
}

const REASON_OPTIONS = [
  { value: "PEMBEBASAN", label: "Pembebasan (dibebaskan RT)" },
  { value: "KOREKSI", label: "Koreksi data" },
  { value: "TITIP_BAYAR", label: "Titip bayar / dibayar pihak lain" },
  { value: "KEBIJAKAN_RT", label: "Kebijakan RT" },
  { value: "LAINNYA", label: "Lainnya" },
];

export default function HouseStatusClient({
  year,
  communityName,
  canView,
  canManage,
  initialStatuses,
}: HouseStatusClientProps) {
  const router = useRouter();
  const [statuses, setStatuses] =
    useState<HouseTransactionStatus[]>(initialStatuses);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── Mark/revoke dialog state ─────────────────────────────────────────────
  const [dialogTarget, setDialogTarget] = useState<HouseTransactionStatus | null>(null);
  const [reason, setReason] = useState("PEMBEBASAN");
  const [notes, setNotes] = useState("");
  const [selectedMonths, setSelectedMonths] = useState<number[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const previewAllocation = dialogTarget
    ? allocateIplMonths(dialogTarget.total2026, selectedMonths, dialogTarget.designatedIplAmounts)
    : [];
  const [formError, setFormError] = useState("");

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/kas-rt/house-statuses?year=${year}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Gagal memuat data");
      const data = (await res.json()) as HouseTransactionStatus[];
      setStatuses(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data");
    } finally {
      setIsLoading(false);
    }
  }, [year]);

  const openAdjust = useCallback((house: HouseTransactionStatus) => {
    setDialogTarget(house);
    setSelectedMonths(
      [...(house.overrideMonthNumbers ?? [])].sort((a, b) => a - b),
    );
    setReason(house.overrideReason ?? "PEMBEBASAN");
    setNotes(house.overrideNotes ?? "");
    setFormError("");
  }, []);

  const toggleMonth = useCallback((month: number) => {
    setSelectedMonths((prev) =>
      prev.includes(month)
        ? prev.filter((m) => m !== month)
        : [...prev, month].sort((a, b) => a - b),
    );
  }, []);

  const closeDialog = useCallback(() => {
    setDialogTarget(null);
    setFormError("");
  }, []);

  const submitAdjust = useCallback(async (action: "save" | "revoke") => {
    if (!dialogTarget) return;
    setFormError("");
    const { overrideId, overrideVersion } = dialogTarget;
    if (overrideId && !overrideVersion) {
      setFormError("Muat ulang Status IPL sebelum mengubah penyesuaian ini.");
      return;
    }
    if (action === "revoke") {
      if (!overrideId || !overrideVersion) return;
      if (!window.confirm(`Batalkan penyesuaian IPL untuk Blok ${dialogTarget.blokRumah}? Transaksi kas tidak akan diubah.`)) return;
      setIsSubmitting(true);
      try {
        const houseId = dialogTarget.houseId;
        const res = await fetch(
          `/api/kas-rt/house-payment-overrides/${overrideId}?version=${encodeURIComponent(overrideVersion)}`,
          { method: "DELETE" },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFormError(data.message ?? "Gagal membatalkan penyesuaian.");
          return;
        }
        closeDialog();
        if (houseId) {
          setStatuses((prev) =>
            prev.map((s) =>
              s.houseId === houseId ? applyOverride(s, null) : s,
            ),
          );
        } else {
          await refetch();
        }
      } catch {
        setFormError("Gagal membatalkan penyesuaian.");
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (selectedMonths.length === 0) {
      setFormError("Pilih minimal satu bulan. Untuk mencabut penyesuaian, gunakan tombol Batalkan penyesuaian.");
      return;
    }
    if (!notes.trim()) {
      setFormError("Catatan wajib diisi agar penyesuaian dapat diaudit.");
      return;
    }

    setIsSubmitting(true);
    try {
      const endpoint = "/api/kas-rt/house-payment-overrides";
      const res = await fetch(overrideId ? `${endpoint}/${overrideId}` : endpoint, {
        method: overrideId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          house_id: dialogTarget.houseId,
          blok_rumah: dialogTarget.blokRumah,
          year,
          version: overrideVersion,
          credited_month_numbers: selectedMonths,
          reason,
          notes: notes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.message ?? "Gagal menyimpan penyesuaian.");
        return;
      }
      const houseId = dialogTarget.houseId;
      closeDialog();
      if (houseId) {
        const override: ActiveOverride = {
          id: data.id,
          marked_at: data.marked_at,
          credited_months: Number(data.credited_months ?? selectedMonths.length),
          credited_month_numbers:
            data.credited_month_numbers ?? selectedMonths,
          reason: data.reason ?? reason,
          notes: data.notes ?? (notes.trim() || null),
        };
        setStatuses((prev) =>
          prev.map((s) =>
            s.houseId === houseId ? applyOverride(s, override) : s,
          ),
        );
      } else {
        await refetch();
      }
    } catch {
      setFormError("Gagal menyimpan penyesuaian.");
    } finally {
      setIsSubmitting(false);
    }
  }, [
    dialogTarget,
    selectedMonths,
    notes,
    reason,
    year,
    closeDialog,
    refetch,
  ]);

  // Grouping and totals only change when a mutation patches a house.
  const {
    uniqueStatuses,
    totalHouses,
    paidCount,
    overridePaidCount,
    totalPaid,
    annualTarget,
    percentage,
    groupedByLetter,
    sortedLetters,
  } = useMemo(() => {
    // Group for list rendering — one entry per blok.
    const groupedStatuses = statuses.reduce<
      Record<string, HouseTransactionStatus>
    >((acc, s) => {
      const key = s.blokRumah;
      if (!acc[key]) {
        acc[key] = { ...s };
      } else {
        acc[key].total2026 += s.total2026;
        acc[key].monthlyStatuses = acc[key].monthlyStatuses.map(
          (val, idx) => val + (s.monthlyStatuses[idx] || 0),
        );
        acc[key].overrideMonths = Math.max(
          acc[key].overrideMonths,
          s.overrideMonths,
        );
        acc[key].isSettled = acc[key].isSettled || s.isSettled;
      }
      return acc;
    }, {});
    const unique = Object.values(groupedStatuses);

    // "Lunas" counts houses settled by real money OR by an override — that is
    // precisely the capability this page gained.
    const paid = unique.filter((s) => s.isSettled).length;
    const overridePaid = unique.filter((s) => s.overrideMonths > 0).length;

    // Money stays real: overrides contribute nothing to "Total Dibayar".
    const paidTotal = unique.reduce((sum, s) => sum + s.total2026, 0);
    const target = unique.length * IPL_ANNUAL_TARGET;
    const pct = target > 0 ? Math.min(100, (paidTotal / target) * 100) : 0;

    const byLetter = unique.reduce<Record<string, HouseTransactionStatus[]>>(
      (acc, s) => {
        const letter = s.blokRumah.charAt(0).toUpperCase();
        if (!acc[letter]) acc[letter] = [];
        acc[letter].push(s);
        return acc;
      },
      {},
    );
    const letters = Object.keys(byLetter).sort();
    letters.forEach((l) => {
      byLetter[l].sort((a, b) => a.blokRumah.localeCompare(b.blokRumah));
    });

    return {
      uniqueStatuses: unique,
      totalHouses: unique.length,
      paidCount: paid,
      overridePaidCount: overridePaid,
      totalPaid: paidTotal,
      annualTarget: target,
      percentage: pct,
      groupedByLetter: byLetter,
      sortedLetters: letters,
    };
  }, [statuses]);

  if (!canView) {
    return (
      <main className="h-full overflow-y-auto bg-app-surface-alt flex items-center justify-center">
        <div className="text-center">
          <div className="material-symbols-outlined text-6xl text-app-body-muted/30 mb-4">
            lock
          </div>
          <h1 className="text-lg font-semibold text-app-body-muted mb-2">
            Akses Terbatas
          </h1>
          <p className="text-sm text-app-body-muted">
            Halaman ini hanya dapat diakses oleh RT Bendahara dan RT Admin.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="h-full overflow-y-auto bg-app-surface-alt lg:max-w-4xl lg:mx-auto lg:w-full lg:px-6 lg:py-6">
      <section
        className="relative overflow-hidden px-4 pb-5 pt-5 text-white"
        style={{
          background:
            "linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-hover) 100%)",
        }}
      >
        <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-6 -left-6 h-24 w-24 rounded-full bg-white/10" />

        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm transition hover:bg-white/30 active:scale-90 lg:hidden"
              aria-label="Kembali"
            >
              <ChevronLeftIcon className="h-5 w-5 text-white" />
            </button>

            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-widest text-white/70">
                {communityName}
              </p>
              <h1 className="truncate text-lg font-extrabold leading-tight text-white">
                Status Rumah {year}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => refetch()}
              disabled={isLoading}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm transition hover:bg-white/30 active:scale-90 disabled:opacity-50"
              aria-label="Segarkan"
            >
              <ArrowPathIcon
                className={`h-4 w-4 text-white ${isLoading ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-white/15 px-2 py-2 text-center backdrop-blur-sm">
              <p className="text-[10px] text-white/70 font-medium">
                Total Rumah
              </p>
              <p className="text-base font-extrabold text-white leading-tight">
                {totalHouses}
              </p>
            </div>
            <div className="rounded-xl bg-white/15 px-2 py-2 text-center backdrop-blur-sm">
              <p className="text-[10px] text-white/70 font-medium">Lunas</p>
              <p className="text-base font-extrabold text-white leading-tight">
                {paidCount}
              </p>
            </div>
            <div className="rounded-xl bg-white/15 px-2 py-2 text-center backdrop-blur-sm">
              <p className="text-[10px] text-white/70 font-medium">
                Total Dibayar
              </p>
              <p className="text-base font-extrabold text-white leading-tight">
                Rp{totalPaid.toLocaleString("id-ID")}
              </p>
            </div>
          </div>

          <div className="mt-4">
            <div className="h-2 bg-white/20 rounded-full overflow-hidden">
              <div
                className="h-full bg-app-primary transition-all duration-300"
                style={{ width: `${percentage}%` }}
              />
            </div>
            <p className="text-xs text-white/70 mt-1 text-center">
              {Math.round(percentage)}% Progres Menuju Target {year}
            </p>
            {overridePaidCount > 0 && (
              <p className="text-[10px] text-white/60 mt-1 text-center">
                {overridePaidCount} rumah lunas lewat penyesuaian (tanpa
                transaksi) — tidak dihitung pada Total Dibayar
              </p>
            )}
          </div>
        </div>
      </section>

      <div className="flex-1">
        <div className="px-4 py-3">
          <div className="space-y-4">
            {isLoading && statuses.length === 0 && (
              <div className="text-center py-8">
                <div className="animate-pulse text-app-body-muted">
                  Memuat data rumah...
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-2xl bg-error-container p-4">
                <div className="text-error mb-2">
                  <span className="material-symbols-outlined text-sm mr-1">
                    error
                  </span>
                  Gagal memuat data
                </div>
                <p className="text-sm text-error/80 mb-3">{error}</p>
                <button
                  onClick={() => refetch()}
                  className="px-4 py-2 bg-error text-on-error rounded-lg text-sm font-medium hover:bg-error/90 transition-colors"
                >
                  Coba Lagi
                </button>
              </div>
            )}

            {!isLoading && !error && statuses.length === 0 && (
              <div className="text-center py-12">
                <div className="material-symbols-outlined text-4xl text-app-body-muted/30 mb-2">
                  house
                </div>
                <div className="text-app-body-muted">
                  Belum ada data rumah tersedia
                </div>
              </div>
            )}

            {sortedLetters.length > 0 && (
              <div className="space-y-6">
                {sortedLetters.map((letter) => (
                  <section key={letter}>
                    <header className="sticky top-0 z-10 bg-app-surface-alt/95 backdrop-blur-sm px-4 py-3 border-b border-app-surface">
                      <h2 className="text-lg font-bold text-app-title">
                        Blok {letter}
                      </h2>
                      <p className="text-sm text-app-body-muted">
                        {groupedByLetter[letter].length} rumah
                      </p>
                    </header>
                    <div className="space-y-4">
                      {groupedByLetter[letter].map((status) => (
                        <HouseTransactionStatusCardVertical
                          key={status.blokRumah}
                          data={status}
                          canManage={canManage}
                          onAdjust={openAdjust}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {statuses.length > 0 && (
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                  <span className="material-symbols-outlined text-sm">
                    info
                  </span>
                  Informasi Status Bulanan
                </h3>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-6 rounded-lg bg-app-primary border-2 border-app-primary"></div>
                    <span className="text-gray-600">≥ Rp120.000 (Lunas)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-6 rounded-lg bg-app-primary-muted border-2 border-app-primary-muted"></div>
                    <span className="text-gray-600">
                      &lt; Rp120.000 (Sebagian)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-6 rounded-lg bg-app-primary border-2 border-dashed border-white"></div>
                    <span className="text-gray-600">
                      Ditanggung penyesuaian (tanpa transaksi)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-6 rounded-lg bg-white border-2 border-gray-200"></div>
                    <span className="text-gray-600">Belum Bayar (Kosong)</span>
                  </div>
                  <div className="mt-3 pt-3 border-t border-gray-200">
                    <p className="text-gray-500 italic">
                      <span className="material-symbols-outlined text-xs mr-1">
                        lightbulb
                      </span>
                      Pembayaran dengan periode yang jelas masuk ke bulan yang disebut.
                      Sisanya mengisi bulan yang belum ditanggung, mulai dari Januari.
                      Penyesuaian tidak menambah Total Dibayar.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Adjust dialog ────────────────────────────────────────────────── */}
      {dialogTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-[15px] font-bold text-gray-900">
              {dialogTarget.overrideId ? "Ubah penyesuaian" : "Tambah penyesuaian"} — Blok {dialogTarget.blokRumah}
            </h3>
            <p className="mt-1.5 text-[12px] text-gray-500">
              Pilih bulan yang ditanggung. Penyesuaian tidak mengubah transaksi maupun saldo kas.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Bulan yang ditanggung
                </label>
                <div className="grid grid-cols-6 gap-1.5">
                  {IPL_MONTH_LABELS_ID.slice(1).map((label, i) => {
                    const month = i + 1;
                    const active = selectedMonths.includes(month);
                    const status = previewAllocation[i]?.status;
                    const byMoney = status === "full" || status === "partial";
                    return (
                      <button
                        key={month}
                        type="button"
                        onClick={() => toggleMonth(month)}
                        title={
                          byMoney
                            ? `${label}: ${status === "full" ? "lunas" : "sebagian"} dari pembayaran`
                            : `${label}: ${active ? "ditanggung" : "belum"}`
                        }
                        aria-pressed={active}
                        className={`rounded-lg px-1 py-1.5 text-[10px] font-bold uppercase transition ${
                          active
                            ? "bg-amber-400 text-amber-950 ring-2 ring-amber-500"
                            : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                        } ${byMoney ? "opacity-60" : ""}`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[10px] text-gray-400">
                  Pratinjau: pembayaran yang sudah menyebut periode tetap pada bulan asalnya.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Alasan
                </label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {REASON_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Catatan (wajib)
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="Contoh: dibebaskan berdasarkan keputusan rapat RT"
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {formError && (
              <div role="alert" className="mt-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[12px] text-red-700">
                {formError}
                {/muat ulang/i.test(formError) && (
                  <button type="button" className="mt-2 block font-semibold underline" onClick={() => { closeDialog(); void refetch(); }}>
                    Muat ulang data
                  </button>
                )}
              </div>
            )}

            {dialogTarget.overrideId && (
              <button
                type="button"
                onClick={() => void submitAdjust("revoke")}
                disabled={isSubmitting}
                className="mt-4 w-full rounded-xl border border-red-200 px-3 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Batalkan penyesuaian
              </button>
            )}
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={closeDialog}
                disabled={isSubmitting}
                className="flex-1 rounded-xl bg-gray-100 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-200 disabled:opacity-50"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => void submitAdjust("save")}
                disabled={isSubmitting}
                className="flex-1 rounded-xl bg-amber-600 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {isSubmitting ? "Memproses..." : dialogTarget.overrideId ? "Simpan perubahan" : "Simpan penyesuaian"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
