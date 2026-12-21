/* Veil's privacy helpers run in the browser. No text is sent from this module. */
(function (root) {
  'use strict';

  const TYPE_PRIORITY = { CREDENTIAL: -2, ACCOUNT: -1, CARD: 0, CARD_EXPIRY: 0, GOV_ID: 1, EMAIL: 2, PHONE: 3, ADDRESS: 4, NAME: 5, CUSTOM: 9 };

  function digitsOnly(value) {
    return String(value).replace(/\D/g, '');
  }

  function passesLuhn(value) {
    const digits = digitsOnly(value);
    if (!digits.length) return false;
    let sum = 0;
    let doubleDigit = false;
    for (let i = digits.length - 1; i >= 0; i -= 1) {
      let digit = Number(digits[i]);
      if (doubleDigit) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      doubleDigit = !doubleDigit;
    }
    return sum % 10 === 0;
  }

  function addMatches(text, regex, type, label, candidates, validate) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const value = match[0];
      const start = match.index;
      const end = start + value.length;
      if (validate && !validate(value, start)) continue;
      candidates.push({ start, end, value, type, label });
      if (!value.length) regex.lastIndex += 1;
    }
  }

  function addCapturedValues(text, regex, type, label, candidates) {
    let match;
    while ((match = regex.exec(text)) !== null) {
      let value = match.slice(1).find(Boolean);
      if (!value) continue;
      if (type === 'NAME') value = value.replace(/[.'’-]+$/u, '');
      if (!value) continue;
      const start = match.index + match[0].lastIndexOf(value);
      candidates.push({ start, end: start + value.length, value, type, label });
    }
  }

  function addRepeatedLabeledValues(source, candidates) {
    for (const item of candidates.slice()) {
      if (item.type !== 'NAME' && item.type !== 'ACCOUNT') continue;
      const escaped = item.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'giu');
      let match;
      while ((match = regex.exec(source)) !== null) {
        const before = source.slice(Math.max(0, match.index - 2), match.index);
        const after = source.slice(match.index + match[0].length, match.index + match[0].length + 2);
        if (/[\p{L}\p{M}\p{N}_]$/u.test(before) || /^[\p{L}\p{M}\p{N}_]/u.test(after)) continue;
        candidates.push({ start: match.index, end: match.index + match[0].length, value: match[0], type: item.type, label: item.label });
      }
    }
  }

  function resolveMatches(source, candidates) {
    // Keep entire overlapping sensitive ranges, with credentials taking precedence.
    for (const type of ['CREDENTIAL', 'ACCOUNT', 'CARD', 'CARD_EXPIRY', 'NAME']) {
      for (let i = 0; i < candidates.length; i += 1) {
        const current = candidates[i];
        if (current.type !== type) continue;
        for (let j = 0; j < candidates.length;) {
          const other = candidates[j];
          if (j !== i && current.start < other.end && current.end > other.start) {
            current.start = Math.min(current.start, other.start);
            current.end = Math.max(current.end, other.end);
            candidates.splice(j, 1);
            if (j < i) i -= 1;
            j = 0;
          } else {
            j += 1;
          }
        }
        current.value = source.slice(current.start, current.end);
      }
    }
    candidates.sort(function (a, b) {
      return a.start - b.start || (TYPE_PRIORITY[a.type] ?? 9) - (TYPE_PRIORITY[b.type] ?? 9) || (b.end - b.start) - (a.end - a.start);
    });
    const accepted = [];
    for (const candidate of candidates) {
      if (candidate.start < 0 || candidate.end > source.length || candidate.end <= candidate.start) continue;
      if (accepted.some(function (item) { return candidate.start < item.end && candidate.end > item.start; })) continue;
      accepted.push(candidate);
    }
    return accepted;
  }

  function detect(text) {
    const source = String(text || '');
    const candidates = [];

    addCapturedValues(source, /\b(?:[A-Z0-9]+[_-])*(?:password|passwd|pwd|api[_-]?key|access[_-]?token|client[_-]?secret|secret[_-]?access[_-]?key|secret[_-]?key|token)["']?[ \t]*[:=][ \t]*(?:"((?:\\[^\r\n]|[^"\\\r\n])+)"|'((?:\\[^\r\n]|[^'\\\r\n])+)'|([^\s"'`,;}\]]+))/gi, 'CREDENTIAL', 'Possible credential', candidates);
    addCapturedValues(source, /\bBearer[ \t]+([A-Z0-9._~+\/=-]{8,})/gi, 'CREDENTIAL', 'Possible credential', candidates);
    addCapturedValues(source, /\b(?:cvv2?|cvc2?|cid|(?:card[ _-]+)?security[ _-]+code)["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9]+)/gi, 'CREDENTIAL', 'Card security code', candidates);
    addMatches(source, /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|sk-[A-Za-z0-9_-]{20,})\b/g, 'CREDENTIAL', 'Possible credential', candidates);
    addMatches(source, /-----BEGIN ((?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY)-----[\s\S]*?-----END \1-----/g, 'CREDENTIAL', 'Possible credential', candidates);

    addCapturedValues(source, /\b(?:(?:full|first|last|legal|customer|client|patient|employee|account)[ _-]+)?name\b["']?[ \t]*[:=][ \t]*["']?([\p{L}\p{M}][\p{L}\p{M}'’.-]*(?:[ \t]+(?!(?:(?:full|first|last|legal|customer|client|patient|employee|account)[ _-]+)?name\b["']?[ \t]*[:=])[\p{L}\p{M}][\p{L}\p{M}'’.-]*)*)/giu, 'NAME', 'Possible name', candidates);
    addCapturedValues(source, /\b(?:bank[ _-]+)?(?:account|acct)(?:[ _-]*(?:number|no\.?|num))?["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9](?:[0-9 -]*[0-9])?)/gi, 'ACCOUNT', 'Possible account number', candidates);
    addCapturedValues(source, /\b(?:(?:credit|debit)[ _-]+)?card(?:[ _-]*(?:number|no\.?|num))?["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9](?:[0-9 -]*[0-9])?)/gi, 'CARD', 'Possible payment card', candidates);
    addCapturedValues(source, /\b(?:exp(?:iry|iration)?(?:[ _-]+date)?|valid[ _-]+thru)["']?(?:[ \t]*[:=][ \t]*|[ \t]+)["']?((?:0?[1-9]|1[0-2])[ \t]*[\/-][ \t]*(?:[0-9]{4}|[0-9]{2}))(?![0-9])/gi, 'CARD_EXPIRY', 'Possible card expiry', candidates);
    addRepeatedLabeledValues(source, candidates);

    addMatches(source, /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, 'EMAIL', 'Email', candidates);

    // Common North American card formats. Luhn validation reduces false positives.
    addMatches(source, /\b(?:\d[ -]?){13,19}\b/g, 'CARD', 'Payment card', candidates, function (value) {
      const count = digitsOnly(value).length;
      return count >= 13 && count <= 19 && passesLuhn(value);
    });

    // US SSN-style values. This is a pattern match, not a validation of an issued ID.
    addMatches(source, /\b\d{3}[- ]\d{2}[- ]\d{4}\b/g, 'GOV_ID', 'Possible SSN', candidates, function (value) {
      const digits = digitsOnly(value);
      return !digits.startsWith('000') && !digits.startsWith('666') && !digits.startsWith('9');
    });

    // Canadian SIN-style 9-digit values; Luhn is only a checksum, not proof of identity.
    addMatches(source, /\b\d{3}[- ]?\d{3}[- ]?\d{3}\b/g, 'GOV_ID', 'Possible SIN', candidates, function (value) {
      return passesLuhn(value);
    });

    addMatches(source, /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/g, 'PHONE', 'Phone', candidates, function (value, start) {
      const before = source[start - 1] || '';
      const after = source[start + value.length] || '';
      return !/\d/.test(before) && !/\d/.test(after);
    });

    addMatches(source, /\b\d{1,6}\s+(?:[A-Z0-9][\w.'’\-]*\s+){0,5}(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|crescent|cres|way|trail|trl|place|pl|parkway|pkwy)\b\.?/gi, 'ADDRESS', 'Street address', candidates);

    return resolveMatches(source, candidates);
  }

  function findManualMatches(text, manualTerms) {
    const source = String(text || '');
    const lower = source.toLocaleLowerCase();
    const matches = [];
    for (const rawTerm of (manualTerms || [])) {
      const term = String(typeof rawTerm === 'string' ? rawTerm : rawTerm.value || '').trim();
      if (!term) continue;
      const needle = term.toLocaleLowerCase();
      let from = 0;
      while (from < source.length) {
        const start = lower.indexOf(needle, from);
        if (start === -1) break;
        matches.push({ start, end: start + term.length, value: source.slice(start, start + term.length), type: 'CUSTOM', label: 'Manually selected' });
        from = start + Math.max(needle.length, 1);
      }
    }
    return matches;
  }

  function createVault() {
    return { valueToToken: new Map(), tokenToValue: new Map(), counters: Object.create(null) };
  }

  function tokenFor(vault, item) {
    const key = item.type + '\u0000' + item.value.toLocaleLowerCase();
    if (vault.valueToToken.has(key)) return vault.valueToToken.get(key);
    vault.counters[item.type] = (vault.counters[item.type] || 0) + 1;
    const token = '[' + item.type + '_' + vault.counters[item.type] + ']';
    vault.valueToToken.set(key, token);
    vault.tokenToValue.set(token, item.value);
    return token;
  }

  function redact(text, vault, manualTerms) {
    const source = String(text || '');
    const safeVault = vault || createVault();
    const accepted = resolveMatches(source, detect(source).concat(findManualMatches(source, manualTerms)));

    let safe = '';
    let cursor = 0;
    const items = [];
    const seen = new Set();
    for (const candidate of accepted) {
      safe += source.slice(cursor, candidate.start);
      const token = candidate.type === 'CREDENTIAL' ? '[MASKED_CREDENTIAL]' : tokenFor(safeVault, candidate);
      safe += token;
      if (candidate.type === 'CREDENTIAL' || !seen.has(token)) {
        items.push({ type: candidate.type, label: candidate.label, token });
        seen.add(token);
      }
      cursor = candidate.end;
    }
    safe += source.slice(cursor);
    return { safe, items, vault: safeVault };
  }

  function unredact(text, vault) {
    let restored = String(text || '');
    if (!vault || !vault.tokenToValue) return restored;
    const entries = Array.from(vault.tokenToValue.entries()).sort(function (a, b) { return b[0].length - a[0].length; });
    for (const [token, value] of entries) restored = restored.split(token).join(value);
    return restored;
  }

  function maskPreview(value) {
    const text = String(value || '');
    if (text.includes('@')) {
      const parts = text.split('@');
      const local = parts[0];
      return (local.slice(0, 1) || '•') + '•••@' + (parts[1] || '•••');
    }
    const digits = digitsOnly(text);
    if (digits.length >= 7) return '•••• ' + digits.slice(-4);
    if (text.length <= 3) return '•••';
    return text.slice(0, 1) + '••••' + text.slice(-1);
  }

  const api = { detect, findManualMatches, createVault, redact, unredact, maskPreview, passesLuhn };
  root.VeilPrivacy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
