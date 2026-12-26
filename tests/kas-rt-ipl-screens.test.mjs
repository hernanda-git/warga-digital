import * as calendar from "../src/lib/business-calendar.ts";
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
    (id) => Object.hasOwn(aliases, id) ? aliases[id] : id === "@/lib/business-calendar" ? calendar : require(id), ...Object.values(globals));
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

// Real entry points, isolated auth/data boundaries. Run this suite under both
// UTC and Asia/Jakarta (and a negative-offset timezone) to catch host drift.
const rolloverCases = [
  ["2026-12-31T16:59:59.999Z", 2026, 12, "2026-12-31", 120_000],
  ["2026-12-31T17:00:00.000Z", 2027, 1, "2027-01-01", 240_000],
  ["2027-01-01T00:00:00.000Z", 2027, 1, "2027-01-01", 240_000],
];
const fixtureReceipts = [
  { ...rows[0], id: "december", date: "2026-12-31", amount: 120_000 },
  { ...rows[0], id: "january", date: "2027-01-01", amount: 240_000 },
];
const fixtureOverrides = [overrides[0], { ...overrides[0], id: "january-override", year: 2027, credited_months: 1, credited_month_numbers: [3] }];

for (const [instant, year, month, date, amount] of rolloverCases) {
  test(`Jakarta calendar agrees across resident, admin, summary and hero at ${instant}`, async () => {
    const now = new Date(instant);
    const fixedCalendar = { ...calendar, getBusinessDate: (value = now) => calendar.getBusinessDate(value) };
    const aliases = { ...libAliases, "@/lib/business-calendar": fixedCalendar };
    const period = calendar.getBusinessDate(now);
    assert.deepEqual(period, { year, month, day: +date.slice(-2), date });
    const db = fixtureDb({ kas_rt_transactions: fixtureReceipts, houses, house_payment_overrides: fixtureOverrides });
    const houseLib = load("../src/lib/kas-rt-house-status.ts", aliases);
    const defaultRows = await houseLib.fetchHouseStatusesWithOverrides(db);
    assert.equal(defaultRows[0].total2026, amount);
    assert.deepEqual(defaultRows[0].overrideMonthNumbers, year === 2026 ? credited : [3]);

    const residentYears = [];
    const { default: residentPage } = load("../src/app/ipl/page.tsx", { ...aliases,
      "./data": { requireAuth: async () => ({ userId: "fixture-user" }), getUserIplHouse: async () => ({ houseId: "fixture-house", blokRumah: "O23" }),
        fetchIplTransactions: async (_block, y) => { residentYears.push(y); return fixtureReceipts.filter(r => r.date.startsWith(`${y}-`)); },
        fetchIplOverrideMonths: async (_id, y) => { residentYears.push(y); return fixtureOverrides.find(r => r.year === y).credited_month_numbers; } },
      "./IplPageClient": { default: () => null },
    });
    const resident = (await residentPage()).props;
    assert.equal(resident.year, year);
    assert.equal(resident.totalPaid, amount);
    assert.deepEqual(residentYears, [year, year]);

    const { default: housePage } = load("../src/app/kas-rt/house-status/page.tsx", { ...aliases,
      "../data": { requireAuth: async () => ({ userId: "fixture-manager" }), fetchKasRtCommunityInfo: async () => "Fixture", fetchKasRtPermissions: async () => ({ canSubmitTransaction: true }), fetchKasRtHouseStatuses: y => houseLib.fetchHouseStatusesWithOverrides(db, { year: y }) },
      "./HouseStatusClient": { default: () => null },
    });
    const { props: admin } = await housePage();
    assert.equal(admin.year, year);
    assert.equal(admin.initialStatuses[0].total2026, amount);
    const auth = { getSessionFromCookie: async () => ({ userId: "fixture-manager" }) };
    const { GET: getHouses } = load("../src/app/api/kas-rt/house-statuses/route.ts", { ...aliases,
      "@/lib/auth/session": auth, "@/app/kas-rt/data": { fetchKasRtPermissions: async () => ({ canSubmitTransaction: true }) },
      "@/lib/supabase/server": { createServerClient: () => db }, "@/lib/kas-rt-house-status": houseLib,
    });
    const refetched = await getHouses(new Request("http://localhost/api/kas-rt/house-statuses"));
    assert.equal(refetched.status, 200);
    assert.deepEqual(await refetched.json(), admin.initialStatuses);
    const historical = await getHouses(new Request("http://localhost/api/kas-rt/house-statuses?year=2026"));
    assert.equal((await historical.json())[0].total2026, 120_000);

    const summaryLib = load("../src/lib/kas-rt-summary.ts", { ...aliases, "@/lib/kas-rt-house-status": houseLib, "@/lib/supabase/server": { createServerClient: () => db } });
    const { default: summaryPage } = load("../src/app/kas-rt/summary/page.tsx", { ...aliases,
      "../data": { requireAuth: async () => ({ userId: "fixture-user" }), fetchKasRtSummary: (y, m, snapshot) => summaryLib.fetchKasRtSummaryData({ year: y, month: m - 1, now: snapshot }) },
      "./KasRtSummaryV2Client": { default: () => null }, "next/navigation": { redirect: () => { throw new Error("unexpected redirect"); } },
    });
    const { props: summary } = await summaryPage({ searchParams: Promise.resolve({}) });
    assert.equal(summary.year, year);
    assert.equal(summary.month, month);
    assert.equal(summary.summary.selectedMonth.income, amount);
    assert.equal(summary.summary.previousMonth.income, year === 2027 ? 120_000 : 0);
    if (year === 2027) assert.equal(summary.summary.selectedMonth.net - summary.summary.previousMonth.net, 120_000);
    assert.equal(summary.summary.yearlyTrend.at(-1).month, `${year}-${String(month).padStart(2, "0")}`);
    const { GET: getSummary } = load("../src/app/api/kas-rt/summary/route.ts", { ...aliases, "@/lib/auth/session": auth, "@/lib/kas-rt-summary": summaryLib });
    const response = await getSummary(new Request("http://localhost/api/kas-rt/summary"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), summary.summary);
    const explicitJanuary = await getSummary(new Request("http://localhost/api/kas-rt/summary?year=2027&month=1"));
    const january = await explicitJanuary.json();
    assert.equal(january.yearlyTrend.length, year === 2027 ? 1 : 0);
    assert.equal(january.iplCollection.totalHouses, year === 2027 ? houses.length : 0);
    const historicalSummary = await getSummary(new Request("http://localhost/api/kas-rt/summary?year=2026&month=12"));
    assert.equal((await historicalSummary.json()).selectedMonth.income, 120_000);

    const rpcCalls = [];
    const { GET: getHero } = load("../src/app/api/kas-rt/hero/route.ts", { ...aliases, "@/lib/auth/session": auth,
      "@/lib/supabase/server": { createServerClient: () => ({ rpc: async (_name, args) => { rpcCalls.push(args); return { data: [{}], error: null }; } }) },
    });
    assert.equal((await getHero()).status, 200);
    assert.equal(rpcCalls[0].p_this_month_start, `${year}-${String(month).padStart(2, "0")}-01`);
    assert.equal(rpcCalls[0].p_prev_month_end, year === 2027 ? "2026-12-31" : "2026-11-30");
  });
}

