// Harbor Street Pharmacy's operations for its own page's assistant.
import { PHARMACY, checkDelivery } from "./data.js";

export function registerActions(runtime) {
  runtime.register({
    name: "get_site_state",
    description: "Read the pharmacy's opening hours and the areas it delivers to. Changes nothing.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({
      name: PHARMACY.name,
      hours: PHARMACY.hours,
      areas: PHARMACY.areas.map((a) => ({ area: a.name, zip_prefix: a.prefix, eta: a.eta })),
    }),
  });
  runtime.register({
    name: "check_delivery_area",
    description: "Read only. Check whether the pharmacy delivers to a three-digit ZIP prefix, and how soon. Pass only the first three digits of a ZIP.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["zip3"],
      properties: {
        zip3: { type: "string", minLength: 3, maxLength: 3, description: "The first three digits of a ZIP code." },
      },
    },
    execute: (args) => checkDelivery(args.zip3),
  });
}


