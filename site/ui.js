// The page's behaviour. Each control calls the same page method the agent's action calls.
// Rendering is plain DOM and SVG strings, with every value escaped.
import { App, ensureSample } from "./script.js";
import { bandIndex, bandLabel } from "./vendor/reid-check/index.js";

const $ = (selector) => document.querySelector(selector);
const SITE = new URL("./", import.meta.url).href;

const esc = (text) => String(text).replace(/[&<>"']/g, (ch) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
));
const fmt = (n) => Math.round(n).toLocaleString("en-US");
const plural = (n, one, many) => (n === 1 ? one : many);
const pct = (rate) => `${(rate * 100).toFixed(rate < 0.1 ? 2 : 1)}%`;

const RISK = {
  high: { label: "Easily singled out", note: "Few people share these facts." },
  medium: { label: "Narrowed down", note: "A small group shares these facts." },
  low: { label: "Hidden in a crowd", note: "Many people share these facts." },
  unknown: { label: "Not in the table", note: "No estimate is given." },
};

/* ----- 01 The sentence ----- */

const form = $("#sentence");
const dateInput = form.querySelector('input[name="eventDate"]');
const withDate = form.querySelector('input[name="withDate"]');
let pending = null;

function factsFromForm() {
  const f = new FormData(form);
  const zip = (f.get("zip") || "").trim();
  return {
    sex: f.get("sex") || null,
    age: f.get("age") === "" ? null : Number(f.get("age")),
    zip: zip === "" ? null : zip,
    eventDate: withDate.checked && f.get("eventDate") ? f.get("eventDate") : null,
    target: Number(f.get("target")),
    explain: true,
  };
}

function scheduleVerdict() {
  clearTimeout(pending);
  pending = setTimeout(renderSentence, 120);
}

function renderSentence() {
  dateInput.disabled = !withDate.checked;
  if (!App.page.census) return; // the table loads with the sample
  const error = $("#sentence-error");
  const facts = factsFromForm();
  const empty = facts.sex === null && facts.age === null && facts.zip === null && facts.eventDate === null;
  if (empty) {
    error.hidden = true;
    $("#verdict").innerHTML = '<p class="status">Fill in a blank. Try a sex, an age and a ZIP.</p>';
    $("#ladder").innerHTML = "";
    renderPyramid(null);
    return;
  }
  const result = App.page.checkDisclosure(facts);
  if (!result.ok) {
    error.hidden = false;
    error.textContent = result.reason;
    return;
  }
  error.hidden = true;
  renderVerdict(result);
  renderLadder(result);
  renderPyramid(facts);
}

function renderVerdict(r) {
  if (r.risk === "unknown") {
    $("#verdict").innerHTML = `
      <div class="verdict-head"><p class="count">No estimate<small>${esc(r.reason)}</small></p>
      <span class="stamp unknown">${RISK.unknown.label}</span></div>
      <p class="safer">Do not share these facts until the ZIP is checked.</p>`;
    return;
  }
  const k = r.k_estimate;
  const shown = Math.min(k, 100);
  const dots = Array.from({ length: 100 }, (_, i) => `<i class="${i < shown ? "on" : ""}"></i>`).join("");
  const more = k > 100 ? `Each dot is a person. ${fmt(k - 100)} more ${plural(k - 100, "is", "are")} not drawn.` : "Each dot is a person.";
  const rw = r.rewrite;
  const rewrite = rw ? `
    <p class="safer">Say it this way instead:
      <span class="wording">“${esc(rw.text)}”</span>
      <span class="sub">${rw.achieves_target
        ? `matches about ${fmt(rw.k_estimate)} ${plural(rw.k_estimate, "person", "people")}, at or above the ${fmt(rw.target)} target`
        : `matches about ${fmt(rw.k_estimate)}, below the ${fmt(rw.target)} target: no wording reaches it`}</span>
    </p>` : "";
  $("#verdict").innerHTML = `
    <div class="verdict-head">
      <div>
        <p class="count">about ${fmt(k)}<small>${plural(k, "person", "people")} in Massachusetts match every fact you chose</small></p>
        <div class="crowd ${r.risk}" role="img" aria-label="${fmt(k)} matching people, ${shown} drawn">${dots}</div>
        <p class="crowd-note">${more}</p>
      </div>
      <span class="stamp ${r.risk}">${RISK[r.risk].label}</span>
    </div>
    ${rewrite}
    <details class="assump"><summary>What this estimate assumes</summary>
      <ul>${r.assumptions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
    </details>`;
}

