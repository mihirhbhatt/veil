#!/usr/bin/env node
/* Sync Veil's privacy engine into the extension and the landing page.
 *
 * Single source of truth: <repo-root>/privacy.js (used by the web app).
 * This copies it byte-for-byte to extension/src/privacy.js and inlines it
 * between the VEIL_ENGINE markers in site/index.html, so the landing-page
 * demo runs the exact same code and the site stays one self-contained file.
 *
 * Run after editing privacy.js:  node extension/scripts/sync-engine.mjs
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)); // extension/scripts
const repoRoot = resolve(here, '..', '..');
const sourcePath = resolve(repoRoot, 'privacy.js');
const engine = readFileSync(sourcePath, 'utf8');

const extensionTarget = resolve(repoRoot, 'extension', 'src', 'privacy.js');
writeFileSync(extensionTarget, engine);
console.log(`synced extension/src/privacy.js (${engine.length} chars)`);

const sitePath = resolve(repoRoot, 'site', 'index.html');
if (existsSync(sitePath)) {
  const site = readFileSync(sitePath, 'utf8');
  const start = '/*__VEIL_ENGINE_START__*/';
  const end = '/*__VEIL_ENGINE_END__*/';
  const i = site.indexOf(start);
  const j = site.indexOf(end);
  if (i === -1 || j === -1 || j < i) {
    console.error('site/index.html is missing the VEIL_ENGINE markers; skipping site sync.');
    process.exitCode = 1;
  } else {
    const updated = site.slice(0, i + start.length) + '\n' + engine + '\n' + site.slice(j);
    writeFileSync(sitePath, updated);
    console.log('inlined engine into site/index.html');
  }
}
