// Census lookups for the disclosure check.
//
// A table has this shape:
//   {
//     meta: { state: "MA", vintage: "ACS 2022 5-year", status: "..." },
//     zips: { "02139": { F: [18 counts], M: [18 counts] }, ... }
//   }
// Each array holds counts for 18 five-year age bands: 0-4, 5-9, ..., 80-84, 85+.

export const BANDS = 18;

/** The index of the five-year band that holds an age. */
export function bandIndex(age) {
  return Math.min(Math.floor(age / 5), BANDS - 1);
}

/** A readable label for a five-year band, such as "30-34" or "85+". */
export function bandLabel(index) {
  return index === BANDS - 1 ? "85+" : `${index * 5}-${index * 5 + 4}`;
}

/** A readable label for a ten-year group of two five-year bands, such as "30-39". */
export function groupLabel(index) {
  const group = Math.floor(index / 2);
  return group === BANDS / 2 - 1 ? "80+" : `${group * 10}-${group * 10 + 9}`;
}

export class CensusSource {
  /**
   * @param {object} table A census table with zips and meta, as described above.
   */
  constructor(table) {
    if (!table || typeof table.zips !== "object" || table.zips === null) {
      throw new Error("census table needs a zips object");
    }
    this.table = table;
    this.meta = table.meta || {};
    this.zipKeys = Object.keys(table.zips);
  }

  /** True when the table has counts for this five-digit ZIP. */
  hasZip(zip) {
    return Object.hasOwn(this.table.zips, zip);
  }

  /**
   * Sum the age-band counts for a geography and sex.
   *
   * @param {object} geo { zipLevel: "zip5" | "zip3" | "none", zip: string, sex: "F" | "M" | null }
   * @returns {number[]} 18 counts, one per age band.
   */
  series({ zipLevel = "none", zip = null, sex = null } = {}) {
    const out = new Array(BANDS).fill(0);
    const keys = zipLevel === "zip5"
      ? [zip]
      : zipLevel === "zip3"
        ? this.zipKeys.filter((key) => key.startsWith(zip.slice(0, 3)))
        : this.zipKeys;
    for (const key of keys) {
      const counts = this.table.zips[key];
      if (!counts) continue;
      const parts = sex === "F" ? [counts.F] : sex === "M" ? [counts.M] : [counts.F, counts.M];
      for (const part of parts) {
        for (let i = 0; i < BANDS; i++) out[i] += part[i];
      }
    }
    return out;
  }
}
