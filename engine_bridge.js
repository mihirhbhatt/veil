'use strict';

const fs = require('node:fs');
const privacy = require('./privacy.js');

try {
  const { text, manual } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const matches = privacy.findMatches(text, manual);
  process.stdout.write(JSON.stringify(matches.map(({ start, end, type, label }) => ({ start, end, type, label }))));
} catch {
  process.stderr.write('Veil detection engine failed.\n');
  process.exitCode = 1;
}
