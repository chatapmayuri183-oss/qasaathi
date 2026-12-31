import { prisma } from '../db.js';

/** The suite itself and every suite below it, so choosing a folder also shows what is in its subfolders. */
export async function withSubfolders(projectId, suiteId) {
  const suites = await prisma.testSuite.findMany({ where: { projectId }, select: { id: true, parentId: true } });
  const found = new Set([suiteId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const s of suites) if (s.parentId && found.has(s.parentId) && !found.has(s.id)) { found.add(s.id); grew = true; }
  }
  return [...found];
}
/** The filter for a suite choice: "none" means test cases outside every suite. */
export const suiteFilter = async (projectId, suiteId) => (suiteId === 'none' ? { suiteId: null } : { suiteId: { in: await withSubfolders(projectId, suiteId) } });
