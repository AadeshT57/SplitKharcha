# SpendCircle

Split group expenses, see who owes whom, and record repayments, without a spreadsheet.

SpendCircle **records** who paid whom. It never moves money between bank accounts.

## Features

For a step-by-step guide to what each role does, see **[docs/WORKFLOWS.md](docs/WORKFLOWS.md)**.

**Customers**
- Register with email or **Sign in with Google**, verify email, reset a forgotten password, change or set a password, rename yourself
- See and sign out active sessions (one device or all others)
- Create, rename, archive and restore groups in **any of 15+ currencies**; add members by email or with expiring, revocable invite links; promote owners; remove members or leave a group
- Add expenses split **equally**, by **exact amounts**, by **percentage**, by **shares** (2:1:1) or **itemised** (each person ticks their items; tax and tip spread proportionally)
- Record expenses paid in a **foreign currency** with a fixed exchange rate
- Attach **receipts** (photos or PDFs), **comment** on expenses, and follow the group **activity feed**
- **Repeating expenses** (weekly or monthly) that are added automatically, and can be paused or stopped
- Search, filter (category, payer, participant, date range, amount range), sort and paginate expense history
- See net balances and the **minimum set of repayments** that settles a group; **pay via UPI link** (INR groups), **remind** someone who owes you, and record the repayment
- **Export** a group as CSV or a printable PDF report
- Dashboard: what you're owed and what you owe (per currency), per-group balances, monthly spending chart, category breakdown, recent expenses
- Email preferences (reminders, weekly summary), UPI ID, **download your data**, **delete your account**
- **Dark mode** (light, dark or follow the system) and an **installable app** that shows your last-seen balances offline

**Administrators** (separate portal, MFA required, no Google sign-in)
- Platform statistics and system health (counts only, no private finances)
- **Security alerts**: automatic detection of failed-login spikes, admin MFA failures, repeated financial access, reset spikes and mass suspensions; acknowledge with an audited note
- User search and filters, user detail (profile, group *metadata*, security events)
- Suspend or reactivate customers with a mandatory reason (all sessions are revoked on suspension)
- Audit log with filters; 12-month growth reports
- Platform settings: open or close registration, announcement banner, invite-link expiry
- **Exceptional financial access**: viewing a group's expenses or balances requires a written justification, which is audited *before* any data is returned

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, plain CSS (custom properties + semantic classes in `frontend/src/styles/`), React Router 7 |
| Backend | Node.js, Express 5, TypeScript, Zod 4, pino |
| Database | PostgreSQL 15+ via Prisma 6 (migrations, transactions, CHECK constraints, a deferred trigger) |
| Auth | Server-side sessions in Postgres, Argon2id password hashing, TOTP MFA for admins |
| Tests | Vitest + Supertest against a real PostgreSQL test database; Playwright end-to-end tests in `e2e/` |
| Background jobs | In-process scheduler (repeating expenses, security alerts, weekly summary emails) |
| CI | GitHub Actions (lint, typecheck, test, build, dependency audit, end-to-end) |

```
SpendCircle/
  .github/workflows/ci.yml
  backend/
    prisma/                 schema + SQL migrations
    src/
      config/env.ts         validated environment (fails fast on bad config)
      common/               errors, validation, permissions, middleware (auth, CSRF, rate limits)
      lib/                  crypto, password hashing, TOTP, logger, Prisma client
      modules/              auth (incl. Google), account, groups, expenses (receipts, comments),
                            recurring, settlements, invitations, finance (split + balance math),
                            dashboard, admin (incl. alerts), audit, email, settings
      jobs/                 scheduler, weekly summary, security alerts
      scripts/              bootstrap-admin, seed-demo, totp-code, run-jobs
    tests/                  unit/ and integration/ suites
  docs/WORKFLOWS.md         admin and customer workflows
  e2e/                      Playwright specs and the E2E server launcher
  frontend/
    public/                 manifest, icons, service worker (sw.js), theme-init.js
    scripts/                generate-icons.mjs
    src/
      lib/                  API client (CSRF, idempotency keys), formatting, types
      auth/                 session context, route guards
      layouts/              public, customer and admin shells
      pages/                public/, app/ (customer), account/, admin/
```

## Local setup

**Prerequisites:** Node.js 20.11+ and PostgreSQL 15+ running locally.

1. Create two databases, one for development and one for tests. The test database name **must end in `_test`**; the test runner refuses anything else.

   ```sql
   CREATE DATABASE spendcircle_dev;
   CREATE DATABASE spendcircle_test;
   ```

2. Configure the backend:

   ```powershell
   copy backend\.env.example backend\.env
   copy backend\.env.test.example backend\.env.test
   ```

   Edit both files: set `DATABASE_URL` (URL-encode special characters in the password, e.g. `@` becomes `%40`) and generate `MFA_ENCRYPTION_KEY`:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. Install, migrate and load demo data:

   ```powershell
   npm install
   npm run db:migrate
   npm run db:seed
   ```

