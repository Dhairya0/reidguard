// ReID Guard page state. No DOM here, so the same code runs in the page, in the action
// bridge and in Node tests. Every result passes through the aggregates guard before it can
// leave this module, so the agent never receives a direct identifier or a whole row.

import {
  CensusSource, parseCsv, profile, findQuasiIdentifiers, linkageAttack, releaseAt, remediate,
  checkDisclosure, aggregatesOnly, forbiddenValues, LEVELS,
} from "./vendor/reid-check/index.js";

/** The columns the attacker can know from a public roll. */
const ATTACKER_COLUMNS = ["dob", "sex", "zip"];

/** Columns that are removed from any released file. */
const RELEASE_DROP = /^(patient_id|name)$/;

export class ReidPage {
  constructor() {
    this.census = null;
    this.aux = null;
    this.truth = null;
    this.raw = null;
    this.profiled = null;
    this.forbidden = new Set();
    this.dataset = null;
    this.history = [];
    this.lastAttack = null;
    this.version = 0;
  }

  /**
   * Load the reference data: the census table, the attacker's auxiliary roll and the truth map.
   *
   * @param {{census: object, auxCsv: string, truth: object}} reference Raw JSON and CSV text.
   */
  setReference({ census, auxCsv, truth }) {
    this.census = new CensusSource(census);
    this.aux = parseCsv(auxCsv).rows;
    this.truth = truth;
  }

  /** Replace the working dataset with a new one. Resets history and the last attack. */
  loadRows(name, csvText) {
    const { columns, rows } = parseCsv(csvText);
    this.profiled = profile(rows, columns);
    this.forbidden = forbiddenValues(rows, this.profiled);
    this.raw = { name, columns, rows };
    this.dataset = { name, rows, levels: null, suppressed: 0 };
    this.history = [];
    this.lastAttack = null;
    this.version += 1;
    return this.out({ ok: true, name, rows: rows.length, columns: columns.length, version: this.version });
  }

  /** The guard, applied to every result before it leaves the page. */
  out(value) {
    return aggregatesOnly(value, this.forbidden);
  }

  /** Columns the attack may use: the attacker's columns that this dataset has. */
  attackColumns() {
    return ATTACKER_COLUMNS.filter((c) => this.raw.columns.includes(c));
  }

  /** The current state, as plain data. Changes nothing. */
  getState() {
    if (!this.raw) {
      return this.out({ dataset: null, message: "No dataset is loaded. Load the sample to start." });
    }
    return this.out({
      dataset: this.raw.name,
      rows: this.raw.rows.length,
      version: this.version,
      released_candidate: this.dataset.levels ? { levels: this.dataset.levels, suppressed: this.dataset.suppressed } : null,
      fix_versions_available: this.history.length,
      last_attack: this.lastAttack,
    });
  }

  /** Coverage of the disclosure check: the census source and the states it covers. */
  getCoverage() {
    return this.out({
      census: {
        state: this.census ? this.census.meta.state : null,
        vintage: this.census ? this.census.meta.vintage : null,
        status: this.census ? this.census.meta.status : null,
        zip_count: this.census ? this.census.zipKeys.length : 0,
      },
      attributes: ["sex", "age (exact or five-year band)", "ZIP (exact or three-digit)", "event date (exact or month)"],
      limits: ["Massachusetts ZIPs in the table only", "Fields are assumed independent"],
    });
  }

  /** Check the facts an agent wants to share. Read only. */
  checkDisclosure(args) {
    if (!this.census) throw new Error("The census table is not loaded.");
    const target = args.target ?? undefined;
    return this.out(checkDisclosure({
      sex: args.sex ?? null,
      age: args.age ?? null,
      zip: args.zip ?? null,
      eventDate: args.eventDate ?? null,
    }, this.census, { ...(target === undefined ? {} : { target }), explain: Boolean(args.explain) }));
  }

  /**
   * How many people share each exact age in a ZIP, by five-year band. For the page's chart only.
   * Not an action: the agent never sees it.
   */
  ageProfile({ zip, sex = null }) {
    if (!this.census) throw new Error("The census table is not loaded.");
    if (!this.census.hasZip(zip)) return { ok: false, reason: `ZIP ${zip} is not in the table.` };
    const counts = this.census.series({ zipLevel: "zip5", zip, sex });
    return { ok: true, zip, sex, bands: counts.map((count) => Math.round(count / 5)) };
  }

  /**
   * Example matches from the last attack, for the replay on the page. Shows patient IDs, so it
   * is for the visitor's own screen only. The agent has no access to it.
   */
  replayExamples(sampleSize = 4) {
    this.requireDataset();
    const result = linkageAttack(this.dataset.rows, this.aux, this.attackColumns(), this.truth, { sampleSize });
    return result.examples;
  }

  /** Summaries of each column: distinct values and whether it names a person directly. */
  profileDataset() {
    this.requireDataset();
    return this.out({
      columns: this.profiled.map((c) => ({
        name: c.name,
        distinct: c.distinct,
        direct_identifier: c.direct_identifier,
      })),
    });
  }

