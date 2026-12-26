/* Veil extension checks: manifest hygiene, engine sync, privacy audit.
 * Run: node extension/tests/extension.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const extRoot = resolve(here, '..');
const repoRoot = resolve(extRoot, '..');
const read = (p) => readFileSync(resolve(extRoot, p), 'utf8');

/* ---- manifest ---- */
const manifest = JSON.parse(read('manifest.json'));
assert.equal(manifest.manifest_version, 3, 'must be Manifest V3');
assert.ok(manifest.version, 'version required');
for (const size of ['16', '48', '128']) {
  const icon = manifest.icons[size];
  assert.ok(existsSync(resolve(extRoot, icon)), `missing icon ${icon}`);
  const head = readFileSync(resolve(extRoot, icon)).subarray(0, 4);
  assert.deepEqual([...head], [0x89, 0x50, 0x4e, 0x47], `${icon} must be a PNG`);
}
assert.deepEqual(
  [...manifest.permissions].sort(),
  ['contextMenus', 'scripting', 'storage'],
  'least privilege: storage (settings), contextMenus (opt-in selection masking), scripting (registers content scripts only on user-granted custom domains)',
);
assert.ok(!manifest.host_permissions.includes('<all_urls>'), 'must not request <all_urls>');
assert.deepEqual(
  manifest.optional_host_permissions,
  ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'],
  'custom domains are optional host permissions, granted per-domain from the popup; localhost covers local Ollama UIs over http',
);
for (const expected of ['https://chat.deepseek.com/*', 'https://chat.qwen.ai/*', 'https://meta.ai/*', 'https://grok.com/*', 'https://lechat.mistral.ai/*', 'https://poe.com/*', 'https://huggingface.co/chat/*', 'https://kimi.com/*', 'https://lmarena.ai/*', 'https://doubao.com/*', 'https://you.com/*']) {
  assert.ok(manifest.host_permissions.includes(expected), `built-in host missing: ${expected}`);
  assert.ok(manifest.content_scripts[0].matches.includes(expected), `content script must run on ${expected}`);
}
assert.match(read('src/popup.js'), /host === 'localhost'/, 'popup must accept localhost custom domains for local Ollama UIs');
assert.match(read('src/background.js'), /function originPattern/, 'background must build http patterns for localhost entries');

const hosts = [...manifest.host_permissions].sort();
const contentMatches = [...manifest.content_scripts[0].matches].sort();
assert.deepEqual(contentMatches, hosts, 'content_scripts matches must equal host_permissions');
assert.deepEqual(
  manifest.content_scripts[0].js,
  ['src/privacy.js', 'src/docx.js', 'src/pdf.js', 'src/content.js'],
  'engine + attachment extractors must load before the content script',
);
const warResources = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
for (const entry of manifest.web_accessible_resources) {
  for (const match of entry.matches) {
    assert.match(match, /^(?:https?|\*):\/\/(?:\*|[a-z0-9.-]+)\/\*$/i,
      `web-accessible resource match must use an origin and /* path: ${match}`);
  }
}
for (const rel of ['src/secure-composer.html', 'src/secure-composer.css', 'src/secure-composer.js']) {
  assert.ok(warResources.includes(rel), `Shield page resource ${rel} must be web-accessible for the iframe`);
  assert.ok(existsSync(resolve(extRoot, rel)), `missing ${rel}`);
}
for (const host of hosts) {
  assert.match(host, /^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9._-]*)*\/\*$/i, `host pattern looks off: ${host}`);
}
assert.equal(manifest.background.service_worker, 'src/background.js');
assert.equal(manifest.action.default_popup, 'src/popup.html');
for (const rel of ['src/background.js', 'src/content.js', 'src/docx.js', 'src/pdf.js', 'src/popup.html', 'src/popup.js', 'src/welcome.html', 'src/privacy.js', 'src/secure-composer.html', 'src/secure-composer.js']) {
  assert.ok(existsSync(resolve(extRoot, rel)), `missing ${rel}`);
}

/* ---- engine sync: extension copy must be byte-identical to the web app's ---- */
const rootEngine = readFileSync(resolve(repoRoot, 'privacy.js'), 'utf8');
assert.equal(read('src/privacy.js'), rootEngine, 'src/privacy.js drifted from repo-root privacy.js — run scripts/sync-engine.mjs');

/* ---- engine behaviour in the extension context ---- */
const require = createRequire(import.meta.url);
const P = require(resolve(extRoot, 'src/privacy.js'));
const vault = P.createVault();
const sample = 'Email Morgan Reyes (morgan.reyes@example.test); card 4111 1111 1111 1111; password="hunter2-secret"';
const result = P.redact(sample, vault, ['Morgan Reyes']);
assert.ok(result.safe.includes('[EMAIL_1]'), result.safe);
assert.ok(result.safe.includes('[CARD_1]'), result.safe);
assert.ok(result.safe.includes('[CUSTOM_1]'), result.safe);
assert.ok(result.safe.includes('[MASKED_CREDENTIAL]'), 'credentials must be masked, never tokenized');
assert.ok(!JSON.stringify([...vault.tokenToValue]).includes('hunter2'), 'credential must never enter the vault');
assert.equal(
  P.unredact(result.safe, vault),
  'Email Morgan Reyes (morgan.reyes@example.test); card 4111 1111 1111 1111; password="[MASKED_CREDENTIAL]"',
  'tokenized values restore; the masked credential (and its quotes) must not come back',
);

