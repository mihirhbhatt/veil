"""Prototype security baseline and commercial-readiness checks.

These checks validate application configuration only. They are not a legal
assessment, certification, penetration test, or compliance attestation.
"""
from __future__ import annotations

from typing import Any

TARGET_PROFILE = {
    "deployment": "Single-user local app with browser UI and loopback server (no native desktop installer)",
    "jurisdiction": "Canada; assess PIPEDA and PHIPA applicability",
    "data_scope": "Mixed data; classify and test each regulated category before use",
}

FRAMEWORK_READINESS = [
    {
        "id": "canada-privacy",
        "name": "Canada — PIPEDA / Ontario PHIPA",
        "nature": "Privacy-law applicability; not a product certification",
        "status": "SCOPE REVIEW REQUIRED",
        "applicability": "Selected baseline. Confirm the organization's role, jurisdiction, data categories, custody/control, and whether PHIPA applies before handling health information.",
        "current_gaps": ["No completed data-flow inventory or documented privacy-impact assessment/decision", "No approved retention/deletion or breach-response program", "Optional API provider terms and cross-border processing have not been legally reviewed"],
        "evidence_to_prepare": ["Data map, purposes, authority/consent, minimization, and documented PIA scope/need decision", "Privacy management program, access/correction and retention procedures", "Vendor contracts, safeguards, incident/breach procedures, training and review evidence"],
        "references": [
            {"label": "OPC PIPEDA accountability", "url": "https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_accountability/"},
            {"label": "OPC breach resources", "url": "https://www.priv.gc.ca/en/report-a-concern/report-a-privacy-breach-at-your-organization/report-a-privacy-breach-at-your-business/"},
            {"label": "Ontario IPC PHIPA PIA guidance", "url": "https://www.ipc.on.ca/en/resources-and-decisions/privacy-impact-assessment-guidelines-ontario-personal-health-information-protection-act"},
        ],
    },
    {
        "id": "soc2",
        "name": "SOC 2 Type II",
        "nature": "Independent CPA attestation report; not a certification",
        "status": "NOT STARTED",
        "applicability": "Optional customer assurance target. Scope is the service organization, system description, controls, and applicable Trust Services Criteria; the current single-user local app prototype has no examination period or evidence set.",
        "current_gaps": ["No control owners, policies, evidence repository, or operating-effectiveness history", "No in-scope system description or independent CPA examination"],
        "evidence_to_prepare": ["Define boundaries, services, commitments and selected Trust Services Criteria", "Map controls to risks and assign owners", "Collect dated evidence over the CPA-defined Type II period; remediate exceptions"],
        "references": [
            {"label": "AICPA Trust Services Criteria", "url": "https://www.aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022"},
            {"label": "AICPA SOC 2 examination overview", "url": "https://www.aicpa-cima.com/cpe-learning/publication/soc-2-reporting-on-an-examination-of-controls-at-a-service-organization-relevant-to-security-availability-processing-integrity-confidentiality-or-privacy"},
        ],
    },
    {
        "id": "iso27001",
        "name": "ISO/IEC 27001:2022 + Amd 1:2024",
        "nature": "Organization-scoped ISMS standard; certification requires an independent certification body",
        "status": "NOT STARTED",
        "applicability": "Optional security-management certification target. Certification is about a defined organization/ISMS scope, not a software feature or a result of this self-check.",
        "current_gaps": ["No approved ISMS scope, risk methodology, risk treatment plan, or Statement of Applicability", "No internal-audit, management-review, corrective-action, or certification evidence"],
        "evidence_to_prepare": ["Leadership-approved ISMS scope, policy, roles and objectives; assess relevant climate-change context under Amd 1:2024", "Risk assessment/treatment and control applicability records", "Internal audit, management review, corrective actions, and independent certification-body audit"],
        "references": [
            {"label": "ISO/IEC 27001:2022", "url": "https://www.iso.org/standard/27001"},
            {"label": "ISO/IEC 27001 Amd 1:2024 climate action changes", "url": "https://www.iso.org/standard/88435.html"},
        ],
    },
    {
        "id": "gdpr",
        "name": "EU GDPR",
        "nature": "Privacy regulation; applicability depends on processing and territorial scope",
        "status": "APPLICABILITY REVIEW",
        "applicability": "Conditional. Determine whether the organization offers services to or monitors people in the EU/EEA, and define controller/processor roles and any representative/DPO obligations with counsel.",
        "current_gaps": ["No documented lawful-basis, purpose, data-subject-rights, or records-of-processing workflow", "No processor terms, transfer assessment, or high-risk DPIA process"],
        "evidence_to_prepare": ["Role/scope and data-flow analysis; privacy notices and lawful-basis records", "Processor contracts, rights request and breach procedures, retention/deletion", "Transfer safeguards and DPIA where required by the processing risk"],
        "references": [
            {"label": "GDPR — EUR-Lex official text", "url": "https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng"},
        ],
    },
    {
        "id": "pci-dss",
        "name": "PCI DSS v4.0.1",
        "nature": "Payment-card security standard; validation path depends on entity and acquirer/brand",
        "status": "CONDITIONAL — DO NOT USE FOR CARD DATA",
        "applicability": "Only assess if the product stores, processes, or transmits cardholder data, or can affect the security of a cardholder-data environment. This prototype's card-pattern detection is not a PCI control or validation.",
        "current_gaps": ["No cardholder-data environment (CDE) scope or segmentation assessment", "No PCI DSS assessment, approved validation document, or payment-brand/acquirer scope decision"],
        "evidence_to_prepare": ["Keep real payment-card data out of the prototype", "If in scope, define CDE and service-provider responsibilities with an assessor/acquirer", "Use the applicable PCI SSC validation path (e.g. ROC/AOC or eligible SAQ) and current PCI SSC documents"],
        "references": [
            {"label": "PCI SSC current document library", "url": "https://www.pcisecuritystandards.org/document_library/"},
            {"label": "PCI SSC v4.0.1 update", "url": "https://blog.pcisecuritystandards.org/just-published-pci-dss-v4-0-1"},
            {"label": "PCI SSC note on compliance certificates", "url": "https://blog.pcisecuritystandards.org/beware-of-pci-dss-compliance-certificates"},
        ],
    },
    {
        "id": "hipaa",
        "name": "US HIPAA Security Rule",
        "nature": "Regulatory obligations for covered entities/business associates; no HHS product certification",
        "status": "CONDITIONAL — DO NOT USE FOR ePHI",
        "applicability": "Only if an organization is a HIPAA covered entity/business associate and Veil creates, receives, maintains, or transmits ePHI in that role. Confirm scope, role, and business-associate agreements with counsel.",
        "current_gaps": ["No HIPAA role/scope assessment or BAA workflow", "No documented administrative, physical, and technical safeguard assessment for ePHI", "No risk analysis, workforce, contingency, or customer evidence program"],
        "evidence_to_prepare": ["Determine covered-entity/business-associate status and execute appropriate agreements", "Document risk analysis, access, audit, integrity, transmission, workforce and contingency safeguards", "Perform periodic evaluations; do not market a self-check as HHS or product certification"],
        "references": [
            {"label": "HHS HIPAA Security Rule summary", "url": "https://www.hhs.gov/guidance/document/summary-hipaa-security-rule"},
            {"label": "HHS on HIPAA certification claims", "url": "https://www.hhs.gov/hipaa/for-professionals/faq/2003/are-we-required-to-certify-our-organizations-compliance-with-the-standards/index.html"},
        ],
    },
]


