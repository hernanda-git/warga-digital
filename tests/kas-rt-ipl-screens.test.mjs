import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as ipl from "../src/lib/kas-rt-ipl.ts";

// Execute the actual component and server code with a fixture at the DB/auth boundary.
const require = createRequire(import.meta.url);
const scope = { DEFAULT_TENANT_ID: "fixture-tenant", DEFAULT_COMMUNITY_ID: "fixture-rt" };
function load(relative, aliases, globals = {}) {
  const source = readFileSync(new URL(relative, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    fileName: relative,
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", ...Object.keys(globals), outputText)(mod, mod.exports,
    (id) => Object.hasOwn(aliases, id) ? aliases[id] : require(id), ...Object.values(globals));
  return mod.exports;
}
const credited = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const rows = [
  { id: "active-cash", date: "2026-12-09", amount: 240000, reference: "O23", category: "IPL", type: "income", is_shadow: false, deleted_at: null },
  { id: "deleted-cash", date: "2026-10-04", amount: 120000, reference: "O23", category: "IPL", type: "income", is_shadow: false, deleted_at: "2026-10-04" },
  { id: "shadow", date: "2026-12-31", amount: 120000, reference: "O23", category: "IPL", type: "income", is_shadow: true, deleted_at: null },
  { id: "expense", date: "2026-12-09", amount: 90000, reference: "O23", category: "IPL", type: "expense", is_shadow: false, deleted_at: null },
  { id: "other-category", date: "2026-12-09", amount: 90000, reference: "O23", category: "DONASI", type: "income", is_shadow: false, deleted_at: null },
];
const houses = [{ id: "fixture-house", blok_rumah: "O23", name: "Fixture", is_active: true, status: "PRIBADI" }, { id: "fixture-other", blok_rumah: "Z1", name: "Fixture", is_active: true, status: "PRIBADI" }];
const overrides = [{ id: "fixture-adjustment", house_id: "fixture-house", year: 2026, is_active: true, credited_months: 10, credited_month_numbers: credited }];
function fixtureDb(input = { kas_rt_transactions: rows, houses, house_payment_overrides: overrides }) {
  let transactionReads = 0;
  return { from(table) {
    if (table === "kas_rt_transactions") transactionReads++;
    let result = [...input[table]];
    let rowLimit = 1000;
    if (table === "kas_rt_transactions" && input.deleteFirstDuringScan && transactionReads > 1) result = result.slice(1);
    const query = {
      select: () => query,
      eq: (key, val) => { if (!key.endsWith("_id") || key === "house_id") result = result.filter((r) => r[key] === val); return query; },
      is: (key, val) => { result = result.filter((r) => r[key] === val); return query; },
      in: (key, vals) => { result = result.filter((r) => vals.includes(r[key])); return query; },
      gte: (key, val) => { result = result.filter((r) => r[key] >= val); return query; },
      gt: (key, val) => { result = result.filter((r) => r[key] > val); return query; },
      lt: (key, val) => { result = result.filter((r) => r[key] < val); return query; },
      lte: (key, val) => { result = result.filter((r) => r[key] <= val); return query; },
      order: (key, { ascending = true } = {}) => { result.sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (ascending ? 1 : -1)); return query; },
      limit: (size) => { rowLimit = Math.min(rowLimit, size); return query; },
      range: (start, end) => { result = result.slice(start, end + 1); return query; },
      maybeSingle: async () => ({ data: result[0] ?? null, error: null }),
      then: (resolve) => resolve({ data: result.slice(0, rowLimit), error: input.failedTable === table ? { code: "fixture-error" } : null }),
    };
    return query;
  } };
}
const libAliases = {
  "@/lib/kas-rt-ipl": ipl,
  "@/lib/constants/seed-ids": scope,
  "@/lib/kas-rt-utils": { formatRupiah: (n) => `Rp${n}` },
};
const houseStatus = load("../src/lib/kas-rt-house-status.ts", libAliases);
const houseCard = load("../src/components/kas-rt/HouseTransactionStatusCardVertical.tsx", libAliases);

test("house status and card distinguish the override from cash and show November and December as paid", async () => {
  const result = await houseStatus.fetchHouseStatusesWithOverrides(fixtureDb(), { year: 2026 });
  const house = result.find((row) => row.blokRumah === "O23");
  assert.ok(house, `O23 missing from fixture result: ${JSON.stringify(result)}`);
  assert.equal(house.total2026, 240000);
  assert.equal(house.isSettled, true);
  const html = renderToStaticMarkup(createElement(houseCard.HouseTransactionStatusCardVertical, { data: house }));
  assert.match(html, /JAN: ditanggung penyesuaian/i);
  assert.match(html, /NOV: Rp120000 \(lunas\)/i);
  assert.match(html, /DES: Rp120000 \(lunas\)/i);
});

