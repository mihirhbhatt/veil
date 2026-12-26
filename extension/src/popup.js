/* Veil extension popup. Shows only counts/types/tokens from the content
 * script — never raw prompt values — and saves settings (no text) locally. */
'use strict';

const SITES = {
  'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt',
  'claude.ai': 'claude',
  'gemini.google.com': 'gemini',
  'perplexity.ai': 'perplexity', 'www.perplexity.ai': 'perplexity',
  'copilot.microsoft.com': 'copilot',
  'chat.deepseek.com': 'deepseek',
  'chat.qwen.ai': 'qwen',
  'meta.ai': 'metaai', 'www.meta.ai': 'metaai',
  'grok.com': 'grok', 'www.grok.com': 'grok',
  'lechat.mistral.ai': 'mistral',
  'poe.com': 'poe',
  'huggingface.co': 'huggingchat',
  'kimi.com': 'kimi', 'www.kimi.com': 'kimi',
  'lmarena.ai': 'lmarena',
  'doubao.com': 'doubao',
  'you.com': 'you', 'www.you.com': 'you',
};
const LABELS = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', perplexity: 'Perplexity', copilot: 'Microsoft Copilot', deepseek: 'DeepSeek', qwen: 'Qwen', metaai: 'Meta AI', grok: 'Grok', mistral: 'Mistral Le Chat', poe: 'Poe', huggingchat: 'HuggingChat', kimi: 'Kimi', lmarena: 'LMArena', doubao: 'Doubao', you: 'You.com' };
const DEFAULT_SETTINGS = {
  enabled: true,
  enabledSites: { chatgpt: true, claude: true, gemini: true, perplexity: true, copilot: true, deepseek: true, qwen: true, metaai: true, grok: true, mistral: true, poe: true, huggingchat: true, kimi: true, lmarena: true, doubao: true, you: true },
  strategy: 'tokenize',
  warnBeforeSend: true,
  sensitivity: 'balanced',
  scanAttachments: true,
  disabledTypes: [],
  shieldMode: {},
  customDomains: [],
  noiseHintDismissed: false,
};
const TYPE_LABELS = {
  EMAIL: 'Email addresses', PHONE: 'Phone numbers', ADDRESS: 'Addresses & locations',
  NAME: 'Names', SENSITIVE: 'Confidential wording', NETWORK: 'Private/internal addresses',
  CUSTOM: 'Your manual masks', CARD_EXPIRY: 'Card expiry dates',
};
const CRITICAL_TYPES = new Set(['CREDENTIAL', 'CARD', 'GOV_ID', 'ACCOUNT']);

function normalizeDomain(raw) {
  const value = String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
  const host = value.split(':')[0];
  // Local tools (e.g. an Ollama web UI on localhost:3000) are entered as
  // "localhost" or "127.0.0.1" — Chrome host permissions cover all ports.
  if (host === 'localhost' || host === '127.0.0.1') return host;
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) return '';
  return host;
}

function originPattern(domain) {
  const local = domain === 'localhost' || domain === '127.0.0.1';
  return `${local ? 'http' : 'https'}://${domain}/*`;
}

function renderMuted() {
  const wrap = $('mutedWrap');
  const list = $('mutedList');
  const muted = (settings.disabledTypes || []).filter((t) => !CRITICAL_TYPES.has(t));
  wrap.hidden = !muted.length;
  list.replaceChildren();
  for (const type of muted) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    const text = document.createElement('span');
    text.textContent = TYPE_LABELS[type] || type;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Unmute';
    btn.setAttribute('aria-label', `Unmute warnings about ${TYPE_LABELS[type] || type}`);
    btn.addEventListener('click', async () => {
      settings.disabledTypes = (settings.disabledTypes || []).filter((t) => t !== type);
      await saveSettings();
      renderMuted();
      await refreshStatus();
    });
    chip.append(text, btn);
    list.appendChild(chip);
  }
}

