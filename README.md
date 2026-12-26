# ReID Guard

An open agentic website that tells you how many real people could match the facts a request is about to share, and red-teams a dataset for re-identification. It runs entirely in the visitor's browser. Built for the Open Agentic Web Challenge (Cognizant).

## What is here

| Path | What it is |
| --- | --- |
| `packages/reid-check/` | The engine: disclosure check, quasi-identifier discovery, linkage attack, remediation, aggregates guard. Pure ES modules, no dependencies. |
| `site/` | The website: the page, the agent network (`reid_guard.hocon`, built to `reid_guard.network.json`), the site actions, the action bridge other sites call, and the browser runtime. |
| `site/data/` | Census table, synthetic patients, synthetic auxiliary roll, and the truth map used to score the demo attack. |
| `scripts/` | Data builders: illustrative census, synthetic sample data, and the real ACS census builder. |
| `clinic/` | Harbor Health Clinic: a peer site. Its assistant asks ReID Guard for a privacy check, then asks the pharmacy. |
| `pharmacy/` | Harbor Street Pharmacy: a peer site. It shares one read action, the delivery check, with the clinic only. |
| `site/conformance.html` | Runs the three automatic spec checks and lists the four manual ones. |
| `TESTING.md` | Step-by-step sheet for the four manual checks. Record results there. |
| `skill/` | The agentify-website skill's build, serve and partner-check scripts, with the runtime and templates they need. Copied unchanged from the challenge repo. |

## Run it

Requires Node.js 22 or newer.

```powershell
npm test                 # 29 tests: engine and page operations
npm run check            # the skill's strict check of the network and manifest
node skill/scripts/serve_site.mjs site --port 8080
```

Then open http://localhost:8080/. The disclosure check and the Red Team panel work with no key. The chat needs an AI provider key in **AI model settings**; the page says so.

To check it as another site sees it:

```powershell
node skill/scripts/check_partner.mjs http://localhost:8080/reid_guard --origin http://localhost:8081
```

## What the checks do

- **Disclosure check.** Given sex, exact age, five-digit ZIP and an event date, it estimates how many people in the census table match all of them, and rates the risk (below 5 high, 5 to 49 medium, 50 or more low). It then searches the generalization levels for the least loss that reaches a target count, and returns that rewrite. An unknown ZIP fails closed.
- **Red Team.** Profiles the dataset, ranks quasi-identifier sets by uniqueness, links released rows to the auxiliary roll on dob, sex and ZIP, and searches generalization and suppression for the least loss that brings the re-identification rate to the target.
- **Guard.** Every result that leaves the page or the bridge passes `aggregatesOnly()`. It blocks any direct-identifier value and any whole row. The release file drops names and patient IDs.

## Data

- `site/data/census_ma.json` holds Census Bureau ACS 2022 5-year estimates (Table B01001, by ZIP code tabulation area), built by `scripts/build_census.mjs` with a free key. It covers 539 Massachusetts ZCTAs and totals about 6.98 million people. Margins of error are not included.
- `site/data/census_ma_illustrative.json` was removed from the site. `data/census_ma_illustrative.json` remains, and it's only for offline rebuilds.

## Limits

- The disclosure estimate assumes fields are independent and event dates are uniform across the year. It is an estimate, not a guarantee that a person is safe, and results never say "safe".
- The clinic and pharmacy demo sites that would show the peer flow on other origins are not built yet. `check_partner.mjs` confirms the network is callable from another origin.
- The `<reid-guard>` drop-in and the `reid-check` npm release are not built yet.
- The live chat, with a real provider key, was not run in this environment.
- Remediation on the sample drops the birth date entirely. Birth year plus ZIP still single out too many people at the 1% target, and the search reports that result honestly.

## Regenerate the data

```powershell
npm run data
```

Output is deterministic (seeded), so the same files come out every time.

## License

MIT. See [LICENSE](LICENSE). The copied runtime is Apache-2.0 (see the Licences section above).

## Licences

- ReID Guard's own code and data: MIT (see [LICENSE](LICENSE)).
- `skill/` and the copies of `runtime/` in `site/`, `clinic/` and `pharmacy/` come from Cognizant's agentic-web repository and are Apache-2.0 (see `skill/runtime/LICENSE.txt`). They are copied unchanged.