test("resident IPL renders the same allocation without treating adjustments as cash", async () => {
  const data = {
    requireAuth: async () => ({ userId: "fixture-user" }),
    getUserBlokRumah: async () => "O23",
    getUserIplHouse: async () => ({ houseId: "fixture-house", blokRumah: "O23" }),
    fetchIplTransactions: async () => [rows[0]],
    fetchIplOverrideMonths: async () => credited,
  };
  const { default: page } = load("../src/app/ipl/page.tsx", {
    ...libAliases,
    "./data": data,
    "./IplPageClient": { default: () => null },
  });
  const { props } = await page();
  assert.equal(props.blokRumah, "O23");
  assert.equal(props.transactions[0].amount, 240000);
  assert.deepEqual(props.months.map((month) => month.status), [...credited.map(() => "credited"), "full", "full"]);
});

test("monthly summaries use allocated obligations, not the transfer posting month", async () => {
  const db = fixtureDb();
  const { fetchKasRtSummaryData } = load("../src/lib/kas-rt-summary.ts", {
    ...libAliases,
    "@/lib/kas-rt-house-status": houseStatus,
    "@/lib/supabase/server": { createServerClient: () => db },
  });
  const november = await fetchKasRtSummaryData({ year: 2026, month: 10 });
  assert.equal(november.selectedMonth.income, 0);
  assert.deepEqual(november.iplCollection, { totalHouses: 2, paidHouses: 1, percentage: 50, unpaidHouses: [], overridePaidHouses: 0 });
  const january = await fetchKasRtSummaryData({ year: 2026, month: 0 });
  assert.equal(january.iplCollection.paidHouses, 1);
  assert.equal(january.iplCollection.overridePaidHouses, 1);
});

test("house status includes receipts beyond the first page and preserves cash posting months", async () => {
  const filler = Array.from({ length: 500 }, (_, i) => ({ ...rows[0], id: `other-${i}`, amount: 1, reference: "Z1" }));
  const db = fixtureDb({ kas_rt_transactions: [...filler, ...rows], houses, house_payment_overrides: overrides });
  const result = await houseStatus.fetchHouseStatusesWithOverrides(db, { year: 2026 });
  const o23 = result.find((house) => house.blokRumah === "O23");
  assert.equal(o23?.total2026, 240_000);
  assert.equal(o23?.monthlyStatuses[10], 0);
  assert.equal(o23?.monthlyStatuses[11], 240_000);
  assert.equal(o23?.isSettled, true);
});

function loadResidentPage(data) {
  return load("../src/app/ipl/page.tsx", {
    ...libAliases,
    "./data": { requireAuth: async () => ({ userId: "fixture-user" }), getUserIplHouse: async () => ({ houseId: "fixture-house", blokRumah: "O23" }), ...data },
    "./IplPageClient": { default: () => null },
  }).default;
}

test("fractional rupiah settles consistently across payment orders", async () => {
  const receipts = [59_898.88, 50_101.11, 10_000.01].map((amount, i) => ({ ...rows[0], id: `fraction-${i}`, amount }));
  const db = fixtureDb({ kas_rt_transactions: receipts, houses, house_payment_overrides: [] });
  const o23 = (await houseStatus.fetchHouseStatusesWithOverrides(db, { year: 2026 })).find((house) => house.blokRumah === "O23");
  assert.equal(o23?.total2026, 120_000);
  const page = loadResidentPage({ fetchIplTransactions: async () => [receipts[1], receipts[2], receipts[0]], fetchIplOverrideMonths: async () => [] });
  assert.equal((await page()).props.months[0].status, "full");
});

test("resident receipt history exhausts the API pages", async () => {
  const receipts = Array.from({ length: 1001 }, (_, i) => ({ ...rows[0], id: `receipt-${i}`, amount: i === 1000 ? 240_000 : 1 }));
  const db = fixtureDb({ kas_rt_transactions: receipts });
  const { fetchIplTransactions } = load("../src/app/ipl/data.ts", {
    ...libAliases,
    "@/lib/auth/session": {},
    "@/lib/supabase/server": { createServerClient: () => db },
  });
  const history = await fetchIplTransactions("O23", 2026);
  assert.equal(history.length, 1001);
  assert.ok(history.some(({ amount }) => amount === 240_000));
});

test("a failed adjustment query only disables resident coverage, not payment history", async () => {
  const page = loadResidentPage({ fetchIplTransactions: async () => [rows[0]], fetchIplOverrideMonths: async () => { throw new Error("fixture-error"); } });
  const { props } = await page();
  assert.equal(props.months, null);
  assert.deepEqual(props.transactions, [rows[0]]);
});