/* ---- privacy audit: the extension makes no network calls ---- */
for (const rel of ['src/content.js', 'src/background.js', 'src/popup.js', 'src/privacy.js']) {
  const code = read(rel);
  assert.ok(!/\bfetch\s*\(/.test(code), `${rel} must not call fetch()`);
  assert.ok(!/XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(code), `${rel} must not use network APIs`);
  assert.ok(!/chrome\.storage\.(local|sync)\.set\([^)]*(vault|tokenToValue|manualTerms)/.test(code),
    `${rel} must never persist the vault or manual terms`);
}

/* ---- every manifest host is known to the content script + popup ---- */
const content = read('src/content.js');
const popup = read('src/popup.js');
for (const pattern of hosts) {
  const host = pattern.replace('https://', '').split('/')[0];
  assert.ok(content.includes(`'${host}'`) || content.includes(`"${host}"`), `content.js does not know host ${host}`);
  assert.ok(popup.includes(`'${host}'`), `popup.js does not know host ${host}`);
}

/* ---- syntax ---- */
for (const rel of ['src/content.js', 'src/background.js', 'src/popup.js', 'src/privacy.js']) {
  const check = spawnSync(process.execPath, ['--check', resolve(extRoot, rel)], { encoding: 'utf8' });
  assert.equal(check.status, 0, `${rel} failed node --check:\n${check.stderr}`);
}

/* ---- landing page embedding (if built) ---- */
const sitePath = resolve(repoRoot, 'site', 'index.html');
if (existsSync(sitePath)) {
  const site = readFileSync(sitePath, 'utf8');
  assert.ok(site.includes('/*__VEIL_ENGINE_START__*/'), 'site must keep the engine markers for sync-engine.mjs');
  assert.ok(site.includes('VeilPrivacy'), 'site demo must embed the Veil engine');
  assert.ok(site.includes('href="get-started.html"'), 'landing page must link to the CLI and browser guide');
  const guide = readFileSync(resolve(repoRoot, 'site', 'get-started.html'), 'utf8');
  for (const section of ['browser', 'cli']) {
    assert.ok(guide.includes(`id="${section}"`), `guide must include the ${section} setup section`);
  }
}

/* ---- attachment extractors (pure parts) ---- */
const VeilDocx = require(resolve(extRoot, 'src/docx.js'));
const VeilPdf = require(resolve(extRoot, 'src/pdf.js'));
assert.equal(
  VeilDocx.xmlToText('<w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:p><w:r><w:t>World &amp; Co</w:t></w:r></w:p>'),
  'Hello World & Co',
);
assert.equal(VeilPdf.contentStreamToText('(Hello \\(World\\)) Tj [(Ada ) 120 (Lovelace)] TJ'), 'Hello (World) Ada Lovelace');
assert.equal(VeilPdf.contentStreamToText('<48656C6C6F> Tj'), 'Hello');

/* ---- accessibility (WCAG 2.1 AA / Section 508 targets; see docs/ACCESSIBILITY-AUDIT.md) ---- */
function luminance(hex) {
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const contentJs = read('src/content.js');
const popupHtml = read('src/popup.html');
const popupCss = read('src/popup.css');
const secureHtml = read('src/secure-composer.html');
const secureCss = read('src/secure-composer.css');
const secureJs = read('src/secure-composer.js');
const welcomeHtml = read('src/welcome.html');
const siteHtml = readFileSync(resolve(repoRoot, 'site', 'index.html'), 'utf8');

for (const [fg, bg, what] of [
  ['#e7f1ed', '#101c20', 'body text on panel'],
  ['#9aaea7', '#101c20', 'secondary text on panel'],
  ['#8fa89e', '#101c20', 'helper text on panel'],
  ['#8fa89e', '#0a1114', 'helper text on popup'],
  ['#8fa89e', '#0d171b', 'helper text on Shield page'],
  ['#0b1114', '#79d7ad', 'primary button text'],
  ['#0b1114', '#eccd91', 'dirty pill text'],
  ['#ffffff', '#b0513f', 'critical pill text'],
]) {
  const ratio = contrastRatio(fg, bg);
  assert.ok(ratio >= 4.5, `contrast ${what}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1 < 4.5:1 (WCAG 1.4.3)`);
}
for (const [name, source] of [['content.js', contentJs], ['popup.css', popupCss], ['secure-composer.css', secureCss], ['welcome.html', welcomeHtml]]) {
  assert.ok(!source.toLowerCase().includes('#6c807a'), `${name} regressed to the failing 4.14:1 dim grey (audit A1)`);
}
assert.match(contentJs, /role="alertdialog"[^>]*aria-modal="true"[^>]*aria-labelledby="warnTitle"[^>]*aria-describedby="warnDesc"|aria-labelledby="warnTitle"[^>]*role="alertdialog"/, 'warning must be a labelled modal alertdialog');
assert.match(contentJs, /event\.key === 'Tab'/, 'warning dialog needs its escapable focus trap (audit A2)');
assert.match(contentJs, /event\.key === 'Escape'/, 'warning dialog must close on Escape');
assert.match(contentJs, /aria-live="polite"/, 'findings need a polite live region');
assert.match(contentJs, /role="status"/, 'toasts must be status messages');
assert.match(contentJs, /frame\.title = 'Veil Shield private composer'/, 'Shield iframe needs a title (audit A3)');
assert.match(secureJs, /event\.key === 'Escape'/, 'Shield page must close on Escape (audit A3)');
assert.match(secureHtml, /<label[^>]*for="draft"[^>]*>/, 'Shield textarea needs a programmatic label');
assert.match(popupHtml, /id="domainNote"[^>]*aria-live="polite"/, 'domain errors must be announced (audit A5)');
assert.match(read('src/popup.js'), /event\.key === 'Enter'/, 'domain field must submit on Enter (audit A4)');
assert.ok(!/id="pill"[^>]*aria-label=/.test(contentJs), 'pill accessible name must come from its visible text (audit A6)');
assert.match(contentJs, /Mute — don't warn again about/, 'mute buttons must include the visible word Mute in their name (audit A6)');
for (const [name, source] of [['content.js', contentJs], ['popup.css', popupCss], ['secure-composer.css', secureCss], ['welcome.html', welcomeHtml], ['site/index.html', siteHtml]]) {
  assert.ok(source.includes(':focus-visible'), `${name} must define visible focus (WCAG 2.4.7)`);
}
assert.ok(siteHtml.includes('prefers-reduced-motion'), 'landing page must honor prefers-reduced-motion (audit A7)');
{ // every popup input is wrapped in a <label> or carries an aria-label (3.3.2/4.1.2)
  const inputs = [...popupHtml.matchAll(/<input[^>]*>/g)].map((m) => m[0]);
  assert.ok(inputs.length >= 5, 'popup inputs present');
  for (const input of inputs) {
    const start = popupHtml.lastIndexOf(input);
    const wrapped = popupHtml.slice(Math.max(0, start - 400), start).includes('<label') && popupHtml.slice(start).split('</label>')[0].includes(input);
    assert.ok(wrapped || /aria-label=/.test(input), `popup input lacks a label: ${input.slice(0, 80)}`);
  }
}

/* ---- compliance docs + SBOM ---- */
for (const doc of ['VPAT.md', 'ACCESSIBILITY-AUDIT.md', 'SECURITY-OVERVIEW.md', 'AI-SAFETY-BEST-PRACTICES.md', 'sbom.cyclonedx.json']) {
  assert.ok(existsSync(resolve(repoRoot, 'docs', doc)), `missing docs/${doc}`);
}
const vpat = readFileSync(resolve(repoRoot, 'docs', 'VPAT.md'), 'utf8');
assert.match(vpat, /self-assess/i, 'VPAT must disclose self-assessment');
assert.match(vpat, /not.*independently certified|has not been validated by an independent/i, 'VPAT must disclose no independent certification');
const auditDoc = readFileSync(resolve(repoRoot, 'docs', 'ACCESSIBILITY-AUDIT.md'), 'utf8');
assert.match(auditDoc, /4\.14:1/, 'audit must record the original contrast failure');
const sbom = JSON.parse(readFileSync(resolve(repoRoot, 'docs', 'sbom.cyclonedx.json'), 'utf8'));
assert.equal(sbom.bomFormat, 'CycloneDX');
assert.ok(sbom.metadata?.component?.name?.includes('Veil'), 'SBOM metadata component');
assert.ok(Array.isArray(sbom.components) && sbom.components.length >= 15, 'SBOM component inventory');
{
  const { createHash } = require('node:crypto');
  for (const component of sbom.components) {
    const rel = component.properties?.find((p) => p.name === 'veil:path')?.value;
    assert.ok(rel, `SBOM component ${component.name} needs veil:path`);
    const hash = component.hashes?.find((h) => h.alg === 'SHA-256')?.content;
    const actual = createHash('sha256').update(readFileSync(resolve(repoRoot, rel))).digest('hex');
    assert.equal(hash, actual, `SBOM hash stale for ${rel} — run python3 scripts/gen-sbom.py`);
  }
}
assert.match(readFileSync(resolve(repoRoot, 'README.md'), 'utf8'), /docs\/VPAT\.md/, 'root README must link the VPAT');
assert.match(readFileSync(resolve(repoRoot, 'README.md'), 'utf8'), /docs\/SECURITY-OVERVIEW\.md/, 'root README must link the security overview');
assert.match(readFileSync(resolve(repoRoot, 'README.md'), 'utf8'), /docs\/sbom\.cyclonedx\.json/, 'root README must link the SBOM');

console.log('extension tests passed');
