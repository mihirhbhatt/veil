/* Veil Shield page — runs on the extension origin inside an iframe the AI
 * provider cannot read. It only ever receives masked findings and the
 * cloaked preview from the content script (never raw values back), and it
 * only sends text to the parent when the user explicitly approves.
 */
(function () {
  'use strict';

  const draft = document.getElementById('draft');
  const findings = document.getElementById('findings');
  const preview = document.getElementById('safePreview');
  const approveBtn = document.getElementById('approveBtn');
  const originalBtn = document.getElementById('originalBtn');
  const cancelBtn = document.getElementById('cancelBtn');

  function render(items, safe) {
    findings.replaceChildren();
    if (!items || !items.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = draft.value.trim() ? 'No known patterns found.' : 'Start typing to scan.';
      findings.appendChild(p);
    } else {
      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'finding';
        const text = document.createElement('span');
        text.textContent = item.label || item.type || 'Finding';
        const sub = document.createElement('small');
        sub.textContent = item.type === 'CREDENTIAL' ? 'permanently masked — never stored' : 'will become a session token';
        text.appendChild(sub);
        const code = document.createElement('code');
        code.textContent = item.token || '';
        row.append(text, code);
        findings.appendChild(row);
      }
    }
    preview.textContent = safe || '(nothing yet)';
  }

  let scanTimer = null;
  function requestScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      window.parent.postMessage({ type: 'veil-shield:requestScan', text: draft.value }, '*');
    }, 180);
  }

  draft.addEventListener('input', requestScan);

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const data = event.data || {};
    if (data.type === 'veil-shield:init') {
      if (!draft.value && data.text) draft.value = data.text;
      render(data.items || [], data.safe || '');
      draft.focus();
    } else if (data.type === 'veil-shield:scanResult') {
      render(data.items || [], data.safe || '');
    }
  });

  approveBtn.addEventListener('click', () => {
    window.parent.postMessage({ type: 'veil-shield:submit', approved: true, text: draft.value }, '*');
    window.parent.postMessage({ type: 'veil-shield:close' }, '*');
  });

  originalBtn.addEventListener('click', () => {
    window.parent.postMessage({ type: 'veil-shield:submit', approved: false, text: draft.value }, '*');
    window.parent.postMessage({ type: 'veil-shield:close' }, '*');
  });

  cancelBtn.addEventListener('click', () => {
    window.parent.postMessage({ type: 'veil-shield:close' }, '*');
  });

  // Escape closes Shield (focus returns to the site composer in the parent).
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      window.parent.postMessage({ type: 'veil-shield:close' }, '*');
    }
  });
})();
