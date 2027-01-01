import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from '../utils/http.js';

export const COOKIE = 'tp_token';

export const setSession = (res, user) => {
  const token = jwt.sign({ sub: user.id, v: user.tokenVersion }, config.jwtSecret, { expiresIn: '8h' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 8 * 3600_000 });
};

export async function authenticate(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw new HttpError(401, 'Please log in');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Session expired, please log in again');
  }
  // Tokens for one step of the login (waiting for a code, company sign-in) never open the app.
  if (payload.use) throw new HttpError(401, 'Please log in');
  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user || user.tokenVersion !== payload.v) throw new HttpError(401, 'Session is no longer valid');
  req.user = user;
  next();
}

export const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'You do not have permission to do this');
  next();
};

/** Viewers are read-only everywhere. */
export const canWrite = (req, _res, next) => {
  if (req.method !== 'GET' && req.user.role === 'VIEWER') throw new HttpError(403, 'Viewers have read-only access');
  next();
};

/**
 * What a person may do in one project. LEAD: everything, with the team and settings. TESTER: all testing work.
 * DEVELOPER: reads everything and works on bugs. VIEWER: reads only. null: not in the project.
 */
export function projectRole(user, project, member) {
  if (user.role === 'ADMIN') return 'LEAD';
  if (!member) return null;
  if (user.role === 'VIEWER') return 'VIEWER';
  return project.createdById === user.id ? 'LEAD' : member.role;
}

/** Loads req.project and allows only admins and project members. 404 hides other projects' existence. */
export async function projectAccess(req, _res, next) {
  const found = await prisma.project.findUnique({ where: { id: req.params.projectId }, include: { members: { where: { userId: req.user.id } } } });
  const role = found && projectRole(req.user, found, found.members[0]);
  if (!role) throw new HttpError(404, 'Project not found');
  const { members, ...project } = found;
  if (project.status === 'ARCHIVED' && req.method !== 'GET' && req.baseUrl.split('/').length > 4) {
    throw new HttpError(409, 'Project is archived and read-only');
  }
  if (req.method !== 'GET') {
    if (role === 'VIEWER') throw new HttpError(403, 'You have read-only access to this project');
    if (role === 'DEVELOPER' && req.baseUrl.split('/')[4] !== 'bugs') throw new HttpError(403, 'Developers can work on bugs in this project, but not change anything else');
  }
  req.project = project;
  req.projectRole = role;
  next();
}

/** Permanent deletes, the team and project settings are for project leads and admins. */
export const isOwnerOrAdmin = (req) => req.projectRole === 'LEAD';
export const ownerOrAdmin = (req) => {
  if (!isOwnerOrAdmin(req)) throw new HttpError(403, 'Only a project lead or an admin can do this');
};

export const logActivity = (db, req, message) =>
  db.activityLog.create({ data: { projectId: req.project.id, userId: req.user.id, message } });
