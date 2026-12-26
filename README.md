# Veil — private AI workspace + local agent skills (MVP)

Veil is a local-first chat prototype with a backend skill API and CLI for agent/command-line workflows, plus a Chrome extension ([`extension/`](extension/)) and landing page ([`site/`](site/)). It scans text, replaces detected sensitive values with protected representations, and supports authorized restoration of tokenized values. All surfaces use the shared JavaScript detection engine. It is an original prototype and is not affiliated with AgentCloak.

## Quick start: CLI and browser

For a visual walkthrough, open the [CLI and browser guide](site/get-started.html).

Use synthetic data when testing. The CLI needs Python, Node.js (version 20 or newer), and the local Veil server; the extension needs Chrome but does not require the server, Node.js, or Ollama. Ensure `node` is on the server's PATH.

### CLI on Windows

1. In PowerShell, clone the repository in a folder of your choice and enter it:

   ```powershell
   git clone https://github.com/mihirhbhatt/veil.git
   cd .\veil
   ```

   If you already cloned or downloaded Veil, open PowerShell in that folder instead.

2. Start the server and leave it running:

   ```powershell
   python .\server.py
   ```

   The server listens on `127.0.0.1:8000` by default.

3. Open a second PowerShell window in the same Veil folder and cloak a sample:

   ```powershell
   'Email morgan@example.test' | python .\veil_cli.py cloak --format text
   ```

   Expected stdout: `Email [EMAIL_1]`. When tokenization creates a vault, its ID is printed separately to stderr.