function renderLadder(r) {
  const el = $("#ladder");
  if (!r.candidates || !r.rewrite) {
    el.innerHTML = "";
    return;
  }
  const rows = r.candidates.slice(0, 7);
  const maxK = Math.max(...rows.map((c) => c.k), r.rewrite.target, 10);
  const scale = (k) => Math.max(0, Math.min(1, Math.log10(Math.max(k, 1)) / Math.log10(maxK)));
  const bestIndex = rows.findIndex((c) => c.reaches_target);
  const targetAt = (scale(r.rewrite.target) * 100).toFixed(1);
  el.innerHTML = `
    <p class="ladder-title">Rewording ladder</p>
    <ol>${rows.map((c, i) => `
      <li class="${i === bestIndex ? "best" : ""}">
        <span class="txt ${c.reaches_target ? "" : "miss"}">${esc(c.text)}</span>
        <span class="meter" aria-hidden="true"><b style="width:${(scale(c.k) * 100).toFixed(1)}%"></b><span class="target" style="left:${targetAt}%"></span></span>
        <span class="num">about ${fmt(c.k)} · gives up ${c.loss} ${plural(c.loss, "step", "steps")}${i === bestIndex ? " · chosen" : ""}</span>
      </li>`).join("")}
    </ol>
    <p class="note">Log scale. The red tick is the target. Each step gives up detail, so fewer people share the wording.</p>`;
}

function renderPyramid(facts) {
  const el = $("#pyramid");
  const zip = facts && facts.zip;
  const table = App.page.census ? App.page.census.table : null;
  if (!zip || !table || !table.zips[zip]) {
    el.innerHTML = `<figcaption>Population pyramid</figcaption>
      <p class="status">Type a ZIP from the table to see its population by age. Try 02139.</p>`;
    return;
  }
  const { F, M } = table.zips[zip];
  const max = Math.max(...F, ...M, 1);
  const ROW = 17;
  const H = 18 * ROW + 40;
  const mid = 180;
  const reach = 128;
  const band = facts.age == null ? null : bandIndex(facts.age);
  const sexFilter = facts.sex;
  const bars = [];
  for (let i = 17; i >= 0; i--) {
    const y = 30 + (17 - i) * ROW;
    const fw = (F[i] / max) * reach;
    const mw = (M[i] / max) * reach;
    const hot = band === i;
    if (hot) bars.push(`<rect x="0" y="${y - 2}" width="360" height="${ROW}" fill="rgba(178,58,24,0.13)"/>`);
    bars.push(`<rect x="${mid - 22 - fw}" y="${y + 2}" width="${fw.toFixed(1)}" height="${ROW - 6}" fill="#1c1a16" opacity="${sexFilter === "M" ? 0.25 : 1}"/>`);
    bars.push(`<rect x="${mid + 22}" y="${y + 2}" width="${mw.toFixed(1)}" height="${ROW - 6}" fill="#7d7463" opacity="${sexFilter === "F" ? 0.25 : 1}"/>`);
    bars.push(`<text x="${mid}" y="${y + 12}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="11" fill="${hot ? "#b23a18" : "#4d473c"}" font-weight="${hot ? 600 : 400}">${bandLabel(i)}</text>`);
  }
  const ageNote = band == null ? "" : ` Highlighted: age ${facts.age} (${bandLabel(band)}).`;
  el.innerHTML = `
    <figcaption>Population of ZIP ${esc(zip)}, by age and sex</figcaption>
    <svg viewBox="0 0 360 ${H}" role="img" aria-label="Population pyramid for ZIP ${esc(zip)}">
      <text x="${mid - 22}" y="16" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="11" fill="#4d473c">WOMEN</text>
      <text x="${mid + 22}" y="16" font-family="IBM Plex Mono, monospace" font-size="11" fill="#4d473c">MEN</text>
      ${bars.join("")}
    </svg>
    <p class="note" style="font-size:15px;color:#4d473c;margin:8px 0 0">Illustrative counts, five-year bands.${esc(ageNote)}</p>`;
}

