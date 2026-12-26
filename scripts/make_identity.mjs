// Signs each site's public agent files with one publisher key, and writes
// <site>/.well-known/agent-identity.json. Run it after every build, because any change to a
// signed file breaks its signature.
//
//   node scripts/make_identity.mjs
//
// The private key is created once, outside this repository, at
//   ../identity-keys/reid-guard-publisher.json
// (relative to the reid-guard folder). Keep that file safe and never commit it. Set
// IDENTITY_KEY_FILE to use another path.

import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const keyFile = process.env.IDENTITY_KEY_FILE || join(root, "..", "identity-keys", "reid-guard-publisher.json");
const PUBLISHER = "ReID Guard demo publisher";
const SITES = ["site", "clinic", "pharmacy"];

const { signedMessage } = await import(pathToFileURL(join(root, "site", "identity.js")).href);

function loadOrCreateKey() {
  if (existsSync(keyFile)) {
    return JSON.parse(readFileSync(keyFile, "utf8"));
  }
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const record = {
    key_id: `rg-${createHash("sha256").update(publicKey.export({ format: "der", type: "spki" })).digest("hex").slice(0, 12)}`,
    private_key_pem: privateKey.export({ format: "pem", type: "pkcs8" }),
    public_jwk: publicKey.export({ format: "jwk" }),
  };
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, JSON.stringify(record, null, 2));
  console.log(`Created a new publisher key at ${keyFile}. Keep it out of the repository.`);
  return record;
}

function sha256Hex(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

const key = loadOrCreateKey();
const privateKey = createPrivateKey(key.private_key_pem);
const publicJwk = { kty: "EC", crv: "P-256", x: key.public_jwk.x, y: key.public_jwk.y };

for (const site of SITES) {
  const siteDir = join(root, site);
  const manifestPath = join(siteDir, "agent-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const network = manifest.networks[0];
  const agents = JSON.parse(readFileSync(join(siteDir, network.hocon.replace(/^\.\//, "")), "utf8")).tools.map((t) => t.name);

  // Every public file an outside caller reads, as the spec's section 3.3 lists them.
  const signedPaths = ["agent-manifest.json", network.hocon.replace(/^\.\//, ""), "links.json"]
    .filter((p) => existsSync(join(siteDir, p)));
  const files = Object.fromEntries(signedPaths.map((p) => [p, sha256Hex(join(siteDir, p))]));

  const message = signedMessage({ publisher: PUBLISHER, keyId: key.key_id, files });
  const signature = sign("sha256", Buffer.from(message), { key: privateKey, dsaEncoding: "ieee-p1363" });

  const identity = {
    protocol: "agent-identity/1",
    publisher: PUBLISHER,
    key_id: key.key_id,
    public_key: publicJwk,
    agents,
    files,
    signature: signature.toString("base64"),
  };
  mkdirSync(join(siteDir, ".well-known"), { recursive: true });
  writeFileSync(join(siteDir, ".well-known", "agent-identity.json"), JSON.stringify(identity, null, 2) + "\n");
  console.log(`Signed ${site}: ${signedPaths.length} files, ${agents.length} agents, key ${key.key_id}.`);
}
