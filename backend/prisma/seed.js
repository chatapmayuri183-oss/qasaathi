import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';
import { renameDemoUsers } from './rename-demo.js';

if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo accounts in production');
const passwordHash = await bcrypt.hash(process.env.SEED_PASSWORD || 'Demo@12345', 12);

await renameDemoUsers(prisma);
const user = (email, name, role) => prisma.user.upsert({ where: { email }, update: {}, create: { email, name, role, passwordHash } });
const admin = await user('admin@qasaathi.local', 'Demo Admin', 'ADMIN');
const qa = await user('qa@qasaathi.local', 'Demo QA', 'QA_ENGINEER');
const viewer = await user('viewer@qasaathi.local', 'Demo Viewer', 'VIEWER');

if (!(await prisma.project.findUnique({ where: { key: 'DEMO' } }))) {
  const project = await prisma.project.create({ data: {
    key: 'DEMO', name: 'Demo Web Shop', description: 'Sample data for exploring QASaathi', createdById: admin.id,
    tcCounter: 3, bugCounter: 1,
    members: { create: [{ userId: admin.id, role: 'LEAD' }, { userId: qa.id }] },
  } });
  const cases = [
    ['Login with valid credentials', 'POSITIVE', 'P0', 'User lands on the home page'],
    ['Login with wrong password', 'NEGATIVE', 'P1', 'An error message is shown'],
    ['Password of exactly 8 characters', 'BOUNDARY', 'P2', 'Password is accepted'],
  ];
  for (const [i, [title, type, priority, expectedResult]] of cases.entries()) {
    await prisma.testCase.create({ data: {
      projectId: project.id, createdById: qa.id, code: `DEMO-TC-00${i + 1}`, module: 'Login',
      title, type, priority, expectedResult, steps: ['Open the login page', 'Enter the credentials', 'Click Log in'],
    } });
  }
  await prisma.bug.create({ data: {
    projectId: project.id, code: 'DEMO-BUG-001', title: 'Error message missing on empty password',
    severity: 'MEDIUM', priority: 'P2', module: 'Login', createdById: qa.id,
  } });
}
// Re-running the seed keeps all three demo users in the demo project.
const demo = await prisma.project.findUnique({ where: { key: 'DEMO' } });
for (const { id } of [admin, qa, viewer]) {
  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId: demo.id, userId: id } }, update: {}, create: { projectId: demo.id, userId: id },
  });
}
// Demo requirements (added once, also to databases seeded before requirements existed).
if (!(await prisma.requirement.count({ where: { projectId: demo.id } }))) {
  const cases = await prisma.testCase.findMany({ where: { projectId: demo.id, code: { in: ['DEMO-TC-001', 'DEMO-TC-002', 'DEMO-TC-003'] } } });
  const byCode = Object.fromEntries(cases.map((c) => [c.code, c.id]));
  const reqs = [
    ['User can log in with email and password', 'P0', 'APPROVED', 'Valid users reach the dashboard; wrong passwords show an error', ['DEMO-TC-001', 'DEMO-TC-002']],
    ['Passwords must be at least 8 characters', 'P1', 'APPROVED', 'Shorter passwords are rejected; 8 characters are accepted', ['DEMO-TC-003']],
    ['User can reset a forgotten password by email', 'P1', 'DRAFT', 'A reset link is emailed and expires after 1 hour', []],
  ];
  const { reqCounter } = await prisma.project.update({ where: { id: demo.id }, data: { reqCounter: { increment: reqs.length } } });
  for (const [i, [title, priority, status, acceptanceCriteria, links]] of reqs.entries()) {
    await prisma.requirement.create({ data: {
      projectId: demo.id, createdById: admin.id, code: `DEMO-REQ-${String(reqCounter - reqs.length + i + 1).padStart(3, '0')}`,
      title, priority, status, acceptanceCriteria, module: 'Login',
      testCases: { connect: links.filter((c) => byCode[c]).map((c) => ({ id: byCode[c] })) },
    } });
  }
}
console.log('Seed complete: admin@ / qa@ / viewer@qasaathi.local');
await prisma.$disconnect();
