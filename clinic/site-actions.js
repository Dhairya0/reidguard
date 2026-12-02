// Harbor Health Clinic's operations for its own page's assistant.
export function registerActions(runtime) {
  runtime.register({
    name: "get_clinic_info",
    description: "Read the clinic's opening hours and what it offers. Changes nothing.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({
      name: "Harbor Health Clinic",
      hours: "Mon to Fri 8:30 to 17:30",
      offers: ["repeat prescriptions", "blood pressure checks", "vaccines"],
    }),
  });
}
