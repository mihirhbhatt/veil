# Accessibility Audit — Veil

**Date:** 25 December 2026 · **Auditor:** project maintainer (self-audit) · **Build:** extension 0.2.0 (December 2026) · **Companion:** [`VPAT.md`](VPAT.md)

## Scope

In scope (Veil's own surfaces):

- Chrome extension toolbar popup (`extension/src/popup.html|css|js`)
- Welcome page (`extension/src/welcome.html`)
- In-page shadow-DOM UI: pill, privacy panel, pre-send warning, toasts, manual-mask button (`extension/src/content.js`)
- Shield Mode composer page (`extension/src/secure-composer.html|css|js`)
- Landing page (`site/index.html`) and privacy page (`site/privacy.html`) — reviewed for the same rules; detailed conformance claims are made in the VPAT for the extension, the landing page is covered by the same automated checks where noted.

Out of scope: the host AI websites' own editors (ChatGPT, Claude, …) and the contents of user files. Veil depends on those surfaces for composer access; mitigations are noted per finding.

## Method

1. **Manual source review** of every interactive surface against WCAG 2.1 A/AA criteria (the VPAT tables record the criterion-by-criterion result).
2. **Programmatic contrast calculation** (WCAG relative-luminance formula) for every text/background pairing in the shipped palettes.
3. **Automated regression tests** in `extension/tests/extension.test.mjs` (runs in CI): contrast ratios for the palette pairs, presence of `role="alertdialog"` + `aria-modal` + labelledby/describedby on the warning, `aria-live` regions, `aria-label`s on icon-only controls, `:focus-visible` rules on all surfaces, label association for every popup input, the modal focus trap and Escape handling, Shield frame title and Escape-to-close, and the domain field's Enter-to-add behavior.
4. **Keyboard/focus simulation** of the content script under jsdom (warning opens on Enter, focus lands in the dialog, Escape/botones dismiss, focus returns to the composer).

## Findings and remediation

| ID | Severity | Finding | Criterion | Resolution in this build |
|----|----------|---------|-----------|--------------------------|
| A1 | Serious | Helper/dim text color `#6c807a` measured **4.14:1** on the panel background `#101c20` (needs 4.5:1) — used for finding sub-labels, notes, popup footer, Shield hints. | 1.4.3 | Raised to `#8fa89e` (**6.83:1** on `#101c20`, 7.49:1 on `#0a1114`) in `content.js`, `popup.css`, `secure-composer.css`, `welcome.html`. Automated test asserts the palette ratios and that the old value does not return. |
| A2 | Serious | The modal pre-send warning moved focus in but had **no focus trap** — Tab could walk into the host page behind the dialog while `aria-modal="true"` was claimed. | 2.1.2, 2.4.3 | Implemented an intentional, escapable trap: Tab/Shift+Tab cycle within the warning (including dynamically added Mute buttons); Escape and all action buttons dismiss; dismissal returns focus to the composer. |
| A3 | Moderate | Shield iframe had an `aria-label` but **no `title`**, and no Escape key to leave Shield; focus was not restored to the composer on close. | 1.3.1, 2.1.2, 4.1.2 | Added `frame.title`; Escape inside Shield posts the same close message as Cancel; the parent returns focus to the site composer when Shield closes. |
| A4 | Moderate | Custom-domain field required reaching the Add button with a pointer for keyboard users (no form submit semantics). | 2.1.1 | Enter in the field now activates Add; the result note is a polite live region (see A5). |
| A5 | Moderate | Domain validation errors were written to a plain `<p>` — screen readers were not notified. | 3.3.1, 4.1.3 | The note gained `role="status"` + `aria-live="polite"`. |
| A6 | Minor | Label-in-name mismatches: the pill's accessible name ("Veil privacy check") did not contain its changing visible text ("Veil · 3 found"); Shield's label diverged from its visible "Shield"; Mute buttons' names lacked the visible word "Mute". | 2.5.3 | Pill name now *is* its visible text; Shield button keeps visible-text-first naming with the long description in `title`; Mute buttons are named "Mute — don't warn again about …". |
| A7 | Minor | Landing page used smooth scrolling and transitions with no `prefers-reduced-motion` accommodation. | 2.2.2 (good practice) | Added a reduced-motion media query disabling smooth scroll and near-zeroing animation/transition durations. |

## Contrast results (computed)

| Pairing | Ratio | Verdict |
|---------|-------|---------|
| Body text `#e7f1ed` on panel `#101c20` | **15.06:1** | AAA pass |
| Secondary text `#9aaea7` on panel | **7.43:1** | AAA pass |
| Helper text `#8fa89e` on panel (was 4.14:1 at `#6c807a`) | **6.83:1** | AA pass |
| Helper text `#8fa89e` on `#0a1114` | **7.49:1** | AAA pass |
| Primary button text `#0b1114` on mint `#79d7ad` | **10.99:1** | AAA pass |
| Dirty-pill text `#0b1114` on amber `#eccd91` | **12.41:1** | AAA pass |
| Critical-pill text `#ffffff` on red `#b0513f` | **5.13:1** | AA pass |

## Remaining known issues (tracked, not hidden)

1. **1.4.10 Reflow — popup.** Chrome popups are fixed-size windows; at 200% zoom the 318 px popup relies on popup scrolling. The in-page surfaces (panel, warning, Shield, welcome, landing) reflow to 320 CSS px. *Status: partial; documented in the VPAT.*
2. **1.4.11 Non-text contrast — decorative borders.** A few hairline outlines (chips/cards) are intentionally subtle and below 3:1; no essential control identification depends on them alone (text labels + focus outlines carry that). *Status: partial; documented in the VPAT.*
3. **Host-page dependency.** If a chat site's editor traps keyboard focus or lacks labels, Veil's anchored UI inherits the problem. Mitigations shipped: popup-driven cloak/restore actions, Shield Mode as an independent typing surface. *Status: external dependency, monitored via site-selector updates.*
4. **No independent certification.** This audit and the VPAT are self-assessments by the maintainer. Automated tests prevent regressions in the checked properties; they are not a substitute for third-party evaluation with assistive technologies.

## How to re-run the automated checks

```bash
node extension/tests/extension.test.mjs   # manifest, engine sync, privacy audit, accessibility assertions, SBOM hash check
node tests/privacy.test.js                # engine behavior
python3 -m pytest tests -q                # Python mirror
```

CI (`.github/workflows/ci.yml`) runs all of the above on every push.
