// The product is called QASaathi. This fails if an older name comes back in anything a user can read.
// Lower-case "testpilot" is allowed: it is an internal name (request header, database, addresses, demo logins).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const TEXT = /\.(jsx?|css|html|svg|webmanifest)$/;

test('older product names are not used in the app', () => {
  const found = [];
  for (const dir of ['frontend/src', 'frontend/public', 'backend/src', 'backend/public']) {
    for (const file of readdirSync(root + dir, { recursive: true })) {
      if (TEXT.test(file) && /TestPilot|TESTPILOT|Plimsure|PLIMSURE|plimsure/.test(readFileSync(`${root}${dir}/${file}`, 'utf8'))) found.push(`${dir}/${file}`);
    }
  }
  if (/TestPilot|Plimsure/.test(readFileSync(`${root}frontend/index.html`, 'utf8'))) found.push('frontend/index.html');
  assert.deepEqual(found, []);
});
