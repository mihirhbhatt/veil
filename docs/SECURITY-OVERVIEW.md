# Veil — Security Overview for Organizations

**Audience:** IT/security reviewers evaluating Veil for supervised or personal use, including government-adjacent teams. **Companions:** [`ACCESSIBILITY-AUDIT.md`](ACCESSIBILITY-AUDIT.md) · [`VPAT.md`](VPAT.md) · [`sbom.cyclonedx.json`](sbom.cyclonedx.json) · [`threat-model.md`](threat-model.md)

## What it is

Veil is a free, open-source, **local-first** project with three surfaces sharing one detection engine (`privacy.js`):

1. a **Chrome extension** (Manifest V3) that watches AI-chat message boxes (ChatGPT, Claude, Gemini, Perplexity, Copilot, DeepSeek, Qwen, Meta AI, Grok, Mistral Le Chat, Poe, HuggingChat, Kimi, LMArena, Doubao, You.com, plus user-granted custom domains — including `localhost` for local Ollama UIs over http — see [`SUPPORTED-LLMS.md`](SUPPORTED-LLMS.md)), shows a live badge, pauses risky sends with a masked warning, and can cloak the draft to reversible `[EMAIL_1]`-style tokens before sending;
2. a **web app + CLI/Python skills** (`veil_cli.py`, `skills.py`) for developers and agent workflows;
3. a **static landing page** (`site/`) with a live in-browser demo.

Veil's job is **accidental-disclosure prevention**: catching credentials, payment data, government IDs, contact details, confidential wording, and secrets in attachments *before* they reach a third-party AI service. It is a seatbelt, not a guarantee — see [Limitations](#limitations).

## The no-egress guarantee

- **No network calls.** The extension contains no `fetch`/XHR/WebSocket/analytics. This is asserted by `extension/tests/extension.test.mjs` ("no-network audit") in CI. Verify independently: load unpacked, open DevTools → Network on a chat site, type — nothing leaves the tab.
- **No accounts, no telemetry, no logging of content.** There is no server endpoint to call even if one wanted to.
- **Prompt text never enters storage.** Drafts are analyzed in the tab with a throwaway vault. The reversible vault (original ↔ token) and manual masks live **only in that tab's memory** and are discarded on tab close. Attachment *contents and file names* are likewise never stored (only per-attachment counts/kinds in tab memory). See the storage inventory below for the exact, complete list of what `chrome.storage.local` holds.
- **Shield Mode** goes further: typing happens in an extension-origin page the AI provider cannot read. Content crosses into the page composer only when the user approves the cloaked text; the background worker relays the approval (nonce-tagged) but **stores and logs nothing** — it only increments a counter.

## Data flow (extension)

```text
AI site composer (host page)
  │  keystrokes / file attach-drop-paste (content script, in-tab)
  ▼
Veil engine (privacy.js, local patterns + checksums)
  ├─ badge/panel/warning: labels + tokens only, never raw values on screen
  ├─ cloak → vault (tab memory only) → composer rewritten with tokens
  └─ attachments → local DOCX/PDF/text extraction → same engine → counts only
Settings ──► chrome.storage.local (veilSettings: toggles/modes/domains — no text)
Counters ──► chrome.storage.local (veilStats: counts only)
Background worker: menus, custom-domain script registration, Shield relay counts.
                   It never receives prompt text (context-menu selection text is
                   forwarded straight to the tab's content script, unstored).
```

## Permissions and least privilege

| Permission | Why | Reviewer note |
|------------|-----|---------------|
| `storage` | Save settings + counters on this device | Contents enumerated below; no text, ever. |
| `contextMenus` | Three opt-in right-click actions on supported sites | Selection text goes directly to the tab; not stored/logged. |
| `scripting` | Register content scripts on **user-granted custom domains only** | Dynamic registration is scoped to exactly the granted origins; see `registerCustomScripts` in `src/background.js`. |
| Host permissions (built-in) | The major AI chat front-ends listed in the data-flow section (incl. `huggingface.co/chat/*` path-limited) — full list in `extension/manifest.json` | Never `<all_urls>`. |
| Optional host permissions `https://*/*`, `http://localhost/*`, `http://127.0.0.1/*` | Granted **per exact domain** when a user adds a custom AI site in the popup; `localhost`/`127.0.0.1` entries (local Ollama UIs) are granted over http on that host only | Chrome prompts per domain; removing the domain removes the permission. |
| Web-accessible resources | Shield page + icon, needed for the provider-blind composer iframe | The Shield page itself contains no user data until the user types; it only ever receives masked findings from the parent. |

**Storage inventory (complete):**

- `veilSettings` — booleans/enums typed settings: per-site toggles, warn-before-send, strategy (`tokenize`/`mask`), sensitivity (`basic`/`balanced`/`strict`), attachment-scan toggle, muted finding *types* (e.g. `"EMAIL"`), Shield opt-ins per site, custom domain *hostnames* the user granted, noise-hint dismissal flag. No free text.
- `veilStats` — integer counters: warnings shown, drafts cloaked, flagged attachments, Shield submits, and warning outcomes (redacted/sent-anyway/edited) used solely for the "you often send anyway" hint. No text.

