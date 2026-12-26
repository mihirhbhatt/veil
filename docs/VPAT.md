# Accessibility Conformance Report (ACR)

## Veil — Cloak sensitive data before AI (Chrome extension)

Based on VPAT Version 2.5 (Revised Section 508 edition).

This is a **self-assessment prepared by the project maintainer**, reflecting the Veil Chrome extension source code as of version 0.2.0 (December 2026 build). The remediation described in [`ACCESSIBILITY-AUDIT.md`](ACCESSIBILITY-AUDIT.md) (findings A1–A7) is implemented in this build and covered by automated tests (`extension/tests/extension.test.mjs`, run in CI). **It has not been validated by an independent third party**, and no VPAT/ACR certification is claimed. An independent evaluation can be arranged on request; corrections are welcome via the repository's issue tracker.

---

### Product information

| Field | Value |
|-------|-------|
| Name | Veil — Cloak sensitive data before AI |
| Version | 0.2.0 (December 2026 build) |
| Product description | A free, open-source, local-first Chrome extension (Manifest V3) that detects sensitive values and confidential wording in AI-chat drafts and warns/cloaks before sending. All processing is on-device; no prompt text leaves the browser. |
| Date | 25 December 2026 |
| Contact | Maintainer via https://github.com/mihirhbhatt/veil (Issues). Please never attach real sensitive data to an accessibility or security report. |
| Evaluation method | Manual source-code review of the popup, welcome page, in-page warning/panel UI, and Shield Mode composer; programmatic WCAG color-contrast calculation; automated assertions for labels, roles, focus visibility, and dialog behavior in `extension/tests/extension.test.mjs`; keyboard/focus simulation of the content script under jsdom. Self-assessment — see `ACCESSIBILITY-AUDIT.md` for method and limits. |
| Scope | The extension's own surfaces: toolbar popup, welcome page, shadow-DOM pill/panel/warning, Shield Mode page. The host AI site's own editor accessibility is outside Veil's control (see Limitations). |

### Applicable standards

| Standard | Included |
|----------|----------|
| WCAG 2.1 Level A | Yes |
| WCAG 2.1 Level AA | Yes |
| Revised Section 508 (36 CFR Part 1194, Appendices A, C, D) | Yes — via the WCAG tables below |

WCAG 2.1 AAA is **not** claimed.

### Conformance terms

- **Supports**: The functionality meets the criterion without known defects.
- **Partially Supports**: Some functionality meets the criterion; other functionality does not.
- **Does Not Support**: The majority of functionality does not meet the criterion.
- **Not Applicable**: The criterion is not relevant to the product.

---

## Table 1 — WCAG 2.1 Level A

