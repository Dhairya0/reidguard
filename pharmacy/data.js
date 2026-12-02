// Harbor Street Pharmacy: the data behind the page, the actions and the bridge.
// Synthetic, for the demo. Delivery areas are keyed by the three-digit ZIP prefix.

export const PHARMACY = {
  name: "Harbor Street Pharmacy",
  hours: "Mon to Fri 8:00 to 20:00, Sat 9:00 to 17:00, closed Sun",
  areas: [
    { prefix: "021", name: "Cambridge, Boston North", eta: "Next day" },
    { prefix: "022", name: "Boston Downtown", eta: "Next day" },
    { prefix: "024", name: "Lexington, Waltham", eta: "2 days" },
  ],
};

/** The area that covers a three-digit ZIP prefix, or null. */
export function deliveryFor(prefix) {
  return PHARMACY.areas.find((a) => a.prefix === prefix) || null;
}

/** The answer the delivery check gives: covered or not, and how soon. */
export function checkDelivery(prefix) {
  const area = deliveryFor(prefix);
  return area
    ? { covered: true, area: area.name, eta: area.eta }
    : { covered: false, reason: "No delivery to this ZIP prefix. Customers can collect at the counter." };
}
