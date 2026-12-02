// Red Team: profile a dataset, find quasi-identifiers, attack it with an auxiliary dataset,
// and search for the least damaging generalization that meets a risk target.
//
// Pure functions over arrays of row objects. No I/O, no DOM. The page runs them in a worker
// or on the main thread; the agent sees only the aggregates they return.

/** Columns whose name says they identify a person directly. They are removed, never kept. */
export const DIRECT_IDENTIFIER = /(^|_)(name|mrn|phone|email|ssn|address|patient_id|aux_id)($|_)/i;

// Generalization levels, most specific first. Index is the information loss.
export const LEVELS = {
  dob: ["exact", "month", "year", "none"],
  zip: ["exact", "zip3", "none"],
};

/** Parse simple CSV (commas, optional double quotes, first line is the header). */
export function parseCsv(text) {
  const lines = text.replace(/\r/g, "").split("\n").filter((line) => line.length > 0);
  if (lines.length === 0) throw new Error("The file is empty.");
  const split = (line) => {
    const cells = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') quoted = !quoted;
      else if (ch === "," && !quoted) { cells.push(cell); cell = ""; }
      else cell += ch;
    }
    cells.push(cell);
    return cells;
  };
  const columns = split(lines[0]).map((c) => c.trim());
  const rows = lines.slice(1).map((line) => {
    const cells = split(line);
    const row = {};
    columns.forEach((col, i) => { row[col] = (cells[i] ?? "").trim(); });
    return row;
  });
  return { columns, rows };
}

/** Column facts: distinct values, and whether the column names a direct identifier. */
export function profile(rows, columns) {
  return columns.map((name) => {
    const distinct = new Set(rows.map((r) => r[name])).size;
    return {
      name,
      distinct,
      distinct_ratio: rows.length ? distinct / rows.length : 0,
      direct_identifier: DIRECT_IDENTIFIER.test(name),
    };
  });
}

/** Columns the attack may combine: not direct identifiers, and not unique on their own. */
export function quasiCandidates(profiled) {
  return profiled
    .filter((c) => !c.direct_identifier && c.distinct > 2 && c.distinct_ratio < 0.95)
    .map((c) => c.name);
}

/** Share of rows whose combination of values on these columns is unique in the data. */
export function uniqueness(rows, cols) {
  if (rows.length === 0) return 0;
  const counts = new Map();
  const keys = rows.map((r) => JSON.stringify(cols.map((c) => r[c])));
  for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
  let unique = 0;
  for (const key of keys) if (counts.get(key) === 1) unique += 1;
  return unique / rows.length;
}

/** Combinations of up to maxSize candidate columns, ranked by how many rows they single out. */
export function findQuasiIdentifiers(rows, profiled, { maxSize = 3, top = 5 } = {}) {
  const candidates = quasiCandidates(profiled);
  const sets = [];
  const walk = (start, chosen) => {
    if (chosen.length > 0) sets.push(chosen.slice());
    if (chosen.length === maxSize) return;
    for (let i = start; i < candidates.length; i++) {
      chosen.push(candidates[i]);
      walk(i + 1, chosen);
      chosen.pop();
    }
  };
  walk(0, []);
  return sets
    .map((cols) => ({ columns: cols, uniqueness: uniqueness(rows, cols) }))
    .sort((a, b) => b.uniqueness - a.uniqueness || a.columns.length - b.columns.length)
    .slice(0, top);
}

/** Apply a generalization level to one value. */
export function generalize(column, value, level) {
  if (level === "none") return "*";
  if (column === "dob") {
    if (level === "month") return value.slice(0, 7);
    if (level === "year") return value.slice(0, 4);
    return value;
  }
  if (column === "zip") {
    if (level === "zip3") return `${value.slice(0, 3)}xx`;
    return value;
  }
  return value;
}

/** Does a released (possibly generalized) value fit a raw value from the auxiliary data? */
function fits(column, released, raw) {
  if (released === "*") return true;
  if (column === "dob") {
    if (released.length === 4) return raw.slice(0, 4) === released;
    if (released.length === 7) return raw.slice(0, 7) === released;
    return raw === released;
  }
  if (column === "zip" && released.endsWith("xx")) {
    return raw.slice(0, 3) === released.slice(0, 3);
  }
  return raw === released;
}

/**
 * Link released rows to auxiliary records on the quasi-identifiers.
 *
 * A released row counts as re-identified when exactly one auxiliary record fits it and
 * that record is the true person. Scoring uses the truth map, which exists only in the demo.
 *
 * @param {object[]} released Rows as released (direct identifiers removed, values possibly generalized).
 * @param {object[]} aux Auxiliary rows with an aux_id and the same quasi-identifier columns.
 * @param {string[]} qi The quasi-identifier columns.
 * @param {object} truth patient_id -> aux_id for scoring. Rows missing from it are never correct.
 * @returns {{rate: number, precision: number, unique: number, correct: number, released: number}}
 */
