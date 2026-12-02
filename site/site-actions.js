// Registers ReID Guard's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps one method of App.page. Business rules stay in the page module and the
// engine; this file only describes the operations and their effects.

import { App, loadSample } from "./script.js";

const NO_DATA = { ok: false, reason: "No dataset is loaded. Ask the visitor to load the sample first." };
const BASE = new URL("./", import.meta.url).href;

/** Describes the operations as actions the agents can call. */
class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getSiteState());
    actions.register(SiteActions.getCoverage());
    actions.register(SiteActions.checkDisclosure());
    actions.register(SiteActions.loadSampleDataset());
    actions.register(SiteActions.profileDataset());
    actions.register(SiteActions.findQuasiIdentifiers());
    actions.register(SiteActions.runAttack());
    actions.register(SiteActions.applyRemediation());
    actions.register(SiteActions.undoRemediation());
    actions.register(SiteActions.releaseDataset());
  }

  static getSiteState() {
    return {
      name: "get_site_state",
      description: "Read the dataset loaded on this page, its version, the candidate release and the last attack result. Changes nothing. Call it before answering about the loaded dataset.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static getCoverage() {
    return {
      name: "get_coverage",
      description: "Read which census table, states and fields the disclosure check covers. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getCoverage(),
    };
  }

  static checkDisclosure() {
    return {
      name: "check_disclosure",
      description: "Read only. Estimate how many real people match the facts an agent is about to share, give a risk level, and return the least-damaging rewrite that reaches the target. Give only the facts the request needs. Never pass a name or an ID.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          sex: { type: "string", enum: ["F", "M"], description: "F or M, if known." },
          age: { type: "integer", minimum: 0, maximum: 115, description: "Exact age in whole years, if known." },
          zip: { type: "string", minLength: 5, maxLength: 5, description: "Five-digit ZIP, if known." },
          eventDate: { type: "string", format: "date", description: "Exact event date as YYYY-MM-DD, if known." },
          target: { type: "integer", minimum: 1, maximum: 1000, description: "The number of people a rewrite must match. Default 50." },
        },
      },
      execute: (args) => App.page.checkDisclosure(args),
    };
  }

  static loadSampleDataset() {
    return {
      name: "load_sample_dataset",
      description: "Load the synthetic sample hospital dataset (10,000 made-up patients) into the page, replacing any dataset already loaded. Use it when the visitor asks to test the sample or no dataset is loaded.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => loadSample(BASE),
    };
  }

  static profileDataset() {
    return {
      name: "profile_dataset",
      description: "Read the column names, how many distinct values each has, and which columns name a person directly. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => (App.page.raw ? App.page.profileDataset() : NO_DATA),
    };
  }

  static findQuasiIdentifiers() {
    return {
      name: "find_quasi_identifiers",
      description: "Read the column sets that single out the most rows in the loaded dataset, ranked by uniqueness. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => (App.page.raw ? App.page.findQuasiIdentifiers() : NO_DATA),
    };
  }

  static runAttack() {
    return {
      name: "run_attack",
      description: "Read only. Link the current candidate release to the attacker's public-style roll on dob, sex and ZIP. Returns the re-identification rate and precision. Changes nothing in the data.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => (App.page.raw ? App.page.runAttack() : NO_DATA),
    };
  }

  static applyRemediation() {
    return {
      name: "apply_remediation",
      description: "Find and apply the least damaging generalization and suppression that brings the re-identification rate to the target. Creates a new candidate version; the earlier one stays available to undo. Nothing is released by this call.",
      // "irreversible" makes the runtime ask the visitor first. This changes the candidate.
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          target: { type: "number", minimum: 0.0001, maximum: 0.5, description: "Target re-identification rate. Default 0.01 (1%)." },
        },
      },
      execute: (args) => (App.page.raw ? App.page.applyRemediation(args) : NO_DATA),
    };
  }

  static undoRemediation() {
    return {
      name: "undo_remediation",
      description: "Return the candidate to its previous version. Changes nothing outside this page.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => (App.page.raw ? App.page.undoRemediation() : NO_DATA),
    };
  }

  static releaseDataset() {
    return {
      name: "release_dataset",
      description: "Release the current candidate for download as a CSV with names and IDs removed. Refuses unless a fix was applied and the last attack is at or below 1%. The visitor confirms first.",
      // "irreversible" makes the runtime ask the visitor first. A release leaves the page.
      effect: "irreversible",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => (App.page.raw ? App.page.releaseDataset() : NO_DATA),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
