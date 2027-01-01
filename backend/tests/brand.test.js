// The product is called QASaathi. This fails if an older name comes back in anything a user can read.
// Lower-case "testpilot" is allowed only where an old value must keep working: the request header, the demo shop login and the key for saved secrets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const KEEPS_OLD = ['backend/src/app.js', 'backend/src/utils/secrets.js', 'backend/public/demo/app.js'];
const TEXT = /\.(jsx?|css|html|svg|webmanifest)$/;

test('older product names are not used in the app', () => {
  const found = [];
  for (const dir of ['frontend/src', 'frontend/public', 'backend/src', 'backend/public']) {
    for (const file of readdirSync(root + dir, { recursive: true })) {
      if (/testpilot/.test(TEXT.test(file) ? readFileSync(`${root}${dir}/${file}`, 'utf8') : '') && !KEEPS_OLD.includes(`${dir}/${file}`.replaceAll('\\', '/'))) found.push(`${dir}/${file}`);
      if (TEXT.test(file) && /TestPilot|TESTPILOT|Plimsure|PLIMSURE|plimsure/.test(readFileSync(`${root}${dir}/${file}`, 'utf8'))) found.push(`${dir}/${file}`);
    }
  }
  if (/testpilot|plimsure/i.test(readFileSync(`${root}frontend/index.html`, 'utf8'))) found.push('frontend/index.html');
  assert.deepEqual(found, []);
});