4. Run the API and the UI in two terminals:

   ```powershell
   npm run dev:backend    # http://localhost:3001
   npm run dev:frontend   # http://localhost:5173 (proxies /api to the backend)
   ```

In development, emails (verification, password reset, reminders, summaries) are not sent; they are **printed to the backend console**, so copy the link from there.

### Optional configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `JOBS_ENABLED` | `true` | Runs repeating expenses (every 15 min), security alerts (every 5 min) and weekly summaries (hourly) inside the API process. Run them once with `npm run jobs:run -w @spendcircle/backend`. |
| `APP_TIMEZONE` | `Asia/Kolkata` | Decides what "today" means for repeating expenses. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | blank | Enables "Continue with Google". Create an OAuth client in Google Cloud with the redirect URI `<APP_URL>/api/v1/auth/google/callback`. |

The installable app (service worker) is registered only in production builds; `npm run dev` never caches anything.

### Demo accounts

`npm run db:seed` creates (password `SpendCircle2026` for all):

| Account | Notes |
| --- | --- |
| `asha@demo.spendcircle.app` | Owner of **Goa Trip** (every split type, including itemised and shares, plus a repayment) and **Apartment 12** (monthly repeating rent). Has a UPI ID, so Rohan sees "Pay via UPI". |
| `rohan@`, `meera@`, `kabir@demo.spendcircle.app` | Members of Goa Trip. Kabir owns **NYC Conference** (a USD group with a euro expense), with Meera as a member. |
| `vikram@demo.spendcircle.app` | Only in **Flat 4B**, which is useful for checking that he cannot see Goa Trip |
| `admin@demo.spendcircle.app` | Administrator. The seed prints a TOTP secret; add it to an authenticator app, or run `npm run totp -w @spendcircle/backend -- <secret>` for the current code |

The seed refuses to run when `NODE_ENV=production`.

## Security model

### Roles and permissions
- There are two application roles, `ADMIN` and `CUSTOMER`. Public registration **always** creates a `CUSTOMER` on the server; the request body cannot choose a role.
- Inside a group, members are either `OWNER` or `MEMBER`. Every group endpoint checks membership on the server and returns **404** to non-members, so a group's existence is not revealed. Owners can manage members, invitations and any expense or repayment. Members can add expenses and record repayments they take part in, and can edit or delete only what they created.
- Roles are always read from the database on each request, never from the request, local storage or a token claim. Route guards in the UI are for convenience only; every API endpoint performs its own authentication and authorization.
- Administrators see aggregate counts and account metadata only. Private financial data requires the audited exceptional-access workflow. Admins can never view password hashes, reset tokens or session tokens, and there is no endpoint to set another user's password.

### Creating the first administrator
Admins cannot sign up. Provision one with the one-time bootstrap command; it refuses to run if an admin already exists (pass `--additional` to add another deliberately):

```powershell
$env:BOOTSTRAP_ADMIN_PASSWORD = '<a strong password>'
npm run bootstrap:admin -- --email ops@example.com --name "Ops Admin"
Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD
```

The password comes from an environment variable so it never appears in shell history or process arguments. The TOTP secret is printed **once**; add it to an authenticator app straight away. In production, run `npm run bootstrap:admin:prod -w @spendcircle/backend -- ...` after building.

### Sessions and authentication
- Session tokens are 256-bit random values sent in an `HttpOnly`, `SameSite` cookie (`Secure` with a `__Host-` prefix in production). The database stores only their SHA-256 hash.
- Sessions have an idle timeout (default 4 h) and an absolute lifetime (default 7 days). They rotate on login and password change, and logout revokes them on the server.
- A login is shared by all tabs of the same browser profile, as with any cookie-based app. Without **Keep me signed in**, the cookie has no expiry date, so the browser drops it when it closes. With it, the cookie lasts until the absolute lifetime. The server-side limits apply either way.
- Passwords are hashed with Argon2id. Login failures return one generic message, and unknown emails are hashed against a dummy hash so response timing doesn't reveal which accounts exist.
- Admin login requires a TOTP code, and replayed codes are rejected. MFA secrets are encrypted at rest with AES-256-GCM.
- CSRF protection uses a double-submit token plus an `Origin` allow-list check on every state-changing request.

### Password recovery
- The forgot-password response is the same whether or not the email exists.
- Reset tokens are random, stored only as hashes, expire after 20 minutes, are single-use (consumed atomically), and are rate-limited by IP and by account.
- Reset links are built from the configured `APP_URL`, never the request's `Host` header.
- A successful reset revokes every session and sends a notification email. Passwords are never emailed.