test("date-only boundaries handle December, leap day and next-month start", () => {
  assert.deepEqual(calendar.getMonthBounds(2026, 12), { start: "2026-12-01", end: "2026-12-31", nextStart: "2027-01-01" });
  assert.deepEqual(calendar.getMonthBounds(2028, 2), { start: "2028-02-01", end: "2028-02-29", nextStart: "2028-03-01" });
  assert.equal(calendar.getBusinessDate(new Date("2027-01-31T17:00:00Z")).date, "2027-02-01");
});

for (const [instant, year, month, date] of rolloverCases) {
  test(`IPL create uses one calendar day and correct duplicate boundaries at ${instant}`, async () => {
    const realDate = Date;
    class FixedDate extends realDate {
      constructor(...args) { super(...(args.length ? args : [instant])); }
    }
    const filters = [], inserted = [], notified = [];
    let duplicateError = false;
    const db = { from(table) {
      let newRow;
      const query = {
        select: () => query, eq: () => query, in: () => query, is: () => query,
        gte: (key, value) => { filters.push([key, ">=", value]); return query; },
        lt: (key, value) => { filters.push([key, "<", value]); return query; },
        maybeSingle: async () => ({ data: table === "tenant_users" ? { id: "member" } : null }),
        insert: (value) => { assert.equal(table, "kas_rt_transactions"); inserted.push(value); newRow = value; return query; },
        single: async () => ({ data: { ...newRow, id: "fixture-transaction" } }),
        then: (resolve) => resolve({ data: table === "tenant_user_roles" ? [{ id: "role" }] : [], error: table === "kas_rt_transactions" && duplicateError ? { code: "fixture-db-error" } : null }),
      };
      return query;
    } };
    const { POST } = load("../src/app/api/kas-rt/transactions/ipl/route.ts", {
      ...libAliases, "@/lib/supabase/server": { createServerClient: () => db },
      "@/lib/auth/session": { getSessionFromCookie: async () => ({ userId: "fixture-manager" }) },
      "@/lib/constants/seed-ids": { ...scope, ROLE_IDS_CAN_SUBMIT_KAS_RT: [4] },
      "@/lib/kas-rt-utils": { applyTemplate: (template, vars) => template.replace(/\{bulan\}/g, vars.bulan).replace(/\{blok\}/g, vars.blok) },
      "@/lib/notifications": { notifyAllActiveUsers: async (_db, notice) => notified.push(notice) },
    }, { Date: FixedDate });
    const response = await POST(new Request("http://localhost/api/kas-rt/transactions/ipl", { method: "POST", body: JSON.stringify({ blok_rumah: "O23", amount: 120_000 }) }));
    assert.equal(response.status, 200);
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].date, date);
    assert.equal(inserted[0].amount, 120_000);
    assert.equal(inserted[0].title, `IPL Bulan ${month === 12 ? "Desember" : "Januari"}`);
    assert.equal(notified[0].metadata.date, date);
    assert.deepEqual(filters, [["date", ">=", `${year}-${String(month).padStart(2, "0")}-01`], ["date", "<", month === 12 ? "2027-01-01" : "2027-02-01"]]);
    const call = (body) => POST(new Request("http://localhost/api/kas-rt/transactions/ipl", { method: "POST", body: JSON.stringify({ blok_rumah: "O23", amount: 120_000, ...body }) }));
    const stale = await call({ expected_date: "2026-12-30", details: "Catatan lama", override: true });
    assert.equal(stale.status, 409);
    assert.deepEqual((await stale.json()).currentDate, date);
    assert.equal(inserted.length, 1, "stale override must not insert");
    assert.equal(notified.length, 1);
    assert.equal((await call({ details: "Catatan tanpa tanggal review" })).status, 409);
    duplicateError = true;
    assert.equal((await call({ expected_date: date })).status, 503);
    assert.equal(inserted.length, 1, "failed duplicate lookup must not insert");
    assert.equal(notified.length, 1);
  });
}

