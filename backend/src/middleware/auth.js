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

/** Loads req.project and allows only admins and project members. 404 hides other projects' existence. */
export async function projectAccess(req, _res, next) {
  const project = await prisma.project.findFirst({
    where: {
      id: req.params.projectId,
      ...(req.user.role === 'ADMIN' ? {} : { members: { some: { userId: req.user.id } } }),
    },
  });
  if (!project) throw new HttpError(404, 'Project not found');
  if (project.status === 'ARCHIVED' && req.method !== 'GET' && req.baseUrl.split('/').length > 4) {
    throw new HttpError(409, 'Project is archived and read-only');
  }
  req.project = project;
  next();
}

/** Permanent deletes and project settings are for the project creator and admins. */
export const isOwnerOrAdmin = (req) => req.user.role === 'ADMIN' || req.project.createdById === req.user.id;
export const ownerOrAdmin = (req) => {
  if (!isOwnerOrAdmin(req)) throw new HttpError(403, 'Only the project creator or an admin can do this');
};

export const logActivity = (db, req, message) =>
  db.activityLog.create({ data: { projectId: req.project.id, userId: req.user.id, message } });