form.addEventListener("input", scheduleVerdict);
form.addEventListener("change", scheduleVerdict);
form.addEventListener("submit", (event) => event.preventDefault());

/* ----- 02 The bench ----- */

const bench = { profiled: false, sets: null, baseline: null, lastFix: null };

function ask(title, text, okLabel) {
  const dialog = $("#confirm");
  $("#confirm-title").textContent = title;
  $("#confirm-text").textContent = text;
  $("#confirm-ok").textContent = okLabel;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
  });
}

function progress(state) {
  const released = Boolean(App.page.released);
  const done = {
    load: Boolean(state.dataset),
    profile: bench.profiled,
    attack: Boolean(state.last_attack),
    fix: Boolean(state.released_candidate),
    release: released,
  };
  const order = ["load", "profile", "attack", "fix", "release"];
  let now = order.find((s) => !done[s]);
  document.querySelectorAll("#steps li").forEach((li) => {
    const s = li.dataset.step;
    li.classList.toggle("done", done[s]);
    li.classList.toggle("now", s === now);
  });
}

function renderBench() {
  const state = App.page.getState();
  progress(state);
  const el = $("#bench");
  if (!state.dataset) {
    el.innerHTML = "";
    $("#dataset-status").textContent = "No dataset loaded yet.";
    return;
  }
  const cols = App.page.profileDataset().columns;
  const level = state.released_candidate
    ? `Candidate: birth dates at ${state.released_candidate.levels.dob}, ZIP at ${state.released_candidate.levels.zip}, ${state.released_candidate.suppressed} rows dropped.`
    : "Candidate: the raw file, no fix applied.";
  $("#dataset-status").textContent = `${state.dataset}: ${fmt(state.rows)} rows. ${level}`;

  const chips = `<ul class="chips">${cols.map((c) => `<li class="${c.direct_identifier ? "direct" : ""}">${esc(c.name)}</li>`).join("")}</ul>`;
  const sets = bench.sets ? `
    <div><h3>Weakest column sets</h3>
      <ul class="bars">${bench.sets.map((s) => `
        <li><span class="label">${esc(s.columns.join(" + "))}</span><span class="val">${pct(s.uniqueness)} unique</span>
        <span class="track"><b class="hot" style="width:${(s.uniqueness * 100).toFixed(1)}%"></b></span></li>`).join("")}
      </ul></div>` : "";

  let attack = "";
  const a = state.last_attack;
  if (a) {
    if (bench.baseline === null && !state.released_candidate) bench.baseline = a.rate;
    const before = bench.baseline ?? a.rate;
    attack = `
      <div><h3>The attack</h3>
        <div class="before-after">
          <p class="big-rate ${a.rate <= 0.01 ? "ok" : ""}">${pct(a.rate)}<span style="font-size:18px;font-family:var(--serif);font-weight:400;color:var(--ink-soft)"> of released rows re-identified</span></p>
          <ul class="bars">
            <li><span class="label">Before fix</span><span class="val">${pct(before)}</span><span class="track"><b class="hot" style="width:${(before * 100).toFixed(2)}%"></b></span></li>
            <li><span class="label">Now</span><span class="val">${pct(a.rate)}</span><span class="track"><b class="${a.rate <= 0.01 ? "cool" : "hot"}" style="width:${(a.rate * 100).toFixed(2)}%"></b></span></li>
          </ul>
          <p class="status">${fmt(a.unique)} rows matched exactly one person in the roll. Precision ${pct(a.precision)}. Target: 1%.</p>
        </div></div>`;
    const examples = App.page.replayExamples(4);
    if (examples.length) {
      attack += `
      <div><h3>Replay: how a row was matched</h3>
        <ul class="replays">${examples.map((x) => `
          <li><span class="who">Patient ${esc(x.patient_id)}</span>
            <dl>${Object.keys(x.released).map((c) => `<dt>${esc(c)}</dt><dd>${esc(x.released[c])} ${x.released[c] === x.roll[c] ? "" : `→ ${esc(x.roll[c])}`}</dd>`).join("")}</dl>
            <p class="status" style="margin:8px 0 0">Matched roll record ${esc(x.aux_id)}, the only one that fits.</p></li>`).join("")}
        </ul></div>`;
    }
  }

  let fix = "";
  if (bench.lastFix) {
    const f = bench.lastFix;
    fix = `<div><h3>The fix</h3><p class="fix-summary">Birth dates at <strong>${esc(f.levels.dob)}</strong>, ZIP at <strong>${esc(f.levels.zip)}</strong>, ${fmt(f.suppressed)} rows dropped as too small a group. ${f.achieves_target ? "It reaches the target." : "It does not reach the target."}</p>
      <p class="status">Utility proxy ${f.utility}. ${esc(f.utility_note)}</p></div>`;
  }
  el.innerHTML = `${chips ? `<div><h3>Columns</h3>${chips}</div>` : ""}${sets}${attack}${fix}`;
}