test("January adjustment and shadow defaults use Jakarta; explicit historical year remains unchanged", async () => {
  const now = new Date("2026-12-31T17:00:00.000Z");
  const fixedCalendar = { ...calendar, getBusinessDate: (value = now) => calendar.getBusinessDate(value) };
  const writes = [], yearFilters = [];
  const db = { from(table) {
    let newRow;
    const query = {
      select: () => query, eq: (key, value) => { if (key === "year") yearFilters.push(value); return query; }, in: () => query, is: () => query, order: () => query,
      limit: async () => ({ data: [{ id: "role" }] }),
      maybeSingle: async () => ({ data: table === "tenant_users" ? { id: "member" } : table === "houses" ? { id: "fixture-house", blok_rumah: "O23" } : null }),
      insert: (value) => { writes.push([table, value]); newRow = value; return query; },
      single: async () => ({ data: { ...newRow, id: "fixture-record" } }),
      then: (resolve) => resolve({ data: table === "tenant_user_roles" ? [{ id: "role" }] : [] }),
    };
    return query;
  } };
  const aliases = { ...libAliases, "@/lib/business-calendar": fixedCalendar,
    "@/lib/supabase/server": { createServerClient: () => db }, "@/lib/auth/session": { getSessionFromCookie: async () => ({ userId: "fixture-manager" }) },
    "@/lib/constants/seed-ids": { ...scope, ROLE_IDS_CAN_SUBMIT_KAS_RT: [4] }, "@/lib/notifications": { notifyAllActiveUsers: async () => {} },
  };
  const overridesRoute = load("../src/app/api/kas-rt/house-payment-overrides/route.ts", aliases);
  const list = await overridesRoute.GET(new Request("http://localhost/api/kas-rt/house-payment-overrides"));
  assert.equal((await list.json()).year, 2027);
  const post = (route, path, body) => route.POST(new Request(`http://localhost/${path}`, { method: "POST", body: JSON.stringify(body) }));
  const defaultOverride = { house_id: "fixture-house", credited_month_numbers: [1], reason: "KOREKSI", notes: "Synthetic fixture" };
  assert.equal((await post(overridesRoute, "overrides", defaultOverride)).status, 200);
  assert.equal((await post(overridesRoute, "overrides", { ...defaultOverride, year: 2026 })).status, 200);
  assert.deepEqual(writes.filter(([table]) => table === "house_payment_overrides").map(([, row]) => row.year), [2027, 2026]);
  assert.equal(writes.filter(([table]) => table === "kas_rt_transactions").length, 0);
  assert.deepEqual(yearFilters, [2027, 2027, 2026]);
  const shadowRoute = load("../src/app/api/kas-rt/transactions/shadow/route.ts", aliases);
  assert.equal((await post(shadowRoute, "shadow", { blok_rumah: "O23", amount: 120_000 })).status, 200);
  assert.equal((await post(shadowRoute, "shadow", { blok_rumah: "O23", amount: 120_000, year: 2026 })).status, 200);
  assert.deepEqual(writes.filter(([table]) => table === "kas_rt_transactions").map(([, row]) => [row.date, row.amount, row.is_shadow]), [["2027-12-31", 120_000, true], ["2026-12-31", 120_000, true]]);
});

