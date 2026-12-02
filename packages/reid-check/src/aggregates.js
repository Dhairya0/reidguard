// The guard between the data and the agent. Every tool result passes through it.
//
// The model may see numbers, short labels and column names. It must never see a value from
// a direct-identifier column (name, patient_id and similar), and it must never see a whole row.

/**
 * Throw if a value would carry a row or a direct identifier out of the data.
 *
 * @param {*} value The result about to go to the model.
 * @param {Set<string>} forbidden Exact values from direct-identifier columns.
 * @returns {*} The same value, when it is safe.
 * @throws {Error} When a forbidden value or a whole row is found.
 */
export function aggregatesOnly(value, forbidden = new Set()) {
  const walk = (node, path) => {
    if (node === null || node === undefined) return;
    if (typeof node === "number" || typeof node === "boolean") return;
    if (typeof node === "string") {
      if (forbidden.has(node)) {
        throw new Error(`Blocked: ${path} holds a direct identifier value.`);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${path}[${i}]`));
      return;
    }
    if (typeof node === "object") {
      // A row has every column of the dataset as keys. Results never look like that.
      const keys = Object.keys(node);
      if (keys.length > 12 && keys.every((k) => typeof node[k] === "string")) {
        throw new Error(`Blocked: ${path} looks like a whole data row.`);
      }
      for (const key of keys) walk(node[key], path ? `${path}.${key}` : key);
      return;
    }
    throw new Error(`Blocked: ${path} has an unsupported type.`);
  };
  walk(value, "");
  return value;
}

/** The raw values that must never leave the page: every direct-identifier cell. */
export function forbiddenValues(rows, profiled) {
  const direct = profiled.filter((c) => c.direct_identifier).map((c) => c.name);
  const values = new Set();
  for (const row of rows) {
    for (const col of direct) {
      if (row[col]) values.add(row[col]);
    }
  }
  return values;
}
