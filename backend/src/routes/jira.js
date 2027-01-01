// Connects one project to Jira. The token is encrypted and never sent back to anyone.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logActivity, ownerOrAdmin } from '../middleware/auth.js';
import { HttpError, ok, parse } from '../utils/http.js';
import { connectionOf, jira, jiraAddress } from '../utils/jira.js';
import { encrypt } from '../utils/secrets.js';

const router = Router({ mergeParams: true });
const visible = (c, lead) => (c ? { connected: true, projectKey: c.projectKey, baseUrl: c.baseUrl, issueType: c.issueType, ...(lead && { email: c.email, updatedAt: c.updatedAt }) } : { connected: false });

router.get('/', async (req, res) => ok(res, visible(await prisma.jiraConnection.findUnique({ where: { projectId: req.project.id } }), req.projectRole === 'LEAD')));

router.put('/', async (req, res) => {
  ownerOrAdmin(req);
  const data = parse(z.object({
    baseUrl: z.string().trim().min(4).max(300), email: z.email().max(200), token: z.string().trim().max(1000).default(''),
    projectKey: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,30}$/, 'the letters before the number of an issue, for example SHOP'), issueType: z.string().trim().min(1).max(60).default('Bug'),
  }), req.body);
  data.baseUrl = jiraAddress(data.baseUrl);
  const saved = await prisma.jiraConnection.findUnique({ where: { projectId: req.project.id } });
  // An empty token keeps the saved one, but never for another address or account: that would send it somewhere new.
  if (!data.token && (!saved || saved.baseUrl !== data.baseUrl || saved.email !== data.email)) throw new HttpError(400, 'Enter the API token');
  const c = { ...data, token: data.token || (await connectionOf(req.project.id)).token };
  const project = await jira(c, 'GET', `/project/${data.projectKey}`); // checks the address, the token and the project in one go
  const type = project.issueTypes?.find((t) => t.name.toLowerCase() === data.issueType.toLowerCase());
  if (project.issueTypes?.length && !type) throw new HttpError(400, `The Jira project ${data.projectKey} has no issue type "${data.issueType}". It has: ${project.issueTypes.filter((t) => !t.subtask).map((t) => t.name).join(', ')}`);
  const store = { ...data, issueType: type?.name || data.issueType, token: encrypt(c.token) };
  const done = await prisma.jiraConnection.upsert({ where: { projectId: req.project.id }, update: store, create: { ...store, projectId: req.project.id } });
  await logActivity(prisma, req, `Connected the project to Jira project ${data.projectKey}`);
  ok(res, visible(done, true), `Connected to ${project.name || data.projectKey}`);
});

router.delete('/', async (req, res) => {
  ownerOrAdmin(req);
  await prisma.jiraConnection.deleteMany({ where: { projectId: req.project.id } });
  await logActivity(prisma, req, 'Disconnected the project from Jira');
  ok(res, null, 'Disconnected. Bugs keep their Jira links');
});

export default router;
