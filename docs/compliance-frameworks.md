# Framework readiness matrix — prototype only

**This is not a certification, legal opinion, audit, attestation, or compliance decision.** The Veil report is a software-configuration self-check plus a list of known gaps. Legal applicability depends on the organization, system scope, data, customers, roles, and deployment. Use qualified counsel and the appropriate independent assessor.

## Frameworks included in the report

| Framework | What it is | Applicability gate | Veil prototype status |
|---|---|---|---|
| **Canada — PIPEDA / Ontario PHIPA** | Privacy-law obligations, when applicable; neither is a product certification. | Determine organization and data-flow scope, roles, custody/control, and whether personal health information is being handled under PHIPA. | Selected Canadian readiness baseline; applicability remains unassessed, and privacy-impact, vendor, retention, and breach evidence remain open. |
| **SOC 2 Type II** | A service-organization examination/report performed by an independent licensed CPA under AICPA attestation standards; not a software certification. | Decide whether a service/system and its organization controls are in scope; select relevant Trust Services Criteria with the auditor/customer. | Not started; no system description, control owners, period evidence, or independent CPA report. |
| **ISO/IEC 27001:2022 + Amd 1:2024** | Organization-scoped information security management system (ISMS) requirements; certification is performed by a certification body. | Define the organization/ISMS scope and the applicable risk-management system, including whether climate change is a relevant issue under the 2024 amendment. | Not started; no approved ISMS, risk treatment, Statement of Applicability, internal audit, or management review. |
| **EU GDPR** | Privacy regulation; not a general product certificate. | Assess territorial scope, controller/processor roles, data-subject categories, and EU/EEA processing. | Applicability review required; no lawful-basis, rights, processor-contract, transfer, retention, or risk-assessment evidence. |
| **PCI DSS v4.0.1** | Payment-card data security standard; validation route is determined by the entity's role and compliance-enforcing parties. | Only assess if the product stores, processes, transmits cardholder data, or can affect a cardholder-data environment (CDE). | Conditional and out of scope by default. Do not enter real payment-card data in this prototype. Regex card detection is not PCI validation. |
| **US HIPAA Security Rule** | Legal safeguards for covered entities and business associates handling ePHI; HHS does not certify products as “HIPAA compliant.” | Determine covered-entity/business-associate role, ePHI flow, required agreement, and customer responsibilities. | Conditional and out of scope by default. Do not enter ePHI in this prototype. No BAA workflow or HIPAA safeguard assessment exists. |

## What the automated report does

- Shows the local runtime's network binding, origin/Host checks, configured security headers, token strength, vault TTL, and provider mode.
- Provides manual applicability, known-gap, and evidence-preparation selectors for each framework. The selections are operator self-attestations only: `out of scope`, `mitigated`, and `ready for review` do not mean a lawyer, assessor, auditor, or certification body verified them.
- Attempts to save only these selector values in this browser's `localStorage` (when browser storage is available). The selections are not sent to Veil's server, included in the JSON API or CLI output, or synchronized to another device. No evidence documents, notes, or sensitive data are accepted. Clearing browser storage resets the checklist.
- Keeps framework applicability and organizational evidence items separate from technical checks.
- Returns `PROTOTYPE_ONLY`; `commercial_use_approved` is always false. It never emits a certificate, attestation, compliance badge, or legal applicability decision.
- Identifies conditions that must be reviewed by privacy counsel, a qualified security reviewer, an auditor, an assessor, a certification body, or a payment brand/acquirer as appropriate.

## Cross-framework caveats for this product

1. **Cloaking is not automatically anonymization.** If Veil or the customer can relink tokens to people, the map and related text remain sensitive. GDPR explicitly recognizes pseudonymization as a risk-reduction measure while the data may remain personal data. Protect the map separately and document access, purpose, retention, and deletion.
2. **Provider mode changes the data flow.** Local Ollama and remote API mode have different recipients, contracts, regions, subprocessors, retention, and transfer questions. Assess each provider configuration separately.
3. **Mixed data requires classification before enabling use.** Health, payment, government identifiers, source code, and general business data have different boundaries and obligations. The current regex engine is not a sufficient control for any regulated category.
4. **Independent assurance is outside this codebase.** SOC 2 reports require an independent CPA examination. ISO/IEC 27001 certification requires a scoped ISMS and a certification-body audit. PCI DSS validation uses applicable PCI SSC reporting/validation routes, not an app-generated certificate. HIPAA does not have an HHS-issued product-compliance certificate.
5. **Frameworks change.** Reconfirm the applicable version and current interpretation with the official body before an audit. AICPA has published proposed 2027 SOC 2 criteria for comment; treat drafts as proposals unless and until adopted for the engagement.

## Official starting points

- [AICPA & CIMA — Trust Services Criteria](https://www.aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022)
- [AICPA & CIMA — SOC 2 examination/reporting guide](https://www.aicpa-cima.com/cpe-learning/publication/soc-2-reporting-on-an-examination-of-controls-at-a-service-organization-relevant-to-security-availability-processing-integrity-confidentiality-or-privacy)
- [AICPA — proposed 2027 SOC 2 criteria exposure draft](https://www.aicpa-cima.com/resources/download/aicpa-exposure-drafts-proposed-2027-soc-2-trust-services-criteria-and-description-criteria)
- [ISO — ISO/IEC 27001:2022](https://www.iso.org/standard/27001)
- [ISO — ISO/IEC 27001:2022/Amd 1:2024 climate action amendment](https://www.iso.org/standard/88435.html)
- [EUR-Lex — GDPR official text](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)
- [PCI SSC — current document library](https://www.pcisecuritystandards.org/document_library/) (featured PCI DSS document: v4.0.1 as of 2026-12-11)
- [PCI SSC — PCI DSS v4.0.1 update](https://blog.pcisecuritystandards.org/just-published-pci-dss-v4-0-1)
- [PCI SSC — warning on non-official compliance certificates](https://blog.pcisecuritystandards.org/beware-of-pci-dss-compliance-certificates)
- [HHS — HIPAA Security Rule summary](https://www.hhs.gov/guidance/document/summary-hipaa-security-rule)
- [HHS — certification and HIPAA Security Rule FAQ](https://www.hhs.gov/hipaa/for-professionals/faq/2003/are-we-required-to-certify-our-organizations-compliance-with-the-standards/index.html)
- [OPC — PIPEDA accountability](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_accountability/)
- [Ontario IPC — PHIPA PIA guidelines](https://www.ipc.on.ca/en/resources-and-decisions/privacy-impact-assessment-guidelines-ontario-personal-health-information-protection-act)
