// Tests the agent identity: the message format, and that the signed files still match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { signedMessage, PROTOCOL } from "../identity.js";

const siteRoot = fileURLToPath(new URL("..", import.meta.url));
const sha = (text) => createHash("sha256").update(text).digest("hex");

test("the signed message is fixed, sorted and includes the protocol, publisher and key", () => {
  const message = signedMessage({
    publisher: "P",
    keyId: "K",
    files: { "b.json": "22", "a.json": "11" },
  });
  assert.equal(message, `${PROTOCOL}\nP\nK\na.json 11\nb.json 22\n`);
});

test("changing one byte of a signed file breaks the signature", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const original = signedMessage({ publisher: "P", keyId: "K", files: { "network.json": sha("{\"a\":1}") } });
  const signature = sign("sha256", Buffer.from(original), { key: privateKey, dsaEncoding: "ieee-p1363" });
  assert.equal(verify("sha256", Buffer.from(original), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature), true);

  const tampered = signedMessage({ publisher: "P", keyId: "K", files: { "network.json": sha("{\"a\":2}") } });
  assert.equal(verify("sha256", Buffer.from(tampered), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature), false);
});

for (const site of ["site", "clinic", "pharmacy"]) {
  test(`${site}: the signed files match their hashes and the signature verifies`, () => {
    const dir = site === "site" ? siteRoot : fileURLToPath(new URL(`../../${site}/`, import.meta.url));
    const identity = JSON.parse(readFileSync(`${dir}.well-known/agent-identity.json`, "utf8"));
    for (const [path, expected] of Object.entries(identity.files)) {
      assert.equal(sha(readFileSync(`${dir}${path}`)), expected, `${path} changed since it was signed`);
    }
    const key = createPublicKey({ key: identity.public_key, format: "jwk" });
    const message = signedMessage({ publisher: identity.publisher, keyId: identity.key_id, files: identity.files });
    const ok = verify("sha256", Buffer.from(message), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(identity.signature, "base64"));
    assert.equal(ok, true);
  });
}