function setStatus(text) {
  $("#dataset-status").textContent = text;
}

function showError(error) {
  $("#bench").innerHTML = `<p class="warn">${esc(error.message)}</p>`;
}

$("#btn-load").addEventListener("click", async () => {
  setStatus("Loading the sample…");
  try {
    await ensureSample(SITE);
    bench.profiled = false;
    bench.sets = null;
    bench.baseline = null;
    bench.lastFix = null;
    renderBench();
  } catch (error) {
    showError(error);
  }
});

$("#btn-find").addEventListener("click", () => {
  try {
    bench.sets = App.page.findQuasiIdentifiers().sets;
    bench.profiled = true;
    renderBench();
  } catch (error) {
    showError(error);
  }
});

$("#btn-attack").addEventListener("click", () => {
  try {
    App.page.runAttack();
    renderBench();
  } catch (error) {
    showError(error);
  }
});

$("#btn-fix").addEventListener("click", async () => {
  try {
    if (!(await ask("Apply the fix to the candidate?", "The page will generalize birth dates and ZIP codes and drop small groups. The earlier version stays available to undo. Nothing is released.", "Apply the fix"))) return;
    bench.lastFix = App.page.applyRemediation({});
    renderBench();
  } catch (error) {
    showError(error);
  }
});

$("#btn-undo").addEventListener("click", () => {
  try {
    App.page.undoRemediation();
    bench.lastFix = null;
    renderBench();
  } catch (error) {
    showError(error);
  }
});

$("#btn-release").addEventListener("click", async () => {
  try {
    const check = App.page.releaseCheck();
    if (!check.ok) {
      $("#bench").insertAdjacentHTML("afterbegin", `<p class="warn">${esc(check.reason)}</p>`);
      return;
    }
    if (!(await ask("Release this file for download?", `${fmt(check.rows)} rows, with names and patient IDs removed. It is downloaded to your computer and cannot be recalled from this page.`, "Release the file"))) return;
    App.page.releaseDataset();
    const blob = new Blob([App.page.releasedCsv()], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "reid_guard_release.csv";
    link.click();
    URL.revokeObjectURL(url);
    renderBench();
  } catch (error) {
    showError(error);
  }
});

/* ----- 03 Coverage ----- */

function renderCoverage() {
  if (!App.page.census) return;
  const c = App.page.getCoverage();
  $("#coverage").innerHTML = `
    <dl>
      <dt>Table</dt><dd>${esc(c.census.vintage)}, ${esc(c.census.state)}, ${fmt(c.census.zip_count)} ZIP codes</dd>
      <dt>Facts it can use</dt><dd>${c.attributes.map(esc).join(", ")}</dd>
      <dt>Limits</dt><dd>${c.limits.map(esc).join("; ")}</dd>
    </dl>
    <p class="badge">${esc(c.census.status)}</p>`;
}

/* ----- Boot ----- */

ensureSample(SITE)
  .then(() => {
    renderSentence();
    renderBench();
    renderCoverage();
  })
  .catch((error) => setStatus(`The sample could not load: ${error.message}`));
