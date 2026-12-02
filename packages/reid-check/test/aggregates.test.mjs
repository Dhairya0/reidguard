import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregatesOnly, forbiddenValues, parseCsv, profile } from "../src/index.js";

test("numbers, labels and column names pass the guard", () => {
  const result = { k_estimate: 200, risk: "low", drivers: ["zip5", "exact_age"], rewrite: { text: "woman, aged 34" } };
  assert.deepEqual(aggregatesOnly(result, new Set(["Lucas Brown"])), result);
});

test("a direct-identifier value anywhere in a result is blocked", () => {
  const forbidden = new Set(["Lucas Brown"]);
  assert.throws(() => aggregatesOnly({ note: "Lucas Brown" }, forbidden), /direct identifier/);
  assert.throws(() => aggregatesOnly([{ x: ["Lucas Brown"] }], forbidden), /direct identifier/);
});

test("a whole row cannot pass as a result", () => {
  const row = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`c${i}`, `v${i}`]));
  assert.throws(() => aggregatesOnly(row), /whole data row/);
});

test("forbidden values come only from direct-identifier columns", () => {
  const { columns, rows } = parseCsv("patient_id,name,dob,diagnosis\nP1,Lucas Brown,1985-03-12,asthma\n");
  const profiled = profile(rows, columns);
  const forbidden = forbiddenValues(rows, profiled);
  assert.ok(forbidden.has("Lucas Brown"));
  assert.ok(forbidden.has("P1"));
  assert.ok(!forbidden.has("asthma"));
  assert.ok(!forbidden.has("1985-03-12"));
});