### Financial integrity
- Money is stored as integer **paise** (₹1 = 100 paise); floats are never used.
- Splits must sum exactly to the expense amount. The API enforces this, and so does a deferred database trigger, so even a buggy code path cannot commit a mismatched expense. Percentages use basis points (100% = 10000) with largest-remainder rounding.
- Financial writes run in a transaction that locks the group row and re-checks membership inside the lock.
- Creating expenses and repayments accepts an `Idempotency-Key` header, so a retried request never records the same thing twice.
- Balance convention: **positive means the person is owed money; negative means they owe.**

### Other hardening
- Rate limits on login (by IP and by account), registration, recovery, token use and invitations.
- `helmet` security headers, restrictive CORS, 32 KB body limit and `Cache-Control: no-store` on API responses.
- Structured logs with request IDs; secrets, cookies and query strings are redacted. Errors never return stack traces.
- Admin actions and security events are written to an audit log.

## Testing

```powershell
npm test            # backend unit + integration tests (needs the _test database)
npm run lint
npm run typecheck
npm run build
```

The integration suites run the real HTTP stack against PostgreSQL and cover authentication and session lifecycle, CSRF, rate limiting, password recovery, cross-customer isolation and IDOR attempts, role separation, group roles, split and balance correctness (SQL aggregation checked against the pure implementation), the database trigger, idempotency, admin MFA and admin data boundaries, and invitations.

CI runs the same steps on every push and pull request (`.github/workflows/ci.yml`) against a PostgreSQL service container.

### End-to-end tests (Playwright)

```powershell
npx playwright install chromium   # first time only
npm run test:e2e
```

The run starts its own API on port 3101 and UI on port 5174, so it doesn't clash with `npm run dev`. Before starting, it migrates the E2E database, **empties every table in it**, and loads the demo seed. The database is `E2E_DATABASE_URL` if set; otherwise it uses the credentials from `backend/.env.test` with the database name `spendcircle_e2e`. The launcher refuses any database whose name doesn't end in `_e2e`. Rate limits, background jobs, email and Google sign-in are switched off for the run, and the seeded admin gets a fixed, E2E-only TOTP secret.

The specs cover: registration without a role choice, generic login errors, keeping customers out of the admin portal and its API, admin MFA login and alerts, logout, adding expenses, itemised expenses, comments, receipts, UPI links, foreign currency, repeating expenses, CSV and report export, dark mode, data export and preferences.

## Deploying on free tiers

A setup that costs ₹0:

| Piece | Option |
| --- | --- |
| PostgreSQL | [Neon](https://neon.tech) or [Supabase](https://supabase.com) free tier |
| API | [Render](https://render.com) free web service (Node) |
| Frontend | [Vercel](https://vercel.com), [Netlify](https://netlify.com) or Cloudflare Pages |
| Email | Any SMTP provider with a free tier (e.g. Brevo, Resend) |

**Serve the API through the frontend's domain** with a rewrite, so session cookies stay first-party (`SameSite=Lax`, `__Host-` prefix). For example, `frontend/vercel.json`:

```json
{
  "rewrites": [
    { "source": "/api/:path*", "destination": "https://<your-api>.onrender.com/api/:path*" },
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

**Backend** (Render): build command `npm ci && npm run build -w @spendcircle/backend`, start command `npm run db:migrate:deploy -w @spendcircle/backend && npm start -w @spendcircle/backend`. Set these environment variables in the host's dashboard, never in Git:

- `NODE_ENV=production`
- `APP_URL=https://<your-frontend-domain>` (HTTPS is required)
- `CORS_ORIGINS=https://<your-frontend-domain>`
- `DATABASE_URL` (use the provider's pooled connection string with `sslmode=require`)
- `MFA_ENCRYPTION_KEY` (a new 64-hex key; never reuse the development one)
- `TRUST_PROXY` (the number of proxies in front of the API, so rate limits see real client IPs; check the IPs recorded in the audit log after deploying)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`

The server refuses to start in production without SMTP or an HTTPS `APP_URL`, or with admin MFA disabled.

**Frontend:** build `npm run build -w @spendcircle/frontend` and publish `frontend/dist`. Leave `VITE_API_BASE_URL` unset when using the rewrite.

Then run the admin bootstrap once against the production database.

## Known limitations

- Rate limits are stored in memory, so they're per instance. Use a shared store (e.g. Redis) if you run more than one API instance.
- Exchange rates are entered by hand; there is no live rate feed. Balances are never mixed across currencies.
- Receipts are stored in PostgreSQL (5 MB each, 5 per expense). Move them to object storage if volume grows.
- The scheduler runs inside the API. On free hosts that sleep, call `npm run jobs:run:prod -w @spendcircle/backend` from an external cron.
- Exceptional financial access is read-only and limited to the latest 100 expenses and repayments per request.
- Free-tier hosts may sleep when idle, so the first request after a pause can be slow.

## License

Private portfolio project unless a license is added.