function renderDomains() {
  const list = $('domainList');
  list.replaceChildren();
  for (const domain of settings.customDomains || []) {
    const row = document.createElement('div');
    row.className = 'domain-item';
    const code = document.createElement('code');
    code.textContent = domain;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Remove';
    btn.addEventListener('click', async () => {
      settings.customDomains = (settings.customDomains || []).filter((d) => d !== domain);
      if (settings.shieldMode) delete settings.shieldMode[domain];
      await saveSettings();
      try { await chrome.permissions.remove({ origins: [originPattern(domain)] }); } catch { /* ignore */ }
      try { await chrome.runtime.sendMessage({ type: 'veil:refreshMenus' }); } catch { /* ignore */ }
      renderDomains();
    });
    row.append(code, btn);
    list.appendChild(row);
  }
}

const $ = (id) => document.getElementById(id);
let settings = structuredClone(DEFAULT_SETTINGS);
let activeTab = null;
let siteId = null;
let hostnameNow = '';
function shieldKey() { return siteId || hostnameNow || null; }

function siteForHostname(hostname) {
  if (SITES[hostname]) return SITES[hostname];
  return Object.entries(SITES).find(([host]) => hostname.endsWith('.' + host))?.[1] || null;
}

async function saveSettings() {
  try { await chrome.storage.local.set({ veilSettings: settings }); } catch { /* ignore */ }
}

async function sendToTab(message) {
  if (!activeTab || !activeTab.id) return null;
  try { return await chrome.tabs.sendMessage(activeTab.id, message); }
  catch { return null; }
}

async function refreshStatus() {
  const status = await sendToTab({ type: 'veil:getStatus' });
  const detected = $('detected');
  const cloakBtn = $('cloakBtn');
  const restoreBtn = $('restoreBtn');
  const clearBtn = $('clearBtn');
  if (!status) {
    $('siteStatus').innerHTML = siteId
      ? `Veil is installed, but this ${LABELS[siteId]} tab isn’t responding yet. Type in the message box, then reopen the popup.`
      : 'Open a supported AI site (ChatGPT, Claude, Gemini, DeepSeek, Qwen, Meta AI, Grok…) — or add any domain below — and Veil will watch the message box there.';
    detected.hidden = true;
    cloakBtn.disabled = true;
    restoreBtn.disabled = true;
    clearBtn.disabled = true;
    return;
  }
  $('siteStatus').innerHTML = status.enabled
    ? `Watching <strong>${LABELS[siteId] || 'this site'}</strong> on this device.`
    : `<strong>${LABELS[siteId] || 'This site'}</strong> is paused for Veil.`;
  cloakBtn.disabled = !status.hasComposer || !status.count;
  restoreBtn.disabled = false;
  clearBtn.disabled = !status.vaultTokenCount && !status.manualCount;
  if (status.count > 0) {
    detected.hidden = false;
    const tokens = status.findings.map((f) => f.token).filter((t, i, a) => a.indexOf(t) === i);
    detected.textContent = `${status.count} ${status.count === 1 ? 'pattern' : 'patterns'} in this draft: ${tokens.join('  ')}`;
  } else {
    detected.hidden = true;
  }
}

async function renderStats() {
  try {
    const stored = await chrome.storage.local.get('veilStats');
    const stats = stored.veilStats || { warnings: 0, cloaked: 0 };
    $('stats').textContent = `warnings shown: ${stats.warnings || 0} · drafts cloaked: ${stats.cloaked || 0} (counts only)`;
  } catch { /* ignore */ }
}

