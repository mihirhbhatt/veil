/* Run with VEIL_TEST_BROWSER set to a Chromium browser executable. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const browserPath = process.env.VEIL_TEST_BROWSER;
if (!browserPath) throw new Error('Set VEIL_TEST_BROWSER to the Chrome or Edge executable.');

const extension = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'veil-browser-test-'));
mkdirSync(join(profile, 'Default'));
writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ extensions: { ui: { developer_mode: true } } }));
const browser = spawn(browserPath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--enable-unsafe-extension-debugging', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
  '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

let id = 0;
let buffer = '';
const pending = new Map();
let onEvent = () => {};
const exited = new Promise((resolveExit) => browser.once('exit', resolveExit));
browser.once('error', (error) => {
  for (const entry of pending.values()) entry.reject(error);
});
browser.stdio[4].setEncoding('utf8');
browser.stdio[4].on('data', (data) => {
  buffer += data;
  let end;
  while ((end = buffer.indexOf('\0')) !== -1) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (message.id) {
      const request = pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    } else {
      onEvent(message);
    }
  }
});

function command(method, params = {}, sessionId) {
  return new Promise((resolveCommand, rejectCommand) => {
    const requestId = ++id;
    const timer = setTimeout(() => {
      pending.delete(requestId);
      rejectCommand(new Error(`${method} timed out`));
    }, 10000);
    pending.set(requestId, {
      resolve: (value) => { clearTimeout(timer); resolveCommand(value); },
      reject: (error) => { clearTimeout(timer); rejectCommand(error); },
    });
    browser.stdio[3].write(JSON.stringify({
      id: requestId, method, params, ...(sessionId ? { sessionId } : {}),
    }) + '\0');
  });
}

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function evaluate(sessionId, expression) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}

const fixture = `<!doctype html><html><body>
  <div id="prompt-textarea" contenteditable="true" style="width:500px;height:100px;border:1px solid"></div>
  <button aria-label="Send" type="button">Send</button>
  <script>
    window.sent = [];
    const read = (input) => input.tagName === 'TEXTAREA' ? input.value : input.innerText;
    document.querySelector('button').addEventListener('click', () => {
      window.sent.push(read(document.querySelector('#prompt-textarea')));
    });
    document.addEventListener('keydown', (event) => {
      if (event.target.id === 'prompt-textarea' && event.key === 'Enter') {
        event.preventDefault(); window.sent.push(read(event.target));
      }
    });
  </script>
</body></html>`;

try {
  const loaded = await command('Extensions.loadUnpacked', { path: extension });
  await waitFor(async () => (await command('Extensions.getExtensions')).extensions.some((item) => item.id === loaded.id && item.enabled),
    'extension to be enabled');
  const popupTarget = (await command('Target.createTarget', { url: `chrome-extension://${loaded.id}/src/popup.html` })).targetId;
  const popup = (await command('Target.attachToTarget', { targetId: popupTarget, flatten: true })).sessionId;
  await waitFor(() => evaluate(popup, '!!globalThis.chrome?.storage?.local'), 'extension popup');
  await evaluate(popup, `(async () => {
    const { veilSettings } = await chrome.storage.local.get('veilSettings');
    await chrome.storage.local.set({ veilSettings: { ...veilSettings, sensitivity: 'strict' } });
  })()`);

  const targetId = (await command('Target.createTarget', { url: 'about:blank' })).targetId;
  const page = (await command('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  onEvent = (event) => {
    if (event.method !== 'Fetch.requestPaused') return;
    command('Fetch.fulfillRequest', {
      requestId: event.params.requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
      body: Buffer.from(fixture).toString('base64'),
    }, event.sessionId).catch((error) => console.error(error.message));
  };
  await command('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, page);

  async function prepare(extra = '', textarea = false) {
    await command('Page.navigate', { url: 'https://chatgpt.com/' }, page);
    await waitFor(() => evaluate(page, `!!document.querySelector('#veil-extension-host')?.shadowRoot?.querySelector('#pill')`), 'extension UI');
    await evaluate(page, `(() => {
      let input = document.querySelector('#prompt-textarea');
      if (${textarea}) {
        const replacement = document.createElement('textarea');
        replacement.id = 'prompt-textarea';
        replacement.style.cssText = 'width:500px;height:100px';
        input.replaceWith(replacement);
        input = replacement;
        input.value = 'Email morgan@example.test';
      } else {
        input.textContent = 'Email morgan@example.test';
      }
      ${extra}
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitFor(() => evaluate(page, `document.querySelector('#veil-extension-host').shadowRoot.querySelector('#pillLabel').textContent.includes('1 found')`), 'finding');
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }, page);
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }, page);
    await waitFor(() => evaluate(page, `!document.querySelector('#veil-extension-host').shadowRoot.querySelector('#warning').hidden`), 'warning');
    assert.deepEqual(await evaluate(page, 'window.sent'), []);
  }

  await prepare();
  const cloakedDraft = await evaluate(page, `(() => {
    const root = document.querySelector('#veil-extension-host').shadowRoot;
    root.querySelector('#warnCloakOnly').click();
    return document.querySelector('#prompt-textarea').innerText;
  })()`);
  assert.equal(cloakedDraft, 'Email [EMAIL_1]');
  assert.deepEqual(await evaluate(page, 'window.sent'), []);
  const restored = await evaluate(page, `(() => {
    const root = document.querySelector('#veil-extension-host').shadowRoot;
    root.querySelector('#restoreInput').value = 'Reply to [EMAIL_1]';
    root.querySelector('#restoreBtn').click();
    return root.querySelector('#restoreOut').textContent;
  })()`);
  assert.equal(restored, 'Reply to morgan@example.test');

  await prepare();
  await evaluate(page, `document.querySelector('#veil-extension-host').shadowRoot.querySelector('#warnCloakSend').click()`);
  await waitFor(async () => (await evaluate(page, 'window.sent')).length === 1, 'cloaked send');
  assert.deepEqual(await evaluate(page, 'window.sent'), ['Email [EMAIL_1]']);

  await evaluate(page, `(() => {
    const input = document.querySelector('#prompt-textarea');
    input.textContent = 'Email another@example.test';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('button[aria-label="Send"]').click();
  })()`);
  await waitFor(() => evaluate(page, `!document.querySelector('#veil-extension-host').shadowRoot.querySelector('#warning').hidden`), 'warning for changed draft');
  assert.deepEqual(await evaluate(page, 'window.sent'), ['Email [EMAIL_1]']);

  await prepare('', true);
  await evaluate(page, `document.querySelector('#veil-extension-host').shadowRoot.querySelector('#warnCloakSend').click()`);
  await waitFor(async () => (await evaluate(page, 'window.sent')).length === 1, 'cloaked textarea send');
  assert.deepEqual(await evaluate(page, 'window.sent'), ['Email [EMAIL_1]']);

  await prepare();
  await evaluate(page, `document.querySelector('#veil-extension-host').shadowRoot.querySelector('#warnSendAnyway').click()`);
  await waitFor(async () => (await evaluate(page, 'window.sent')).length === 1, 'explicit original send');
  assert.deepEqual(await evaluate(page, 'window.sent'), ['Email morgan@example.test']);

  await prepare(`input.addEventListener('input', () => { input.textContent = 'Email morgan@example.test'; });`);
  await evaluate(page, `document.querySelector('#veil-extension-host').shadowRoot.querySelector('#warnCloakSend').click()`);
  await waitFor(() => evaluate(page, `/could not replace/i.test(document.querySelector('#veil-extension-host').shadowRoot.querySelector('#toast').textContent)`), 'failed-write message');
  assert.deepEqual(await evaluate(page, 'window.sent'), []);

  await prepare(`input.addEventListener('input', () => {
    if (input.textContent.includes('[EMAIL_1]')) setTimeout(() => { input.textContent = 'Email morgan@example.test'; }, 10);
  });`);
  await evaluate(page, `document.querySelector('#veil-extension-host').shadowRoot.querySelector('#warnCloakSend').click()`);
  await waitFor(() => evaluate(page, `/draft changed/i.test(document.querySelector('#veil-extension-host').shadowRoot.querySelector('#toast').textContent)`), 'changed-draft message');
  assert.deepEqual(await evaluate(page, 'window.sent'), []);
  console.log('browser extension tests passed');
} finally {
  await command('Browser.close').catch(() => {});
  await Promise.race([exited, sleep(3000)]);
  if (browser.exitCode === null) browser.kill();
  await Promise.race([exited, sleep(3000)]);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
