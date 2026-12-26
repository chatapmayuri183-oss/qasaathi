import 'dotenv/config';

const required = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. Run "npm run setup:env" first.`);
  return v;
};

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: required('JWT_SECRET'),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  isProd: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  allowedPrivateHosts: (process.env.API_ALLOWED_PRIVATE_HOSTS || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
};

if (config.jwtSecret === 'change-me' || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be a random string of at least 32 characters.');
}
