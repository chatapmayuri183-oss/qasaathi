// Creates backend/.env with a random JWT secret.
// If .env already exists, it only ADDS settings that are new in .env.example; your existing values are never changed.
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const target = new URL('../backend/.env', import.meta.url);
const example = readFileSync(new URL('../backend/.env.example', import.meta.url), 'utf8');

if (!existsSync(target)) {
  writeFileSync(target, example.replace('change-me', randomBytes(48).toString('hex')));
  console.log('Created backend/.env');
} else {
  const existing = new Set([...readFileSync(target, 'utf8').matchAll(/^\s*([A-Z0-9_]+)\s*=/gm)].map((m) => m[1]));
  const lines = example.split(/\r?\n/);
  const additions = [];
  lines.forEach((line, i) => {
    const key = line.match(/^\s*([A-Z0-9_]+)\s*=/)?.[1];
    if (!key || existing.has(key)) return;
    // Bring along the comment lines directly above the setting.
    let start = i;
    while (start > 0 && lines[start - 1].startsWith('#')) start -= 1;
    additions.push(...lines.slice(start, i + 1).filter((l) => !additions.includes(l) || !l.startsWith('#')));
  });
  if (additions.length) {
    appendFileSync(target, `\n${additions.join('\n')}\n`);
    console.log(`Added ${additions.filter((l) => !l.startsWith('#')).length} new setting(s) to backend/.env. Existing values were not changed.`);
  } else {
    console.log('backend/.env is up to date.');
  }
}
