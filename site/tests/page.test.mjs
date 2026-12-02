// Tests the page's operations end to end on the synthetic sample. No browser and no model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ReidPage } from "../script.js";

const dataFile = (name) => readFileSync(fileURLToPath(new URL(`../data/${name}`, import.meta.url)), "utf8");

function loadedPage() {
  const page = new ReidPage();
  page.setReference({
    census: JSON.parse(dataFile("census_ma_illustrative.json")),
    auxCsv: dataFile("aux_roll.csv"),
    truth: JSON.parse(dataFile("sample_truth.json")),
  });
  page.loadRows("sample_patients.csv", dataFile("sample_patients.csv"));
  return page;
}

const firstName = dataFile("sample_patients.csv").split("\n")[1].split(",")[1];

test("the sample loads and the state reports it", () => {
  const state = loadedPage().getState();
  assert.equal(state.dataset, "sample_patients.csv");
  assert.equal(state.rows, 10000);
  assert.equal(state.released_candidate, null);
});

test("the disclosure check runs on the page and returns no names", () => {
  const page = loadedPage();
  const result = page.checkDisclosure({ sex: "F", age: 34, zip: "02139", eventDate: "2026-12-03" });
  assert.equal(result.ok, true);
  assert.ok(["high", "medium", "low", "unknown"].includes(result.risk));
  assert.ok(!JSON.stringify(result).includes(firstName));
});

test("the attack reports a rate, and no direct identifier leaves the page", () => {
  const page = loadedPage();
  const result = page.runAttack();
  assert.ok(result.attack.rate > 0.5, `expected a high naive rate, got ${result.attack.rate}`);
  assert.ok(!JSON.stringify(result).includes(firstName));
});

test("release refuses until a fix is applied and the attack is at or below 1%", () => {
  const page = loadedPage();
  page.runAttack();
  const beforeFix = page.releaseCheck();
  assert.equal(beforeFix.ok, false);
  assert.match(beforeFix.reason, /Apply a fix/);
});

test("a fix brings the attack to the target, and undo returns the earlier version", () => {
  const page = loadedPage();
  const fix = page.applyRemediation({ target: 0.01 });
  assert.equal(fix.applied, true);
  assert.equal(fix.achieves_target, true);
  assert.ok(page.lastAttack.rate <= 0.01);
  assert.ok(!JSON.stringify(fix).includes(firstName));

  const undone = page.undoRemediation();
  assert.equal(undone.undone, true);
  assert.equal(page.getState().released_candidate, null);
});

test("undo with no earlier version says so and changes nothing", () => {
  const page = loadedPage();
  const result = page.undoRemediation();
  assert.equal(result.undone, false);
});

test("after a fix, the release is allowed and the file has no names or patient IDs", () => {
  const page = loadedPage();
  page.applyRemediation({ target: 0.01 });
  page.runAttack();
  const released = page.releaseDataset();
  assert.equal(released.ok, true);
  const csv = page.releasedCsv();
  const header = csv.split("\n")[0];
  assert.ok(!header.split(",").includes("name"));
  assert.ok(!header.split(",").includes("patient_id"));
  assert.ok(!csv.includes(firstName));
});

test("the page refuses to act with no dataset loaded", () => {
  const page = new ReidPage();
  assert.throws(() => page.runAttack(), /No dataset is loaded/);
  assert.equal(page.getState().dataset, null);
});
