// Writes synthetic patients and a synthetic auxiliary "voter roll" for the Red Team demo.
// No real person's data is used anywhere. Names, dates and ZIPs are generated.
//
//   node scripts/make_sample_data.mjs
//
// Outputs (all in data/):
//   sample_patients.csv  the dataset the privacy officer releases (10,000 rows)
//   aux_roll.csv         the attacker's public-style data (about 14,000 rows)
//   sample_truth.json    patient_id -> aux_id, used only to score the attack in the demo

import { readFileSync, writeFileSync } from "node:fs";
import { mulberry32 } from "./lib/rng.mjs";

const PATIENTS = 10000;
const OVERLAP = 0.7; // share of patients who also appear in the auxiliary roll
const AUX_EXTRA = 14000;
const TODAY = Date.UTC(2026, 10, 25);

const FIRST = ["Maria", "James", "Linda", "Robert", "Aisha", "Wei", "Priya", "Daniel", "Sofia", "Michael",
  "Grace", "Omar", "Hannah", "Lucas", "Mei", "Samuel", "Nora", "Ethan", "Fatima", "Noah"];
const LAST = ["Smith", "Garcia", "Nguyen", "Brown", "Patel", "Kim", "Okafor", "Murphy", "Rossi", "Silva",
  "Chen", "Haddad", "Johnson", "Lee", "Walsh", "Ortiz", "Novak", "Dubois", "Khan", "Moore"];
const DIAGNOSES = ["hypertension", "type 2 diabetes", "asthma", "pneumonia", "fracture", "migraine", "anemia"];

const census = JSON.parse(readFileSync("data/census_ma_illustrative.json", "utf8"));
const rng = mulberry32(42);

// Build a cumulative table of (zip, sex, band) weights so sampling follows the census shape.
const cells = [];
let running = 0;
for (const [zip, counts] of Object.entries(census.zips)) {
  for (const sex of ["F", "M"]) {
    counts[sex].forEach((count, band) => {
      running += count;
      cells.push({ zip, sex, band, upTo: running });
    });
  }
}
function sampleCell() {
  const pick = rng() * running;
  let lo = 0;
  let hi = cells.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cells[mid].upTo < pick) lo = mid + 1;
    else hi = mid;
  }
  return cells[lo];
}

function person(id) {
  const cell = sampleCell();
  const age = Math.min(95, cell.band * 5 + Math.floor(rng() * 5));
  const dobMs = TODAY - (age * 365.25 + rng() * 365) * 86400000;
  const dob = new Date(dobMs).toISOString().slice(0, 10);
  const name = `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`;
  return { id, name, dob, sex: cell.sex, zip: cell.zip };
}

const patients = [];
for (let i = 1; i <= PATIENTS; i++) {
  const p = person(`P${String(i).padStart(5, "0")}`);
  const admitMs = Date.UTC(2026, 0, 1) + Math.floor(rng() * 330) * 86400000;
  patients.push({
    ...p,
    admit_date: new Date(admitMs).toISOString().slice(0, 10),
    diagnosis: DIAGNOSES[Math.floor(rng() * DIAGNOSES.length)],
  });
}

const aux = [];
const truth = {};
let auxIndex = 0;
for (const p of patients) {
  if (rng() < OVERLAP) {
    auxIndex += 1;
    const aux_id = `A${String(auxIndex).padStart(6, "0")}`;
    aux.push({ aux_id, name: p.name, dob: p.dob, sex: p.sex, zip: p.zip });
    truth[p.id] = aux_id;
  }
}
for (let i = 0; i < AUX_EXTRA; i++) {
  auxIndex += 1;
  const p = person(`X${i}`);
  aux.push({ aux_id: `A${String(auxIndex).padStart(6, "0")}`, name: p.name, dob: p.dob, sex: p.sex, zip: p.zip });
}

const patientCsv = ["patient_id,name,dob,sex,zip,admit_date,diagnosis"]
  .concat(patients.map((p) => [p.id, p.name, p.dob, p.sex, p.zip, p.admit_date, p.diagnosis].join(",")));
const auxCsv = ["aux_id,name,dob,sex,zip"]
  .concat(aux.map((a) => [a.aux_id, a.name, a.dob, a.sex, a.zip].join(",")));

writeFileSync("data/sample_patients.csv", patientCsv.join("\n") + "\n");
writeFileSync("data/aux_roll.csv", auxCsv.join("\n") + "\n");
writeFileSync("data/sample_truth.json", JSON.stringify(truth));
console.log(`Wrote ${patients.length} patients, ${aux.length} auxiliary rows, ${Object.keys(truth).length} true links.`);
