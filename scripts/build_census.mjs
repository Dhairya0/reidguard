// Builds the census table from the Census Bureau's ACS 5-year API, Table B01001 (Sex by Age).
//
// STATUS: not yet run against the live API. The Census API redirects requests without a key
// to a "missing key" page, which is why it failed in the build environment. Get a free key
// from the Census Bureau, set CENSUS_KEY in your shell, and run this script once. Then check
// two ZIPs against data.census.gov.
//
//   $env:CENSUS_KEY = "your-key"   (PowerShell)
//
//   node scripts/build_census.mjs --year 2022
//
// Writes site/data/census_ma.json (and the same file under data/ for the scripts). Each ZIP
// gets 18 five-year age bands per sex, the shape the disclosure check reads.

import { writeFileSync, mkdirSync } from "node:fs";

const yearArg = process.argv.indexOf("--year");
const YEAR = yearArg > -1 ? process.argv[yearArg + 1] : "2022";
const API = `https://api.census.gov/data/${YEAR}/acs/acs5`;

// B01001 male and female variables, mapped to the 18 five-year bands (0-4 ... 85+).
// Male variables run 003 to 025; female variables are the same ages offset by 24 (027 to 049).
// Some Census buckets are wider or narrower than five years, so they are summed.
const MALE_BANDS = [
  ["003"], ["004"], ["005"], ["006", "007"], ["008", "009", "010"], ["011"], ["012"], ["013"], ["014"],
  ["015"], ["016"], ["017"], ["018", "019"], ["020", "021"], ["022"], ["023"], ["024"], ["025"],
];
const OFFSET = 24;

function variables() {
  const ids = new Set(["B01001_001E"]);
  for (const band of MALE_BANDS) {
    for (const id of band) {
      ids.add(`B01001_${id}E`);
      ids.add(`B01001_${String(Number(id) + OFFSET).padStart(3, "0")}E`);
    }
  }
  return [...ids];
}

async function fetchAll() {
  const vars = variables();
  // Request in chunks, because the API limits how many variables one call may ask for.
  const rows = {};
  for (let i = 0; i < vars.length; i += 40) {
    const chunk = vars.slice(i, i + 40);
    // The Census API needs a free key. Set CENSUS_KEY in your shell; never write it into a file.
    const key = process.env.CENSUS_KEY ? `&key=${encodeURIComponent(process.env.CENSUS_KEY)}` : "";
    const url = `${API}?get=NAME,${chunk.join(",")}&for=zip%20code%20tabulation%20area:*${key}`;
    const response = await fetch(url, { redirect: "follow" });
    // The URL holds CENSUS_KEY, so it is never printed.
    if (!response.ok) throw new Error(`Census API answered ${response.status}. Check CENSUS_KEY.`);
    const text = await response.text();
    if (!text.trimStart().startsWith("[")) {
      // The API answers with an HTML error page for a missing or inactive key.
      const plain = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
      throw new Error(`The Census API did not return data. Check CENSUS_KEY (a new key can take a few minutes to activate). Response: ${plain}`);
    }
    const [header, ...body] = JSON.parse(text);
    for (const line of body) {
      const zip = line[header.indexOf("zip code tabulation area")];
      rows[zip] ??= {};
      header.forEach((name, col) => { rows[zip][name] = line[col]; });
    }
  }
  return rows;
}

function bandsFor(row, sex) {
  const offset = sex === "F" ? OFFSET : 0;
  return MALE_BANDS.map((ids) => ids.reduce((sum, id) => {
    const key = `B01001_${String(Number(id) + offset).padStart(3, "0")}E`;
    return sum + Number(row[key] || 0);
  }, 0));
}

const raw = await fetchAll();
const zips = {};
for (const [zip, row] of Object.entries(raw)) {
  // Massachusetts ZCTAs fall in 01001 to 02791. This is a range check, not an official boundary.
  if (!/^0[12]\d{3}$/.test(zip) || Number(zip) < 1001 || Number(zip) > 2791) continue;
  zips[zip] = { F: bandsFor(row, "F"), M: bandsFor(row, "M") };
}

const table = {
  meta: {
    state: "MA",
    vintage: `ACS ${YEAR} 5-year, Table B01001 (Sex by Age), ZCTA`,
    status: "Census Bureau estimates. Margins of error are not included.",
    generated_by: "scripts/build_census.mjs",
  },
  zips,
};

mkdirSync("data", { recursive: true });
writeFileSync("data/census_ma.json", JSON.stringify(table));
console.log(`Wrote data/census_ma.json with ${Object.keys(zips).length} ZIPs for ACS ${YEAR}.`);
console.log("Copy it to site/data/ and point script.js at it, replacing census_ma_illustrative.json.");
