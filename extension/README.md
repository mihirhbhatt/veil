# Veil for Chrome — cloak sensitive data before AI

The Veil web app (`../privacy.js`, used in the browser tab) as a browser
extension. It watches the message box on supported AI chat sites, detects
sensitive patterns **locally in the tab**, and — if you try to send them —
pauses with a warning and offers to cloak the draft first:

| Original | Model receives |
| --- | --- |
| `morgan.reyes@example.test` | `[EMAIL_1]` |
| `125 King Street West` | `[ADDRESS_1]` |
| `4111 1111 1111 1111` | `[CARD_1]` |
| `Morgan Reyes` (selected manually) | `[CUSTOM_1]` |
| `password="…"` / `api_key=…` / `Bearer …` | `[MASKED_CREDENTIAL]` — permanently, never stored |

Tokens can be restored from a model reply using the **Restore** tool in the
Veil panel — in the same tab only. The web app, CLI (`veil.cloak` /
`veil.inspect` / `veil.uncloak` / `veil.audit`), and this extension all run
the same detection engine.

## Install (unpacked, for now)

1. Clone/download this repo and unzip it if needed.
2. Open `chrome://extensions` → enable **Developer mode**.
3. **Load unpacked** → select this `extension/` folder.
4. Open ChatGPT, Claude, Gemini, Perplexity, Copilot, DeepSeek, Qwen, Meta AI, Grok
   or another built-in AI chat and type an email
   address — a Veil badge appears above the message box. Press Enter to see
   the pre-send warning.

`veil-extension.zip` at the repo root is this folder zipped (manifest at
the zip root), ready to unzip and load. A Chrome Web Store listing is not published yet;
several fields in `src/popup.js` / `src/welcome.html` (store/landing links)
assume the repo `mihirhbhatt/veil` — update them if you fork under another name.

## Supported sites

ChatGPT (`chatgpt.com`, `chat.openai.com`), Claude (`claude.ai`), Gemini
(`gemini.google.com`), Perplexity (`perplexity.ai`), Microsoft Copilot
(`copilot.microsoft.com`), DeepSeek (`chat.deepseek.com`), Qwen
(`chat.qwen.ai`), Meta AI (`meta.ai`), Grok (`grok.com`), Mistral Le Chat
(`lechat.mistral.ai`), Poe (`poe.com`), HuggingChat (`huggingface.co/chat`),
Kimi (`kimi.com`), LMArena (`lmarena.ai`), Doubao (`doubao.com`), and
You.com (`you.com`) — plus any other AI chat site you add yourself. See
[`../docs/SUPPORTED-LLMS.md`](../docs/SUPPORTED-LLMS.md) for how model
families map to these hosts (one front-end covers many models; open-weight
models are reached via these chats, multi-model front-ends, or Ollama).
Built-in sites are granted up front; a custom domain is added from the popup,
which asks Chrome for permission for *that exact domain only* (optional host
permission, never `<all_urls>`), and Veil then registers its content scripts
for that domain. Reload the tab after adding one. For a **local Ollama UI**
(e.g. Open WebUI served on `localhost:3000`), add `localhost` (or
`127.0.0.1`) as a custom domain — it is granted over plain http on that host
(all ports). Ollama itself has no website to watch; through Veil's web app,
prompts are cloaked before they reach Ollama's local API instead.

Sites rename their DOM often. Selectors live in one place (`SITES` in
`src/content.js`, primary first with fallbacks, plus a generic
largest-visible-composer fallback). If a site breaks, update that entry.

## How it works

- **Badge** — a small pill anchored above the composer shows
  `Veil`, `Veil · no known patterns`, or `Veil · N found`, updating as you type.
- **Pre-send warning** — pressing Enter or the site's Send button with
  findings pauses the send (capture-phase interception) and lists labels +
  tokens only, never raw values. Choices: *Cloak & send*, *Cloak draft*,
  *Send original anyway*, *Keep editing*. Veil stops an automatic send if
  the composer rejects the replacement or the draft changes before sending;
  always review the draft, since site editors can behave differently.
- **Manual masking** — select text in the draft → “Mask selection with Veil”
  (or right-click → *Veil: mask this selection in my prompt*) adds a CUSTOM
  term for this tab, mirroring the web app's “Mask selection”.
- **Restore** — paste a model reply containing `[EMAIL_1]` into the Veil
  panel's *Restore a reply* section; tokens are swapped back from the
  tab's in-memory vault.
- **Popup** — per-site on/off, warn-before-send toggle, strategy
  (tokenize vs. mask), sensitivity mode, attachment scanning toggle,
  per-site Shield toggle, muted-type management, custom domains,
  cloak/clear actions, and counts-only stats.
- **Strategies** — *Tokenize* (default; reversible in-tab) or *Mask*
  (irreversible; the mask path never writes values into the vault).
  Credentials are permanently masked under both.
- **Sensitivity modes** — *Basic* interrupts only for credentials, cards
  and government IDs; *Balanced* (default) also interrupts for accounts
  and confidential wording, leaving emails/phones badge-only; *Strict*
  interrupts for everything. Critical types always interrupt and can
  never be muted. Non-critical types can be muted from the warning/panel
  ("don't warn again") and unmuted in the popup. If you repeatedly send
  anyway, Veil suggests a calmer mode (counts only — never your text).