## Detection summary

Pattern- and checksum-based, global (not tied to one country's formats):

- **Credentials (always irreversibly masked, never vaulted):** labelled passwords (EN/DE/ES/PT labels), bearer/API tokens, Stripe/GitHub/GitLab/AWS/Google/Slack/Discord/npm/PyPI key formats, JWTs, chat webhooks, database connection strings, PEM private keys (incl. truncated pastes), generic high-entropy tokens (git SHAs/UUIDs excluded).
- **Identifiers:** emails, worldwide phones, addresses/postal codes (CA/UK/US/DE/IN/…), IBAN (MOD-97), cards (Luhn) + expiry/CVV, government IDs — US SSN-style, Canadian SIN-style, UK NI/NHS, Spanish DNI/NIE, French NIR, Indian PAN/Aadhaar-style, Brazilian CPF, German Steuer-ID (ISO 7064), labelled passport/driver's-licence numbers.
- **Confidential wording:** health/financial/legal-company phrases in English, French, German, Spanish.
- **Network/local:** GPS coordinates, private IPs, internal-TLD URLs, local file paths.
- **Attachments:** DOCX text incl. comments/headers/footnotes/document properties; basic PDF text; plain text. Images and >10 MB files are reported as **unreadable**, never as clean.

## Secure development

- **Zero third-party runtime dependencies** in the extension (platform APIs only, incl. `DecompressionStream`). The Python backend uses the standard library and runs the shared detector in a local Node.js subprocess; prompt text is passed over stdin. The full inventory with SHA-256 hashes is [`sbom.cyclonedx.json`](sbom.cyclonedx.json), regenerable with `python3 scripts/gen-sbom.py`.
- **Automated tests in CI** (`.github/workflows/ci.yml`): engine behavior and backend integration, manifest least-privilege, engine-sync drift check, no-network audit, accessibility assertions, SBOM hash verification.
- **Secrets hygiene by design:** credentials are structurally excluded from the vault by the engine (`[MASKED_CREDENTIAL]`), warnings display masked previews only, and tests assert secrets never appear in outputs or restore paths.
- **Source available:** every line an agency reviewer needs is in this repository; the extension zip is built from the same tree.

## How an organization can adopt it

1. **Pilot unpacked:** distribute `veil-extension.zip` (or the repo's `extension/` folder) with managed instructions (Developer mode → Load unpacked). Pin expectations: no Web Store listing yet.
2. **Verify first:** run the test suites, inspect DevTools Network/Storage during use (nothing to find), and review `src/background.js` + `src/content.js` — the two files that touch permissions and data flow.
3. **Policy pairing:** Veil complements, not replaces, DLP policy. Recommended pairing: user guidance in [`AI-SAFETY-BEST-PRACTICES.md`](AI-SAFETY-BEST-PRACTICES.md) (also as [`AI-Safety-Best-Practices.pdf`](AI-Safety-Best-Practices.pdf)), credential rotation on exposure, and keeping sensitive workflows on approved tools.
4. **Custom domains:** if your organization runs an internal AI gateway, users can grant that exact domain in the popup; consider documenting it in internal guidance.

## Accessibility status

Built to WCAG 2.1 AA / Revised Section 508 targets with automated regression tests; self-assessed VPAT (ACR) and audit in [`VPAT.md`](VPAT.md) / [`ACCESSIBILITY-AUDIT.md`](ACCESSIBILITY-AUDIT.md). Not independently certified — see the limitations recorded there.

## Limitations

- **Prototype, not a certified product.** No SOC 2, ISO 27001, FedRAMP, or Common Criteria claim; no independent security audit has been performed. Detection is pattern-based: unlabeled names, unusual identifier formats, and free-form secrets can be missed, and unrelated text can be flagged. Manual masking exists for the gaps.
- **Best-effort send interception.** AI sites change their DOM often; selectors are centralized, and "Cloak draft" remains the dependable path if a site's send button can't be clicked programmatically.
- **PDF extraction is basic** (no OCR, no custom-font decoding); unreadable files are flagged as such rather than passed.
- **Shield Mode is experimental** — insertion into some composters may need a manual review/send step.
- **No MDM/enterprise deployment tooling yet** (no signed Web Store release, no update channel beyond source). Unpacked installs do not auto-update.
- This overview describes the extension and local surfaces; the optional loopback backend (`server.py`) is for local Ollama/API workflows and is not part of the extension's data flow.

## Reporting

Report defects or security concerns via the repository's GitHub Issues — **without** real sensitive samples (use synthetic values like `test@example.com` or the test card `4111 1111 1111 1111`). Maintainer contact: `mihirhbhatt/veil` on GitHub.
