(function () {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const P = window.VeilPrivacy;
  const state = {
    demo: true,
    provider: 'preview',
    providerLabel: 'Hosted preview',
    model: 'No model',
    modelEnabled: false,
    messages: [],
    manualTerms: [],
    vault: P.createVault(),
    pending: null,
    working: false,
    statusReady: false,
    toastTimer: null,
  };

  const replySample = 'Write a warm confirmation email to Morgan Reyes (morgan.reyes@example.test) for a delivery at 125 King Street West, Toronto. Ask them to call +1 (416) 555-0198 if the time changes.';
  const notesSample = 'Summarize this client note: Casey from casey@northwind.example can be reached at 647-555-0142. We are meeting at 86 Front Street on Thursday; keep the client name private.';

  function toast(message) {
    const node = $('#toast');
    node.textContent = message;
    node.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => node.classList.add('hidden'), 2600);
  }

  function setRuntime() {
    const pill = $('#runtimePill');
    const label = $('#runtimeLabel');
    pill.classList.remove('demo', 'offline');
    if (state.demo) {
      pill.classList.add('demo');
      label.textContent = 'Hosted demo · no model';
      $('#hostedBanner').classList.remove('hidden');
      $('#privacyCardTitle').textContent = 'Preview-only redaction';
      $('#privacyCardText').textContent = 'Use synthetic text; model calls are off.';
    } else if (state.modelEnabled) {
      label.textContent = state.provider === 'ollama' ? 'Ollama · local model' : 'Cloaked API · connected';
      $('#hostedBanner').classList.add('hidden');
      $('#privacyCardTitle').textContent = state.provider === 'ollama' ? 'On-device model route' : 'Cloaked API route';
      $('#privacyCardText').textContent = state.provider === 'ollama'
        ? 'Redaction and inference run on this device.'
        : 'Only sanitized text leaves this device.';
    } else {
      pill.classList.add('offline');
      label.textContent = 'Provider not configured';
      $('#hostedBanner').classList.add('hidden');
      $('#privacyCardTitle').textContent = 'Redaction ready';
      $('#privacyCardText').textContent = 'Connect a model to send sanitized prompts.';
    }
    $('#connectionName').textContent = state.providerLabel;
    $('#connectionModel').textContent = state.model || 'No model selected';
    const connectionState = $('#connectionState');
    connectionState.classList.toggle('offline', !state.modelEnabled);
    connectionState.textContent = state.demo ? 'PREVIEW' : state.modelEnabled ? 'CONFIGURED' : 'SETUP NEEDED';
    const info = $('#settingsRuntimeText');
    if (state.demo) {
      info.textContent = 'This is a hosted interactive preview. Model calls and backend skill execution are disabled. Use synthetic samples here; run Veil locally for the skills API and `./veil security-check`.';
    } else if (state.provider === 'ollama') {
      info.textContent = 'Ollama is configured as the local provider. Start Ollama and make sure the selected model is downloaded. Backend skills are at /api/skills; run `./veil security-check` before local pilot testing.';
    } else if (state.modelEnabled) {
      info.textContent = 'The local Veil server forwards sanitized chat text to the configured OpenAI-compatible API. Backend skills remain loopback-only; token maps are short-lived and uncloak requires a strong separate secret. Run `./veil security-check` before pilot use.';
    } else {
      info.textContent = 'API mode needs OPENAI_API_KEY in the local server environment. Or keep the default Ollama provider for on-device inference. See the setup guide for commands.';
    }
  }

  async function loadStatus() {
    try {
      const response = await fetch('/api/status', { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) throw new Error('status unavailable');
      const data = await response.json();
      state.demo = Boolean(data.demo);
      state.provider = data.provider || 'ollama';
      state.providerLabel = data.label || (state.provider === 'ollama' ? 'Ollama · local' : 'OpenAI-compatible API');
      state.model = data.model || '';
      state.modelEnabled = Boolean(data.model_enabled);
      state.statusReady = true;
    } catch (error) {
      // Fail closed if the page is opened without the local server or runtime status is unknown.
      state.demo = true;
      state.provider = 'preview';
      state.providerLabel = 'No local server';
      state.model = 'No model';
      state.modelEnabled = false;
      state.statusReady = false;
    }
    setRuntime();
    updateDraftStatus();
    updateSendButton();
  }

  function detectCount(text) {
    if (!text.trim()) return 0;
    return P.redact(text, P.createVault(), state.manualTerms).items.length;
  }

  function updateDraftStatus() {
    const value = $('#promptInput').value;
    const count = detectCount(value);
    const node = $('#detectCount');
    node.classList.toggle('detected', count > 0);
    if (!value.trim()) node.textContent = 'No identifiers found';
    else if (!count) node.textContent = 'No known patterns';
    else node.textContent = count + (count === 1 ? ' item detected' : ' items detected');
    $('#sendBtn').disabled = !value.trim() || state.working;
    updateMaskButton();
  }

  function updateSendButton() {
    const input = $('#promptInput').value.trim();
    const send = $('#sendBtn');
    if (state.working) {
      $('#sendLabel').textContent = 'Sending…';
      send.classList.add('busy');
      send.disabled = true;
      return;
    }
    send.classList.remove('busy');
    send.disabled = !input;
    if (state.pending && state.pending.source === input) {
      $('#sendLabel').textContent = state.demo ? 'Show demo' : 'Confirm & send';
    } else {
      $('#sendLabel').textContent = 'Review prompt';
    }
  }

  function updateMaskButton() {
    const input = $('#promptInput');
    const hasSelection = input.selectionStart !== input.selectionEnd;
    $('#maskSelectionBtn').disabled = !hasSelection || !input.value;
  }

  function appendHighlightedText(node, text) {
    const source = String(text || '');
    const tokenPattern = /(\[(?:(?:CUSTOM|CARD|CARD_EXPIRY|ACCOUNT|NAME|GOV_ID|EMAIL|PHONE|ADDRESS)_\d+|MASKED_CREDENTIAL)\])/g;
    let cursor = 0;
    let match;
    while ((match = tokenPattern.exec(source)) !== null) {
      if (match.index > cursor) node.appendChild(document.createTextNode(source.slice(cursor, match.index)));
      const code = document.createElement('code');
      code.textContent = match[0];
      node.appendChild(code);
      cursor = match.index + match[0].length;
    }
    if (cursor < source.length) node.appendChild(document.createTextNode(source.slice(cursor)));
  }

  function renderMessages() {
    const thread = $('#chatThread');
    const welcome = $('#welcomePanel');
    if (!state.messages.length) {
      thread.classList.add('hidden');
      welcome.classList.remove('hidden');
      $('#recentTitle').textContent = 'No saved chats';
      return;
    }
    welcome.classList.add('hidden');
    thread.classList.remove('hidden');
    thread.replaceChildren();
    for (const message of state.messages) {
      const row = document.createElement('article');
      row.className = 'message-row ' + (message.role === 'user' ? 'user' : 'assistant');
      const avatar = document.createElement('div');
      avatar.className = 'message-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.innerHTML = message.role === 'user'
        ? '<svg viewBox="0 0 20 20"><circle cx="10" cy="6.5" r="3"/><path d="M4.5 17c.5-3.1 2.4-4.8 5.5-4.8s5 1.7 5.5 4.8"/></svg>'
        : '<svg viewBox="0 0 20 20"><path d="M10 2.5 16 4.6v4.8c0 3.7-2.5 6.8-6 8.1-3.5-1.3-6-4.4-6-8.1V4.6l6-2.1Z"/><path d="m7.2 9.8 1.8 1.8 3.8-4"/></svg>';
      const body = document.createElement('div');
      body.className = 'message-body';
      const meta = document.createElement('div');
      meta.className = 'message-meta';
      meta.textContent = message.role === 'user' ? 'You · private prompt' : (message.localOnly ? 'Veil · notice' : 'Veil · model reply');
      const bubble = document.createElement('div');
      bubble.className = 'message-bubble' + (message.kind ? ' ' + message.kind : '');
      appendHighlightedText(bubble, message.display);
      body.append(meta, bubble);
      if (message.role === 'user' && typeof message.protectedCount === 'number') {
        const status = document.createElement('div');
        status.className = 'message-status';
        const check = document.createElement('span');
        check.className = 'status-check';
        check.textContent = '✓';
        const label = document.createElement('span');
        label.textContent = message.protectedCount
          ? 'Scanned in tab · ' + message.protectedCount + (message.protectedCount === 1 ? ' placeholder' : ' placeholders')
          : 'Scanned in tab · no known matches';
        status.append(check, label);
        body.appendChild(status);
      } else if (message.role === 'assistant' && !message.localOnly) {
        const status = document.createElement('div');
        status.className = 'message-status';
        status.textContent = state.provider === 'ollama' ? 'Response restored in this tab' : 'Sanitized response restored in this tab';
        body.appendChild(status);
      }
      row.append(avatar, body);
      thread.appendChild(row);
    }
    $('#recentTitle').textContent = 'Unsaved private session';
    requestAnimationFrame(() => {
      const scroll = $('#contentScroll');
      scroll.scrollTop = scroll.scrollHeight;
    });
  }

  function renderManualChips() {
    const wrap = $('#manualChips');
    wrap.replaceChildren();
    if (!state.manualTerms.length) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    state.manualTerms.forEach((value, index) => {
      const chip = document.createElement('span');
      chip.className = 'manual-chip';
      const text = document.createElement('span');
      text.textContent = 'CUSTOM · ' + P.maskPreview(value);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'chip-close';
      remove.setAttribute('aria-label', 'Remove manual mask');
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        state.manualTerms.splice(index, 1);
        state.pending = null;
        hidePreview();
        renderManualChips();
        updateDraftStatus();
        updateSendButton();
      });
      chip.append(text, remove);
      wrap.appendChild(chip);
    });
  }

  function openPreview() {
    const source = $('#promptInput').value.trim();
    if (!source) return;
    const result = P.redact(source, state.vault, state.manualTerms);
    state.pending = { source, safe: result.safe, items: result.items };
    const entities = $('#previewEntities');
    entities.replaceChildren();
    if (result.items.length) {
      for (const item of result.items) {
        const chip = document.createElement('span');
        chip.className = 'entity-chip';
        const label = document.createElement('span');
        label.textContent = item.label;
        const token = document.createElement('code');
        token.textContent = item.token;
        chip.append(label, token);
        entities.appendChild(chip);
      }
      const credentialNote = result.items.some((item) => item.type === 'CREDENTIAL') ? ' Credentials are permanently masked, not restored.' : '';
      $('#previewSubtitle').textContent = result.items.length + (result.items.length === 1 ? ' finding will be replaced.' : ' findings will be replaced.') + credentialNote;
    } else {
      const none = document.createElement('span');
      none.className = 'entity-none';
      none.textContent = 'No known patterns found. Review the text and manually mask names, credentials or unusual identifiers.';
      entities.appendChild(none);
      $('#previewSubtitle').textContent = 'No known patterns detected; please review manually.';
    }
    $('#safePrompt').textContent = result.safe;
    $('#previewPanel').classList.remove('hidden');
    updateSendButton();
    toast('Review the sanitized text before continuing.');
  }

  function hidePreview() {
    $('#previewPanel').classList.add('hidden');
  }

  function addNotice(text, kind) {
    state.messages.push({ role: 'assistant', display: text, safe: null, localOnly: true, kind: kind || 'notice' });
    renderMessages();
  }

  function clearComposer() {
    $('#promptInput').value = '';
    state.pending = null;
    hidePreview();
    updateDraftStatus();
    updateSendButton();
  }

  function showTyping() {
    const thread = $('#chatThread');
    const row = document.createElement('div');
    row.className = 'message-row assistant';
    row.id = 'typingRow';
    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.innerHTML = '<svg viewBox="0 0 20 20"><path d="M10 2.5 16 4.6v4.8c0 3.7-2.5 6.8-6 8.1-3.5-1.3-6-4.4-6-8.1V4.6l6-2.1Z"/><path d="m7.2 9.8 1.8 1.8 3.8-4"/></svg>';
    const body = document.createElement('div');
    body.className = 'message-body';
    const meta = document.createElement('div');
    meta.className = 'message-meta';
    meta.textContent = 'Veil · thinking';
    const bubble = document.createElement('div');
    bubble.className = 'message-bubble typing-indicator';
    bubble.innerHTML = '<span></span><span></span><span></span>';
    body.append(meta, bubble);
    row.append(avatar, body);
    thread.appendChild(row);
    $('#contentScroll').scrollTop = $('#contentScroll').scrollHeight;
  }

  async function handleSend() {
    const source = $('#promptInput').value.trim();
    if (!source || state.working) return;
    if (!state.pending || state.pending.source !== source) {
      openPreview();
      updateSendButton();
      return;
    }
    const pending = state.pending;
    if (state.demo) {
      const count = pending.items.length;
      state.messages.push({ role: 'user', display: source, safe: pending.safe, protectedCount: count });
      state.messages.push({
        role: 'assistant',
        display: 'Hosted preview only — no model was called. Veil prepared a sanitized version with ' + count + (count === 1 ? ' placeholder. ' : ' placeholders. ') + 'Run the project locally and connect Ollama to get a real answer.',
        safe: null,
        localOnly: true,
        kind: 'notice',
      });
      renderMessages();
      clearComposer();
      return;
    }
    if (!state.modelEnabled) {
      toast('No model provider is configured. Open the setup guide in connection settings.');
      return;
    }

    const count = pending.items.length;
    state.messages.push({ role: 'user', display: source, safe: pending.safe, protectedCount: count });
    state.working = true;
    renderMessages();
    showTyping();
    updateSendButton();
    const safeMessages = state.messages
      .filter((message) => typeof message.safe === 'string' && (message.role === 'user' || message.role === 'assistant'))
      .map((message) => ({ role: message.role, content: message.safe }));
    clearComposer();
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: safeMessages }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'The model request failed.');
      const safeAnswer = typeof data.content === 'string' ? data.content : '';
      state.messages.push({ role: 'assistant', display: P.unredact(safeAnswer, state.vault), safe: safeAnswer });
    } catch (error) {
      state.messages.push({
        role: 'assistant',
        display: error.message || 'The model request failed. Check the local provider configuration.',
        safe: null,
        localOnly: true,
        kind: 'error',
      });
    } finally {
      state.working = false;
      $('#typingRow')?.remove();
      renderMessages();
      updateSendButton();
    }
  }

  function addManualSelection() {
    const input = $('#promptInput');
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selected = input.value.slice(start, end).trim();
    if (!selected) {
      toast('Select a name or custom detail in your draft first.');
      return;
    }
    const exists = state.manualTerms.some((term) => term.toLocaleLowerCase() === selected.toLocaleLowerCase());
    if (!exists) state.manualTerms.push(selected);
    state.pending = null;
    hidePreview();
    renderManualChips();
    updateDraftStatus();
    updateSendButton();
    toast('Manual mask added for this session.');
    input.focus();
  }

  function clearSession(showToast) {
    state.messages = [];
    state.manualTerms = [];
    state.vault = P.createVault();
    state.pending = null;
    state.working = false;
    renderManualChips();
    renderMessages();
    clearComposer();
    if (showToast) toast('Session cleared. The alias map has been discarded.');
  }

  function openSettings() {
    $('#settingsBackdrop').classList.remove('hidden');
    $('#closeSettings').focus();
  }

  function closeSettings() {
    $('#settingsBackdrop').classList.add('hidden');
    $('#settingsBtn').focus();
  }

  $('#promptInput').addEventListener('input', () => {
    state.pending = null;
    hidePreview();
    updateDraftStatus();
    updateSendButton();
  });
  $('#promptInput').addEventListener('select', updateMaskButton);
  $('#promptInput').addEventListener('keyup', updateMaskButton);
  $('#promptInput').addEventListener('mouseup', updateMaskButton);
  $('#promptInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  });
  $('#sendBtn').addEventListener('click', handleSend);
  $('#previewBtn').addEventListener('click', openPreview);
  $('#closePreview').addEventListener('click', () => { state.pending = null; hidePreview(); updateSendButton(); });
  $('#maskSelectionBtn').addEventListener('click', addManualSelection);
  $('#copySafeBtn').addEventListener('click', async () => {
    const text = state.pending?.safe;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('Sanitized text copied.');
    } catch (error) {
      toast('Clipboard access was blocked by this browser.');
    }
  });
  $('#newChatBtn').addEventListener('click', () => clearSession(true));
  $('#clearSessionBtn').addEventListener('click', () => clearSession(true));
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#closeSettings').addEventListener('click', closeSettings);
  $('#settingsBackdrop').addEventListener('click', (event) => {
    if (event.target === $('#settingsBackdrop')) closeSettings();
  });
  $('#dismissBanner').addEventListener('click', () => $('#hostedBanner').classList.add('hidden'));
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#promptInput').focus();
    }
    if (event.key === 'Escape' && !$('#settingsBackdrop').classList.contains('hidden')) closeSettings();
  });

  document.querySelectorAll('[data-sample]').forEach((button) => {
    button.addEventListener('click', () => {
      $('#promptInput').value = button.dataset.sample === 'reply' ? replySample : notesSample;
      $('#promptInput').focus();
      $('#promptInput').dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  renderManualChips();
  renderMessages();
  updateDraftStatus();
  loadStatus();
})();
