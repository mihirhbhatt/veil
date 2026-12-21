# Commercial-readiness checklist — Canada / local app / mixed data

**Status: prototype only.** This document is a planning aid, not legal advice, a Privacy Impact Assessment (PIA), an audit, or a compliance attestation. Applicability depends on who operates Veil, the user's role, the information involved, and the deployment. Obtain Canadian privacy/security counsel before using real regulated data.

See also the [full framework readiness matrix](compliance-frameworks.md) for SOC 2, ISO/IEC 27001, GDPR, PCI DSS, HIPAA, and Canadian privacy-law applicability.

## Selected initial profile

- **Deployment:** single-user local app with browser UI and loopback server (no native desktop installer yet).
- **Data scope:** mixed business/developer data, potentially including personal, health, financial, or confidential information.
- **Privacy baseline to assess:** PIPEDA where applicable; assess Ontario PHIPA applicability and each party's role before handling personal health information. Payment-card data may invoke separate contractual and PCI DSS obligations; PHIPA/PIPEDA checks alone are not sufficient.

## Current automated check

Run `./veil security-check` while the local server is running, or fetch `GET /api/security/checks`. The report checks local configuration and identifies known blockers. It intentionally returns `PROTOTYPE_ONLY`; a green configuration check would still not establish compliance.

## Current project posture

| Area | Current state | Commercial gate |
|---|---|---|
| Network exposure | Local server defaults to loopback; non-loopback binds are refused except demo mode. | Keep desktop IPC/local listener isolated; separately review any future remote service. |
| Browser boundary | Same-origin chat checks, localhost Host allowlist, CSP and security headers are configured. | Add browser/desktop penetration tests and review changes to the threat model. |
| Sensitive-data detection | Pattern heuristics plus manual terms; not validated for mixed data, languages, names, PHI, or financial records. | Define data categories and test recall/precision with a representative, privacy-approved corpus; add human review/fail-closed controls. |
| Token vault | In-memory, short-lived; lost on restart; no disk persistence. | Decide whether ephemeral-only is acceptable; document TTL, deletion, crash behavior, and user-visible consent. |
| Restoration | Disabled unless a random server-side token of at least 32 characters is configured. | Keep approval credentials outside agents/models; define authorization, rotation, revocation, and incident procedures. |
| Audit | Metadata-only events, currently in memory and not tamper-evident or durable. | Add a protected, access-controlled audit sink with retention and integrity controls before relying on it as evidence. |
| Identity/roles | Single-user prototype; no SSO, team roles, or organization administration. | Decide whether commercial distribution remains single-user or requires enterprise identity and policy controls. |
| Model providers | Local Ollama default; optional OpenAI-compatible remote provider. | For each provider, review DPA/terms, retention and training settings, subprocessors, regions, transfer basis, model license, and deletion. |
| Secure delivery | No signed native installer/update channel, SBOM, release-signing pipeline, or independent penetration-test evidence. | Establish signed releases, dependency/SBOM scanning, vulnerability response, secure update process, and independent testing. |
| Privacy program | No completed data map, PIA, privacy notice, retention schedule, or breach playbook is included. | Complete and approve these with qualified privacy counsel and security owners. |

## PIPEDA / PHIPA readiness work (as applicable)

1. Map each data flow: local chat, CLI skills, alias maps, model provider, logs, crash reports, backups, updates, and support workflows.
2. Identify the organization/operator, purpose, data subjects, information categories, custody/control roles, and every service provider. Determine whether the organization is a PIPEDA organization and whether PHIPA applies to a health custodian/agent or service provider.
3. Complete a privacy-impact and threat/risk assessment as a readiness control before processing personal or health information. Have counsel determine which assessments are legally, contractually, or operationally required for the organization’s role. Document necessity, minimization, consent/authority, access/correction, retention, and destruction.
4. Review provider/vendor terms, subprocessors, model training/retention, incident notification, support access, location, cross-border transfer, and deletion. Do not assume “local-first” covers optional remote API mode.
5. Define administrative/technical safeguards: least privilege, device encryption, secure credential storage, patching, access reviews, incident escalation, privacy breach assessment/notification, and secure deletion.
6. Approve user-facing privacy disclosures, acceptable-use rules, data-retention schedules, and a process for requests/complaints.
7. Validate controls with evidence: test reports, security reviews, dependency records, signed release provenance, incident exercises, and periodic reassessment.
8. Obtain counsel's written scope determination. Do not market “PIPEDA compliant,” “PHIPA compliant,” “zero data exposure,” or similar claims based on this prototype or its self-check.

## Official starting points

- [Office of the Privacy Commissioner of Canada — PIPEDA accountability](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_accountability/) — privacy management program, designated responsibility, risk/PIA work, safeguards, retention, third parties, and review.
- [OPC — Report a privacy breach at your business](https://www.priv.gc.ca/en/report-a-concern/report-a-privacy-breach-at-your-organization/report-a-privacy-breach-at-your-business/) — breach assessment and reporting resources; confirm the rules that apply to your organization.
- [Information and Privacy Commissioner of Ontario — PHIPA privacy-impact-assessment guidelines](https://www.ipc.on.ca/en/resources-and-decisions/privacy-impact-assessment-guidelines-ontario-personal-health-information-protection-act) — self-assessment guidance for health information custodians; determine role-specific duties with counsel.

## Minimum release gates

- [ ] Written threat model and approved scope/data classification.
- [ ] Privacy and legal review (PIPEDA/PHIPA/other obligations as applicable).
- [ ] Security review and independent penetration test of the intended release.
- [ ] Detection performance measured for every supported identifier type/language; documented false-negative handling.
- [ ] Protected audit, retention/deletion, and access-control design approved.
- [ ] Signed installer, update integrity, SBOM, dependency scanning, vulnerability disclosure and response process.
- [ ] Provider-specific contracts, data-flow/transfer review, and user disclosure for remote-model mode.
- [ ] Incident response, breach assessment, support access, backup/restore, and business continuity procedures.
- [ ] Security/compliance claims reviewed and approved by qualified counsel.
