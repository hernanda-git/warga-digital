import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const marked = "2026-10-04T11:44:50.123456+00:00";
const original = { id: "test-override", tenant_id: "test-tenant", community_id: "test-rt", house_id: "test-house", year: 2026, credited_months: 2, credited_month_numbers: [11, 12], reason: "KOREKSI", notes: "Catatan lama", is_active: true, marked_at: marked, marked_by: "old-admin" };

function setup({ allowed = true, concurrent = false } = {}) {
  let record = structuredClone(original);
  const audit = [];
  const db = { from(table) {
    const expressions = [];
    let change;
    const query = {
      select: () => query, eq: (key, value) => { expressions.push([key, value]); return query; },
      is: () => query, in: () => query,
      limit: async () => ({ data: allowed ? [{ id: "test-role" }] : [] }),
      update: (value) => { change = value; if (concurrent) record.marked_at = "2026-10-05T00:00:00Z"; return query; },
      insert: async (value) => { assert.equal(table, "audit_logs"); audit.push(value); return { error: null }; },
      maybeSingle: async () => {
        if (table === "tenant_users") return { data: { id: "test-membership" } };
        assert.equal(table, "house_payment_overrides");
        if (!expressions.every(([key, value]) => record[key] === value)) return { data: null, error: null };
        if (change) record = { ...record, ...change };
        return { data: structuredClone(record), error: null };
      },
    };
    return query;
  } };
  const source = readFileSync(new URL("../src/app/api/kas-rt/house-payment-overrides/[id]/route.ts", import.meta.url), "utf8");
  const mod = { exports: {} };
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const aliases = {
    "@/lib/supabase/server": { createServerClient: () => db },
    "@/lib/auth/session": { getSessionFromCookie: async () => ({ userId: "manager" }) },
    "@/lib/constants/seed-ids": { DEFAULT_TENANT_ID: "test-tenant", DEFAULT_COMMUNITY_ID: "test-rt", ROLE_IDS_CAN_SUBMIT_KAS_RT: [4, 8] },
    "@/lib/kas-rt-ipl": require("../src/lib/kas-rt-ipl.ts"),
  };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, (id) => aliases[id] ?? require(id));
  const call = (changes = {}) => mod.exports.PATCH?.(new Request("http://localhost/api/kas-rt/house-payment-overrides/test-override", {
    method: "PATCH", body: JSON.stringify({ version: marked, credited_month_numbers: [9, 10], reason: "KOREKSI", notes: "Periode diperiksa", ...changes }),
  }), { params: Promise.resolve({ id: original.id }) });
  const revoke = (version) => {
    const url = new URL("http://localhost/api/kas-rt/house-payment-overrides/test-override");
    if (version !== undefined) url.searchParams.set("version", version);
    return mod.exports.DELETE(new Request(url, { method: "DELETE" }), { params: Promise.resolve({ id: original.id }) });
  };
  return { call, revoke, read: () => record, audit };
}

test("manager edits an active adjustment in place without creating, revoking, or writing a cash transaction", async () => {
  const app = setup();
  const res = await app.call();
  assert.equal(res?.status, 200, "the existing adjustment must have an edit action");
  assert.equal(app.read().id, original.id);
  assert.equal(app.read().is_active, true);
  assert.deepEqual(app.read().credited_month_numbers, [9, 10]);
  assert.notEqual(app.read().marked_at, marked);
  assert.equal(app.audit[0]?.action, "house_payment_override_updated");
  assert.deepEqual(app.audit[0]?.details?.previous?.credited_month_numbers, [11, 12]);
});

test("empty months, missing permission, and concurrent changes cannot overwrite the active adjustment", async () => {
  for (const [options, changes, expected] of [
    [{}, { credited_month_numbers: [] }, 400],
    [{ allowed: false }, {}, 403],
    [{ concurrent: true }, {}, 409],
    [{}, { version: "2026-10-05T00:00:00Z" }, 409],
  ]) {
    const app = setup(options);
    assert.equal((await app.call(changes))?.status, expected);
    assert.deepEqual(app.read().credited_month_numbers, [11, 12]);
    assert.deepEqual(app.audit, []);
  }
});

test("revocation requires the displayed revision and rejects an old dialog after an edit", async () => {
  const app = setup();
  assert.equal((await app.call()).status, 200);
  assert.equal((await app.revoke()).status, 428);
  assert.equal((await app.revoke(marked)).status, 409);
  assert.equal(app.read().is_active, true);
  assert.equal((await app.revoke(app.read().marked_at)).status, 200);
  assert.equal(app.read().is_active, false);
  assert.equal(app.audit[1]?.action, "house_payment_override_revoked");
});
