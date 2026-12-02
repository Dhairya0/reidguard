// Disclosure check: how many real people could match the facts an agent is about to send?
//
// Facts: { sex: "F" | "M" | null, age: integer | null, zip: "NNNNN" | null,
//          eventDate: "YYYY-MM-DD" | null }
//
// k is the expected number of people in the census who match every given fact, under an
// independence assumption. It is an estimate, never a guarantee that someone is safe.

import { BANDS, bandIndex, bandLabel, groupLabel, CensusSource } from "./census.js";

export const VERSION = "reid-check/1";

/** Risk bands on k: below 5 is high, 5 to 49 is medium, 50 or more is low. */
export const RISK_CUTOFFS = { high: 5, low: 50 };

/** Default target for a safer rewrite: at least this many people must match. */
export const DEFAULT_TARGET = 50;

// Generalization levels, from most to least specific, with their information loss.
const AGE_LOSS = { exact: 0, band5: 1, band10: 2, none: 3 };
const ZIP_LOSS = { zip5: 0, zip3: 1, none: 2 };
const DATE_LOSS = { exact: 0, month: 1, none: 2 };
const SEX_LOSS = { given: 0, dropped: 1 };

/**
 * Check the input from an agent or a visitor. Returns the facts, or the field that is wrong.
 *
 * @param {object} input The raw facts.
 * @returns {{ok: true, facts: object} | {ok: false, field: string, reason: string}}
 */
export function validateFacts(input) {
  const facts = { sex: null, age: null, zip: null, eventDate: null };
  if (input === null || typeof input !== "object") {
    return { ok: false, field: "facts", reason: "Facts must be an object." };
  }
  if (input.sex != null) {
    if (input.sex !== "F" && input.sex !== "M") {
      return { ok: false, field: "sex", reason: "Sex must be F, M or null." };
    }
    facts.sex = input.sex;
  }
  if (input.age != null) {
    if (!Number.isInteger(input.age) || input.age < 0 || input.age > 115) {
      return { ok: false, field: "age", reason: "Age must be a whole number from 0 to 115." };
    }
    facts.age = input.age;
  }
  if (input.zip != null) {
    if (typeof input.zip !== "string" || !/^\d{5}$/.test(input.zip)) {
      return { ok: false, field: "zip", reason: "ZIP must be five digits." };
    }
    facts.zip = input.zip;
  }
  if (input.eventDate != null) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.eventDate);
    const date = match ? new Date(`${input.eventDate}T00:00:00Z`) : null;
    if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== input.eventDate) {
      return { ok: false, field: "eventDate", reason: "Event date must be a real date as YYYY-MM-DD." };
    }
    facts.eventDate = input.eventDate;
  }
  return { ok: true, facts };
}

/** The fraction of people who share a given event date (uniform over the year assumed). */
function dateFraction(level) {
  if (level === "exact") return 1 / 365;
  if (level === "month") return 1 / 12;
  return 1;
}

/**
 * Expected number of people matching the facts at the given generalization levels.
 *
 * @param {object} facts Validated facts.
 * @param {CensusSource} census The census source.
 * @param {object} levels { age, zip, date, sex } level names.
 * @returns {number} The expected count, before rounding.
 */
export function estimate(facts, census, levels) {
  const sex = levels.sex === "given" ? facts.sex : null;
  const zipLevel = levels.zip === "zip5" ? "zip5" : levels.zip === "zip3" ? "zip3" : "none";
  const counts = census.series({ zipLevel, zip: facts.zip, sex });
  let n;
  if (facts.age == null || levels.age === "none") {
    n = counts.reduce((sum, value) => sum + value, 0);
  } else {
    const band = bandIndex(facts.age);
    if (levels.age === "exact") {
      n = counts[band] / 5;
    } else if (levels.age === "band5") {
      n = counts[band];
    } else {
      const pair = band - (band % 2);
      n = counts[pair] + counts[pair + 1];
    }
  }
  return n * dateFraction(facts.eventDate == null ? "none" : levels.date);
}

/** Information loss of a set of levels. Absent facts cost nothing. */
function lossOf(facts, levels) {
  return (facts.age == null ? 0 : AGE_LOSS[levels.age])
    + (facts.zip == null ? 0 : ZIP_LOSS[levels.zip])
    + (facts.eventDate == null ? 0 : DATE_LOSS[levels.date])
    + (facts.sex == null ? 0 : SEX_LOSS[levels.sex]);
}

