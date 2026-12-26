/* Veil extension — content script.
 *
 * Brings Veil's web-app privacy engine (src/privacy.js, kept byte-identical
 * to the repo-root privacy.js — see scripts/sync-engine.mjs) to AI chat
 * sites. As you type it shows a small Veil badge near the composer; if you
 * try to send something that matches a known sensitive pattern it pauses
 * and offers to cloak the draft first.
 *
 * Privacy posture (matches the web app):
 *  - Detection and cloaking run entirely in this tab. No network calls.
 *  - The reversible token vault lives only in memory in this tab. It is
 *    never written to chrome.storage, disk, or any server. Closing the tab
 *    discards it.
 *  - Findings in the UI show type labels and tokens/masked previews only,
 *    never raw values.
 *  - Credentials are never tokenized: Veil's engine permanently masks them.
 */
(function () {
  'use strict';

  const P = window.VeilPrivacy;
  if (!P) return;
  if (window.__veilExtensionLoaded) return;
  window.__veilExtensionLoaded = true;

  /* ------------------------------ sites ---------------------------------- */
  // Primary selector first, fallbacks after. AI sites rename their DOM often;
  // a generic "largest visible composer" fallback covers the rest.
  const SITES = {
    chatgpt: {
      hosts: ['chatgpt.com', 'chat.openai.com'],
      input: ['#prompt-textarea', 'div[contenteditable="true"][data-id]', 'textarea[data-id]', 'main textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label="Send"]', 'button[data-testid="send-button"]', 'button[data-testid="composer-send-button"]', 'form button[type="submit"]', 'button[aria-label*="Send" i]'],
    },
    claude: {
      hosts: ['claude.ai'],
      input: ['div.ProseMirror[contenteditable="true"]', 'div[contenteditable="true"]', 'fieldset div[contenteditable]'],
      submit: ['button[aria-label="Send message"]', 'button[aria-label="Send Message"]', 'button[type="submit"]'],
    },
    gemini: {
      hosts: ['gemini.google.com'],
      input: ['div.ql-editor[contenteditable="true"]', 'rich-textarea div[contenteditable="true"]', 'div[contenteditable="true"]'],
      submit: ['button.send-button', 'button[aria-label="Send message"]', 'button[mattooltip="Submit"]'],
    },
    perplexity: {
      hosts: ['perplexity.ai', 'www.perplexity.ai'],
      input: ['textarea[data-testid="search-input"]', 'textarea[placeholder]', 'main textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label="Submit"]', 'button[aria-label="Submit Search"]', 'button[type="submit"]'],
    },
    copilot: {
      hosts: ['copilot.microsoft.com'],
      input: ['textarea#userInput', 'textarea[placeholder]', 'div[contenteditable="true"]', 'main textarea'],
      submit: ['button[type="submit"]', 'button[aria-label="Submit"]', 'button[title="Submit"]'],
    },
    deepseek: {
      hosts: ['chat.deepseek.com'],
      input: ['textarea[placeholder*="DeepSeek" i]', 'textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    qwen: {
      hosts: ['chat.qwen.ai'],
      input: ['textarea[placeholder]', 'textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    metaai: {
      hosts: ['meta.ai', 'www.meta.ai'],
      input: ['div[contenteditable="true"]', 'textarea'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    grok: {
      hosts: ['grok.com', 'www.grok.com'],
      input: ['textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    mistral: {
      hosts: ['lechat.mistral.ai'],
      input: ['textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    poe: {
      hosts: ['poe.com'],
      input: ['textarea[placeholder]', 'textarea'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    huggingchat: {
      hosts: ['huggingface.co'],
      pathPrefix: '/chat',
      input: ['textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    kimi: {
      hosts: ['kimi.com', 'www.kimi.com'],
      input: ['div[contenteditable="true"]', 'textarea'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    lmarena: {
      hosts: ['lmarena.ai'],
      input: ['textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    doubao: {
      hosts: ['doubao.com'],
      input: ['textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
    you: {
      hosts: ['you.com', 'www.you.com'],
      input: ['textarea', 'div[contenteditable="true"]'],
      submit: ['button[aria-label*="Send" i]', 'button[type="submit"]'],
    },
  };

  function siteIdForHost(hostname) {
    for (const [id, site] of Object.entries(SITES)) {
      if (site.pathPrefix && !location.pathname.startsWith(site.pathPrefix)) continue;
      if (site.hosts.some((h) => hostname === h || hostname.endsWith('.' + h))) return id;
    }
    return 'custom';
  }
  const SITE_ID = siteIdForHost(location.hostname);
  const SITE = SITES[SITE_ID] || { input: [], submit: [] };

  /* ----------------------------- settings -------------------------------- */
  const DEFAULT_SETTINGS = {
    enabled: true,
    enabledSites: { chatgpt: true, claude: true, gemini: true, perplexity: true, copilot: true, deepseek: true, qwen: true, metaai: true, grok: true, mistral: true, poe: true, huggingchat: true, kimi: true, lmarena: true, doubao: true, you: true },
    strategy: 'tokenize',
    warnBeforeSend: true,
    sensitivity: 'balanced', // basic | balanced | strict — which risk tiers interrupt
    scanAttachments: true,
    disabledTypes: [],       // muted finding types ("don't warn again"); critical types can never be muted
    shieldMode: {},          // per-site Shield Mode opt-in (experimental)
    customDomains: [],       // user-granted extra AI sites (experimental)
    noiseHintDismissed: false,
  };
  // Critical types always interrupt (in every sensitivity mode) and can never be muted.
  const CRITICAL_TYPES = new Set(['CREDENTIAL', 'CARD', 'GOV_ID', 'ACCOUNT']);
  const SITE_KEY = SITE_ID === 'custom' ? location.hostname : SITE_ID;
  let settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));

  async function loadSettings() {
    try {
      const stored = await chrome.storage.local.get('veilSettings');
      if (stored && stored.veilSettings) {
        settings = { ...structuredClone(DEFAULT_SETTINGS), ...stored.veilSettings };
      }
    } catch {
      /* storage unavailable (e.g. preview contexts) — defaults stand */
    }
  }

  function siteEnabled() {
    if (!settings.enabled) return false;
    if (SITE_ID === 'custom') {
      const host = location.hostname;
      return (settings.customDomains || []).some((d) => host === d || host.endsWith('.' + d));
    }
    return settings.enabledSites?.[SITE_ID] !== false;
  }

  async function persistSettings() {
    try { await chrome.storage.local.set({ veilSettings: settings }); } catch { /* ignore */ }
  }

  // Risk tiers: credentials/cards/gov IDs are critical; accounts and
  // confidential wording are high; everything else is medium.
  function riskTier(items) {
    if (!items || !items.length) return 'safe';
    if (items.some((i) => CRITICAL_TYPES.has(i.type))) return 'critical';
    if (items.some((i) => i.type === 'ACCOUNT' || i.type === 'SENSITIVE')) return 'high';
    return 'medium';
  }

  function shouldInterrupt(items) {
    if (!settings.warnBeforeSend || !items.length) return false;
    const tier = riskTier(items);
    if (tier === 'critical') return true;
    const mode = settings.sensitivity || 'balanced';
    if (mode === 'basic') return false;
    if (mode === 'strict') return tier !== 'safe';
    return tier === 'high'; // balanced: medium findings badge but don't interrupt
  }

  let statsWriteChain = Promise.resolve();
  function bumpStat(key) {
    // Counts only. Never text, values, or finding details.
    statsWriteChain = statsWriteChain.then(async () => {
      try {
        const stored = await chrome.storage.local.get('veilStats');
        const stats = stored.veilStats || { warnings: 0, cloaked: 0, outcomes: { redacted: 0, sentAnyway: 0, edited: 0 } };
        stats.outcomes = { redacted: 0, sentAnyway: 0, edited: 0, ...(stats.outcomes || {}) };
        stats[key] = (stats[key] || 0) + 1;
        await chrome.storage.local.set({ veilStats: stats });
      } catch { /* ignore */ }
    });
  }

  function recordOutcome(action) {
    statsWriteChain = statsWriteChain.then(async () => {
      try {
        const stored = await chrome.storage.local.get('veilStats');
        const stats = stored.veilStats || { warnings: 0, cloaked: 0, outcomes: { redacted: 0, sentAnyway: 0, edited: 0 } };
        stats.outcomes = { redacted: 0, sentAnyway: 0, edited: 0, ...(stats.outcomes || {}) };
        if (action in stats.outcomes) stats.outcomes[action] += 1;
        await chrome.storage.local.set({ veilStats: stats });
      } catch { /* ignore */ }
    });
  }

  /* ------------------------------- state --------------------------------- */
  const state = {
    composer: null,
    vault: P.createVault(),      // memory-only, this tab, this session
    manualTerms: [],             // memory-only manual masks for this tab
    current: { items: [], safe: '', text: '' },
    suppressUntil: 0,
    warningAction: null,
    panelOpen: false,
    scanTimer: null,
    posFrame: null,
    attachments: [],             // counts/kinds only — never file text or names
    shieldFrame: null,
    shieldNonce: '',
  };
  const suppressed = () => {
    if (Date.now() >= state.suppressUntil) return false;
    if (!state.composer || readText(state.composer) !== state.suppressText) {
      state.suppressUntil = 0;
      return false;
    }
    return true;
  };

  /* --------------------------- composer access --------------------------- */
  function isVisible(el) {
    if (!el || el.disabled || el.readOnly) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 8) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }

  function largestVisibleComposer() {
    const candidates = [...document.querySelectorAll('textarea, div[contenteditable="true"]')].filter(isVisible);
    if (!candidates.length) return null;
    return candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect(); const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    })[0];
  }

  function findComposer() {
    for (const selector of SITE.input) {
      const el = document.querySelector(selector);
      if (el && isVisible(el)) return el;
    }
    return largestVisibleComposer();
  }

  function readText(el) {
    if (!el) return '';
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return el.value || '';
    return (el.innerText || el.textContent || '').replace(/\u00a0/g, ' ');
  }

  function writeText(el, text) {
    el.focus();
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, text); else el.value = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return el.isConnected && readText(el) === text;
    }
    // contenteditable (ChatGPT/Claude/Gemini): replace via insertText so the
    // host editor (ProseMirror/Lexical/Quill) sees a normal edit + input event.
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch { /* fall through */ }
    if (!ok) el.textContent = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return el.isConnected && readText(el) === text;
  }

  function looksLikeSendButton(el) {
    if (!el || el.tagName !== 'BUTTON') return false;
    if (el.getAttribute('type') === 'submit') return true;
    const hay = [el.getAttribute('aria-label'), el.getAttribute('data-testid'), el.getAttribute('title'), el.id]
      .filter(Boolean).join(' ').toLowerCase();
    return /\bsend\b|\bsubmit\b|send-button|composer-submit/.test(hay);
  }

  function findSendButton() {
    for (const selector of SITE.submit) {
      const el = document.querySelector(selector);
      if (el && !el.disabled && isVisible(el)) return el;
    }
    const buttons = [...document.querySelectorAll('button')].filter((b) => !b.disabled && isVisible(b) && looksLikeSendButton(b));
    if (state.composer) {
      const near = buttons.filter((b) => {
        const c = state.composer.getBoundingClientRect(); const r = b.getBoundingClientRect();
        return Math.abs(r.bottom - c.bottom) < 220 && r.right > c.left - 80;
      });
      if (near.length) return near[0];
    }
    return buttons[0] || null;
  }

  /* ------------------------------ analysis ------------------------------- */
  const TOKEN_TYPES = 'CUSTOM|CARD|CARD_EXPIRY|ACCOUNT|NAME|GOV_ID|EMAIL|PHONE|ADDRESS|SENSITIVE|NETWORK';

  function displayToken(item) {
    if (settings.strategy !== 'mask') return item.token;
    return item.token.replace(new RegExp('^\\[(' + TOKEN_TYPES + ')_\\d+\\]$'), '[MASKED_$1]');
  }

  function applyMaskStrategy(safe) {
    return safe.replace(new RegExp('\\[(' + TOKEN_TYPES + ')_\\d+\\]', 'g'), '[MASKED_$1]');
  }

  function disabledTypeSet() {
    return new Set((settings.disabledTypes || []).filter((t) => !CRITICAL_TYPES.has(t)));
  }

  // Muted types are left as-is: swap their tokens back to the original values
  // (from the vault used for this redact) so badge, preview and cloak agree.
  function applyDisabledTypes(safe, items, vault) {
    const disabled = disabledTypeSet();
    if (!disabled.size) return safe;
    let out = safe;
    for (const item of items) {
      if (!disabled.has(item.type)) continue;
      const original = vault && vault.tokenToValue ? vault.tokenToValue.get(item.token) : null;
      if (original) out = out.split(item.token).join(original);
    }
    return out;
  }

  function effectiveItems(items) {
    const disabled = disabledTypeSet();
    return disabled.size ? items.filter((i) => !disabled.has(i.type)) : items;
  }

  // Analyze with a throwaway vault so merely *looking* at a draft never
  // writes values into the session vault. Only an explicit cloak does.
  function analyze(text) {
    if (!text || !text.trim()) return { items: [], safe: text || '' };
    const vault = P.createVault();
    const result = P.redact(text, vault, state.manualTerms);
    const unmuted = applyDisabledTypes(result.safe, result.items, vault);
    return {
      items: effectiveItems(result.items),
      safe: settings.strategy === 'mask' ? applyMaskStrategy(unmuted) : unmuted,
    };
  }

  function cloakCurrentDraft() {
    const el = state.composer;
    if (!el) return false;
    const text = readText(el);
    if (!text.trim()) return false;
    let items;
    let safe;
    if (settings.strategy === 'mask') {
      // Throwaway vault: masked values are never kept, even in memory.
      const vault = P.createVault();
      const result = P.redact(text, vault, state.manualTerms);
      items = effectiveItems(result.items);
      safe = applyMaskStrategy(applyDisabledTypes(result.safe, result.items, vault));
    } else {
      // Tokenize into the session vault. Veil's engine guarantees detected
      // credentials are replaced with [MASKED_CREDENTIAL] and never vaulted.
      const result = P.redact(text, state.vault, state.manualTerms);
      items = effectiveItems(result.items);
      safe = applyDisabledTypes(result.safe, result.items, state.vault);
    }
    if (!items.length) {
      toast('Veil found no known patterns in this draft.');
      return false;
    }
    if (!writeText(el, safe)) {
      toast('Veil could not replace the draft safely. Nothing was sent; review the draft.');
      return false;
    }
    bumpStat('cloaked');
    recordOutcome('redacted');
    const hasCredential = items.some((i) => i.type === 'CREDENTIAL');
    toast(`Cloaked ${items.length} ${items.length === 1 ? 'item' : 'items'} in this tab.${hasCredential ? ' Credentials were permanently masked.' : ''}`);
    scheduleScan();
    return true;
  }

  /* --------------------------------- UI ----------------------------------- */
  const SHIELD = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5 16 4.6v4.8c0 3.7-2.5 6.8-6 8.1-3.5-1.3-6-4.4-6-8.1V4.6l6-2.1Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m7.2 9.8 1.8 1.8 3.8-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const host = document.createElement('div');
  host.id = 'veil-extension-host';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      button, textarea, pre { font: inherit; }
      #veilWrap { position:absolute; pointer-events:none; font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
      #pill { pointer-events:auto; display:inline-flex; align-items:center; gap:6px; height:28px; padding:0 11px 0 8px;
        border-radius:999px; border:1px solid rgba(180,241,212,.35); background:#0d171b; color:#b4f1d4;
        font-size:12px; font-weight:650; cursor:pointer; box-shadow:0 6px 20px rgba(0,0,0,.35); }
      #pill svg { width:16px; height:16px; }
      #pill.clean { color:#9aaea7; border-color:rgba(190,228,218,.18); }
      #pill.dirty { color:#0b1114; background:#eccd91; border-color:#eccd91; }
      #pill.critical { color:#fff; background:#b0513f; border-color:#b0513f; }
      #pill:focus-visible, button:focus-visible, textarea:focus-visible { outline:2px solid #79d7ad; outline-offset:2px; }
      #panel { pointer-events:auto; position:absolute; right:0; bottom:calc(100% + 8px); width:min(380px, calc(100vw - 24px));
        max-height:min(70vh, 560px); overflow:auto; background:#101c20; color:#e7f1ed; border:1px solid rgba(190,228,218,.18);
        border-radius:14px; box-shadow:0 18px 50px rgba(0,0,0,.5); padding:14px; font-size:13px; line-height:1.45; }
      #panel h2 { margin:0; font-size:13px; letter-spacing:.02em; }
      .panel-head { display:flex; align-items:center; gap:8px; margin-bottom:4px; }
      .panel-head svg { width:18px; height:18px; color:#79d7ad; }
      .panel-head .x { margin-left:auto; }
      .icon-btn { pointer-events:auto; width:26px; height:26px; border-radius:8px; border:1px solid rgba(190,228,218,.15);
        background:transparent; color:#9aaea7; cursor:pointer; font-size:15px; line-height:1; }
      .finding { display:flex; align-items:center; gap:8px; padding:7px 9px; border:1px solid rgba(190,228,218,.1);
        border-radius:9px; margin-top:6px; background:rgba(255,255,255,.02); }
      .finding code { margin-left:auto; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11.5px;
        color:#b4f1d4; background:rgba(121,215,173,.1); padding:2px 7px; border-radius:6px; }
      .finding.critical code { color:#ffd9d2; background:rgba(239,110,90,.18); }
      .finding small { display:block; color:#8fa89e; font-size:11px; }
      .label { margin:12px 0 4px; font-size:10.5px; font-weight:700; letter-spacing:.1em; color:#7c928a; text-transform:uppercase; }
      pre.safe { margin:0; white-space:pre-wrap; word-break:break-word; background:#0a1114; border:1px solid rgba(190,228,218,.12);
        border-radius:9px; padding:9px 10px; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; color:#cfe0d8; }
      .actions { display:flex; gap:8px; margin-top:12px; flex-wrap:wrap; }
      .btn { pointer-events:auto; border-radius:9px; padding:8px 12px; font-size:12.5px; font-weight:650; cursor:pointer;
        border:1px solid rgba(180,241,212,.3); background:transparent; color:#d5e7df; }
      .btn.primary { background:#79d7ad; border-color:#79d7ad; color:#0b1114; }
      .btn.danger { border-color:rgba(239,160,140,.5); color:#f0b3a6; }
      .btn:hover { filter:brightness(1.08); }
      .note { margin:10px 0 0; color:#8fa89e; font-size:11px; }
      .chip { display:inline-flex; align-items:center; gap:6px; margin:6px 6px 0 0; padding:3px 5px 3px 9px; border-radius:999px;
        border:1px solid rgba(190,228,218,.16); color:#9aaea7; font-size:11.5px; }
      .chip button { pointer-events:auto; border:0; background:none; color:#9aaea7; cursor:pointer; font-size:14px; padding:0 3px; }
      #restoreInput { pointer-events:auto; width:100%; min-height:64px; resize:vertical; background:#0a1114; color:#e7f1ed;
        border:1px solid rgba(190,228,218,.16); border-radius:9px; padding:8px 10px; font-size:12px; }
      details { margin-top:12px; border-top:1px solid rgba(190,228,218,.1); padding-top:10px; }
      summary { pointer-events:auto; cursor:pointer; color:#b4f1d4; font-weight:650; font-size:12.5px; }
      #toast { pointer-events:none; position:absolute; right:0; bottom:calc(100% + 8px); width:max-content; max-width:min(340px, 90vw);
        background:#18292d; color:#d3e8de; border:1px solid rgba(180,241,212,.25); border-radius:10px; padding:8px 11px;
        font-size:12px; box-shadow:0 10px 30px rgba(0,0,0,.45); }
      #maskSelBtn { pointer-events:auto; position:fixed; z-index:2147483647; display:inline-flex; align-items:center; gap:6px;
        height:28px; padding:0 10px; border-radius:999px; border:1px solid #79d7ad; background:#0d171b; color:#b4f1d4;
        font-size:12px; font-weight:650; cursor:pointer; box-shadow:0 6px 20px rgba(0,0,0,.4); }
      #maskSelBtn svg { width:14px; height:14px; }
      #shieldBtn { pointer-events:auto; display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 10px 0 7px; margin-left:6px;
        border-radius:999px; border:1px solid rgba(166,212,229,.45); background:#0d171b; color:#a6d4e5;
        font-size:12px; font-weight:650; cursor:pointer; box-shadow:0 6px 20px rgba(0,0,0,.35); vertical-align:top; }
      #shieldBtn svg { width:15px; height:15px; }
      .finding .mute { pointer-events:auto; flex:0 0 auto; border:1px solid rgba(190,228,218,.18); background:transparent; color:#9aaea7;
        border-radius:7px; padding:3px 8px; font-size:11px; font-weight:600; cursor:pointer; }
      .finding .mute:hover { color:#e7f1ed; border-color:rgba(190,228,218,.4); }
      .attach-row { display:flex; align-items:center; gap:8px; padding:7px 9px; border:1px solid rgba(190,228,218,.1);
        border-radius:9px; margin-top:6px; background:rgba(255,255,255,.02); font-size:12.5px; }
      .attach-row code { margin-left:auto; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color:#eccd91; }
      #warning { pointer-events:auto; position:fixed; inset:0; display:grid; place-items:center; background:rgba(4,8,10,.62); padding:16px; }
      .warn-card { width:min(480px, 100%); max-height:88vh; overflow:auto; background:#101c20; color:#e7f1ed;
        border:1px solid rgba(236,205,145,.35); border-radius:16px; box-shadow:0 24px 70px rgba(0,0,0,.6); padding:18px; font-size:13.5px; line-height:1.5; }
      .warn-card h2 { margin:6px 0 4px; font-size:17px; }
      .warn-card p { margin:0 0 6px; color:#9aaea7; }
      .warn-actions { display:flex; flex-direction:column; gap:8px; margin-top:14px; }
      .warn-actions .btn { width:100%; padding:10px 12px; }
      [hidden] { display:none !important; }
    </style>
    <div id="veilWrap" hidden>
      <button id="pill" type="button" aria-haspopup="dialog" aria-expanded="false">${SHIELD}<span id="pillLabel">Veil</span></button><button id="shieldBtn" type="button" hidden title="Open Veil Shield private composer">${SHIELD}<span>Shield</span></button>
      <section id="panel" hidden role="dialog" aria-label="Veil privacy check">
        <div class="panel-head">${SHIELD}<h2>Veil privacy check</h2>
          <button class="icon-btn x" id="panelClose" type="button" aria-label="Close Veil panel">×</button></div>
        <div id="findings" aria-live="polite"></div>
        <div class="label">What the model will receive</div>
        <pre class="safe" id="safePreview"></pre>
        <div id="manualWrap"></div>
        <div id="attachWrap"></div>
        <div class="actions">
          <button class="btn primary" id="cloakOnlyBtn" type="button">Cloak draft</button>
          <button class="btn" id="cloakSendBtn" type="button">Cloak &amp; send</button>
          <button class="btn" id="clearVaultBtn" type="button">Clear tab vault</button>
          <button class="btn" id="clearAttachBtn" type="button" hidden>Clear attachment results</button>
        </div>
        <details id="restoreDetails">
          <summary>Restore a reply containing tokens</summary>
          <p class="note">Paste the model's reply here. Tokens are restored using this tab's vault only — the reply text is not sent anywhere.</p>
          <textarea id="restoreInput" aria-label="Model reply containing Veil tokens" placeholder="Hi, I'll reply to [EMAIL_1] …"></textarea>
          <div class="actions">
            <button class="btn primary" id="restoreBtn" type="button">Restore tokens</button>
            <button class="btn" id="restoreClearBtn" type="button">Clear</button>
          </div>
          <div class="label">Restored (locally)</div>
          <pre class="safe" id="restoreOut" hidden></pre>
        </details>
        <p class="note">Detection and cloaking run in this tab. The vault is memory-only and is discarded when the tab closes. Credentials are permanently masked, never tokenized.</p>
      </section>
      <div id="toast" hidden role="status"></div>
    </div>
    <button id="maskSelBtn" type="button" hidden>${SHIELD}Mask selection with Veil</button>
    <div id="warning" hidden>
      <div class="warn-card" role="alertdialog" aria-modal="true" aria-labelledby="warnTitle" aria-describedby="warnDesc">
        <div class="panel-head">${SHIELD}<strong style="letter-spacing:.08em;font-size:11px;color:#eccd91">BEFORE YOU SEND</strong></div>
        <h2 id="warnTitle">This draft contains sensitive-looking details</h2>
        <p id="warnDesc">Veil found the patterns below in this tab. The model has not received anything from Veil — but it will if you send the original.</p>
        <div id="warnFindings"></div>
        <div class="label">Cloaked version</div>
        <pre class="safe" id="warnSafe"></pre>
        <p class="note" id="warnCredNote" hidden>⚠ A credential was found. Credentials are always permanently masked — they are never stored in the vault and cannot be restored.</p>
        <p class="note" id="warnAttachNote" hidden></p>
        <div class="warn-actions">
          <button class="btn primary" id="warnCloakSend" type="button">Cloak &amp; send</button>
          <button class="btn" id="warnCloakOnly" type="button">Cloak draft, keep editing</button>
          <button class="btn danger" id="warnSendAnyway" type="button">Send original anyway</button>
          <button class="btn" id="warnKeep" type="button">Keep editing</button>
        </div>
      </div>
    </div>`;
  document.documentElement.appendChild(host);

  const el = (id) => root.getElementById(id);
  const wrap = el('veilWrap');
  const pill = el('pill');
  const pillLabel = el('pillLabel');
  const panel = el('panel');
  const toastNode = el('toast');
  const warningEl = el('warning');
  let toastTimer = null;

  function toast(message) {
    toastNode.textContent = message;
    toastNode.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastNode.hidden = true; }, 3400);
  }

  function renderFindings(container, items, allowMute) {
    container.replaceChildren();
    if (!items.length) {
      const p = document.createElement('div');
      p.className = 'note';
      p.textContent = 'No known patterns found. Unlabeled names and unusual identifiers can still be present — select text and use “Mask selection with Veil”.';
      container.appendChild(p);
      return;
    }
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'finding' + (item.type === 'CREDENTIAL' ? ' critical' : '');
      const text = document.createElement('span');
      text.textContent = item.label;
      const sub = document.createElement('small');
      sub.textContent = item.type === 'CREDENTIAL' ? 'permanently masked — never stored' : 'will become a session token';
      text.appendChild(sub);
      const code = document.createElement('code');
      code.textContent = displayToken(item);
      row.append(text, code);
      if (allowMute && !CRITICAL_TYPES.has(item.type)) {
        const mute = document.createElement('button');
        mute.type = 'button';
        mute.className = 'mute';
        mute.textContent = 'Mute';
        mute.setAttribute('aria-label', `Mute — don't warn again about ${item.label}`);
        mute.title = "Don't warn again about this type (change in the Veil popup)";
        mute.addEventListener('click', async () => {
          settings.disabledTypes = [...new Set([...(settings.disabledTypes || []), item.type])];
          await persistSettings();
          recordOutcome('edited');
          closeWarning(false);
          scanNow();
          toast(`Muted ${item.label} warnings. Unmute anytime in the Veil popup.`);
        });
        row.appendChild(mute);
      }
      container.appendChild(row);
    }
  }

  function attachmentFindingTotal() {
    return state.attachments.reduce((sum, a) => sum + (a.total || 0), 0);
  }

  function renderAttachments() {
    const holder = el('attachWrap');
    if (!holder) return;
    holder.replaceChildren();
    el('clearAttachBtn').hidden = !state.attachments.length;
    if (!state.attachments.length) return;
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = 'Attachments scanned in this tab';
    holder.appendChild(label);
    const KIND_LABEL = { image: 'Image', docx: 'Word document', pdf: 'PDF', text: 'Text file', unsupported: 'File', 'too-large': 'File' };
    for (const entry of state.attachments) {
      const row = document.createElement('div');
      row.className = 'attach-row';
      const text = document.createElement('span');
      let detail;
      if (entry.kind === 'image') detail = 'Veil can’t read text in images — check screenshots for secrets before sending.';
      else if (entry.unreadable) detail = 'Veil couldn’t extract text from this file — check it manually before sending.';
      else if (entry.kind === 'too-large') detail = 'File too large for Veil to scan (over 10 MB) — check it manually.';
      else if (entry.kind === 'unsupported') detail = 'Veil can’t scan this file type — check it manually before sending.';
      else if (entry.total > 0) detail = `Found ${entry.total} known ${entry.total === 1 ? 'pattern' : 'patterns'} — Veil can’t cloak file contents. Remove the file or share only a cloaked copy.`;
      else detail = 'No known patterns found in the extracted text.';
      text.textContent = (KIND_LABEL[entry.kind] || 'File') + ' — ' + detail;
      row.appendChild(text);
      if (entry.total > 0) {
        const code = document.createElement('code');
        code.textContent = Object.entries(entry.counts).map(([type, n]) => `${type}×${n}`).join(' ');
        row.appendChild(code);
      }
      holder.appendChild(row);
    }
  }

  function renderManualChips() {
    const holder = el('manualWrap');
    holder.replaceChildren();
    if (!state.manualTerms.length) return;
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = 'Manually masked in this tab';
    holder.appendChild(label);
    state.manualTerms.forEach((term, index) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      const text = document.createElement('span');
      text.textContent = 'CUSTOM · ' + P.maskPreview(term);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Remove manual mask ${P.maskPreview(term)}`);
      remove.addEventListener('click', () => {
        state.manualTerms.splice(index, 1);
        scanNow();
      });
      chip.append(text, remove);
      holder.appendChild(chip);
    });
  }

  function renderPanel() {
    renderFindings(el('findings'), state.current.items, true);
    el('safePreview').textContent = state.current.text.trim() ? state.current.safe : '(empty draft)';
    renderManualChips();
    renderAttachments();
  }

  function setPanelOpen(open) {
    state.panelOpen = open;
    panel.hidden = !open;
    pill.setAttribute('aria-expanded', String(open));
    if (open) { renderPanel(); positionUI(); }
  }

  function renderPill() {
    const hasText = !!state.current.text.trim();
    const n = state.current.items.length;
    const tier = riskTier(state.current.items);
    pill.className = '';
    if (!siteEnabled()) { wrap.hidden = true; return; }
    if (!state.composer) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const shieldBtn = el('shieldBtn');
    if (shieldBtn) shieldBtn.hidden = !(settings.shieldMode && settings.shieldMode[SITE_KEY] === true);
    let label;
    if (n > 0) {
      pill.classList.add(tier === 'critical' ? 'critical' : 'dirty');
      label = `Veil · ${n} found`;
    } else if (hasText) {
      pill.classList.add('clean');
      label = 'Veil · no known patterns';
    } else {
      pill.classList.add('clean');
      label = 'Veil';
    }
    const attachTotal = attachmentFindingTotal();
    if (attachTotal > 0) label += ` · ${attachTotal} in files`;
    pillLabel.textContent = label;
  }

  function positionUI() {
    if (state.posFrame) return;
    state.posFrame = requestAnimationFrame(() => {
      state.posFrame = null;
      const composer = state.composer;
      if (!composer || !composer.isConnected) return;
      const rect = composer.getBoundingClientRect();
      if (rect.width < 10) return;
      const above = Math.max(8, window.innerHeight - rect.top + 8);
      wrap.style.bottom = `${above}px`;
      wrap.style.right = `${Math.max(12, window.innerWidth - rect.right)}px`;
    });
  }

  function scanNow() {
    if (!state.composer || !state.composer.isConnected) {
      state.current = { items: [], safe: '', text: '' };
      renderPill();
      return;
    }
    const text = readText(state.composer);
    state.current = { ...analyze(text), text };
    renderPill();
    if (state.panelOpen) renderPanel();
    positionUI();
  }

  function scheduleScan() {
    clearTimeout(state.scanTimer);
    state.scanTimer = setTimeout(scanNow, 200);
  }

  /* --------------------------- pre-send warning -------------------------- */
  function openWarning(action) {
    scanNow();
    renderFindings(el('warnFindings'), state.current.items, true);
    el('warnSafe').textContent = state.current.safe;
    el('warnCredNote').hidden = !state.current.items.some((i) => i.type === 'CREDENTIAL');
    const attachTotal = attachmentFindingTotal();
    const attachNote = el('warnAttachNote');
    if (attachTotal > 0) {
      attachNote.hidden = false;
      attachNote.textContent = `${attachTotal} known ${attachTotal === 1 ? 'pattern was' : 'patterns were'} found in a scanned attachment. Text cloaking cannot change file contents — remove the attachment or share only a cloaked copy.`;
    } else {
      attachNote.hidden = true;
      attachNote.textContent = '';
    }
    state.warningAction = action || { via: 'enter' };
    warningEl.hidden = false;
    bumpStat('warnings');
    el('warnCloakSend').focus();
  }

  function closeWarning(refocus) {
    warningEl.hidden = true;
    state.warningAction = null;
    if (refocus !== false && state.composer) state.composer.focus();
  }

  function triggerSend(action) {
    const composer = state.composer;
    const expectedText = composer ? readText(composer) : '';
    setTimeout(() => {
      if (!composer || !composer.isConnected || state.composer !== composer || readText(composer) !== expectedText) {
        toast('The draft changed before sending. Nothing was sent; review the draft.');
        return;
      }
      state.suppressUntil = Date.now() + 2500;
      state.suppressText = expectedText;
      const btn = (action && action.button && action.button.isConnected ? action.button : null) || findSendButton();
      if (btn && !btn.disabled) { btn.click(); return; }
      composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }, 60);
  }

  function shouldWarnNow() {
    if (!siteEnabled()) return false;
    const draftRisky = shouldInterrupt(state.current.items);
    const attachmentRisky = settings.scanAttachments !== false && attachmentFindingTotal() > 0;
    return draftRisky || attachmentRisky;
  }

  function isInComposer(node) {
    if (!state.composer || !node) return false;
    return node === state.composer || (node instanceof Node && state.composer.contains(node));
  }

  document.addEventListener('keydown', (event) => {
    if (!warningEl.hidden) {
      if (event.key === 'Escape') { event.preventDefault(); closeWarning(); }
      else if (event.key === 'Tab') {
        // Intentional, escapable focus trap for the modal warning (WCAG 2.1.2).
        const focusables = [...warningEl.querySelectorAll('button')].filter((b) => !b.disabled);
        if (focusables.length) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
      }
      return;
    }
    if (!state.composer || !siteEnabled()) return;
    if (suppressed()) return;
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && isInComposer(event.target)) {
      event.preventDefault();
      setPanelOpen(true);
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    if (!isInComposer(event.target)) return;
    scanNow();
    if (shouldWarnNow()) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      openWarning({ via: 'enter' });
    }
  }, true);

  document.addEventListener('click', (event) => {
    if (!warningEl.hidden || suppressed() || !siteEnabled()) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (path.includes(host)) return; // clicks inside Veil's own UI
    const button = path.find((n) => n instanceof HTMLElement && n.tagName === 'BUTTON') || null;
    if (!button || !(looksLikeSendButton(button) || SITE.submit.some((s) => button.matches(s)))) return;
    scanNow();
    if (shouldWarnNow()) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      openWarning({ via: 'button', button });
    }
  }, true);

  document.addEventListener('submit', (event) => {
    if (!warningEl.hidden || suppressed() || !siteEnabled()) return;
    if (state.composer && event.target.contains(state.composer)) {
      scanNow();
      if (shouldWarnNow()) {
        event.preventDefault();
        event.stopPropagation();
        openWarning({ via: 'submit', button: findSendButton() });
      }
    }
  }, true);

  /* ------------------------------ UI wiring ------------------------------ */
  pill.addEventListener('click', () => setPanelOpen(!state.panelOpen));
  el('panelClose').addEventListener('click', () => setPanelOpen(false));
  el('cloakOnlyBtn').addEventListener('click', () => { if (cloakCurrentDraft()) setPanelOpen(false); });
  el('cloakSendBtn').addEventListener('click', () => {
    setPanelOpen(false);
    if (cloakCurrentDraft()) triggerSend({ via: 'panel' });
  });
  el('clearVaultBtn').addEventListener('click', clearSessionVault);
  el('restoreBtn').addEventListener('click', () => {
    const input = el('restoreInput');
    const out = el('restoreOut');
    const restored = P.unredact(input.value, state.vault);
    out.textContent = restored || '(nothing to restore)';
    out.hidden = false;
    if (state.vault.tokenToValue.size === 0) {
      out.textContent = '(this tab’s vault is empty — tokens can only be restored in the tab that cloaked them)';
    }
  });
  el('restoreClearBtn').addEventListener('click', () => {
    el('restoreInput').value = '';
    el('restoreOut').hidden = true;
  });
  el('clearAttachBtn').addEventListener('click', () => {
    state.attachments = [];
    renderAttachments();
    renderPill();
    toast('Attachment scan results cleared for this tab.');
  });
  el('warnKeep').addEventListener('click', () => { recordOutcome('edited'); closeWarning(); });
  el('warnCloakOnly').addEventListener('click', () => { closeWarning(false); cloakCurrentDraft(); });
  el('warnCloakSend').addEventListener('click', () => {
    const action = state.warningAction;
    closeWarning(false);
    if (cloakCurrentDraft()) triggerSend(action);
  });
  el('warnSendAnyway').addEventListener('click', () => {
    recordOutcome('sentAnyway');
    const action = state.warningAction;
    closeWarning(false);
    triggerSend(action);
  });
  warningEl.addEventListener('click', (event) => {
    if (event.target === warningEl) closeWarning();
  });

  function clearSessionVault() {
    state.vault = P.createVault();
    state.manualTerms = [];
    state.attachments = [];
    scanNow();
    toast('Tab vault, manual masks and attachment results cleared.');
  }

  /* ------------------------- attachment scanning ------------------------- */
  const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

  function kindOfFile(file) {
    const name = (file.name || '').toLowerCase();
    const type = (file.type || '').toLowerCase();
    if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|bmp|heic|tiff?)$/.test(name)) return 'image';
    if (type.includes('wordprocessingml') || name.endsWith('.docx') || name.endsWith('.docm')) return 'docx';
    if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
    if (type.startsWith('text/') || /\.(txt|md|csv|log|json|html?|xml|ya?ml|toml|ini|env)$/i.test(name)) return 'text';
    return 'unsupported';
  }

  async function scanFile(file) {
    const kind = kindOfFile(file);
    if (kind === 'image') return { kind, total: 0, counts: {}, unreadable: false };
    if (file.size > MAX_ATTACHMENT_BYTES) return { kind: 'too-large', total: 0, counts: {}, unreadable: false };
    let text = '';
    try {
      const buffer = await file.arrayBuffer();
      if (kind === 'docx') text = await window.VeilDocx.extractDocxText(new Uint8Array(buffer));
      else if (kind === 'pdf') text = await window.VeilPdf.extractPdfText(new Uint8Array(buffer));
      else if (kind === 'text') text = new TextDecoder('utf-8').decode(buffer);
    } catch {
      text = '';
    }
    if (!text) return { kind, total: 0, counts: {}, unreadable: true };
    const result = analyze(text);
    const counts = {};
    for (const item of result.items) counts[item.type] = (counts[item.type] || 0) + 1;
    return { kind, total: result.items.length, counts, unreadable: false };
  }

  async function scanFiles(files) {
    if (!files || !files.length) return;
    if (settings.scanAttachments === false) return;
    for (const file of [...files]) {
      const entry = await scanFile(file);
      state.attachments.push(entry);
      if (entry.total > 0) bumpStat('attachmentsFlagged');
      renderAttachments();
      renderPill();
      if (state.panelOpen) renderPanel();
    }
    if (state.attachments.length) {
      const flagged = state.attachments.filter((a) => a.total > 0).length;
      const images = state.attachments.filter((a) => a.kind === 'image').length;
      let message = `Veil scanned ${state.attachments.length} ${state.attachments.length === 1 ? 'attachment' : 'attachments'}${flagged ? ` — ${flagged} ${flagged === 1 ? 'has' : 'have'} known patterns. Cloaking text can’t change files; remove flagged files or share only cloaked copies.` : '.'}`;
      if (images) message += ' Veil can’t read text in images.';
      toast(message);
    }
  }

  function watchForAttachments() {
    document.addEventListener('change', (event) => {
      const target = event.target;
      if (target && target.tagName === 'INPUT' && target.type === 'file' && target.files && target.files.length) {
        scanFiles(target.files);
      }
    }, true);
    document.addEventListener('drop', (event) => {
      if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) scanFiles(event.dataTransfer.files);
    }, true);
    document.addEventListener('paste', (event) => {
      const files = event.clipboardData && event.clipboardData.files;
      if (files && files.length) scanFiles(files);
    }, true);
  }

  /* --------------------------- manual masking ---------------------------- */
  const maskSelBtn = el('maskSelBtn');
  let pendingSelection = '';

  function currentSelection() {
    const composer = state.composer;
    if (!composer) return null;
    if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
      const start = composer.selectionStart; const end = composer.selectionEnd;
      if (start === null || start === end) return null;
      const text = composer.value.slice(start, end);
      const rect = composer.getBoundingClientRect();
      return { text, x: rect.left + 12, y: rect.bottom + 6 };
    }
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    if (!isInComposer(selection.anchorNode) || !isInComposer(selection.focusNode)) return null;
    const text = selection.toString();
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    return { text, x: rect.left, y: rect.bottom + 6 };
  }

  function checkSelection() {
    if (!siteEnabled() || !warningEl.hidden) { maskSelBtn.hidden = true; return; }
    const found = currentSelection();
    const text = found ? found.text.trim() : '';
    if (!text || text.length > 200) { maskSelBtn.hidden = true; pendingSelection = ''; return; }
    pendingSelection = text;
    maskSelBtn.hidden = false;
    maskSelBtn.style.left = `${Math.min(Math.max(8, found.x), window.innerWidth - 180)}px`;
    maskSelBtn.style.top = `${Math.min(found.y, window.innerHeight - 36)}px`;
  }

  function addManualTerm(raw) {
    const term = String(raw || '').trim();
    if (!term) return false;
    if (!state.manualTerms.some((t) => t.toLocaleLowerCase() === term.toLocaleLowerCase())) {
      state.manualTerms.push(term);
    }
    scanNow();
    return true;
  }

  maskSelBtn.addEventListener('click', () => {
    if (addManualTerm(pendingSelection)) toast('Manual mask added for this tab.');
    maskSelBtn.hidden = true;
    if (state.composer) state.composer.focus();
  });

  let selectionTimer = null;
  const scheduleSelectionCheck = () => { clearTimeout(selectionTimer); selectionTimer = setTimeout(checkSelection, 120); };
  document.addEventListener('selectionchange', scheduleSelectionCheck);
  document.addEventListener('mouseup', scheduleSelectionCheck);
  document.addEventListener('keyup', scheduleSelectionCheck);

  /* ------------------------------ Shield Mode ------------------------------
   * Experimental: an extension-origin composer iframe the AI provider cannot
   * read. Text only crosses into the page composer after the user approves
   * the cloaked version here (via the background relay, nonce-tagged). The
   * iframe page shows masked findings only — it never receives raw values. */
  function shieldEnabled() {
    return !!(settings.shieldMode && settings.shieldMode[SITE_KEY] === true);
  }

  function closeShield() {
    if (state.shieldFrame) {
      state.shieldFrame.remove();
      state.shieldFrame = null;
    }
    state.shieldNonce = '';
    if (state.composer && state.composer.isConnected) state.composer.focus();
  }

  function openShield() {
    if (!siteEnabled()) return;
    closeShield();
    const nonce = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
    state.shieldNonce = nonce;
    const frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL('src/secure-composer.html');
    frame.setAttribute('aria-label', 'Veil Shield private composer');
    frame.title = 'Veil Shield private composer';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483647;background:#081014;';
    state.shieldFrame = frame;
    document.documentElement.appendChild(frame);
    const relay = (data) => {
      try {
        chrome.runtime.sendMessage({ type: 'veil:shieldRelay', nonce, ...data }, () => {
          if (chrome.runtime.lastError) { /* relay unavailable */ }
        });
      } catch { /* ignore */ }
    };
    relay({ action: 'open', host: location.hostname });
    frame.addEventListener('load', () => {
      relay({ action: 'ready' });
      const payload = analyze(readText(state.composer));
      frame.contentWindow.postMessage({ type: 'veil-shield:init', text: readText(state.composer), safe: payload.safe, items: payload.items }, '*');
    });
  }

  el('shieldBtn').addEventListener('click', openShield);

  try {
    window.addEventListener('message', (event) => {
      if (!state.shieldFrame || event.source !== state.shieldFrame.contentWindow) return;
      const data = event.data || {};
      if (data.type === 'veil-shield:requestScan') {
        const payload = analyze(String(data.text || ''));
        event.source.postMessage({ type: 'veil-shield:scanResult', items: payload.items, safe: payload.safe }, '*');
      } else if (data.type === 'veil-shield:submit') {
        let safe = null;
        let items = [];
        if (data.approved) {
          const result = analyze(String(data.text || ''));
          items = result.items;
          if (settings.strategy === 'mask') {
            safe = result.safe;
          } else {
            const vaulted = P.redact(String(data.text || ''), state.vault, state.manualTerms);
            items = effectiveItems(vaulted.items);
            safe = applyDisabledTypes(vaulted.safe, vaulted.items, state.vault);
          }
        }
        try {
          chrome.runtime.sendMessage({ type: 'veil:shieldRelay', nonce: state.shieldNonce, action: 'submit', approved: !!data.approved, safe, items }, () => {
            if (chrome.runtime.lastError) { /* ignore */ }
          });
        } catch { /* ignore */ }
        if (data.approved && safe && state.composer) {
          if (writeText(state.composer, safe)) recordOutcome('redacted');
          else toast('Veil could not replace the draft safely. Review the draft before sending.');
          scanNow();
        }
      } else if (data.type === 'veil-shield:close') {
        closeShield();
      }
    }, { passive: true });
  } catch { /* ignore */ }

  /* ------------------------------ messages ------------------------------- */
  function statusPayload() {
    return {
      ok: true,
      siteId: SITE_ID,
      enabled: siteEnabled(),
      hasComposer: !!state.composer,
      count: state.current.items.length,
      findings: state.current.items.map((i) => ({ type: i.type, label: i.label, token: displayToken(i) })),
      vaultTokenCount: state.vault.tokenToValue.size,
      manualCount: state.manualTerms.length,
      strategy: settings.strategy,
      warnBeforeSend: settings.warnBeforeSend,
      sensitivity: settings.sensitivity || 'balanced',
      disabledTypes: settings.disabledTypes || [],
      attachmentTotal: attachmentFindingTotal(),
      attachmentsScanned: state.attachments.length,
      shieldEnabled: shieldEnabled(),
    };
  }

  try {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return;
      if (message.type === 'veil:getStatus') { scanNow(); sendResponse(statusPayload()); }
      else if (message.type === 'veil:maskSelection') {
        const ok = addManualTerm(message.text);
        if (ok) toast('Manual mask added for this tab.');
        sendResponse({ ok });
      } else if (message.type === 'veil:cloakDraft') {
        sendResponse({ ok: cloakCurrentDraft() });
      } else if (message.type === 'veil:openRestore') {
        ensureComposer();
        setPanelOpen(true);
        el('restoreDetails').open = true;
        el('restoreInput').focus();
        sendResponse({ ok: true });
      } else if (message.type === 'veil:clearVault') {
        clearSessionVault();
        sendResponse({ ok: true });
      }
    });
  } catch { /* no chrome messaging in this context */ }

  /* ------------------------------- lifecycle ----------------------------- */
  function ensureComposer() {
    const found = findComposer();
    if (found !== state.composer) {
      state.composer = found;
      scanNow();
    }
    positionUI();
  }

  document.addEventListener('input', (event) => {
    if (isInComposer(event.target) || event.target === state.composer) scheduleScan();
  }, true);
  document.addEventListener('focusin', (event) => {
    if (isInComposer(event.target)) { ensureComposer(); scanNow(); }
  }, true);
  window.addEventListener('resize', positionUI, { passive: true });
  document.addEventListener('scroll', positionUI, { passive: true, capture: true });

  const observer = new MutationObserver(() => {
    if (!state.composer || !state.composer.isConnected) ensureComposer();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setInterval(ensureComposer, 2500);

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.veilSettings) {
        loadSettings().then(() => { renderPill(); scanNow(); });
      }
    });
  } catch { /* ignore */ }

  let lastNoiseCheck = 0;
  async function maybeShowNoiseHint() {
    if (settings.noiseHintDismissed) return;
    const now = Date.now();
    if (now - lastNoiseCheck < 120000) return;
    lastNoiseCheck = now;
    try {
      const stored = await chrome.storage.local.get('veilStats');
      const outcomes = (stored && stored.veilStats && stored.veilStats.outcomes) || {};
      const total = (outcomes.redacted || 0) + (outcomes.sentAnyway || 0) + (outcomes.edited || 0);
      if (total >= 20 && (outcomes.sentAnyway || 0) / total > 0.6) {
        toast('Veil notices you often send anyway — consider Basic sensitivity or muting a warning type in the popup.');
      }
    } catch { /* ignore */ }
  }

  (async function init() {
    await loadSettings();
    ensureComposer();
    watchForAttachments();
    scanNow();
    maybeShowNoiseHint();
  })();
})();
