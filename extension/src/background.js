/* Veil extension — background service worker.
 *
 * Owns only settings defaults and context menus. It never sees prompt text:
 * the selection text from a context-menu click is forwarded straight to the
 * tab's content script and is not stored or logged here.
 */
'use strict';

const DEFAULT_SETTINGS = {
  enabled: true,
  enabledSites: { chatgpt: true, claude: true, gemini: true, perplexity: true, copilot: true, deepseek: true, qwen: true, metaai: true, grok: true, mistral: true, poe: true, huggingchat: true, kimi: true, lmarena: true, doubao: true, you: true },
  strategy: 'tokenize', // 'tokenize' (reversible in-tab) | 'mask' (irreversible)
  warnBeforeSend: true,
  sensitivity: 'balanced', // 'basic' | 'balanced' | 'strict'
  scanAttachments: true,
  disabledTypes: [],
  shieldMode: {},
  customDomains: [],
  noiseHintDismissed: false,
};

const BASE_MENU_PATTERNS = [
  'https://chatgpt.com/*',
  'https://chat.openai.com/*',
  'https://claude.ai/*',
  'https://gemini.google.com/*',
  'https://perplexity.ai/*',
  'https://www.perplexity.ai/*',
  'https://copilot.microsoft.com/*',
  'https://chat.deepseek.com/*',
  'https://chat.qwen.ai/*',
  'https://meta.ai/*',
  'https://www.meta.ai/*',
  'https://grok.com/*',
  'https://www.grok.com/*',
  'https://lechat.mistral.ai/*',
  'https://poe.com/*',
  'https://huggingface.co/chat/*',
  'https://kimi.com/*',
  'https://www.kimi.com/*',
  'https://lmarena.ai/*',
  'https://doubao.com/*',
  'https://you.com/*',
  'https://www.you.com/*',
];

// Custom entries are hostnames; local tools (e.g. an Ollama UI on
// localhost:3000) are plain http, everything else is https.
function originPattern(domain) {
  const local = domain === 'localhost' || domain === '127.0.0.1';
  return `${local ? 'http' : 'https'}://${domain}/*`;
}

async function menuPatterns() {
  try {
    const stored = await chrome.storage.local.get('veilSettings');
    const domains = (stored.veilSettings && stored.veilSettings.customDomains) || [];
    const extra = domains.filter((d) => typeof d === 'string' && d).map(originPattern);
    return [...BASE_MENU_PATTERNS, ...extra];
  } catch {
    return [...BASE_MENU_PATTERNS];
  }
}

async function ensureDefaults() {
  const existing = await chrome.storage.local.get(['veilSettings', 'veilStats']);
  if (!existing.veilSettings) {
    await chrome.storage.local.set({ veilSettings: DEFAULT_SETTINGS });
  }
  if (!existing.veilStats) {
    // Counts only — never prompt text, values, or findings content.
    await chrome.storage.local.set({ veilStats: { warnings: 0, cloaked: 0, attachmentsFlagged: 0, shieldSubmits: 0, outcomes: { redacted: 0, sentAnyway: 0, edited: 0 } } });
  }
}

// Custom domains: content scripts are registered dynamically for exactly the
// domains the user granted host permission for (popup requests permission).
async function registerCustomScripts() {
  try {
    const stored = await chrome.storage.local.get('veilSettings');
    const domains = ((stored.veilSettings && stored.veilSettings.customDomains) || []).filter((d) => typeof d === 'string' && d);
    const matches = domains.map(originPattern);
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: ['veil-custom-domains'] });
    if (!matches.length) {
      if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: ['veil-custom-domains'] });
      return;
    }
    const script = {
      id: 'veil-custom-domains',
      js: ['src/privacy.js', 'src/docx.js', 'src/pdf.js', 'src/content.js'],
      matches,
      runAt: 'document_idle',
    };
    if (existing.length) await chrome.scripting.updateContentScripts([script]);
    else await chrome.scripting.registerContentScripts([script]);
  } catch { /* scripting unavailable */ }
}

async function registerMenus() {
  const patterns = await menuPatterns();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'veil-mask-selection',
      title: 'Veil: mask this selection in my prompt',
      contexts: ['selection'],
      documentUrlPatterns: patterns,
    });
    chrome.contextMenus.create({
      id: 'veil-cloak-draft',
      title: 'Veil: cloak current draft',
      contexts: ['all'],
      documentUrlPatterns: patterns,
    });
    chrome.contextMenus.create({
      id: 'veil-open-restore',
      title: 'Veil: restore a reply containing tokens…',
      contexts: ['all'],
      documentUrlPatterns: patterns,
    });
  });
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await ensureDefaults();
  await registerMenus();
  await registerCustomScripts();
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/welcome.html') });
  }
});

chrome.runtime.onStartup.addListener(() => { registerMenus(); registerCustomScripts(); });

// Popup → background: refresh menus after custom domains change; count Shield
// submits. Shield relay payloads can carry cloaked text destined for the page
// composer — they are never stored or logged here, only counted.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return;
  if (message.type === 'veil:refreshMenus') {
    (async () => { await registerMenus(); await registerCustomScripts(); sendResponse({ ok: true }); })();
    return true;
  }
  if (message.type === 'veil:shieldRelay' && message.action === 'submit' && message.approved) {
    (async () => {
      try {
        const stored = await chrome.storage.local.get('veilStats');
        const stats = stored.veilStats || { warnings: 0, cloaked: 0, shieldSubmits: 0 };
        stats.shieldSubmits = (stats.shieldSubmits || 0) + 1;
        await chrome.storage.local.set({ veilStats: stats });
      } catch { /* ignore */ }
    })();
  }
  return undefined;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !tab.id) return;
  const message =
    info.menuItemId === 'veil-mask-selection'
      ? { type: 'veil:maskSelection', text: info.selectionText || '' }
      : info.menuItemId === 'veil-cloak-draft'
        ? { type: 'veil:cloakDraft' }
        : info.menuItemId === 'veil-open-restore'
          ? { type: 'veil:openRestore' }
          : null;
  if (message) chrome.tabs.sendMessage(tab.id, message).catch(() => {});
});
