// The actions ReID Guard shares with other agent sites, through its action bridge.
// Only the two read-only checks are shared, and both are safe to call from any origin: they
// use public census counts and never touch a dataset in the visitor's page.
//
// The bridge loads this file in a hidden frame on this origin. It has no page, so nothing here
// may read the page or change it when it loads.
import { CensusSource, checkDisclosure, aggregatesOnly } from "../vendor/reid-check/index.js";

const CENSUS_URL = new URL("../data/census_ma_illustrative.json", import.meta.url).href;
let censusPromise = null;

/** Load the census table once per frame. */
function census() {
  censusPromise ??= fetch(CENSUS_URL).then((r) => {
    if (!r.ok) throw new Error(`The census table answered ${r.status}.`);
    return r.json();
  }).then((table) => new CensusSource(table));
  return censusPromise;
}

class BridgeActions {
  /**
   * Every site on the web may call these two reads. Each returns only public-table facts
   * about counts, so the skill's rule for a shared read that shows only public information
   * applies. Writes are not shared.
   */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "check_disclosure",
      description: "Read only. Estimate how many real people match the facts a request would share, give a risk level, and return the least-damaging rewrite. Pass only the facts needed. Never pass a name or an ID.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          sex: { type: "string", enum: ["F", "M"] },
          age: { type: "integer", minimum: 0, maximum: 115 },
          zip: { type: "string", minLength: 5, maxLength: 5 },
          eventDate: { type: "string", format: "date" },
          target: { type: "integer", minimum: 1, maximum: 1000 },
        },
      },
      execute: async (args) => aggregatesOnly(checkDisclosure({
        sex: args.sex ?? null,
        age: args.age ?? null,
        zip: args.zip ?? null,
        eventDate: args.eventDate ?? null,
      }, await census(), args.target === undefined ? {} : { target: args.target })),
    });
    actions.register({
      name: "get_coverage",
      description: "Read which census table, states and fields the disclosure check covers. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const table = await census();
        return {
          census: { state: table.meta.state, vintage: table.meta.vintage, status: table.meta.status, zip_count: table.zipKeys.length },
          attributes: ["sex", "age (exact or five-year band)", "ZIP (exact or three-digit)", "event date (exact or month)"],
        };
      },
    });
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