test("a failed adjustment query only disables summary coverage, not posting-month cash", async () => {
  const db = fixtureDb({ kas_rt_transactions: [rows[0]], houses, house_payment_overrides: [], failedTable: "house_payment_overrides" });
  const { fetchKasRtSummaryData } = load("../src/lib/kas-rt-summary.ts", {
    ...libAliases,
    "@/lib/kas-rt-house-status": houseStatus,
    "@/lib/supabase/server": { createServerClient: () => db },
  });
  const result = await fetchKasRtSummaryData({ year: 2026, month: 11 });
  assert.equal(result.iplCollection, null);
  assert.equal(result.selectedMonth.income, 240_000);
});

test("deleting an already-read receipt cannot skip a different receipt on the next page", async () => {
  const receipts = Array.from({ length: 501 }, (_, i) => ({
    ...rows[0], id: `receipt-${String(i).padStart(4, "0")}`, amount: i === 500 ? 120_000 : 1,
  }));
  const input = { kas_rt_transactions: receipts, houses, house_payment_overrides: [], deleteFirstDuringScan: true };
  const { fetchIplTransactions } = load("../src/app/ipl/data.ts", {
    ...libAliases, "@/lib/auth/session": {}, "@/lib/supabase/server": { createServerClient: () => fixtureDb(input) },
  });
  const history = await fetchIplTransactions("O23", 2026);
  assert.ok(history.some(({ id }) => id === "receipt-0500"));
  assert.equal(new Set(history.map(({ id }) => id)).size, 501);
  const result = await houseStatus.fetchHouseStatusesWithOverrides(fixtureDb(input), { year: 2026 });
  assert.equal(result.find(({ blokRumah }) => blokRumah === "O23")?.total2026, 120_500);
});

test("resident history preserves PostgreSQL timestamp ordering within the same millisecond", async () => {
  const receipts = [
    { ...rows[0], id: "z-older", created_at: "2026-12-09T12:00:00.123001+07:00" },
    { ...rows[0], id: "a-newer", created_at: "2026-12-09T05:00:00.123999Z" },
  ];
  const { fetchIplTransactions } = load("../src/app/ipl/data.ts", {
    ...libAliases, "@/lib/auth/session": {},
    "@/lib/supabase/server": { createServerClient: () => fixtureDb({ kas_rt_transactions: receipts }) },
  });
  assert.deepEqual((await fetchIplTransactions("O23", 2026)).map(({ id }) => id), ["a-newer", "z-older"]);
});

test("a complete multi-month receipt period labels the paid months while keeping the correction separate", async () => {
  const receipts = [
    { ...rows[0], id: "cash-1", amount: 120_000, details: "Jan - catatan bebas" },
    { ...rows[0], id: "cash-2", amount: 240_000, details: "Pembayaran IPL untuk blok O23 April,Mei" },
    { ...rows[0], id: "cash-3", amount: 240_000, details: "Pembayaran IPL untuk blok O23 Juni dan Juli" },
    { ...rows[0], id: "cash-4", amount: 360_000, details: "Pembayaran IPL untuk blok O23 Ags sep okt" },
  ];
  const correction = { ...overrides[0], credited_months: 2, credited_month_numbers: [11, 12] };
  const db = fixtureDb({ kas_rt_transactions: receipts, houses, house_payment_overrides: [correction] });
  const o23 = (await houseStatus.fetchHouseStatusesWithOverrides(db, { year: 2026 })).find(({ blokRumah }) => blokRumah === "O23");
  assert.equal(o23.total2026, 960_000);
  assert.deepEqual(o23.designatedIplAmounts.slice(7, 10), [120_000, 120_000, 120_000]);
  const html = renderToStaticMarkup(createElement(houseCard.HouseTransactionStatusCardVertical, { data: o23 }));
  assert.match(html, /SEP: Rp120000 \(lunas\)/);
  assert.match(html, /OKT: Rp120000 \(lunas\)/);
  assert.match(html, /NOV: ditanggung penyesuaian/);
  assert.equal(o23.isSettled, false);
});

test("free-form, mismatched, posting month, and foreign-year notes do not specify a period", () => {
  const defaults = { reference: "O23", amount: 240_000, details: "" };
  for (const details of ["catatan: sep okt", "Pembayaran IPL untuk blok O9 sep okt", "Pembayaran IPL untuk blok O23 periode Sep", "Pembayaran IPL untuk blok O23 sep okt 2025", "Pembayaran IPL untuk blok O23 sep okt nov"]) {
    assert.deepEqual(ipl.readIplReceiptMonths({ ...defaults, details }), []);
  }
  assert.deepEqual(ipl.readIplReceiptMonths({ ...defaults, amount: 120_000, details: "Periode IPL: Sep" }), [9]);
});