- **Attachment scanning** — dropping/pasting/attaching a file triggers an
  on-device scan: Word `.docx` text is extracted from the body *and*
  comments, headers/footers, footnotes and document properties; PDFs get
  a basic built-in text extraction; plain-text files are read directly.
  Findings are reported in the panel and count on the pill, and a flagged
  attachment interrupts sending even with a clean draft — cloaking text
  can't change file contents, so remove flagged files or share only a
  cloaked copy. Images can't be read (Veil says so instead of guessing),
  files over 10 MB are skipped with a warning, and an unreadable file is
  reported as unreadable — never as "clean". File names and contents are
  never stored; only counts/kinds stay in tab memory.
- **Shield Mode (experimental)** — opt in per site in the popup, then use
  the *Shield* button by the pill. Typing happens in an extension-origin
  window the AI provider cannot read; Veil shows masked findings there and
  only the text you approve is inserted into the site's composer (via the
  background service worker). Experimental: some sites' composers may
  reject the inserted text — review after inserting, as always.

## Privacy

- No network calls anywhere in the extension (asserted by
  `tests/extension.test.mjs`). Verify in DevTools → Network while typing.
- The token vault and manual masks live **only in the tab's memory** and are
  discarded when the tab closes. They are never written to
  `chrome.storage`, disk, or logs.
- `chrome.storage.local` holds only settings (`veilSettings`) and counts
  (`veilStats`: warnings shown, drafts cloaked, flagged attachments,
  Shield submits, warning outcomes). Settings never contain prompt text,
  file names, or found values.
- Permissions: `storage` (settings on this device), `contextMenus`
  (the three opt-in right-click actions), `scripting` (registers the
  content scripts on custom domains *you* grant), built-in host access
  limited to the built-in sites above, and optional per-domain host
  access for custom domains you add. No browsing history, bookmarks, or
  downloads.

Detection is pattern-based (the same limits as the web app/backend skills)
and global, not tied to any one country: labelled names, emails,
North-American and international (+country-code, UK-style 0-prefixed)
phones, street addresses in US/Canadian and European/Latin formats,
Canadian/UK postal codes and labelled US ZIP / Indian PIN / German PLZ,
labelled account/card numbers with Luhn checks, MOD-97-valid IBANs, card
expiry/CVV, government IDs across regions (US SSN-style, Canadian SIN-style,
UK National Insurance/NHS, Spanish DNI/NIE, French NIR, Indian PAN and
Aadhaar-style, Brazilian CPF — checksum-gated where a public checksum
exists), labelled credentials (English/German/Spanish/Portuguese labels),
bearer tokens, common API-key formats (Stripe/GitHub/GitLab/AWS/Google/
Slack/Discord/npm/PyPI…), JWTs, chat webhook URLs, database connection
strings, private-key blocks (including truncated pastes), generic
high-entropy secret tokens (git SHAs and UUIDs excluded), German
Steuer-ID (checksum-gated ISO 7064), labelled passport/driver's-licence
numbers, GPS coordinates, private/internal network addresses and file
paths, plus confidential *wording* in English/French/German/Spanish
(health, financial and legal/company phrases such as "trade secret",
"patient diagnosis", "salary is"). Unlabeled names and unusual identifiers
still need a manual selection. Veil is a local-first prototype, not a
certified compliance control — see `../docs/threat-model.md`.

## Accessibility

The popup, panel, warning dialog, welcome page, and Shield composer are
built to WCAG 2.1 AA / Section 508 targets: native keyboard-operable
controls, visible `:focus-visible` outlines, programmatic labels, polite
live regions for findings and errors, and a modal warning with an
escapable focus trap that returns focus to the composer. Automated
checks (contrast ratios, roles/labels, focus behavior) live in
`tests/extension.test.mjs`. See
[`../docs/VPAT.md`](../docs/VPAT.md) (self-assessed ACR),
[`../docs/ACCESSIBILITY-AUDIT.md`](../docs/ACCESSIBILITY-AUDIT.md), and
[`../docs/SECURITY-OVERVIEW.md`](../docs/SECURITY-OVERVIEW.md) +
[`../docs/sbom.cyclonedx.json`](../docs/sbom.cyclonedx.json) for
organizational review.

## Development

```bash
# after editing ../privacy.js (single source of truth)
node extension/scripts/sync-engine.mjs

# regenerate PNG icons after editing icons/icon.svg
python3 extension/scripts/make-icons.py

# checks (also run the web app's node tests: node tests/privacy.test.js)
node extension/tests/extension.test.mjs
```

Optional real-browser checks in PowerShell (set your browser's actual path):

```powershell
$env:VEIL_TEST_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node extension/tests/browser.test.mjs
```

`src/privacy.js` must stay byte-identical to `../privacy.js`; the test
fails if it drifts. The landing page in `../site/` embeds the same engine
between `VEIL_ENGINE` markers, refreshed by the same sync script.

## Files

```
manifest.json          MV3 manifest (host-limited to supported AI sites)
src/privacy.js         Veil engine (synced copy of ../privacy.js — do not edit directly)
src/content.js         Badge, pre-send warning, cloaking, restore, manual masks
src/background.js      Settings defaults + context menus (never sees prompt text)
src/popup.html/.css/.js Toolbar popup: per-site toggle, strategy, stats
src/welcome.html       First-install onboarding page
icons/icon.svg         Source mark; icon16/48/128.png generated from it
scripts/sync-engine.mjs  Sync privacy.js into extension + site
scripts/make-icons.py  Render PNG icons (Pillow)
tests/extension.test.mjs Manifest, sync, privacy-audit and syntax checks
```