/** Every combination of levels that the given facts allow. */
function allLevelSets(facts) {
  const ages = facts.age == null ? ["none"] : Object.keys(AGE_LOSS);
  const zips = facts.zip == null ? ["none"] : Object.keys(ZIP_LOSS);
  const dates = facts.eventDate == null ? ["none"] : Object.keys(DATE_LOSS);
  const sexes = facts.sex == null ? ["dropped"] : Object.keys(SEX_LOSS);
  const sets = [];
  for (const age of ages) for (const zip of zips) for (const date of dates) for (const sex of sexes) {
    sets.push({ age, zip, date, sex });
  }
  return sets;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-03" becomes "3 December 2026". */
function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-12-03" becomes "December 2026". */
function longMonth(iso) {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** Plain words for a set of levels, such as "woman aged 30-34, ZIP 021xx". */
export function describe(facts, levels) {
  const parts = [];
  if (facts.sex == null || levels.sex === "dropped") {
    parts.push("person");
  } else {
    parts.push(facts.sex === "F" ? "woman" : "man");
  }
  if (facts.age != null && levels.age !== "none") {
    const band = bandIndex(facts.age);
    if (levels.age === "exact") parts.push(`aged ${facts.age}`);
    else if (levels.age === "band5") parts.push(`aged ${bandLabel(band)}`);
    else parts.push(`aged ${groupLabel(band)}`);
  }
  if (facts.zip != null && levels.zip !== "none") {
    parts.push(levels.zip === "zip5" ? `ZIP ${facts.zip}` : `ZIP ${facts.zip.slice(0, 3)}xx`);
  }
  if (facts.eventDate != null && levels.date !== "none") {
    parts.push(levels.date === "exact" ? `event on ${longDate(facts.eventDate)}` : `event in ${longMonth(facts.eventDate)}`);
  }
  return parts.join(", ");
}

/**
 * Check a set of facts, and find the cheapest rewrite that reaches the target.
 *
 * @param {object} input Raw facts (see validateFacts).
 * @param {CensusSource} census The census source.
 * @param {{target?: number}} options target: the k a rewrite must reach.
 * @returns {object} The result, as described in the README.
 */
export function checkDisclosure(input, census, options = {}) {
  const checked = validateFacts(input);
  if (!checked.ok) return checked;
  const { facts } = checked;
  const target = options.target ?? DEFAULT_TARGET;
  const assumptions = [
    `Census counts: ${census.meta.vintage || "unknown vintage"}, ${census.meta.state || "unknown state"}, ${census.meta.status || "status unknown"}.`,
    "Facts are treated as independent of each other.",
    "Event dates are assumed to fall uniformly across the year.",
    "Estimates below 1 are reported as 1, because the described person exists.",
  ];

  if (facts.zip != null && !census.hasZip(facts.zip)) {
    // Fail closed: an unknown ZIP is never treated as safe.
    return {
      ok: true,
      version: VERSION,
      risk: "unknown",
      k_estimate: null,
      drivers: [],
      reason: `ZIP ${facts.zip} is not in the census table, so no estimate is given.`,
      rewrite: null,
      assumptions,
    };
  }

  const exact = {
    age: facts.age == null ? "none" : "exact",
    zip: facts.zip == null ? "none" : "zip5",
    date: facts.eventDate == null ? "none" : "exact",
    sex: facts.sex == null ? "dropped" : "given",
  };
  const kNow = Math.max(1, Math.round(estimate(facts, census, exact)));
  const risk = kNow < RISK_CUTOFFS.high ? "high" : kNow < RISK_CUTOFFS.low ? "medium" : "low";
  const drivers = [];
  if (facts.zip != null) drivers.push("zip5");
  if (facts.age != null) drivers.push("exact_age");
  if (facts.eventDate != null) drivers.push("event_date");
  if (facts.sex != null) drivers.push("sex");

  // Search every level set. Keep the least information loss that reaches the target. On a
  // tie, keep the larger k, so the rewrite stays as close to the original as it can.
  const scored = allLevelSets(facts).map((levels) => ({
    levels,
    loss: lossOf(facts, levels),
    k: Math.max(1, Math.round(estimate(facts, census, levels))),
  }));
  scored.sort((a, b) => a.loss - b.loss || b.k - a.k);
  const reaching = scored.find((node) => node.k >= target);
  const chosen = reaching || scored.reduce((best, node) => (node.k > best.k ? node : best));

  // Optional: the nearest candidates the search looked at, for showing the rewrite ladder.
  const candidates = options.explain
    ? scored.slice(0, 12).map((node) => ({
      text: describe(facts, node.levels),
      levels: node.levels,
      loss: node.loss,
      k: node.k,
      reaches_target: node.k >= target,
    }))
    : undefined;

  return {
    ok: true,
    version: VERSION,
    risk,
    k_estimate: kNow,
    drivers,
    reason: null,
    rewrite: {
      text: describe(facts, chosen.levels),
      levels: chosen.levels,
      k_estimate: chosen.k,
      achieves_target: Boolean(reaching),
      target,
      loss: chosen.loss,
    },
    assumptions,
    ...(candidates ? { candidates } : {}),
  };
}

export { CensusSource };
