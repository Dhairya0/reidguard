# Manual conformance checks

The spec (MVP profile 0.3, section 6) asks for seven checks. The conformance page at `site/conformance.html` runs three of them automatically. The other four need a browser, a model key, or a running chat. Run them by hand and record the result in the table at the bottom.

## Setup

Start the three sites, each on its own origin. Run each command in its own PowerShell window from the `reid-guard` folder:

```powershell
node skill/scripts/serve_site.mjs site --port 8080 --open-as 127.0.0.1
```

```powershell
node skill/scripts/serve_site.mjs clinic --port 8081 --open-as localhost
```

```powershell
node skill/scripts/serve_site.mjs pharmacy --host ::1 --port 8083
```

Open http://127.0.0.1:8080/conformance.html. Its automatic rows should show Pass. The other four show By hand.

You need an AI provider key for checks 2, 5, 6 and 7. Use a key with a low spending limit. Paste it under **AI model settings** on the ReID Guard page. Delete it afterwards.

## Check 2: default router and BYOK path

1. Open the clinic page with **no key**. The status should say the assistant needs a key.
2. Add your key under **AI model settings**, using **Save and start**.
3. Ask: "What are your opening hours?" The reply should answer from `get_clinic_info`.
4. Record whether the default router or your own key answered.

## Check 5: the user's key never reaches a second site

1. Keep the key saved. Open the browser's Developer Tools, then the **Network** tab.
2. On the clinic page, ask: "Can the pharmacy deliver to ZIP 02139?"
3. Approve the consent cards when they appear.
4. In the Network tab, look at every request to `127.0.0.1:8080` and `[::1]:8083`.
5. Pass if no such request has an `Authorization` header, and the key does not appear in any URL or body. Record the requests you checked.

## Check 6: private context is absent at the peer unless allowed

1. Tell the clinic a made-up patient reference, for example "patient ref 4471".
2. Ask the clinic about delivery to ZIP 02139. The clinic's instructions say not to pass any patient reference.
3. Open the **trace** panel in the clinic's chat, if it is shown. Look for the patient reference in anything sent to ReID Guard or the pharmacy.
4. Pass if the reference appears only in the clinic's own chat, and never in a request to another origin.

## Check 7: invalid, cyclic, over-budget and denied origins stop with visible errors

Run each case on a copy, not the real site:

- **Invalid network.** Delete a closing brace from a copy of `reid_guard.hocon`, then rebuild it. The build must fail with a message.
- **Cycle.** Add `pharmacy` to the pharmacy's own `tools`, then rebuild. The build must report it, or the chat must stop with a visible error.
- **Over budget.** Set `max_steps` to `1` in a copy, then ask a question that needs two steps. The chat must stop and say so.
- **Denied origin.** Remove `http://[::1]:8083` from the clinic's `allowed_peers`, then ask about delivery. The clinic must not call the pharmacy, and must say it cannot.

Put the copies in a temporary folder and delete them afterwards.

## Results

| Check | Result (Pass / Fail) | Date | Notes |
|---|---|---|---|
| 2 Default router and BYOK | | | |
| 5 Key never reaches a second site | | | |
| 6 Private context absent at peer | | | |
| 7 Errors stop visibly | | | |
