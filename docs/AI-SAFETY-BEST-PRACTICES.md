# AI Safety — Best Practices for Everyday AI Use

Practical guidance for using AI chatbots (ChatGPT, Claude, Gemini, Perplexity, Copilot, and others) without leaking sensitive data — written for individuals and teams. Companion tools: the Veil extension's badge, warning, cloak, attachment scan, and Shield Mode.

## The 30-second habit

**Think before you paste.** Before sending, ask: *If this exact text were published, what would break?* Passwords, keys, customer rows, patient/client details, home addresses, internal plans, and unreleased numbers should never need to enter a public AI chat in raw form. If the task works with placeholders, use placeholders.

## 1. Credentials: never paste, always rotate

- Passwords, API keys, tokens, private keys, and connection strings in a chat are **exposed the moment they are sent** — regardless of the tool. Cloaking/masking reduces what leaves your machine, but anything real you pasted into a chat should be **rotated** where possible.
- Veil permanently masks detected credentials (`[MASKED_CREDENTIAL]`) and never stores them — but a format it doesn't recognize (your in-house token format, a renamed variable) can slip by. Manual-mask anything secret-shaped before sending.
- Keep configs out of chats: paste the *error*, not the `.env`.

## 2. People data: swap identifiers for tokens

- Replace names/emails/phones/addresses with stable placeholders (`[EMAIL_1]`, `[PHONE_1]`). Veil does this automatically and can restore tokens in replies **in the same tab** — so conversations stay coherent without the raw data leaving your device.
- Government IDs and account numbers exist in every country's formats (SSN/SIN/NI numbers, IBANs, PAN/Aadhaar, CPF…). If a task doesn't truly need the real value, don't send it. Veil checksum-gates many of these so ordinary numbers (dates, balances) aren't flagged.
- Unlabeled names are the classic miss: "my client John from Acme…" — select the name and use **Mask selection** (or right-click).

## 3. Confidential wording matters too

Phrases like *"strictly confidential"*, *"trade secret"*, *"patient diagnosis"*, *"salary is …"*, *"merger plan"*, or *"board deck"* signal that the surrounding text is sensitive even when no identifier is present. Veil flags such wording (English/French/German/Spanish) so you pause and redact the *details*, not just the labels.

## 4. Attachments and screenshots

- Attachments leak too — including **Word comments, tracked changes, headers/footers, and document properties**, which are invisible in the app but extractable from the file. Veil scans DOCX (body + comments/metadata), PDFs, and text files on-device before sending, and blocks sending while a flagged file is attached.
- **Images/screenshots cannot be machine-read by Veil** (no OCR). Treat every screenshot as already-shared: check for keys, tokens, internal URLs, and personal data in the picture itself before attaching.
- If Veil says a file is too large or unreadable, that's *"unknown"*, not *"clean"* — check it manually.

## 5. Tune the bucket, not the seatbelt

- **Sensitivity modes:** Basic (only credentials/cards/IDs interrupt), Balanced (default), Strict (everything interrupts). Pick the strictest one you can tolerate; mute specific noisy *types* (e.g. email) rather than disabling warnings wholesale. Credentials and ID numbers interrupt in every mode and can't be muted — for good reason.
- **Shield Mode (experimental):** when a draft itself is sensitive, type it in Veil's private composer — the AI site can't read it until you approve the cloaked version.
- **Per-site control:** pause Veil on a site you fully trust; keep it on everywhere else. Custom domains you add are granted exactly one domain at a time.

## 6. Verify the cloaked preview

The warning shows exactly what the model will receive. Skim it. Confirm tokens are consistent (`[EMAIL_1]` everywhere the same address appeared), watch for missed details ("the account ending in…" formats, unlabeled names, unusual IDs), and mask manually when in doubt. After sending, restore tokens in replies only inside Veil's tab panel.

## 7. For teams

- Pair tooling with policy: approved AI tools, a no-raw-secrets rule, rotation-on-exposure, and a place to ask before sending client data.
- Remember the limits: pattern detection misses novel formats. Treat Veil as a seatbelt, and the preview check (step 6) as the driver's eyes.
- Never paste real sensitive samples into bug reports or support tickets — synthetic stand-ins (`test@example.com`, `4111 1111 1111 1111`) work for testing.

---

Printable version: [`AI-Safety-Best-Practices.pdf`](AI-Safety-Best-Practices.pdf)

*Veil is a local-first prototype, not a compliance certification for GDPR, PIPEDA/PHIPA, HIPAA, or any other framework. When in doubt, ask your privacy/security owner before sending.*[^1]

[^1]: Detection runs entirely on your device; Veil makes no network calls and stores no prompt text (see `SECURITY-OVERVIEW.md`).
