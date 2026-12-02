import { test } from "node:test";
import assert from "node:assert/strict";
import { CensusSource, bandIndex, bandLabel, checkDisclosure, validateFacts, groupLabel } from "../src/index.js";

// Hand-built census: 1,000 women and 1,000 men aged 30-34 in 02139, 2,000 women in 02141.
// Everything else is zero, so every expected value below can be worked out by hand.
function fixture() {
  const band = (count, index = 6) => {
    const arr = new Array(18).fill(0);
    arr[index] = count;
    return arr;
  };
  return new CensusSource({
    meta: { state: "MA", vintage: "test fixture", status: "TEST" },
    zips: {
      "02139": { F: band(1000), M: band(1000) },
      "02141": { F: band(2000), M: band(0) },
    },
  });
}

test("age bands map ages to five-year bands, with 85+ at the top", () => {
  assert.equal(bandIndex(0), 0);
  assert.equal(bandIndex(34), 6);
  assert.equal(bandIndex(85), 17);
  assert.equal(bandIndex(110), 17);
  assert.equal(bandLabel(6), "30-34");
  assert.equal(bandLabel(17), "85+");
  assert.equal(groupLabel(6), "30-39");
  assert.equal(groupLabel(17), "80+");
});

test("exact age and an exact date give k = 1 (high risk)", () => {
  const result = checkDisclosure({ sex: "F", age: 34, zip: "02139", eventDate: "2026-12-03" }, fixture());
  // 1000 women in 02139 aged 30-34, divided by 5 for one year of age, divided by 365 for one day.
  assert.equal(result.k_estimate, 1);
  assert.equal(result.risk, "high");
  assert.deepEqual(result.drivers, ["zip5", "exact_age", "event_date", "sex"]);
});

test("without the date the same person is about 200 (low risk)", () => {
  const result = checkDisclosure({ sex: "F", age: 34, zip: "02139" }, fixture());
  assert.equal(result.k_estimate, 200);
  assert.equal(result.risk, "low");
});

test("the rewrite picks the least information loss that reaches the target, then the larger k", () => {
  const result = checkDisclosure({ sex: "F", age: 34, zip: "02139", eventDate: "2026-12-03" }, fixture(), { target: 50 });
  // Dropping the date costs loss 2 and keeps k = 200. Generalizing to ZIP 021xx and the month
  // also costs 2, but leaves k = 50, so the tie goes to the larger k.
  assert.equal(result.rewrite.achieves_target, true);
  assert.deepEqual(result.rewrite.levels, { age: "exact", zip: "zip5", date: "none", sex: "given" });
  assert.equal(result.rewrite.k_estimate, 200);
  assert.equal(result.rewrite.text, "woman, aged 34, ZIP 02139");
});

test("an unknown ZIP fails closed: no estimate, no rewrite", () => {
  const result = checkDisclosure({ zip: "99999", age: 40 }, fixture());
  assert.equal(result.risk, "unknown");
  assert.equal(result.k_estimate, null);
  assert.equal(result.rewrite, null);
});

test("no facts means the whole table, which is low risk", () => {
  const result = checkDisclosure({}, fixture());
  assert.equal(result.k_estimate, 4000);
  assert.equal(result.risk, "low");
});

test("every result says what it assumes and where the counts come from", () => {
  const result = checkDisclosure({ zip: "02139" }, fixture());
  assert.ok(result.assumptions.some((line) => line.includes("test fixture")));
  assert.ok(result.assumptions.some((line) => line.includes("independent")));
});

test("validation rejects malformed input and names the field", () => {
  assert.equal(validateFacts({ zip: "2139" }).field, "zip");
  assert.equal(validateFacts({ age: 200 }).field, "age");
  assert.equal(validateFacts({ age: 34.5 }).field, "age");
  assert.equal(validateFacts({ eventDate: "2026-02-30" }).field, "eventDate");
  assert.equal(validateFacts({ sex: "X" }).field, "sex");
  assert.equal(validateFacts(null).ok, false);
  assert.equal(validateFacts({ sex: "F", age: 30, zip: "02139", eventDate: "2026-01-01" }).ok, true);
});

test("the same input always gives the same output", () => {
  const input = { sex: "F", age: 34, zip: "02139", eventDate: "2026-12-03" };
  assert.deepEqual(checkDisclosure(input, fixture()), checkDisclosure(input, fixture()));
});

test("explain returns the nearest rewrite candidates, best first", () => {
  const result = checkDisclosure({ sex: "F", age: 34, zip: "02139", eventDate: "2026-12-03" }, fixture(), { target: 50, explain: true });
  assert.ok(Array.isArray(result.candidates) && result.candidates.length > 0);
  assert.ok(result.candidates[0].loss <= result.candidates[result.candidates.length - 1].loss);
  assert.equal(checkDisclosure({ sex: "F" }, fixture()).candidates, undefined);
});
