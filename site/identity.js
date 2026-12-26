// The message that an agent identity signs. Shared by the signing script (Node) and the
// conformance page (browser), so both build exactly the same bytes.
//
// The signature covers a fixed text: the protocol name, the publisher, the key id, and one
// line per signed file, "path sha256hex", sorted by path. Change any file, and the hashes change.

export const PROTOCOL = "agent-identity/1";

export function signedMessage({ publisher, keyId, files }) {
  const lines = Object.keys(files).sort().map((path) => `${path} ${files[path]}`);
  return [PROTOCOL, publisher, keyId, ...lines].join("\n") + "\n";
}
