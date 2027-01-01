// The demo logins were ...@testpilot.local before the app was renamed. This gives the same accounts their new address,
// so their projects, passwords and history stay. An address that is already taken is left alone.
import 'dotenv/config';
import { pathToFileURL } from 'node:url';

export async function renameDemoUsers(prisma) {
  if (process.env.NODE_ENV === 'production') return 0;
  let changed = 0;
  for (const name of ['admin', 'qa', 'viewer']) {
    const email = `${name}@qasaathi.local`;
    if (await prisma.user.findUnique({ where: { email } })) continue;
    changed += (await prisma.user.updateMany({ where: { email: `${name}@testpilot.local` }, data: { email } })).count;
  }
  return changed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { prisma } = await import('../src/db.js');
  const changed = await renameDemoUsers(prisma);
  if (changed) console.log(`Demo logins renamed to ...@qasaathi.local (${changed}). Passwords are the same.`);
  await prisma.$disconnect();
}