4. Integrate the CLI or `veil.cloak` skill into your agent workflow, review the output, and send **only the cloaked text** to the model. Veil does not automatically intercept requests from arbitrary agents. See [Backend skills and CLI](#backend-skills-and-cli) for JSON output, strategies, and restoration.

### Chrome extension

1. Open `chrome://extensions`, enable **Developer mode**, and select **Load unpacked**.
2. Select the `extension` folder inside your cloned or downloaded Veil folder, then open or reload a supported chat site such as ChatGPT.
3. Open the Veil extension popup, enable **Watch this site** and **Warn before I send**, and choose **Strict** sensitivity. In the default **Balanced** mode, email and phone findings show on the badge but do not interrupt sending.
4. Type the synthetic sample `Email morgan@example.test` in the chat composer and press Enter. The expected warning offers **Cloak draft, keep editing**; select it and check that the draft contains `[EMAIL_1]` before sending.

Use **Cloak current draft** in the popup or **Cloak draft** in the Veil panel as an alternative. For other sites, add the domain in the popup, grant the requested permission, and reload the tab. Site-specific interception is best effort, and a site may read text typed into its composer before it is sent. See [Chrome extension](#chrome-extension) for supported sites and limitations.

Veil uses heuristic detection and can miss sensitive information. Review the cloaked output and manually protect anything missed; it is not a guarantee that a prompt is safe to share.

## Run locally with Ollama

1. Install and start [Ollama](https://ollama.com/) on the same computer.
2. Pull a small model, for example:

   ```bash
   ollama pull llama3.2:3b
   ```

3. In this directory, run:

   ```bash
   python3 server.py
   ```

4. Open `http://127.0.0.1:8000`.

The server binds to loopback by default and has no third-party Python dependencies. Non-loopback binds are refused except in demo mode, which disables model and skill execution. The web chat keeps its alias map in the browser tab and sends only sanitized conversation messages to the local server. Local responses also use a Host allowlist, same-origin checks, CSP, and security headers.

## Backend skills and CLI

The backend exposes a local skill registry at `GET /api/skills` and a generic invocation endpoint at `POST /api/skills/run`. The schemas can be consumed by a local agent harness; the CLI is a convenience client. Inspect and cloak run the shared `privacy.js` detector in a local Node.js subprocess, with input passed via stdin. If Node.js or the detector is unavailable, the operation fails without returning unprotected text.

Available skills:

- `veil.inspect` — detect patterns and return types/offsets, not matched values.
- `veil.cloak` — tokenize, mask, or one-way hash detected values. `tokenize` returns an opaque `vault_id` when reversible values are present. Detected credentials are always irreversibly masked.
- `veil.uncloak` — restore tokenized values from the server's short-lived in-memory vault. Disabled unless a separate random `VEIL_UNCLOAK_TOKEN` of at least 32 characters is configured.
- `veil.audit` — list metadata-only operations; no prompt text or original values are logged.

Examples (pipe sensitive text through stdin rather than putting it in shell history or process arguments):

```bash
python3 veil_cli.py skills
python3 veil_cli.py examples
python3 veil_cli.py security-check
printf 'Email Alex at alex@example.test' | python3 veil_cli.py inspect
printf 'Email Alex at alex@example.test' | python3 veil_cli.py cloak --manual Alex
```

The API registry includes examples in each skill schema. Full workflows are also available at `GET /api/skills/examples` or with `python3 veil_cli.py examples`. Values passed using `--manual` are command-line arguments and may be visible in shell history or to local processes.

### Example workflow: cloak before a model call

Use only synthetic data in examples. For real text, pipe through stdin rather than placing it in shell history or process arguments:

```bash
printf 'Email Morgan at morgan@example.test' | python3 veil_cli.py cloak --manual Morgan
```

Example response (the `vault_id` is random):

```json
{
  "safe_text": "Email [CUSTOM_1] at [EMAIL_1]",
  "strategy": "tokenize",
  "vault_id": "<opaque-vault-id>",
  "findings": [
    {"type": "CUSTOM", "label": "Manually selected", "token": "[CUSTOM_1]"},
    {"type": "EMAIL", "label": "Email", "token": "[EMAIL_1]"}
  ],
  "counts": {"CUSTOM": 1, "EMAIL": 1}
}
```

For an agent workflow, keep `vault_id` in the local orchestrator's state and give the model **only** `safe_text`. Do not send the original text, vault map, or uncloak token to the model. `mask` is irreversible; `hash` emits a one-way HMAC tag.

### Example workflow: inspect, then cloak

`inspect` returns categories and offsets, not the matched values. For example, it can flag one email and one address without echoing either value. Names without a recognizable label still need `--manual` in the CLI/backend skill.

```bash
printf 'Email Morgan at morgan@example.test near 125 King Street' | python3 veil_cli.py inspect
printf 'Email Morgan at morgan@example.test near 125 King Street' | python3 veil_cli.py cloak --manual Morgan
```

### Example workflow: authorized restore

After a trusted operator reviews the model response, the local server can restore known tokens from that same vault. This fails if the server restarted, the vault expired, the token is missing, or approval is denied:

```bash
printf 'Please reply to [EMAIL_1]' | python3 veil_cli.py uncloak --vault-id '<opaque-vault-id>' --confirm
```

`cloak` prints JSON containing `safe_text`, an opaque `vault_id`, and finding labels. The original-to-token map is kept in backend process memory for 30 minutes by default and is not written to disk. `mask` and `hash` do not create a reversible vault.

### Controlled restoration

Uncloak is intentionally disabled by default. To enable it, set a long random token in the local server's environment, and provide the same token to the trusted operator's CLI process. Do **not** place this token in an agent prompt, model context, or untrusted skill configuration.

```bash
export VEIL_UNCLOAK_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
python3 server.py
```

Use the same value in the trusted operator's shell when running the CLI; store it in an OS secret manager for regular use. The server rejects configured values shorter than 32 characters.

After a human reviews the result, restore it with the matching vault ID:

```bash
printf 'Reply with [EMAIL_1]' | python3 veil_cli.py uncloak --vault-id 'the-vault-id' --confirm
```

`--confirm` is a deliberate CLI acknowledgement; the separate server-side token is the actual API authorization. Do not give that token to the model or an untrusted harness. If the server restarts or the vault expires, the mapping is discarded.

The CLI uses `http://127.0.0.1:8000` by default and refuses remote endpoints unless explicitly allowed. Use `VEIL_SKILL_URL` or `--endpoint` to choose a server; only use `--allow-remote` when you intentionally trust that endpoint with raw skill input.

## Security and compliance readiness checks

While the server is running, run:

```bash
python3 veil_cli.py security-check
python3 veil_cli.py security-check --format json
```

The same report is available in the app at `/security.html` and as JSON at `GET /api/security/checks`. It checks listener mode, request-origin/host controls, configured browser headers, uncloak-token strength, vault retention, provider mode, and known program gaps. It also maps readiness gaps for PIPEDA/PHIPA, SOC 2 Type II, ISO/IEC 27001:2022 (including Amd 1:2024), GDPR, PCI DSS v4.0.1, and HIPAA. It deliberately reports `PROTOTYPE_ONLY` with blockers for mixed-data commercial use; this is a configuration self-check, not SAST/DAST, a penetration test, a PIA, or a compliance certificate. The browser checklist offers manual applicability, gap, and evidence-status tracking saved only in that browser; it is self-reported, unverified, and stores no evidence files. See the [framework matrix](docs/compliance-frameworks.md) for scope notes and official references.

The shipped readiness checklist is scoped to a **single-user local app (browser UI on a loopback server; no native installer yet) / Canada / mixed-data** profile — that checklist is Canada-specific, but the product, extension and detection engine are global. Read the project-specific [Canadian compliance readiness checklist](docs/compliance-readiness-canada.md), [framework matrix](docs/compliance-frameworks.md), and [threat model](docs/threat-model.md) before a pilot. The checklist calls out PIPEDA/PHIPA applicability and separate payment-card requirements as items for qualified privacy/legal review.

## Optional API mode for chat

The chat provider adapter can use an OpenAI-compatible API. Configure it in the local server's environment; the key is not stored in browser storage.

```bash
PROVIDER=openai_compatible \
OPENAI_BASE_URL=https://api.openai.com/v1 \
OPENAI_MODEL=gpt-4o-mini \
OPENAI_API_KEY='your-key' \
python3 server.py
```

The browser sends sanitized chat history to this local server, which forwards it to the configured provider. Remote models receive sanitized text, but detection can miss data and identity may be inferred from context.

## Chrome extension

[`extension/`](extension/) brings the same `privacy.js` engine into AI chat
tabs. It watches the message box on ChatGPT, Claude, Gemini, Perplexity,
Microsoft Copilot, DeepSeek, Qwen, Meta AI, Grok, Mistral Le Chat, Poe,
HuggingChat, Kimi, LMArena, Doubao, You.com — and any other AI site you
grant permission for from the popup (including a localhost Ollama UI) —
shows a live badge, and pauses the send with a warning if the draft
contains known sensitive patterns, scaled by sensitivity mode (Basic /
Balanced / Strict) with per-type muting. It also scans attached
Word/PDF/text files on-device before you send, and offers an experimental
Shield Mode: a private composer the AI provider can't read, from which only
approved, cloaked text is inserted. Cloaking replaces values with
`[EMAIL_1]`-style tokens first (credentials are always permanently masked,
as everywhere in Veil). Replies can be restored in-tab from the session
vault, and any selection can be manually masked, mirroring the web app.

```text
chrome://extensions → Developer mode → Load unpacked → select extension/
```

There is no Chrome Web Store listing yet; unpacked install from source is
the supported path. Host access is limited to the built-in supported
sites plus any custom domain you explicitly grant; attachment scanning
reads DOCX (incl. comments/metadata) and simple PDFs locally — images
can't be read and are flagged as such rather than passed as clean. The
vault and manual masks live only in tab memory. Site DOM changes
can break a selector — they are centralized in `src/content.js` (`SITES`),
and “Cloak draft” (without auto-send) is always available as a fallback if
clicking a site's send button programmatically fails. Full tour, privacy
posture and development notes: [`extension/README.md`](extension/README.md).

`extension/src/privacy.js` is a byte-identical synced copy of the root
`privacy.js` — edit the root file, then run
`node extension/scripts/sync-engine.mjs` (the extension test fails on drift).

## Accessibility & compliance

The extension's interface is built to WCAG 2.1 AA / Revised Section 508
targets: fully keyboard-operable, visible focus everywhere, programmatic
labels on every control, and a screen-reader-friendly modal warning
(escapable focus trap, focus restored on close). Contrast, labelling,
focus visibility, and dialog semantics are covered by automated tests in
`extension/tests/extension.test.mjs` (CI). For organizations and
government agencies:

- [Accessibility Conformance Report (VPAT)](docs/VPAT.md) and the
  [accessibility audit](docs/ACCESSIBILITY-AUDIT.md) — self-assessed
  WCAG 2.1 AA / Section 508 (not independently certified).
- [Security overview](docs/SECURITY-OVERVIEW.md) — data flow,
  permissions, storage inventory, secure development, adoption guidance.
- [Software Bill of Materials](docs/sbom.cyclonedx.json) — CycloneDX with
  SHA-256 hashes; regenerate with `python3 scripts/gen-sbom.py`. Inventoried
  files must use LF line endings so their hashes match Git checkouts.
- [Supported LLMs](docs/SUPPORTED-LLMS.md) — how model families map to
  the chat hosts Veil watches by default, and how to cover the rest.
- [AI Safety — Best Practices](docs/AI-SAFETY-BEST-PRACTICES.md) —
  practical guidance on using AI tools without leaking sensitive data.

## Landing page

[`site/`](site/) is a self-contained GitHub Pages site for the extension —
hero, a live cloak demo running the real engine inline, detection limits,
comparison, trust/permissions and install steps. It makes no third-party
requests. The demo engine is inlined between `VEIL_ENGINE` markers by the
same sync script above, so the page always demonstrates the shipped engine.

To publish: merge `site/` and `.github/workflows/pages.yml`, then in repo
**Settings → Pages** choose **GitHub Actions** as the source. For this
repository (named `veil`) the page is served at
`https://mihirhbhatt.github.io/veil/`; the popup/welcome links assume that
URL and the `mihirhbhatt/veil` repo path — update them if you fork/rename.

## What the MVP detects

Common personal and professional email addresses, phone numbers across North America and internationally (+country-code and 0-prefixed formats), street-address patterns in US/Canadian and European/Latin formats, postal codes (Canadian and UK standalone; US ZIP, Indian PIN and German PLZ when labelled), MOD-97-valid IBANs, and possible government-ID patterns across regions — US SSN-style, Canadian SIN-style, UK National Insurance/NHS, Spanish DNI/NIE, French NIR, Indian PAN/Aadhaar-style and Brazilian CPF (checksum-gated where a public checksum exists; pattern matches, not proof of an issued ID). The app also detects names with labels such as `Name:` or `First name:`, and digits explicitly labeled as account numbers. It attempts to protect repeated occurrences of those detected names and account numbers in the same prompt. Card checks cover Luhn-valid numbers, explicitly labeled card numbers, labeled expiry dates, and labeled CVV/CVC security codes. Labeled numbers may contain spaces or hyphens; other account formats require manual selection.

Credential heuristics cover password (including German, Spanish and Portuguese labels), API key, token and secret key assignments (including common environment-variable names); bearer tokens; selected GitHub, AWS and `sk-` key formats; and complete PEM private-key blocks. Card security codes are treated as credentials. Pattern matching is heuristic, not verification of an issued identifier or credential. Unlabeled names and custom values should be passed with `--manual` or manually masked in the chat.

Detected credentials are replaced with `[MASKED_CREDENTIAL]` in chat and in all backend cloak strategies, including `tokenize` and `hash`; they are not added to the alias map and cannot be restored by Veil. Other detected values retain their chosen protection strategy. If a manual selection overlaps a detected credential, the whole overlapping selection is irreversibly masked. Veil's chat still displays the original draft locally in its session history.

## Important limitations

This remains a prototype, not a compliance or security certification. The new checks make gaps visible; they do not eliminate them. Detection is imperfect; it may miss credentials, names, account numbers, card details, email formats, and repeated values that differ from a detected value. It can also flag unrelated text. Review the outbound preview and manually mask anything missed; manual masks are reversible aliases, not irreversible credential masks. Backend vaults and audit events are process-memory only; a local process with the uncloak secret can restore tokenized values. No files/images, streaming, durable tamper-evident audit, OpenTelemetry export, SSO/RBAC, signed release pipeline, or native desktop installer are included yet. (The extension intercepts sends on supported AI sites on a best-effort basis — site editors differ, so “cloak draft” remains the dependable path.)

The hosted preview disables model calls and backend skill execution. Use synthetic sample text there; run Veil on your own device for local testing.

## Tests

```bash
node tests/privacy.test.js
python3 -m unittest discover -s tests
node extension/tests/extension.test.mjs   # manifest, engine sync, no-network audit
```
