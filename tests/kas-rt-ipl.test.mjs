import assert from "node:assert/strict";
import test from "node:test";
import { coveredMonthNumbers, isSettledByMonths, overrideOnlyMonthNumbers, totalIplReceipts } from "../src/lib/kas-rt-ipl.ts";

const year = Array.from({ length: 12 }, (_, i) => i + 1);

test("O23: January–October adjustments plus two cash installments settle the year", () => {
  const adjustments = year.slice(0, 10);
  assert.deepEqual(coveredMonthNumbers(240_000, adjustments), year);
  assert.deepEqual(overrideOnlyMonthNumbers(240_000, adjustments), adjustments);
  assert.equal(isSettledByMonths(240_000, adjustments), true);
});

test("a partial final installment remains outstanding", () => {
  const adjustments = year.slice(0, 10);
  assert.deepEqual(coveredMonthNumbers(180_000, adjustments), year.slice(0, 11));
  assert.equal(isSettledByMonths(180_000, adjustments), false);
});

test("without adjustments, cash fills from January; ending adjustments are preserved", () => {
  assert.deepEqual(coveredMonthNumbers(240_000, []), [1, 2]);
  assert.deepEqual(coveredMonthNumbers(240_000, [12, 11, 11]), [1, 2, 11, 12]);
  assert.deepEqual(coveredMonthNumbers(240_000, [5, 1, 5, 13]), [1, 2, 3, 5]);
});

test("all months can be covered by adjustments without recording any cash", () => {
  assert.deepEqual(overrideOnlyMonthNumbers(0, year), year);
  assert.equal(isSettledByMonths(0, year), true);
});

test("receipt totals above the safe-integer range in minor units still cover the full year", () => {
  const bigReceipts = Array.from({ length: 100 }, () => ({ amount: 999_999_999_999.99 }));
  assert.deepEqual(coveredMonthNumbers(totalIplReceipts(bigReceipts), []), year);
});