test("a comma followed by a conjunction separates months without creating an empty entry", () => {
  for (const prefix of ["Periode IPL:", "Pembayaran IPL untuk blok O23"]) {
    assert.deepEqual(ipl.readIplReceiptMonths({ reference: "O23", amount: 360_000, details: `${prefix} Ags, Sep, dan Okt` }), [8, 9, 10]);
  }
  assert.deepEqual(ipl.readIplReceiptMonths({ reference: "O23", amount: 360_000, details: "Periode IPL: Ags,,Sep,Okt" }), []);
});

test("house status server page does not load or serialize household data without Kas RT permission", async () => {
  const { default: page } = load("../src/app/kas-rt/house-status/page.tsx", {
    "../data": {
      requireAuth: async () => ({ userId: "fixture-resident" }),
      fetchKasRtCommunityInfo: async () => "Fixture",
      fetchKasRtPermissions: async () => ({ canSubmitTransaction: false }),
      fetchKasRtHouseStatuses: async () => { throw new Error("House data must not be read"); },
    },
    "./HouseStatusClient": { default: () => null },
  });
  const { props } = await page();
  assert.equal(props.canView, false);
  assert.deepEqual(props.initialStatuses, []);
});

test("house status refetch rejects residents before reading the household list", async () => {
  const { GET } = load("../src/app/api/kas-rt/house-statuses/route.ts", {
    "@/lib/auth/session": { getSessionFromCookie: async () => ({ userId: "fixture-resident" }) },
    "@/app/kas-rt/data": { fetchKasRtPermissions: async () => ({ canSubmitTransaction: false }) },
    "@/lib/supabase/server": { createServerClient: () => { throw new Error("House data must not be read"); } },
    "@/lib/kas-rt-house-status": {},
  });
  assert.equal((await GET(new Request("http://localhost/api/kas-rt/house-statuses"))).status, 403);
});

test("edit dialog has separate save and explicitly confirmed revoke actions", async () => {
  const house = {
    blokRumah: "O23", houseId: "test-house", name: "Fixture", status: "PRIBADI", total2026: 240_000,
    monthlyStatuses: Array(12).fill(0), isSettled: false, overrideId: "test-adjustment",
    overrideMonths: 2, overrideMonthNumbers: [11, 12], overrideVersion: "2026-12-01T00:00:00+00:00",
    overrideReason: "KOREKSI", overrideNotes: "Catatan lama",
  };
  const calls = [], state = [];
  const Card = () => null;
  let slot, confirm = false;
  const { default: View } = load("../src/app/kas-rt/house-status/HouseStatusClient.tsx", {
    ...libAliases,
    react: { useState: (initial) => {
      const i = slot++;
      if (!(i in state)) state[i] = initial;
      return [state[i], (action) => { state[i] = typeof action === "function" ? action(state[i]) : action; }];
    }, useMemo: (fn) => fn(), useCallback: (fn) => fn },
    "next/navigation": { useRouter: () => ({}) },
    "@/components/kas-rt/HouseTransactionStatusCardVertical": { HouseTransactionStatusCardVertical: Card },
  }, {
    fetch: async (url, options) => {
      calls.push([url, options]);
      return new Response(JSON.stringify({ id: "test-adjustment", marked_at: house.overrideVersion }), { status: 200 });
    }, window: { confirm: () => confirm },
  });
  function* all(node) {
    if (Array.isArray(node)) { for (const child of node) yield* all(child); }
    else if (node?.props) { yield node; yield* all(node.props.children); }
  }
  const render = () => { slot = 0; return [...all(View({ year: 2026, communityName: "Test RT", canView: true, canManage: true, initialStatuses: [house] }))]; };
  const control = (label) => render().find((node) => node.type === "button" && node.props.children === label);
  const open = () => render().find((node) => node.type === Card).props.onAdjust(house);
  open();
  assert.equal(render().find((node) => node.type === "textarea").props.value, "Catatan lama");
  control("Simpan perubahan").props.onClick();
  await new Promise(setImmediate);
  assert.equal(calls[0][0], "/api/kas-rt/house-payment-overrides/test-adjustment");
  assert.equal(calls[0][1].method, "PATCH");
  assert.equal(JSON.parse(calls[0][1].body).version, house.overrideVersion);

  open();
  control("Batalkan penyesuaian").props.onClick();
  assert.equal(calls.length, 1);
  confirm = true;
  control("Batalkan penyesuaian").props.onClick();
  await new Promise(setImmediate);
  assert.equal(calls[1][1].method, "DELETE");
  assert.equal(new URL(calls[1][0], "http://localhost").searchParams.get("version"), house.overrideVersion);
});
