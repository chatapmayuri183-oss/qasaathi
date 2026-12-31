# Deploying Plimsure

Target setup: **frontend on Vercel**, **backend API on Render** (or another Node.js host), **database on Neon**.
Free tiers and dashboards change; check each provider's current limits while doing this.

```
Browser ──► Vercel (React app)
              │  /api/* and /demo/* are rewritten (proxied) to the backend,
              │  so the browser sees one site and the login cookie stays first-party
              ▼
           Render (Express API) ──► Neon (PostgreSQL)
```

## 1. Database (Neon)
1. Create a Neon project and copy the connection string (`postgresql://…?sslmode=require`).

## 2. Backend (Render)
1. Push the repository to GitHub.
2. In Render choose **New → Blueprint** and select the repository; it reads `render.yaml`.
3. Set the variables marked `sync: false`: `DATABASE_URL` (Neon), `CLIENT_ORIGIN` (your Vercel URL), and the AI key if you want the assistant.
4. Deploy. The build runs the database migrations. Check `https://<your-service>.onrender.com/api/health`.
5. Do **not** run the seed script in production: real users register themselves. Make the first user an admin with
   one SQL statement in the Neon console: `UPDATE "User" SET role = 'ADMIN' WHERE email = 'you@example.com';`

## 3. Frontend (Vercel)
1. In `frontend/vercel.json`, replace `REPLACE-WITH-YOUR-RENDER-URL` with the Render service host.
2. In Vercel import the repository and set **Root Directory** to `frontend`.
3. Deploy, open the site, register, and log in.

## Production settings and their reasons

| Setting | Value | Why |
|---|---|---|
| `NODE_ENV` | `production` | Secure cookies, generic error messages, seed script refuses to run |
| `JWT_SECRET` | long random (Render generates it) | Signs login tokens and derives the key that encrypts environment secrets |
| `API_ALLOWED_PRIVATE_HOSTS` | empty | The API tester must not reach private networks |
| `AUTOMATION_ENABLED` | `false` | Running user-written scripts on a shared server needs container isolation |
| `PERF_ALLOWED_TARGETS` | empty or your own hosts | Load tests must only hit systems you own |
| `GOOGLE_*`, `MICROSOFT_*`, `OIDC_*`, `SSO_ALLOWED_DOMAINS` | optional | Company sign-in; a button shows only when its settings are filled in |
| `SMTP_*` | optional | Password reset emails and notification emails |

## Things to know
- Render's free web services may sleep when idle; the first request after a pause is slow.
- Schedules start only while the server is awake. A missed one runs once, late, after the server wakes.
- Uploads (documents up to 10 MB, attachments up to 5 MB) pass through the Vercel rewrite; if large uploads fail,
  check Vercel's current request size limits for rewrites.
- Playwright browsers and k6 are not installed on Render's free tier, which is another reason the Automation Lab is
  off there. The Performance Lab uses its built-in engine.
