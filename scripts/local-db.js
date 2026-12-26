// Local PostgreSQL without installing anything. Keep this terminal open; Ctrl+C stops it.
// Using Neon or your own PostgreSQL? Skip this and set DATABASE_URL in backend/.env.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const databaseDir = fileURLToPath(new URL('../.pgdata', import.meta.url));
const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'testpilot',
  password: 'testpilot', // local development only
  port: Number(process.env.PGPORT || 5433),
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

if (!existsSync(`${databaseDir}/PG_VERSION`)) await pg.initialise();
await pg.start();
for (const name of ['testpilot', 'testpilot_test']) {
  await pg.createDatabase(name).catch((e) => { if (!/already exists/.test(e.message)) throw e; });
}
console.log('PostgreSQL ready on port', process.env.PGPORT || 5433);

const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