async function init() {
  $('version').textContent = 'v' + chrome.runtime.getManifest().version;
  const stored = await chrome.storage.local.get(['veilSettings']).catch(() => ({}));
  if (stored.veilSettings) settings = { ...structuredClone(DEFAULT_SETTINGS), ...stored.veilSettings };

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  activeTab = tabs[0] || null;
  let hostname = '';
  try { hostname = activeTab?.url ? new URL(activeTab.url).hostname : ''; } catch { /* ignore */ }
  hostnameNow = hostname;
  siteId = hostname ? siteForHostname(hostname) : null;
  if (!siteId && hostname) {
    const domains = settings.customDomains || [];
    if (domains.some((d) => hostname === d || hostname.endsWith('.' + d))) siteId = 'custom';
  }

  const siteToggle = $('siteToggle');
  const warnToggle = $('warnToggle');
  const knownSite = siteId && siteId !== 'custom';
  const watched = settings.enabled && (knownSite ? settings.enabledSites[siteId] !== false : true);
  siteToggle.checked = watched;
  siteToggle.disabled = !knownSite;
  warnToggle.checked = settings.warnBeforeSend;
  $('attachToggle').checked = settings.scanAttachments !== false;
  const sk = shieldKey();
  $('shieldToggle').checked = !!(sk && settings.shieldMode && settings.shieldMode[sk] === true);
  $('shieldToggle').disabled = !sk;
  $('strategyTokenize').checked = settings.strategy !== 'mask';
  $('strategyMask').checked = settings.strategy === 'mask';
  const sens = settings.sensitivity || 'balanced';
  $('sensBasic').checked = sens === 'basic';
  $('sensBalanced').checked = sens === 'balanced';
  $('sensStrict').checked = sens === 'strict';
  renderMuted();
  renderDomains();

  siteToggle.addEventListener('change', async () => {
    if (!knownSite) return;
    settings.enabledSites[siteId] = siteToggle.checked;
    settings.enabled = true;
    await saveSettings();
    await refreshStatus();
  });
  warnToggle.addEventListener('change', async () => {
    settings.warnBeforeSend = warnToggle.checked;
    await saveSettings();
  });
  $('attachToggle').addEventListener('change', async () => {
    settings.scanAttachments = $('attachToggle').checked;
    await saveSettings();
  });
  $('shieldToggle').addEventListener('change', async () => {
    const key = shieldKey();
    if (!key) return;
    settings.shieldMode = { ...(settings.shieldMode || {}), [key]: $('shieldToggle').checked };
    await saveSettings();
    await refreshStatus();
  });
  for (const radio of document.querySelectorAll('input[name="sensitivity"]')) {
    radio.addEventListener('change', async () => {
      settings.sensitivity = radio.value;
      await saveSettings();
      await refreshStatus();
    });
  }
  $('domainInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); $('domainAddBtn').click(); }
  });
  $('domainAddBtn').addEventListener('click', async () => {
    const note = $('domainNote');
    const domain = normalizeDomain($('domainInput').value);
    note.hidden = true;
    if (!domain) {
      note.hidden = false;
      note.textContent = 'Enter a domain like chat.example.com — or "localhost" for a local tool (e.g. an Ollama UI).';
      return;
    }
    let granted = false;
    try {
      granted = await chrome.permissions.request({ origins: [originPattern(domain)] });
    } catch { granted = false; }
    if (!granted) {
      note.hidden = false;
      note.textContent = `Veil needs your permission for ${domain} to watch that site. Nothing was added.`;
      return;
    }
    settings.customDomains = [...new Set([...(settings.customDomains || []), domain])];
    await saveSettings();
    try { await chrome.runtime.sendMessage({ type: 'veil:refreshMenus' }); } catch { /* ignore */ }
    $('domainInput').value = '';
    renderDomains();
    note.hidden = false;
    note.textContent = `Added ${domain}. Reload that tab so Veil can start watching its message box.${domain === 'localhost' || domain === '127.0.0.1' ? ' This covers local http pages on that host (any port) — e.g. a localhost Ollama UI.' : ''}`;
  });
  for (const radio of document.querySelectorAll('input[name="strategy"]')) {
    radio.addEventListener('change', async () => {
      settings.strategy = radio.value;
      await saveSettings();
      await refreshStatus();
    });
  }
  $('cloakBtn').addEventListener('click', async () => {
    await sendToTab({ type: 'veil:cloakDraft' });
    await refreshStatus();
    await renderStats();
  });
  $('restoreBtn').addEventListener('click', async () => {
    await sendToTab({ type: 'veil:openRestore' });
    window.close();
  });
  $('clearBtn').addEventListener('click', async () => {
    await sendToTab({ type: 'veil:clearVault' });
    await refreshStatus();
  });

  await refreshStatus();
  await renderStats();
}

init();
