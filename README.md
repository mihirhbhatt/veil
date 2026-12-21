# Veil — private AI workspace + local agent skills (MVP)

Veil is a local-first chat prototype with a small backend skill API and CLI for agent/command-line workflows. It scans text, replaces detected sensitive values with protected representations, and can restore tokenized values only through an explicitly authorized local operation. It is an original prototype and is not affiliated with AgentCloak.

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

The backend exposes a local skill registry at `GET /api/skills` and a generic invocation endpoint at `POST /api/skills/run`. The schemas can be consumed by a local agent harness; the CLI is a convenience client.

Available skills:

- `veil.inspect` — detect patterns and return types/offsets, not matched values.
- `veil.cloak` — tokenize, mask, or one-way hash detected values. `tokenize` returns an opaque `vault_id` when reversible values are present. Detected credentials are always irreversibly masked.
- `veil.uncloak` — restore tokenized values from the server's short-lived in-memory vault. Disabled unless a separate random `VEIL_UNCLOAK_TOKEN` of at least 32 characters is configured.
- `veil.audit` — list metadata-only operations; no prompt text or original values are logged.

Examples (pipe sensitive text through stdin rather than putting it in shell history or process arguments):

```bash
python3 veil_cli.py skills
python3 veil_cli.py examples
./veil security-check
printf 'Email Alex at alex@example.test' | python3 veil_cli.py inspect
printf 'Email Alex at alex@example.test' | python3 veil_cli.py cloak --manual Alex
```

The API registry includes examples in each skill schema. Full workflows are also available at `GET /api/skills/examples` or with `./veil examples`.

### Example workflow: cloak before a model call

Use only synthetic data in examples. For real text, pipe through stdin rather than placing it in shell history or process arguments:

```bash
printf 'Email Morgan at morgan@example.test' | ./veil cloak --manual Morgan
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
printf 'Email Morgan at morgan@example.test near 125 King Street' | ./veil inspect
printf 'Email Morgan at morgan@example.test near 125 King Street' | ./veil cloak --manual Morgan
```

### Example workflow: authorized restore

After a trusted operator reviews the model response, the local server can restore known tokens from that same vault. This fails if the server restarted, the vault expired, the token is missing, or approval is denied:

```bash
printf 'Please reply to [EMAIL_1]' | ./veil uncloak --vault-id '<opaque-vault-id>' --confirm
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
./veil security-check
./veil security-check --format json
```

The same report is available in the app at `/security.html` and as JSON at `GET /api/security/checks`. It checks listener mode, request-origin/host controls, configured browser headers, uncloak-token strength, vault retention, provider mode, and known program gaps. It also maps readiness gaps for PIPEDA/PHIPA, SOC 2 Type II, ISO/IEC 27001:2022 (including Amd 1:2024), GDPR, PCI DSS v4.0.1, and HIPAA. It deliberately reports `PROTOTYPE_ONLY` with blockers for mixed-data commercial use; this is a configuration self-check, not SAST/DAST, a penetration test, a PIA, or a compliance certificate. The browser checklist offers manual applicability, gap, and evidence-status tracking saved only in that browser; it is self-reported, unverified, and stores no evidence files. See the [framework matrix](docs/compliance-frameworks.md) for scope notes and official references.

This project is currently scoped to a **single-user local app (browser UI on a loopback server; no native installer yet) / Canada / mixed-data** readiness profile. Read the project-specific [Canadian compliance readiness checklist](docs/compliance-readiness-canada.md), [framework matrix](docs/compliance-frameworks.md), and [threat model](docs/threat-model.md) before a pilot. The checklist calls out PIPEDA/PHIPA applicability and separate payment-card requirements as items for qualified privacy/legal review.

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

## What the MVP detects

Common personal and professional email addresses, North American phone numbers, street-address patterns, and possible SIN/SSN-style patterns. The app also detects names with labels such as `Name:` or `First name:`, and digits explicitly labeled as account numbers. It attempts to protect repeated occurrences of those detected names and account numbers in the same prompt. Card checks cover Luhn-valid numbers, explicitly labeled card numbers, labeled expiry dates, and labeled CVV/CVC security codes. Labeled numbers may contain spaces or hyphens; other account formats require manual selection.

Credential heuristics cover password, API key, token and secret key assignments (including common environment-variable names); bearer tokens; selected GitHub, AWS and `sk-` key formats; and complete PEM private-key blocks. Card security codes are treated as credentials. Pattern matching is heuristic, not verification of an issued identifier or credential. Unlabeled names and custom values should be passed with `--manual` or manually masked in the chat.

Detected credentials are replaced with `[MASKED_CREDENTIAL]` in chat and in all backend cloak strategies, including `tokenize` and `hash`; they are not added to the alias map and cannot be restored by Veil. Other detected values retain their chosen protection strategy. If a manual selection overlaps a detected credential, the whole overlapping selection is irreversibly masked. Veil's chat still displays the original draft locally in its session history.

## Important limitations

This remains a prototype, not a compliance or security certification. The new checks make gaps visible; they do not eliminate them. Detection is imperfect; it may miss credentials, names, account numbers, card details, email formats, and repeated values that differ from a detected value. It can also flag unrelated text. Review the outbound preview and manually mask anything missed; manual masks are reversible aliases, not irreversible credential masks. Backend vaults and audit events are process-memory only; a local process with the uncloak secret can restore tokenized values. No files/images, browser-site interception, streaming, durable tamper-evident audit, OpenTelemetry export, SSO/RBAC, signed release pipeline, or native desktop installer are included yet.

The hosted preview disables model calls and backend skill execution. Use synthetic sample text there; run Veil on your own device for local testing.

## Tests

```bash
node tests/privacy.test.js
python3 -m unittest discover -s tests
```
