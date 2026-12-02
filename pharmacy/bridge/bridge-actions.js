// What Harbor Street Pharmacy shares with other agent sites. Only the delivery check, and only
// with the clinic that calls it. It reads public information, and nothing about any customer.
import { checkDelivery } from "../data.js";

const CALLERS = ["http://localhost:8081"];

export function registerActions(actions) {
  actions.register({
    name: "check_delivery_area",
    description: "Read only. Check whether the pharmacy delivers to a three-digit ZIP prefix, and how soon. Pass only the first three digits of a ZIP.",
    effect: "read",
    availability: "bridge",
    callerOrigins: CALLERS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["zip3"],
      properties: {
        zip3: { type: "string", minLength: 3, maxLength: 3 },
      },
    },
    execute: (args) => checkDelivery(args.zip3),
  });
}