  /** The column sets that single out the most rows. Read only. */
  findQuasiIdentifiers() {
    this.requireDataset();
    const top = findQuasiIdentifiers(this.raw.rows, this.profiled, { maxSize: 3, top: 5 });
    return this.out({ sets: top.map((s) => ({ columns: s.columns, uniqueness: round(s.uniqueness) })) });
  }

  /** Attack the current candidate with the auxiliary roll. Read only; keeps the record for the page. */
  runAttack() {
    this.requireDataset();
    const rows = this.dataset.rows;
    const result = linkageAttack(rows, this.aux, this.attackColumns(), this.truth);
    this.lastAttack = { rate: round(result.rate), precision: round(result.precision), unique: result.unique, released: result.released };
    return this.out({ attack: this.lastAttack, columns_attacked: this.attackColumns() });
  }

  /**
   * Find and apply the least damaging fix that meets the target. Saves the previous version.
   * The release is still a candidate until releaseDataset() runs.
   */
  applyRemediation(args = {}) {
    this.requireDataset();
    const target = args.target ?? 0.01;
    const qi = this.attackColumns();
    const plan = remediate(this.raw.rows, this.aux, qi, this.truth, { target });
    const { rows, suppressed } = releaseAt(this.raw.rows, qi, plan.levels, 5);
    this.history.push({ rows: this.dataset.rows, levels: this.dataset.levels, suppressed: this.dataset.suppressed });
    this.dataset = { ...this.dataset, rows, levels: plan.levels, suppressed };
    this.lastAttack = { rate: round(plan.attack.rate), precision: round(plan.attack.precision), unique: plan.attack.unique, released: plan.attack.released };
    this.version += 1;
    return this.out({
      applied: true,
      levels: plan.levels,
      suppressed,
      attack: this.lastAttack,
      achieves_target: plan.achieves_target,
      target,
      utility: plan.utility,
      utility_note: plan.utility_note,
      version: this.version,
    });
  }

  /** Go back to the previous version of the candidate. */
  undoRemediation() {
    this.requireDataset();
    if (this.history.length === 0) {
      return this.out({ undone: false, reason: "There is no earlier version to return to." });
    }
    const previous = this.history.pop();
    this.dataset = { ...this.dataset, ...previous };
    this.lastAttack = null;
    this.version += 1;
    return this.out({ undone: true, levels: previous.levels, version: this.version });
  }

  /** Read only: whether the candidate may be released now, and why not if it may not. */
  releaseCheck() {
    this.requireDataset();
    if (!this.dataset.levels) {
      return this.out({ ok: false, reason: "Apply a fix before release. The raw data still names people." });
    }
    if (!this.lastAttack || this.lastAttack.rate > 0.01) {
      return this.out({ ok: false, reason: "The last attack is above 1%. Apply a fix first." });
    }
    return this.out({ ok: true, rows: this.dataset.rows.length, suppressed: this.dataset.suppressed, levels: this.dataset.levels });
  }

  /**
   * Mark the candidate as released. The file is built on demand by releasedCsv() for the
   * visitor to download. It is never returned to the model.
   */
  releaseDataset() {
    const check = this.releaseCheck();
    if (!check.ok) return check;
    this.released = { rows: check.rows, suppressed: check.suppressed, levels: check.levels };
    return this.out({ ok: true, released: this.released });
  }

  /** The released CSV for the download. Direct identifiers are removed. Not sent to the model. */
  releasedCsv() {
    if (!this.released) throw new Error("Nothing is released yet.");
    const columns = this.raw.columns.filter((c) => !RELEASE_DROP.test(c));
    const lines = [columns.join(",")];
    for (const row of this.dataset.rows) {
      lines.push(columns.map((c) => (String(row[c] ?? "").includes(",") ? `"${row[c]}"` : row[c])).join(","));
    }
    return lines.join("\n") + "\n";
  }

  requireDataset() {
    if (!this.raw) throw new Error("No dataset is loaded. Load the sample first.");
    if (!this.census || !this.aux) throw new Error("The reference data is not loaded.");
  }
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}

/**
 * Fetch the reference data and the synthetic sample, and load them into the page.
 *
 * @param {string} base The folder that holds data/, as a URL.
 * @returns {Promise<object>} The loaded dataset's summary.
 */
export async function loadSample(base) {
  const get = async (path) => {
    const response = await fetch(new URL(path, base));
    if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
    return response;
  };
  const [census, auxCsv, truth, sampleCsv] = await Promise.all([
    get("data/census_ma_illustrative.json").then((r) => r.json()),
    get("data/aux_roll.csv").then((r) => r.text()),
    get("data/sample_truth.json").then((r) => r.json()),
    get("data/sample_patients.csv").then((r) => r.text()),
  ]);
  App.page.setReference({ census, auxCsv, truth });
  return App.page.loadRows("sample_patients.csv", sampleCsv);
}

let sampleLoad = null;

/** Load the sample once, however many callers ask. */
export function ensureSample(base) {
  sampleLoad ??= loadSample(base);
  return sampleLoad;
}

export const App = { page: new ReidPage() };
