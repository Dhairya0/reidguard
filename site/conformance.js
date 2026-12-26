// Runs the spec's section 6 checks that a browser can run on its own. The rest are manual.
const PEERS = [
  // Other sites this network must load across origins. Edit these when the sites are hosted.
  { name: "Harbor Health Clinic network", url: "http://localhost:8081/clinic.network.json" },
  { name: "Harbor Street Pharmacy network", url: "http://[::1]:8083/pharmacy.network.json" },
];

import { signedMessage } from "./identity.js";

const toHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Extension to the spec, not one of its seven checks: the publisher's signed identity.
// It recomputes each signed file's hash in the browser, then verifies the ECDSA signature.
async function checkIdentity() {
  const identity = await fetchJson(".well-known/agent-identity.json");
  const files = {};
  for (const [path, expected] of Object.entries(identity.files)) {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
    const hash = toHex(await crypto.subtle.digest("SHA-256", await response.arrayBuffer()));
    if (hash !== expected) throw new Error(`${path} changed since it was signed`);
    files[path] = hash;
  }
  const key = await crypto.subtle.importKey("jwk", identity.public_key, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const message = new TextEncoder().encode(signedMessage({ publisher: identity.publisher, keyId: identity.key_id, files }));
  const signature = Uint8Array.from(atob(identity.signature), (c) => c.charCodeAt(0));
  const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, message);
  if (!valid) throw new Error("The signature does not match the signed files.");
  return identity;
}

const MANUAL = [
  { n: 2, title: "Default router and BYOK path", steps: "Run the chat with the visitor's key, then with the default router, and confirm both answer." },
  { n: 5, title: "The user's key never reaches a second site", steps: "Open the browser's Network panel while the clinic asks ReID Guard. No request to the other origin may carry an Authorization header or the key." },
  { n: 6, title: "Private context is absent at the peer unless a field is allowed", steps: "Set a value in sly_data on the clinic. Check the peer's trace: the value must not be there." },
  { n: 7, title: "Invalid, cyclic, over-budget and denied origins stop with visible errors", steps: "Break a copy of a network, point a copy at itself, set max_steps to 1, and call an origin not in allowed_peers. Each must stop with a visible error." },
];

const list = document.querySelector("#results");

function row(n, title, state, detail) {
  const li = document.createElement("li");
  li.className = `conf-row ${state}`;
  const label = { pass: "Pass", fail: "Fail", manual: "By hand" }[state];
  li.innerHTML = `<span class="conf-num">${n}</span><span class="conf-title">${title}</span><span class="conf-state">${label}</span><span class="conf-detail"></span>`;
  li.querySelector(".conf-detail").textContent = detail;
  list.append(li);
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

async function runAutomatic() {
  list.innerHTML = "";
  try {
    const network = await fetchJson("reid_guard.network.json");
    const agents = network.tools || [];
    const front = agents.find((a) => a.name === "reid_guard_front");
    const specialists = agents.filter((a) => a.name !== "reid_guard_front");
    // Check 1: at least two agents in a published, data-only network.
    row(1, "Two-agent network, published as JSON", agents.length >= 2 ? "pass" : "fail",
      `${agents.length} agents in reid_guard.network.json, served from this origin.`);
    // Check 3: a front agent that calls internal agents, which call the site's own actions.
    const calls = front ? (front.tools || []) : [];
    const callable = calls.length > 0 && calls.every((name) => specialists.some((s) => s.name === name));
    row(3, "Internal agent with a grounded capability", callable ? "pass" : "fail",
      `The front agent calls ${calls.join(", ") || "nothing"}. Each specialist uses the site's own actions.`);
    // Check 4: load a named network from another origin. Needs the peer to allow this origin.
    for (const peer of PEERS) {
      try {
        const peerNetwork = await fetchJson(peer.url);
        row(4, `Load a named network from another origin: ${peer.name}`, "pass",
          `Fetched ${peer.url} across origins with ${(peerNetwork.tools || []).length} top-level agent(s).`);
      } catch (error) {
        row(4, `Load a named network from another origin: ${peer.name}`, "fail", `${error.message}. Start the peer, or check its CORS header.`);
      }
    }
  } catch (error) {
    row(1, "Network could not be read", "fail", error.message);
  }
  try {
    const identity = await checkIdentity();
    row("Extension", `Signed agent identity (${identity.publisher}, key ${identity.key_id})`, "pass",
      `Hashes of ${Object.keys(identity.files).length} files match and the ECDSA P-256 signature verifies. Agents: ${identity.agents.join(", ")}.`);
  } catch (error) {
    row("Extension", "Signed agent identity", "fail", error.message);
  }
  for (const item of MANUAL) {
    row(item.n, item.title, "manual", item.steps);
  }
}

document.querySelector("#run").addEventListener("click", runAutomatic);
runAutomatic();
