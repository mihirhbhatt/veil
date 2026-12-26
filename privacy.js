/* Veil's privacy helpers run in the browser. No text is sent from this module. */
(function (root) {
  'use strict';

  const TYPE_PRIORITY = { CREDENTIAL: -2, ACCOUNT: -1, CARD: 0, CARD_EXPIRY: 0, GOV_ID: 1, EMAIL: 2, PHONE: 3, ADDRESS: 4, NAME: 5, SENSITIVE: 6, NETWORK: 6, CUSTOM: 9 };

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

  // Global identifier checksums. Each sharply reduces false positives, but
  // none proves a value is a genuinely issued identifier.
  function boundariesOk(source, value, start) {
    const before = source[start - 1] || '';
    const after = source[start + value.length] || '';
    return !/\d/.test(before) && !/\d/.test(after);
  }

  function passesIbanMod97(value) {
    const compact = String(value || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (compact.length < 15 || compact.length > 34) return false;
    const rearranged = compact.slice(4) + compact.slice(0, 4);
    let remainder = 0;
    for (const ch of rearranged) {
      const code = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
      for (const d of code) remainder = (remainder * 10 + Number(d)) % 97;
    }
    return remainder === 1;
  }

  function passesSpanishId(value) {
    const compact = String(value || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const match = /^(?:(\d{8})|([XYZ])(\d{7}))([A-Z])$/.exec(compact);
    if (!match) return false;
    const numbers = match[1] ? match[1] : String('XYZ'.indexOf(match[2])) + match[3];
    return 'TRWAGMYFPDXBNJZSQVHLCKE'[Number(numbers) % 23] === match[4];
  }

  function passesFrenchNir(value) {
    const digits = digitsOnly(value);
    if (digits.length !== 15) return false;
    return Number(digits.slice(13)) === 97 - (Number(digits.slice(0, 13)) % 97);
  }

  function passesBrazilCpf(value) {
    const digits = digitsOnly(value);
    if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
    function checkDigit(count, firstWeight) {
      let sum = 0;
      for (let i = 0; i < count; i += 1) sum += Number(digits[i]) * (firstWeight - i);
      const remainder = sum % 11;
      return remainder < 2 ? 0 : 11 - remainder;
    }
    return checkDigit(9, 10) === Number(digits[9]) && checkDigit(10, 11) === Number(digits[10]);
  }

  function isUkNationalInsurance(value) {
    const compact = String(value || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!/^[A-Z]{2}\d{6}[A-D]$/.test(compact)) return false;
    return !'DFIQUV'.includes(compact[0]) && !'DFIOQUV'.includes(compact[1]);
  }

  function isIndiaPan(value) {
    const compact = String(value || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    return /^[A-Z]{5}\d{4}[A-Z]$/.test(compact) && 'PCFHATBLJG'.includes(compact[3]);
  }

  function isUkPostcode(value) {
    const compact = String(value || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    return compact.length >= 5 && compact.length <= 7 && /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(compact);
  }

  function passesGermanTaxId(value) {
    const digits = digitsOnly(value);
    if (!/^[1-9]\d{10}$/.test(digits)) return false;
    let product = 10;
    for (const ch of digits.slice(0, 10)) {
      let sum = (Number(ch) + product) % 10;
      if (sum === 0) sum = 10;
      product = (sum * 2) % 11;
    }
    return (11 - product) % 10 === Number(digits[10]);
  }

  function shannonEntropy(text) {
    const value = String(text || '');
    if (!value) return 0;
    const counts = new Map();
    for (const ch of value) counts.set(ch, (counts.get(ch) || 0) + 1);
    let entropy = 0;
    for (const count of counts.values()) {
      const p = count / value.length;
      entropy -= p * Math.log2(p);
    }
    return entropy;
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

  // Confidential-wording phrases (health / financial / legal-company), in
  // English, French, German and Spanish. Deliberately multi-word/specific to
  // keep false positives low; these flag *wording*, so the token replaces the
  // phrase only — associated values still need their own pattern or a manual mask.
  const SENSITIVE_PHRASES = [
    ['Health wording', ['medical record', 'patient diagnosis', 'health insurance claim', 'blood test results', 'clinical trial data', 'prescription details', 'dossier médical', 'ordonnance médicale', 'Krankenakte', 'Patientenakte', 'Arztbericht', 'historia clínica', 'expediente médico']],
    ['Financial wording', ['bank account details', 'routing number', 'wire transfer instructions', 'salary is', 'annual salary', 'revenue forecast', 'unreleased earnings', 'insider trading', 'solde du compte', 'virement bancaire', 'Kontostand', 'Bankverbindungsdaten', 'saldo de la cuenta', 'transferencia bancaria']],
    ['Legal / confidential wording', ['trade secret', 'proprietary and confidential', 'strictly confidential', 'internal use only', 'do not share', 'do not disclose', 'do not forward', 'not for distribution', 'attorney-client', 'legally privileged', 'non-disclosure agreement', 'settlement agreement', 'merger plan', 'acquisition target', 'board deck', 'cap table', 'term sheet', 'product roadmap', 'accord de confidentialité', 'secret commercial', 'Vertraulichkeitsvereinbarung', 'Betriebsgeheimnis', 'acuerdo de confidencialidad', 'secreto comercial']],
  ];

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function addKeywordMatches(text, candidates) {
    for (const [label, phrases] of SENSITIVE_PHRASES) {
      const regex = new RegExp('(?<![\\p{L}\\p{N}])(' + phrases.map(escapeRegExp).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
      let match;
      while ((match = regex.exec(text)) !== null) {
        candidates.push({ start: match.index, end: match.index + match[0].length, value: match[0], type: 'SENSITIVE', label });
        if (!match[0].length) regex.lastIndex += 1;
      }
    }
  }

  // Generic high-entropy secret tokens (vendor keys with no known prefix).
  // Charset-relative thresholds: hex alphabets cap at entropy 4.0, so hex
  // gets its own gate; git SHAs/checksums are skipped by context.
  function addGenericSecretMatches(text, candidates) {
    const regex = /[A-Za-z0-9_\-+/=.]{20,}/g;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const token = match[0];
      if (token.includes('@')) continue;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) continue;
      if (!/[A-Za-z]/.test(token) || !/\d/.test(token)) continue;
      if (/^[0-9a-f]+$/i.test(token)) {
        if (token.length < 28) continue;
        const context = text.slice(Math.max(0, match.index - 24), match.index);
        if (/\b(?:commit|sha-?\d*|hash|md5|checksum|digest|etag)\b[\s:=("'`<]*$/i.test(context)) continue;
        if (shannonEntropy(token) <= 3.4) continue;
      } else if (shannonEntropy(token) <= 4.0) {
        continue;
      }
      candidates.push({ start: match.index, end: match.index + token.length, value: token, type: 'CREDENTIAL', label: 'Possible credential' });
    }
  }

  function detect(text) {
    const source = String(text || '');
    const candidates = [];

    addCapturedValues(source, /\b(?:[A-Z0-9]+[_-])*(?:password|passwd|pwd|passwort|contrase[ñn]a|senha|mot[ _-]+de[ _-]+passe|passphrase|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?access[_-]?key|secret[_-]?key|private[_-]?key|credentials?|token)["']?[ \t]*[:=][ \t]*(?:"((?:\\[^\r\n]|[^"\\\r\n])+)"|'((?:\\[^\r\n]|[^'\\\r\n])+)'|([^\s"'`,;}\]]+))/gi, 'CREDENTIAL', 'Possible credential', candidates);
    addCapturedValues(source, /\bBearer[ \t]+([A-Z0-9._~+\/=-]{8,})/gi, 'CREDENTIAL', 'Possible credential', candidates);
    addCapturedValues(source, /\b(?:cvv2?|cvc2?|cid|(?:card[ _-]+)?security[ _-]+code)["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9]+)/gi, 'CREDENTIAL', 'Card security code', candidates);
    addMatches(source, /\b(?:sk-(?:live|test|proj)-[A-Za-z0-9]{12,}|sk-[A-Za-z0-9_-]{20,}|pk-(?:live|test)-[A-Za-z0-9]{12,}|rk-(?:live|test)-[A-Za-z0-9]{12,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{12,}|ASIA[A-Z0-9]{12,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|shpat_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{30,}|pypi-[A-Za-z0-9_-]{20,})\b/g, 'CREDENTIAL', 'Possible credential', candidates);
    addMatches(source, /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, 'CREDENTIAL', 'Possible credential', candidates);
    addMatches(source, /\bhttps:\/\/(?:hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+|discord(?:app)?\.com\/api\/webhooks\/[A-Za-z0-9/_-]+|[a-z0-9-]+\.webhook\.office\.com\/webhookb2\/[^\s"'<>]+|outlook\.office\.com\/webhook\/[^\s"'<>]+)/gi, 'CREDENTIAL', 'Possible credential', candidates);
    addMatches(source, /\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s:/@]+:[^\s:/@]+@[^\s/?#]+/gi, 'CREDENTIAL', 'Possible credential', candidates);
    // Full PEM block, or a truncated paste (header + base64 body lines, no END line).
    addMatches(source, /-----BEGIN ((?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY)-----(?:[\s\S]*?-----END \1-----|(?:\r?\n[ \t]*[A-Za-z0-9+/=]{8,}[ \t]*)+)/g, 'CREDENTIAL', 'Possible credential', candidates);
    addGenericSecretMatches(source, candidates);

    addCapturedValues(source, /\b(?:(?:full|first|last|legal|customer|client|patient|employee|account)[ _-]+)?name\b["']?[ \t]*[:=][ \t]*["']?([\p{L}\p{M}][\p{L}\p{M}'’.-]*(?:[ \t]+(?!(?:(?:full|first|last|legal|customer|client|patient|employee|account)[ _-]+)?name\b["']?[ \t]*[:=])[\p{L}\p{M}][\p{L}\p{M}'’.-]*)*)/giu, 'NAME', 'Possible name', candidates);
    addCapturedValues(source, /\b(?:bank[ _-]+)?(?:account|acct)(?:[ _-]*(?:number|no\.?|num))?["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9](?:[0-9 -]*[0-9])?)/gi, 'ACCOUNT', 'Possible account number', candidates);
    addCapturedValues(source, /\b(?:(?:credit|debit)[ _-]+)?card(?:[ _-]*(?:number|no\.?|num))?["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9](?:[0-9 -]*[0-9])?)/gi, 'CARD', 'Possible payment card', candidates);
    addCapturedValues(source, /\b(?:exp(?:iry|iration)?(?:[ _-]+date)?|valid[ _-]+thru)["']?(?:[ \t]*[:=][ \t]*|[ \t]+)["']?((?:0?[1-9]|1[0-2])[ \t]*[\/-][ \t]*(?:[0-9]{4}|[0-9]{2}))(?![0-9])/gi, 'CARD_EXPIRY', 'Possible card expiry', candidates);
    addCapturedValues(source, /\b(?:postal[ _-]?code|zip(?:[ _-]?code)?|postcode|pin[ _-]?code)["']?[ \t]*[:=][ \t]*["']?([A-Z0-9]{3,8}(?:[ -][A-Z0-9]{2,4})?)/gi, 'ADDRESS', 'Postal code', candidates);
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

    // Global government / tax identifiers, checksum-gated where a public
    // checksum exists. All are pattern+checksum matches, not issued-ID proof.
    addMatches(source, /\b\d{13}[ -]?\d{2}\b/g, 'GOV_ID', 'Possible French NIR', candidates, function (value) {
      return passesFrenchNir(value);
    });
    addMatches(source, /\b(?:\d{8}|[XYZ]\d{7})[ -]?[A-Z]\b/gi, 'GOV_ID', 'Possible Spanish DNI/NIE', candidates, function (value) {
      return passesSpanishId(value);
    });
    addMatches(source, /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, 'GOV_ID', 'Possible Brazil CPF', candidates, function (value) {
      return passesBrazilCpf(value);
    });
    addMatches(source, /\b(?:steuer(?:liche)?[- ]?id(?:entifikationsnummer)?|steuer[- ]?idnr|idnr)\.?[ \t]*[:#]?[ \t]*(\d{2} ?\d{3} ?\d{3} ?\d{3}|\d{11})\b/gi, 'GOV_ID', 'Possible German Steuer-ID', candidates, function (value) {
      const digits = digitsOnly(value);
      return digits.length >= 11 && passesGermanTaxId(digits.slice(-11));
    });
    addMatches(source, /\bpassport\b[ \t]*(?:no\.?|number|#)?[ \t]*[:#]?[ \t]*([A-Z0-9]{6,9})\b/gi, 'GOV_ID', 'Passport number', candidates, function (value) {
      return /\d/.test(value.replace(/^passport\b/i, ''));
    });
    addMatches(source, /\b(?:driver'?s?|driving|drivers)[ \t]+licen[sc]e\b[ \t]*(?:no\.?|number|#)?[ \t]*[:#]?[ \t]*([A-Z0-9]{6,18})\b/gi, 'GOV_ID', 'Driver licence number', candidates, function (value) {
      return /\d/.test(value.replace(/licen[sc]e\b/i, ''));
    });
    addMatches(source, /\b[A-Z]{2} ?\d{6} ?[A-D]\b/gi, 'GOV_ID', 'Possible UK National Insurance', candidates, function (value) {
      return isUkNationalInsurance(value);
    });
    addMatches(source, /\b\d{3} \d{3} \d{4}\b/g, 'GOV_ID', 'Possible UK NHS number', candidates, function (value) {
      return passesLuhn(value);
    });
    addMatches(source, /\b[A-Z]{5}\d{4}[A-Z]\b/g, 'GOV_ID', 'Possible India PAN', candidates, function (value) {
      return isIndiaPan(value);
    });
    addMatches(source, /\b[2-9]\d{3}[ -]\d{4}[ -]\d{4}\b/g, 'GOV_ID', 'Possible Aadhaar-style ID', candidates, function (value, start) {
      if (!boundariesOk(source, value, start)) return false;
      // Exactly three 4-digit groups: don't fire inside longer grouped runs
      // (e.g. chunks of an IBAN or card number).
      const beforeGroup = source.slice(start - 5, start - 1);
      const beforeSep = source[start - 1] || '';
      const beforeGroupStart = start - 6 < 0 || /[\s]/.test(source[start - 6] || ' ');
      if (/[ -]/.test(beforeSep) && /^[A-Z0-9]{4}$/.test(beforeGroup) && beforeGroupStart) return false;
      const after = source.slice(start + value.length, start + value.length + 6);
      const afterMatch = /^[ -]([A-Z0-9]{2,4})(?:[^A-Z0-9]|$)/.exec(after);
      if (afterMatch && /\d/.test(afterMatch[1])) return false;
      return true;
    });

    // IBANs anywhere in the world: country + check digits + BBAN, MOD-97 equal to 1.
    addMatches(source, /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,6}(?: ?[A-Z0-9]{1,3})?\b/gi, 'ACCOUNT', 'IBAN', candidates, function (value) {
      return passesIbanMod97(value);
    });

    // Phones: North-American formats (incl. India-style 10-digit mobiles,
    // which share the shape), plus international (+country code) formats
    // and UK-style 0-prefixed numbers.
    addMatches(source, /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/g, 'PHONE', 'Phone', candidates, function (value, start) {
      return boundariesOk(source, value, start);
    });
    addMatches(source, /\+\d{1,3}(?:[ .-]\d{2,5}){2,4}/g, 'PHONE', 'International phone', candidates, function (value, start) {
      const count = digitsOnly(value).length;
      return count >= 9 && count <= 15 && boundariesOk(source, value, start);
    });
    addMatches(source, /\+\d{8,15}\b/g, 'PHONE', 'International phone', candidates, function (value, start) {
      return boundariesOk(source, value, start);
    });
    addMatches(source, /\b0\d{2,3}[ .-]\d{3,4}[ .-]\d{3,4}\b/g, 'PHONE', 'Phone', candidates, function (value, start) {
      const count = digitsOnly(value).length;
      return count >= 10 && count <= 11 && boundariesOk(source, value, start);
    });
    addMatches(source, /\b0\d{4}[ .-]\d{6}\b/g, 'PHONE', 'Phone', candidates, function (value, start) {
      return boundariesOk(source, value, start);
    });
    addMatches(source, /\b0\d{10}\b/g, 'PHONE', 'Phone', candidates, function (value, start) {
      return boundariesOk(source, value, start);
    });

    addMatches(source, /\b\d{1,6}\s+(?:[A-Z0-9][\w.'’\-]*\s+){0,5}(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|crescent|cres|way|trail|trl|place|pl|parkway|pkwy|rue|allée|allee|calle|avenida|rua|gasse|weg|chaussee|straße|strasse|corso|via)\b\.?/gi, 'ADDRESS', 'Street address', candidates);
    // European/Latin format: street name first, house number after it.
    addMatches(source, /\b(?:rue|calle|avenida|rua|corso|via|gasse|weg|straße|strasse|chemin|camino)\s+(?:[\p{L}][\p{L}\p{M}'’.-]*\s+){0,4}\d{1,5}\b/giu, 'ADDRESS', 'Street address', candidates);
    // German-style compound street names: Hauptstraße 12, Musterweg 3.
    addMatches(source, /\b[\p{L}][\p{L}\p{M}'’.-]*(?:straße|strasse|gasse|weg)\s+\d{1,5}\b/giu, 'ADDRESS', 'Street address', candidates);

    // Postal codes with distinctive shapes, anywhere: Canadian and UK
    // formats stand alone; US ZIP / Indian PIN / German PLZ need a label
    // (handled by the labelled capture above) to avoid flagging any 5-6
    // digit number.
    addMatches(source, /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/gi, 'ADDRESS', 'Postal code', candidates);
    addMatches(source, /\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/gi, 'ADDRESS', 'Postal code', candidates, function (value) {
      return isUkPostcode(value);
    });

    addMatches(source, /[-+]?\d{1,2}\.\d{4,}[ \t]*,[ \t]*[-+]?\d{1,3}\.\d{4,}/g, 'ADDRESS', 'Location coordinates', candidates);
    addMatches(source, /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|127\.0\.0\.1|localhost)(?::\d{2,5})?\b/gi, 'NETWORK', 'Private/local address', candidates);
    addMatches(source, /\bhttps?:\/\/[A-Za-z0-9.-]+\.(?:internal|local|corp|intra|lan|intranet)\b[^\s]*/gi, 'NETWORK', 'Internal URL', candidates);
    addMatches(source, /\b[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)+[^\\/:*?"<>|\r\n\s]+/g, 'ADDRESS', 'File path', candidates);
    addMatches(source, /\\\\[A-Za-z0-9._$-]+\\[^\s\\]+(?:\\[^\s\\]+)*/g, 'ADDRESS', 'File path', candidates);
    addMatches(source, /(?:\/(?:home|Users))\/[A-Za-z0-9._-]+\/\S+/g, 'ADDRESS', 'File path', candidates);

    addKeywordMatches(source, candidates);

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

  function findMatches(text, manualTerms) {
    const source = String(text || '');
    return resolveMatches(source, detect(source).concat(findManualMatches(source, manualTerms)));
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
    const accepted = findMatches(source, manualTerms);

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

  const api = { detect, findManualMatches, findMatches, createVault, redact, unredact, maskPreview, passesLuhn, passesIbanMod97, passesSpanishId, passesFrenchNir, passesBrazilCpf, passesGermanTaxId, shannonEntropy };
  root.VeilPrivacy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