export function linkageAttack(released, aux, qi, truth, options = {}) {
  const sampleSize = options.sampleSize ?? 0;
  const examples = [];
  const zipCol = qi.includes("zip") ? "zip" : null;
  // Blocking: index the auxiliary rows by ZIP (exact or three-digit prefix) and sex, so each
  // released row is compared only with rows that could fit it. Sex is never generalized.
  const sexed = qi.includes("sex");
  const exactIndex = new Map();
  const prefixIndex = new Map();
  for (const a of aux) {
    const sexKey = sexed ? a.sex : "";
    const exactKey = `${a.zip}|${sexKey}`;
    const prefixKey = `${a.zip.slice(0, 3)}|${sexKey}`;
    if (!exactIndex.has(exactKey)) exactIndex.set(exactKey, []);
    if (!prefixIndex.has(prefixKey)) prefixIndex.set(prefixKey, []);
    exactIndex.get(exactKey).push(a);
    prefixIndex.get(prefixKey).push(a);
  }
  let unique = 0;
  let correct = 0;
  for (const row of released) {
    let pool = aux;
    if (zipCol && row.zip !== "*") {
      const sexKey = sexed ? row.sex : "";
      // A ZIP is "NNNNN" (exact) or "NNNxx" (prefix); each has its own index.
      const index = row.zip.endsWith("xx") ? prefixIndex : exactIndex;
      const key = `${row.zip.endsWith("xx") ? row.zip.slice(0, 3) : row.zip}|${sexKey}`;
      pool = index.get(key) || [];
    }
    let matches = 0;
    let found = null;
    for (const a of pool) {
      if (qi.every((c) => fits(c, row[c], a[c]))) {
        matches += 1;
        found = a;
        if (matches > 1) break;
      }
    }
    if (matches === 1) {
      unique += 1;
      if (truth[row.patient_id] === found.aux_id) {
        correct += 1;
        if (examples.length < sampleSize) {
          examples.push({
            patient_id: row.patient_id,
            aux_id: found.aux_id,
            released: Object.fromEntries(qi.map((c) => [c, row[c]])),
            roll: Object.fromEntries(qi.map((c) => [c, found[c]])),
          });
        }
      }
    }
  }
  return {
    rate: released.length ? correct / released.length : 0,
    precision: unique ? correct / unique : 0,
    unique,
    correct,
    released: released.length,
    examples,
  };
}

/**
 * Generalize every row to one set of levels, then drop rows in small groups.
 *
 * @returns {{rows: object[], suppressed: number}} The released rows and how many were dropped.
 */
export function releaseAt(rows, qi, levels, minGroup) {
  const generalized = rows.map((r) => {
    const out = { ...r };
    for (const col of ["dob", "zip"]) {
      if (out[col] !== undefined && levels[col]) out[col] = generalize(col, r[col], levels[col]);
    }
    return out;
  });
  const groups = new Map();
  const keyOf = (r) => JSON.stringify(qi.map((c) => r[c]));
  for (const r of generalized) groups.set(keyOf(r), (groups.get(keyOf(r)) || 0) + 1);
  const kept = generalized.filter((r) => groups.get(keyOf(r)) >= minGroup);
  return { rows: kept, suppressed: generalized.length - kept.length };
}

/**
 * Search generalization levels for the least information loss that meets the risk target.
 *
 * @param {object[]} rows Rows to protect, with patient_id for scoring.
 * @param {object[]} aux Auxiliary rows.
 * @param {string[]} qi Quasi-identifier columns to protect.
 * @param {object} truth patient_id -> aux_id.
 * @param {{target?: number, minGroup?: number, maxSuppress?: number}} options
 *   target: the re-identification rate to reach (default 0.01). minGroup: smallest group kept (default 5).
 *   maxSuppress: most rows that may be dropped, as a share (default 0.02).
 * @returns {object} The chosen levels, the attack result after the fix, utility and the search summary.
 */
export function remediate(rows, aux, qi, truth, options = {}) {
  const target = options.target ?? 0.01;
  const minGroup = options.minGroup ?? 5;
  const maxSuppress = options.maxSuppress ?? 0.02;
  const dobOptions = qi.includes("dob") ? LEVELS.dob : ["exact"];
  const zipOptions = qi.includes("zip") ? LEVELS.zip : ["exact"];
  const candidates = [];
  for (const dob of dobOptions) {
    for (const zip of zipOptions) {
      const levels = { dob, zip };
      const { rows: kept, suppressed } = releaseAt(rows, qi, levels, minGroup);
      const suppressShare = suppressed / rows.length;
      if (suppressShare > maxSuppress) continue;
      const attack = linkageAttack(kept, aux, qi, truth);
      const loss = LEVELS.dob.indexOf(dob) / 3 + LEVELS.zip.indexOf(zip) / 2 + suppressShare;
      candidates.push({ levels, attack, suppressed, loss });
    }
  }
  candidates.sort((a, b) => a.loss - b.loss || a.attack.rate - b.attack.rate);
  const passing = candidates.find((c) => c.attack.rate <= target);
  const chosen = passing || candidates.reduce((best, c) => (c.attack.rate < best.attack.rate ? c : best), candidates[0]);
  const infoLoss = (LEVELS.dob.indexOf(chosen.levels.dob) / 3 + LEVELS.zip.indexOf(chosen.levels.zip) / 2) / 2;
  const suppressShare = chosen.suppressed / rows.length;
  return {
    levels: chosen.levels,
    suppressed: chosen.suppressed,
    attack: chosen.attack,
    achieves_target: Boolean(passing),
    target,
    // A proxy, not a model-based utility: it counts dropped rows and generalization only.
    utility: Math.round((1 - (0.5 * suppressShare + 0.5 * infoLoss)) * 1000) / 1000,
    utility_note: "Proxy: 1 minus the average of dropped-row share and generalization loss.",
    searched: candidates.length,
  };
}