def evaluate_security(status: dict[str, Any]) -> dict[str, Any]:
    controls: list[dict[str, str]] = []

    def add(control_id: str, title: str, result: str, detail: str) -> None:
        controls.append({"id": control_id, "title": title, "result": result, "detail": detail})

    demo = bool(status.get("demo"))
    host = str(status.get("bind_host", ""))
    loopback = bool(status.get("loopback", False))
    provider = status.get("provider", "unknown")

    if demo:
        add("network-bind", "Listener exposure", "pass", "Hosted demo mode is active; inference and skill execution are rejected by the server.")
        add("data-entry", "Hosted preview data", "warning", "Use synthetic content only in the hosted preview; it is not the local private deployment.")
    elif loopback:
        add("network-bind", "Listener exposure", "pass", f"Service binds to loopback ({host}); remote clients are not accepted.")
    else:
        add("network-bind", "Listener exposure", "blocker", "Non-loopback binding is not supported for this local-app prototype.")

    if status.get("host_validation") and status.get("same_origin_chat") and status.get("loopback_skill_api"):
        add("request-boundary", "Request origin and local API boundary", "pass", "Chat requests are same-origin; backend skills require loopback clients and the local host allowlist.")
    else:
        add("request-boundary", "Request origin and local API boundary", "blocker", "Origin, host, or loopback restrictions are missing or unverified.")

    required_headers = {"content-security-policy", "x-content-type-options", "referrer-policy", "permissions-policy", "cache-control"}
    configured_headers = {str(item).lower() for item in status.get("security_headers", [])}
    missing_headers = sorted(required_headers - configured_headers)
    if not missing_headers:
        add("http-headers", "Browser security headers", "pass", "CSP, no-sniff, referrer, permissions, and no-store policies are configured.")
    else:
        add("http-headers", "Browser security headers", "blocker", "Missing configured headers: " + ", ".join(missing_headers))

    token_strength = status.get("uncloak_token_strength", "missing")
    if token_strength == "strong":
        add("uncloak-approval", "Uncloak authorization", "pass", "Uncloak is gated by a configured secret of at least 32 characters; keep it outside model and agent context.")
    elif token_strength == "weak":
        add("uncloak-approval", "Uncloak authorization", "blocker", "A weak uncloak token was supplied and is rejected; configure a random secret of at least 32 characters or leave uncloak disabled.")
    else:
        add("uncloak-approval", "Uncloak authorization", "pass", "Uncloak is disabled by default because no approval secret is configured.")

    ttl = status.get("vault_ttl_seconds")
    if isinstance(ttl, int) and 60 <= ttl <= 3600 and status.get("vault_storage") == "memory-only":
        add("vault-retention", "Token-map retention", "pass", f"Vault maps are memory-only with a {ttl}-second expiry; they are lost on server restart.")
    else:
        add("vault-retention", "Token-map retention", "warning", "Review vault TTL and storage before any commercial deployment.")

    if status.get("audit_storage") == "memory-only":
        add("audit-evidence", "Audit evidence", "blocker", "Audit events are metadata-only but currently in memory; no durable, tamper-evident audit sink is configured.")
    else:
        add("audit-evidence", "Audit evidence", "warning", "Validate retention, access control, integrity, and deletion for the configured audit sink.")

    if status.get("pii_engine") == "pattern-heuristics":
        add("detection-coverage", "Sensitive-data detection coverage", "blocker", "Detection is heuristic and unvalidated for mixed or regulated data; false negatives are possible. Do not rely on it as the sole safeguard.")
    else:
        add("detection-coverage", "Sensitive-data detection coverage", "warning", "Provide measured precision/recall evidence for each intended data category and language.")

    if provider == "openai_compatible" and status.get("api_key_configured"):
        add("provider-boundary", "Model-provider data flow", "warning", "A remote API is configured. Validate its DPA, retention/training settings, subprocessors, region, and transfer basis; only sanitized chat text should be sent.")
    elif provider == "ollama":
        add("provider-boundary", "Model-provider data flow", "pass", "Ollama is selected locally; verify the model runtime, model license, update source, and any runtime telemetry.")
    else:
        add("provider-boundary", "Model-provider data flow", "warning", "Provider configuration is incomplete or unknown; verify the actual destination before processing data.")

    add("identity-and-access", "Identity and access management", "warning", "Prototype is single-user and has no SSO, role-based access, managed-device policy, or organization-level administration.")
    add("secure-delivery", "Commercial software supply chain", "blocker", "No signed native installer, SBOM, release-signing pipeline, dependency vulnerability gate, or independent penetration-test evidence is included.")
    add("canada-privacy-review", "Canadian privacy/compliance evidence", "blocker", "Code checks do not establish PIPEDA/PHIPA compliance. Complete data mapping, privacy-impact/legal review, retention and access policies, vendor review, breach procedures, and evidence for the intended use.")

    blockers = sum(1 for control in controls if control["result"] == "blocker")
    warnings = sum(1 for control in controls if control["result"] == "warning")
    return {
        "profile": TARGET_PROFILE,
        "overall": "PROTOTYPE_ONLY" if blockers else "REQUIRES_INDEPENDENT_REVIEW",
        "commercial_use_approved": False,
        "summary": {"controls": len(controls), "blockers": blockers, "warnings": warnings},
        "controls": controls,
        "framework_summary": {"frameworks": len(FRAMEWORK_READINESS), "certifications_issued": 0},
        "frameworks": FRAMEWORK_READINESS,
        "disclaimer": "Automated self-check only. Not legal advice, a privacy-impact assessment, certification, audit, or security assurance.",
    }
