// Loads the QA test data (7 projects, all 12 modules) into your LOCAL TestPilot.
// The QA files live only on the qa/test-data branch; this copies them into _to_delete/qa-run
// (ignored by git) and runs them against http://localhost:5173, so main never carries them.
// Start the database and the app first (VS Code tasks 1 and 3), then: npm run qa:data
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '_to_delete', 'qa-run');
const files = ['qa/build-data.mjs', 'qa/data/projects.js', 'qa/results/defects.json'];

for (const f of files) {
  let text;
  try {
    text = execFileSync('git', ['show', `qa/test-data:${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  } catch {
    if (f.endsWith('defects.json')) continue;
    console.error(`Could not read ${f} from the qa/test-data branch. Run "git fetch origin qa/test-data:qa/test-data" and try again.`);
    process.exit(1);
  }
  const dest = path.join(out, f.replace(/^qa\//, ''));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
}

const env = {
  ...process.env,
  QA_EMAIL: process.env.QA_EMAIL || 'admin@testpilot.local',
  QA_PASSWORD: process.env.QA_PASSWORD || 'Demo@12345', // the local demo account from the seed, not a real password
};
const base = process.argv[2] || 'http://localhost:5173';
const run = spawnSync(process.execPath, [path.join(out, 'build-data.mjs'), base], { stdio: 'inherit', env, cwd: out });
console.log(`\nResults are in ${path.join(out, 'results')}. Run this again any time; it completes what is missing.`);
process.exit(run.status ?? 1);