test("resident receipt rendering and duplicate selection preserve SQL DATE in every host timezone", () => {
  const utils = load("../src/lib/kas-rt-utils.ts", { "./business-calendar": calendar });
  const source = [
    { id: "dec", date: "2026-12-31", reference: "O23" },
    { id: "jan1", date: "2027-01-01", reference: "O23" },
    { id: "jan2", date: "2027-01-02", reference: "O23" },
  ];
  assert.deepEqual(utils.findDuplicateTransactions(source, "2027-01-01", "O23").map(row => row.id), ["jan1", "jan2"]);
  assert.equal(utils.getMonthYearKey("2027-01-01"), "2027-01");
  assert.equal(utils.getMonthYearSeparator("2027-01-01"), "Januari 2027");
  const { default: View } = load("../src/app/ipl/IplPageClient.tsx", { ...libAliases, "@/lib/kas-rt-utils": utils, "next/navigation": { useRouter: () => ({ back() {} }) } });
  const html = renderToStaticMarkup(createElement(View, { blokRumah: "O23", year: 2027, totalPaid: 240_000, months: [], transactions: [{ ...source[1], amount: 240_000, title: "IPL", details: "Fixture", category: "IPL" }] }));
  assert.match(html, /Januari 2027/);
  assert.match(html, /1 Jan 2027/);
  assert.doesNotMatch(html, /31 Des 2026/);
});

test("IPL client requires deliberate date refresh, keeps manual notes and sends server-generated defaults omitted", async () => {
  const utils = load("../src/lib/kas-rt-utils.ts", { "./business-calendar": calendar });
  let clock = "2026-12-31T16:59:59.999Z";
  class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : [clock])); } }
  let slot = 0;
  const state = [], calls = [];
  state[0] = [{ blok_rumah: "O23" }]; state[1] = false; state[3] = "O23";
  const PrimaryButton = () => null;
  const { default: View } = load("../src/app/kas-rt/new/page.tsx", {
    ...libAliases, "@/lib/kas-rt-utils": utils,
    react: {
      useState: initial => { const i = slot++; if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial; return [state[i], action => { state[i] = typeof action === "function" ? action(state[i]) : action; }]; },
      useMemo: fn => fn(), useCallback: fn => fn, useEffect: () => {}, useRef: initial => ({ current: initial }),
    },
    "next/navigation": { useRouter: () => ({ push() {}, back() {} }) },
    "@/lib/api-client": { apiFetch: async (_url, req) => { calls.push(JSON.parse(req.body)); return calls.length === 1 ? Response.json({ code: "BUSINESS_DATE_CHANGED", currentDate: "2027-01-01", message: "Date changed" }, { status: 409 }) : Response.json({ id: "fixture" }); } },
    "@/components/ui": { PrimaryButton, PageLoader: () => null },
    "@/lib/kas-rt-constants": { DEFAULT_INCOME_AMOUNT: "120000" }, sonner: { toast: { error() {}, success() {} } },
  }, { Date: FixedDate });
  function render() { slot = 0; const nodes = []; function walk(node) { if (Array.isArray(node)) return node.forEach(walk); if (node && typeof node === "object" && node.props) { nodes.push(node); walk(node.props.children); } } walk(View()); return nodes; }
  const initial = render();
  assert.equal(initial.find(n => n.type === "textarea").props.value, "Pembayaran IPL untuk blok O23 periode Desember");
  initial.find(n => n.type === "textarea").props.onChange({ target: { value: "Periode IPL: Desember; catatan manual" } });
  clock = "2026-12-31T17:00:00.000Z";
  render().find(n => n.type === PrimaryButton).props.onPress();
  await new Promise(setImmediate);
  assert.deepEqual(calls[0], { blok_rumah: "O23", amount: 120_000, override: false, expected_date: "2026-12-31", details: "Periode IPL: Desember; catatan manual" });
  const stale = render();
  assert.equal(stale.find(n => n.type === PrimaryButton).props.isDisabled, true);
  assert.equal(stale.find(n => n.type === "textarea").props.value, "Periode IPL: Desember; catatan manual");
  stale.find(n => n.type === "button" && n.props.children === "Perbarui tanggal transaksi").props.onClick();
  const refreshed = render();
  assert.equal(refreshed.find(n => n.type === "textarea").props.value, "Periode IPL: Desember; catatan manual");
  assert.equal(refreshed.find(n => n.type === "input" && n.props.value === "IPL Bulan Januari").props.value, "IPL Bulan Januari");
  refreshed.find(n => n.type === PrimaryButton).props.onPress();
  await new Promise(setImmediate);
  assert.deepEqual(calls[1], { ...calls[0], expected_date: "2027-01-01" });
});
