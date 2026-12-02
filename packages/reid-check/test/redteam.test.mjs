import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCsv, profile, uniqueness, findQuasiIdentifiers, generalize, linkageAttack, releaseAt, remediate, quasiCandidates,
} from "../src/index.js";

test("CSV parsing handles quoted commas and trims cells", () => {
  const { columns, rows } = parseCsv('name,zip,note\n"Smith, A",02139,"a,b"\n');
  assert.deepEqual(columns, ["name", "zip", "note"]);
  assert.deepEqual(rows[0], { name: "Smith, A", zip: "02139", note: "a,b" });
});

test("uniqueness is the share of rows whose values are unique on the columns", () => {
  const rows = [{ a: "1", b: "x" }, { a: "1", b: "y" }, { a: "2", b: "z" }, { a: "2", b: "z" }];
  assert.equal(uniqueness(rows, ["a", "b"]), 0.5);
  assert.equal(uniqueness(rows, ["a"]), 0);
});

test("direct identifiers are never quasi-identifier candidates", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ name: `n${i}`, patient_id: `P${i}`, sex: i % 2 ? "F" : "M", zip: `0213${i % 4}` }));
  const profiled = profile(rows, ["name", "patient_id", "sex", "zip"]);
  const candidates = quasiCandidates(profiled);
  assert.ok(!candidates.includes("name"));
  assert.ok(!candidates.includes("patient_id"));
  assert.ok(candidates.includes("zip"));
  const top = findQuasiIdentifiers(rows, profiled, { maxSize: 2 });
  assert.ok(top.every((s) => !s.columns.includes("name") && !s.columns.includes("patient_id")));
});

test("generalization removes detail in the right order", () => {
  assert.equal(generalize("dob", "1985-03-12", "exact"), "1985-03-12");
  assert.equal(generalize("dob", "1985-03-12", "month"), "1985-03");
  assert.equal(generalize("dob", "1985-03-12", "year"), "1985");
  assert.equal(generalize("zip", "02139", "zip3"), "021xx");
  assert.equal(generalize("zip", "02139", "none"), "*");
});

test("the linkage attack links a unique match to the true person", () => {
  const aux = [
    { aux_id: "A1", dob: "1985-03-12", sex: "F", zip: "02139" },
    { aux_id: "A2", dob: "1990-07-01", sex: "M", zip: "02139" },
  ];
  const released = [{ patient_id: "P1", dob: "1985-03-12", sex: "F", zip: "02139" }];
  const result = linkageAttack(released, aux, ["dob", "sex", "zip"], { P1: "A1" });
  assert.equal(result.rate, 1);
  assert.equal(result.precision, 1);
});

test("a generalized value matches every auxiliary record it covers, so it is not unique", () => {
  const aux = [
    { aux_id: "A1", dob: "1985-03-12", sex: "F", zip: "02139" },
    { aux_id: "A2", dob: "1985-09-30", sex: "F", zip: "02139" },
  ];
  const released = [{ patient_id: "P1", dob: "1985", sex: "F", zip: "021xx" }];
  const result = linkageAttack(released, aux, ["dob", "sex", "zip"], { P1: "A1" });
  assert.equal(result.unique, 0);
  assert.equal(result.rate, 0);
});

test("releasing at a level drops rows in groups smaller than the minimum", () => {
  const rows = [
    { patient_id: "P1", dob: "1985-03-12", sex: "F", zip: "02139" },
    { patient_id: "P2", dob: "1985-03-13", sex: "F", zip: "02139" },
    { patient_id: "P3", dob: "1985-03-14", sex: "F", zip: "02139" },
    { patient_id: "P4", dob: "1999-01-01", sex: "M", zip: "02140" },
  ];
  const { rows: kept, suppressed } = releaseAt(rows, ["dob", "sex", "zip"], { dob: "year", zip: "zip3" }, 3);
  assert.equal(kept.length, 3);
  assert.equal(suppressed, 1);
  assert.equal(kept[0].dob, "1985");
});

test("remediation never makes the attack stronger and never drops more than the budget", () => {
  // 60 synthetic people with distinct birth dates: the naive release is highly re-identifiable.
  const aux = [];
  const rows = [];
  const truth = {};
  for (let i = 0; i < 60; i++) {
    const dob = `19${60 + (i % 30)}-0${1 + (i % 9)}-${String(10 + (i % 18)).padStart(2, "0")}`;
    const zip = i % 2 ? "02139" : "02140";
    const sex = i % 3 ? "F" : "M";
    aux.push({ aux_id: `A${i}`, dob, sex, zip });
    rows.push({ patient_id: `P${i}`, dob, sex, zip });
    truth[`P${i}`] = `A${i}`;
  }
  const qi = ["dob", "sex", "zip"];
  const naive = linkageAttack(rows, aux, qi, truth);
  const fix = remediate(rows, aux, qi, truth, { target: 0.01, minGroup: 5, maxSuppress: 0.02 });
  assert.ok(naive.rate > 0.5, "the naive release should be highly re-identifiable");
  assert.ok(fix.attack.rate <= naive.rate);
  assert.ok(fix.suppressed <= Math.floor(rows.length * 0.02) + 1);
  assert.ok(fix.utility >= 0 && fix.utility <= 1);
  assert.match(fix.utility_note, /Proxy/);
});

test("the attack can return example matches for a replay, up to the requested size", () => {
  const aux = [
    { aux_id: "A1", dob: "1985-03-12", sex: "F", zip: "02139" },
    { aux_id: "A2", dob: "1990-07-01", sex: "M", zip: "02139" },
  ];
  const released = [{ patient_id: "P1", dob: "1985-03-12", sex: "F", zip: "02139" }];
  const result = linkageAttack(released, aux, ["dob", "sex", "zip"], { P1: "A1" }, { sampleSize: 3 });
  assert.equal(result.examples.length, 1);
  assert.equal(result.examples[0].aux_id, "A1");
  assert.deepEqual(result.examples[0].roll, { dob: "1985-03-12", sex: "F", zip: "02139" });
});