| Criteria | Conformance | Remarks |
|----------|-------------|---------|
| 1.1.1 Non-text Content | Supports | Decorative shield SVGs carry `aria-hidden="true"`. Icon-only controls (panel close ×, remove-mask chip ×, Shield button icon) have accessible names via `aria-label`/`title` plus adjacent visible text where present. The brand mark is decorative next to the wordmark. |
| 1.2.1–1.2.3 Time-based Media | Not Applicable | No audio, video, or time-based media in the extension's surfaces. |
| 1.2.4–1.2.5 Captions/Audio Description | Not Applicable | No time-based media. |
| 1.3.1 Info and Relationships | Supports | Native `<button>`, `<input>`, `<label>`, `<fieldset>`/`<legend>` throughout the popup; the warning is a labelled `alertdialog` (`aria-labelledby`/`aria-describedby`); the panel is a labelled `dialog` with a real heading; the Shield composer pairs a `<label for>` with its textarea. |
| 1.3.2 Meaningful Sequence | Supports | DOM order matches visual order in popup, panel, warning, welcome, and Shield pages. |
| 1.3.3 Sensory Characteristics | Supports | Instructions never rely on shape, color, or position alone; risk state is always also text ("Veil · N found"). |
| 1.4.1 Use of Color | Supports | Findings carry text labels and token text in addition to color; the pill's text changes with state ("no known patterns", "N found", "N in files"). |
| 1.4.2 Audio Control | Not Applicable | No audio. |
| 2.1.1 Keyboard | Supports | Every control is a native button/input/link/textarea. The custom-domain field activates Add on Enter (asserted in tests). Shield draft is a native textarea with native scrolling. |
| 2.1.2 No Keyboard Trap | Supports | The only trap is the intentional modal focus trap inside the pre-send warning; it is escapable with Escape or any action button, and closing returns focus to the composer. Shield closes on Escape and returns focus likewise. No other traps exist in Veil's surfaces. |
| 2.1.4 Character Key Shortcuts | Supports | No single-character shortcuts; Ctrl/Cmd+Enter to open the panel is a standard chord and does not fire on printable characters. |
| 2.2.1 Timing Adjustable | Not Applicable | No time limits anywhere. |
| 2.2.2 Pause, Stop, Hide | Not Applicable | No auto-updating or moving content in the extension UI. |
| 2.3.1 Three Flashes | Supports | Nothing flashes. |
| 2.4.1 Bypass Blocks | Not Applicable | Single-view popup/welcome/Shield pages; the in-page UI is a small overlay, not repeated navigation blocks. |
| 2.4.2 Page Titled | Supports | Descriptive `<title>`s: popup ("Veil"), welcome, Shield ("Veil Shield — private composer"). |
| 2.4.3 Focus Order | Supports | Logical order everywhere; opening the warning moves focus to its primary action; dismissing it returns focus to the composer. |
| 2.4.4 Link Purpose (In Context) | Supports | Links/buttons are self-describing ("Cloak & send", "Shield", "Source & web app ↗" titles). |
| 2.5.1 Pointer Gestures | Supports | All actions are single-tap/click targets; no path or multipoint gestures. |
| 2.5.3 Label in Name | Supports | Visible button text is contained in the accessible name (pill name comes from its visible label; Shield button's name starts with its visible "Shield"; Mute buttons are named "Mute — don't warn again about …"). The × glyph buttons have no visible text label, so the criterion's text-label clause does not apply. |
| 2.5.4 Motion Actuation | Not Applicable | No motion-activated functionality. |
| 3.1.1 Language of Page | Supports | `lang="en"` on popup, welcome, Shield, and landing documents. |
| 3.2.1 On Focus | Supports | Focusing a control never changes context; the pill advertises its dialog via `aria-haspopup`/`aria-expanded`. |
| 3.2.2 On Input | Supports | Toggles/inputs apply predictably on change; nothing navigates or submits on focus/input. |
| 3.3.1 Error Identification | Supports | Custom-domain validation errors are identified in text in a polite live region (`role="status"`) with the expected format. |
| 3.3.2 Labels or Instructions | Supports | Every input is labelled (wrapping `<label>`, `<label for>`, or `aria-label`) with help text for strategy/sensitivity choices. |
| 4.1.1 Parsing | Supports | Documents are well-formed HTML; dynamically generated shadow-DOM markup uses valid elements/attributes. (WCAG 2.2 obsoletes this criterion; reported for 2.1 completeness.) |
| 4.1.2 Name, Role, Value | Supports | Native semantics plus `aria-haspopup`/`aria-expanded` on the pill, `role="dialog"`/`alertdialog"` with modal semantics, and labelled icon buttons. |
| 4.1.3 Status Messages | Supports | Toast confirmations use `role="status"`; panel and Shield findings live in `aria-live="polite"` regions; the domain note is a live region. The live-scan pill count is intentionally not a live region (it would chatter while typing); the same information is available on demand in the panel. |

## Table 2 — WCAG 2.1 Level AA

| Criteria | Conformance | Remarks |
|----------|-------------|---------|
| 1.2.4 Captions (Live) | Not Applicable | No live media. |
| 1.2.5 Audio Description | Not Applicable | No media. |
| 1.3.4 Orientation | Supports | No locked orientation; layouts work in portrait/landscape. |
| 1.3.5 Identify Input Purpose | Supports | The only personal-data-style field (custom domain) is a hostname, fully described by its label. No autofill-dependent inputs. |
| 1.4.3 Contrast (Minimum) | Supports | Computed ratios for the shipped palette: body text 15.1:1, secondary text 7.4:1, dim/helper text 6.8:1 (raised from 4.1:1 in the December 2026 audit), primary-button text 11.0:1, critical-pill white-on-red 5.1:1 — all ≥ 4.5:1. Ratios are asserted by automated tests. |
| 1.4.4 Resize Text | Supports | Text respects browser zoom (the standard mechanism for extension surfaces); panel/warning widths are viewport-relative. |
| 1.4.5 Images of Text | Supports | All text is real text; the logo is a decorative adjacent image. |
| 1.4.10 Reflow | Partially Supports | Panel, warning, Shield, welcome, and landing page reflow to a 320 CSS px width without loss. The toolbar popup is a fixed 318 px surface inside Chrome's popup window; at extreme zoom it relies on popup scrolling rather than reflowing full-width. |
| 1.4.11 Non-text Contrast | Partially Supports | Focus outlines (2 px mint, high contrast), pill fills, and control boundaries meet 3:1 where they identify the control. A few purely decorative hairline borders (chip/card outlines at 1–2:1) are below 3:1 but never the only way to identify a control, which always has a text label and focusable hit area. |
| 1.4.12 Text Spacing | Supports | No fixed-height text containers clip content; line-height tolerates spacing overrides; panel/warning scroll internally when needed. |
| 1.4.13 Content on Hover or Focus | Supports | Hover reveals nothing essential (title attributes only). Toasts are dismissible by time and do not trap focus. |
| 2.4.5 Multiple Ways | Not Applicable | Single-purpose views with no navigation sets to provide multiple routes through. |
| 2.4.6 Headings and Labels | Supports | Headings ("Veil privacy check", "This draft contains sensitive-looking details", "Veil Shield") and labels describe topic/purpose. |
| 2.4.7 Focus Visible | Supports | A 2 px mint `:focus-visible` outline (3 px on the landing page) is defined on every surface, including dynamically created shadow-DOM controls; asserted by tests. |
| 2.5.5 Target Size | Not Applicable (AAA in 2.1) | Primary controls are ≥ 26 px; not claimed at AAA. |
| 3.1.2 Language of Parts | Not Applicable | UI language is English throughout. French/German/Spanish strings occur only inside *detected user content*, not as UI text. |
| 3.2.3 Consistent Navigation | Not Applicable | No repeated navigation blocks in extension surfaces. |
| 3.2.4 Consistent Identification | Supports | The pill ("Veil …") and Shield button keep the same identification on every supported site. |
| 3.3.3 Error Suggestion | Supports | The domain field's error states the expected format ("chat.example.com"); manual-mask and mute flows confirm in text. |
| 3.3.4 Error Prevention (Legal, Financial, Data) | Not Applicable | Veil performs no legal/financial transactions and no data submissions; its pre-send warning is a safeguard, not a submission mechanism. |

## Revised Section 508 — Functional Performance Criteria (Chapter 3)

| Criterion | Conformance | Remarks |
|-----------|-------------|---------|
| 302.1 Without Vision | Partially Supports | Dialogs, forms, toggles, findings, and Shield composer are fully operable with a screen reader (roles, labels, live regions). The host AI site's editor remains the site's responsibility; Veil's fallback "Cloak draft" actions are reachable from the popup without seeing the composer. |
| 302.2 With Limited Vision | Supports | Contrast ≥ 4.5:1 for text (see 1.4.3), visible focus, zoom/reflow behavior per 1.4.4/1.4.10. |
| 302.3 Without Perception of Color | Supports | Risk is always paired with text (counts, labels, token names). |
| 302.4 Without Hearing | Not Applicable | No audio cues anywhere. |
| 302.5 With Limited Manipulation | Supports | Everything is keyboard- and single-pointer-operable; no timing or precision gestures. |
| 302.6 With Limited Reach and Strength | Supports | Controls are in-page near the composer; Shield offers an alternative large typing surface. |
| 302.7 With Limited Language, Cognitive, and Learning | Supports | Plain-language labels, one decision per dialog, consistent flows. Detection is pattern-based and its limits are stated in plain language in the panel, popup, welcome page, and docs. |
| 302.8 With Limited Data Entry | Supports | Almost no typing is required to use Veil's protections (badge → warning → cloak); the optional domain field accepts paste. |
| 302.9 Without Speech | Not Applicable | No speech input/output. |

## Known limitations

1. **Host-page dependency.** Veil's pill anchors to the AI site's composer. If a site's editor is itself inaccessible, Veil inherits that limit (mitigated by popup-driven cloak/restore actions and Shield Mode).
2. **Popup reflow (1.4.10)** is partial, as noted above.
3. **Decorative hairline borders (1.4.11)** are below 3:1; no control relies on them alone.
4. **User-file content** (attached PDFs/images) accessibility is the file author's responsibility; Veil reports unreadable images/files rather than describing their content.
5. This report covers version 0.2.0. The landing page and web app are audited separately in `ACCESSIBILITY-AUDIT.md`; WCAG 2.1 AAA is not claimed for any surface.

## Remarks

Veil is maintained as a public open-source repository. Accessibility defects can be reported through the issue tracker (please describe the assistive technology and browser used; never include real sensitive data in a report). Automated checks guard against regressions in contrast, labelling, focus visibility, and dialog semantics; the audit document records the manual review behind this report.
