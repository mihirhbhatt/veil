# Veil threat model — prototype baseline

**Scope:** single-user local web app with a browser UI and loopback backend skills (not a native packaged desktop application). The hosted preview runs demo mode and rejects model/skill execution. This is an initial engineering threat model, not a security certification.

## Assets

- Raw prompts, chat context, selected manual terms, and model outputs.
- Reversible token maps and vault IDs.
- Optional API credentials and the uncloak-approval secret.
- Metadata audit events and provider configuration.
- Local model files, application code, release artifacts, and update path.

## Trust boundaries and flows

1. The browser tab holds raw chat text and its chat alias map. For local chat it sends sanitized history to the local server.
2. The CLI sends raw input to the local loopback skill API; the API detects/cloaks in process memory and returns protected text plus a vault ID.
3. The local server calls Ollama on loopback by default. In optional API mode it forwards sanitized chat content to a remote provider. CLI skills do not call model providers.
4. The remote model/provider is outside Veil's trust boundary. A provider may infer identity from remaining context even when obvious identifiers are replaced.
5. An authorized operator may call uncloak; the approval token must remain outside prompts and untrusted agent environments.

## Threats and current mitigations

| Threat | Prototype mitigation | Residual risk / next control |
|---|---|---|
| Accidental remote listener | Local bind by default; non-loopback binding refused outside demo mode. | Test packaged desktop IPC and operating-system firewall behavior; do not reuse demo mode for real data. |
| Cross-site request/host abuse | Same-origin chat checks, local Host allowlist, JSON content type, no CORS, loopback-only skill API. | Add automated browser security tests, DNS-rebinding regression cases, and a desktop-specific threat review. |
| Prompt contains sensitive values missed by detector | Browser preview, heuristic detectors, manual masking. | False negatives remain possible; measured detection performance and human approval are release gates. |
| Agent tries to restore tokens | Uncloak disabled by default; separate random token required; CLI also requires `--confirm`. | A local process that can read the secret can restore values; use OS credential storage and a stronger delegated-authorization model before enterprise use. |
| Raw prompt in logs | HTTP access logs disabled; audit records metadata only. | Verify OS/service-manager, crash, proxy, endpoint-security, and provider logs; add privacy-safe logging tests. |
| Vault leakage or stale mappings | Vaults held in memory with TTL and cleared on restart. | Memory cannot guarantee zeroization; decide whether encrypted OS-backed storage is needed and test crash/dump behavior. |
| API credential exposure | API key read by local server environment, not browser storage. | Move secrets to OS keychain/secret manager; document rotation; guard debug dumps and process environments. |
| Malicious/compromised dependency or update | The Python backend invokes the shared detector using a locally installed Node.js runtime. | Verify runtime provenance and updates; add SBOM, dependency and static analysis, reproducible/signed builds, code review, update verification, and vulnerability response. |
| Unauthorized access by another local process/user | Loopback boundary and OS account isolation only. | Loopback is not authentication. Add OS user/session binding, secure local IPC, or explicit client authentication before shared-device/managed deployment. |
| Compliance or audit evidence overstated | Self-check report always states prototype-only; no compliance badge. | Complete legal/privacy scope, PIA, independent security review, durable audit controls, and claim review. |

## Required operating assumptions

- Run Veil on a trusted, patched device under a dedicated OS user where practical.
- Use synthetic data in the hosted preview.
- Do not provide `VEIL_UNCLOAK_TOKEN` to an agent, model, shell tool, or untrusted extension.
- Treat remote API mode as a separate data transfer; review provider terms and configuration before use.
- Do not use the prototype as the sole control for mixed, regulated, highly sensitive, or safety-critical data.
