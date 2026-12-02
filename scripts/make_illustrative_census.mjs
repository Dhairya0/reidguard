// Writes an ILLUSTRATIVE census table for Massachusetts ZIPs, so the demo runs offline.
//
// The counts are generated, not measured. They are labelled as such in meta.status, and the
// disclosure check repeats that label in every result. Replace the file with real ACS data
// from scripts/build_census.mjs before using any result for a decision.
//
//   node scripts/make_illustrative_census.mjs

import { writeFileSync, mkdirSync } from "node:fs";
import { mulberry32 } from "./lib/rng.mjs";

const ZIPS = [
  "01002", "01003", "01101", "01103", "01201", "01301", "01453", "01581", "01608", "01702",
  "01805", "01852", "01902", "01960", "02035", "02052", "02108", "02109", "02110", "02111",
  "02113", "02114", "02115", "02116", "02118", "02119", "02120", "02121", "02122", "02124",
  "02125", "02126", "02127", "02128", "02129", "02130", "02134", "02135", "02139", "02140",
  "02141", "02142", "02143", "02144", "02145", "02148", "02149", "02150", "02151", "02152",
  "02155", "02157", "02169", "02171", "02176", "02180", "02184", "02186", "02189", "02190",
  "02210", "02215", "02445", "02446", "02451", "02453", "02460", "02461", "02462", "02465",
];

// Approximate shares of population in each five-year band, 0-4 up to 85+. Illustrative only.
const PYRAMID = [
  0.045, 0.048, 0.050, 0.052, 0.052, 0.054, 0.060, 0.072, 0.080, 0.078,
  0.072, 0.068, 0.066, 0.068, 0.064, 0.056, 0.046, 0.030,
];

const rng = mulberry32(20261126);
const total = PYRAMID.reduce((a, b) => a + b, 0);
const zips = {};
for (const zip of ZIPS) {
  const population = 4000 + Math.floor(rng() * 26000);
  const female = 0.49 + rng() * 0.04;
  const f = [];
  const m = [];
  for (let i = 0; i < PYRAMID.length; i++) {
    const share = PYRAMID[i] / total;
    const jitter = 0.9 + rng() * 0.2;
    f.push(Math.round(population * female * share * jitter));
    m.push(Math.round(population * (1 - female) * share * jitter));
  }
  zips[zip] = { F: f, M: m };
}

const table = {
  meta: {
    state: "MA",
    vintage: "Illustrative counts shaped like ACS 5-year B01001 (not measured)",
    status: "ILLUSTRATIVE: generated for the demo, not Census data",
    generated_by: "scripts/make_illustrative_census.mjs",
  },
  zips,
};

mkdirSync("data", { recursive: true });
writeFileSync("data/census_ma_illustrative.json", JSON.stringify(table));
console.log(`Wrote data/census_ma_illustrative.json with ${ZIPS.length} ZIPs.`);
