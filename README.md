# SplitKharcha

Split group expenses, see who owes whom, and record repayments, without a spreadsheet.

SplitKharcha **records** who paid whom. It never moves money between bank accounts.

## Features

For a step-by-step guide to what each role does, see **[docs/WORKFLOWS.md](docs/WORKFLOWS.md)**.

**Customers**
- Register with email or **Sign in with Google**, verify email, reset a forgotten password, change or set a password, rename yourself
- Optional **two-step verification** (authenticator app) with 10 single-use **recovery codes**; it also applies to Google sign-in
- See and sign out active sessions (one device or all others)
- Create, rename, archive and restore groups in **any of 15+ currencies**; add members by email or with expiring, revocable invite links; promote owners; remove members or leave a group
- Add expenses split **equally**, by **exact amounts**, by **percentage**, by **shares** (2:1:1) or **itemised** (each person ticks their items; tax and tip spread proportionally)
- Record expenses paid in a **foreign currency**; the exchange rate is pre-filled from a **live rate feed** and can be edited
- Attach **receipts** (photos or PDFs), **comment** on expenses, and follow the group **activity feed**
- **Repeating expenses** (weekly or monthly) that are added automatically, and can be paused or stopped
- Search, filter (category, payer, participant, date range, amount range), sort and paginate expense history
- See net balances and the **minimum set of repayments** that settles a group; **pay via UPI link** (INR groups), **remind** someone who owes you, and record the repayment with how it was paid (cash, UPI with its transaction ID, bank transfer, card). A repayment recorded by the payer stays **awaiting confirmation** and only changes balances once the recipient confirms it (or is discarded if they reject it). The recipient's decision is final, the payer can nudge them once a day, pending amounts are shown on the Balances tab, and likely duplicates or overpayments are flagged before saving
- **Export** a group as CSV or a printable PDF report
- Dashboard: what you're owed and what you owe (per currency), per-group balances, monthly spending chart, category breakdown, recent expenses
- Email preferences (reminders, weekly summary), UPI ID, **download your data**, **delete your account**
- **Dark mode** (light, dark or follow the system) and an **installable app** that shows your last-seen balances offline

**Administrators** (separate portal, MFA required with recovery codes, no Google sign-in)
- Platform statistics and system health (counts only, no private finances)
- **Security alerts**: automatic detection of failed-login spikes, admin MFA failures, reset spikes and mass suspensions; acknowledge with an audited note
- User search and filters, user detail (profile, group *metadata*, security events)
- Suspend or reactivate customers with a mandatory reason (all sessions are revoked on suspension)
- Audit log with filters; 12-month growth reports
- Platform settings: open or close registration, announcement banner, invite-link expiry
- **Customer data stays private, even from admins**: there is no admin route to any group, expense, repayment or balance, and admin audit logs show account and security events only

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, plain CSS (custom properties + semantic classes in `frontend/src/styles/`), React Router 7 |
| Backend | Node.js, Express 5, TypeScript, Zod 4, pino |
| Database | PostgreSQL 15+ via Prisma 6 (migrations, transactions, CHECK constraints, a deferred trigger) |
| Auth | Server-side sessions in Postgres, Argon2id password hashing, TOTP MFA (required for admins, optional for customers) with recovery codes |
| Tests | Vitest + Supertest against a real PostgreSQL test database; Playwright end-to-end tests in `e2e/` |
| Background jobs | In-process scheduler (repeating expenses, security alerts, weekly summary emails), plus a token-protected HTTP trigger for an external cron |
| CI | GitHub Actions (lint, typecheck, test, build, dependency audit, end-to-end) |

```
SplitKharcha/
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
   CREATE DATABASE splitkharcha_dev;
   CREATE DATABASE splitkharcha_test;
   ```

2. Configure the backend:

   ```powershell
   copy backend\.env.example backend\.env.local
   copy backend\.env.test.example backend\.env.test
   ```

   Which file is read depends on where the backend runs:

   | File | Read when | Holds |
   | --- | --- | --- |
   | `backend/.env.local` | Running on your machine (`npm run dev`, `db:migrate`, `db:seed`, scripts) | Local database, `localhost` URLs, dev keys |
   | `backend/.env` | `NODE_ENV=production`, or any machine without `.env.local` (your server) | Production values; you never need to edit it to work locally |
   | `backend/.env.test` | Integration tests (gaps filled from `.env.local`, never from `.env`) | The `_test` database |

   All three are git-ignored. Variables set in the host's real environment (Vercel, Railway, etc.) always win over files. The API logs which file it read at startup (`settingsFrom`), and the `db:*` scripts print the database they are about to use.

   Edit `.env.local` and `.env.test`: set `DATABASE_URL` (URL-encode special characters in the password, e.g. `@` becomes `%40`) and generate `MFA_ENCRYPTION_KEY`:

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
| `JOBS_ENABLED` | `true` | Runs repeating expenses (every 15 min), security alerts (every 5 min) and weekly summaries (hourly) inside the API process. Run them once with `npm run jobs:run -w @splitkharcha/backend`. |
| `JOBS_TRIGGER_TOKEN` | blank | Enables `POST /api/internal/jobs/run` with `Authorization: Bearer <token>` (32+ characters), so an external cron can run the jobs on hosts that sleep. See "Background jobs on free hosts" below. |
| `FX_RATES_URL` | ExchangeRate-API open feed | Source of the live rates that pre-fill foreign-currency expenses. Rates are cached for 6 hours; if the feed is down, people type the rate themselves. |
| `APP_TIMEZONE` | `Asia/Kolkata` | Decides what "today" means for repeating expenses. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | blank | Enables "Continue with Google". Create an OAuth client in Google Cloud with the redirect URI `<APP_URL>/api/v1/auth/google/callback`. |

The installable app (service worker) is registered only in production builds; `npm run dev` never caches anything.

### Demo accounts

`npm run db:seed` creates (password `SplitKharcha2026` for all):

| Account | Notes |
| --- | --- |
| `asha@demo.splitkharcha.com` | Owner of **Goa Trip** (every split type, including itemised and shares, plus a repayment) and **Apartment 12** (monthly repeating rent). Has a UPI ID, so Rohan sees "Pay via UPI". |
| `rohan@`, `meera@`, `kabir@demo.splitkharcha.com` | Members of Goa Trip. Kabir owns **NYC Conference** (a USD group with a euro expense), with Meera as a member. |
| `vikram@demo.splitkharcha.com` | Only in **Flat 4B**, which is useful for checking that he cannot see Goa Trip |
| `admin@demo.splitkharcha.com` | Administrator. The seed prints a TOTP secret; add it to an authenticator app, or run `npm run totp -w @splitkharcha/backend -- <secret>` for the current code |

The seed refuses to run when `NODE_ENV=production`.

## Security model

### Roles and permissions
- There are two application roles, `ADMIN` and `CUSTOMER`. Public registration **always** creates a `CUSTOMER` on the server; the request body cannot choose a role.
- Inside a group, members are either `OWNER` or `MEMBER`. Every group endpoint checks membership on the server and returns **404** to non-members, so a group's existence is not revealed. Owners can manage members, invitations and any expense or repayment. Members can add expenses and record repayments they take part in, and can edit or delete only what they created.
- Roles are always read from the database on each request, never from the request, local storage or a token claim. Route guards in the UI are for convenience only; every API endpoint performs its own authentication and authorization.
- Administrators see platform-wide counts and account metadata only. They cannot see any customer's groups, expenses, repayments or balances by any route, and their audit-log view is an allowlist of account and security events. Admin accounts get 403 from every customer API, and customer pages show "Page not found" to them (and vice versa). Admins can never view password hashes, reset tokens or session tokens, and there is no endpoint to set another user's password.

### Creating the first administrator
Admins cannot sign up. Provision one with the one-time bootstrap command; it refuses to run if an admin already exists (pass `--additional` to add another deliberately):

```powershell
$env:BOOTSTRAP_ADMIN_PASSWORD = '<a strong password>'
npm run bootstrap:admin -- --email ops@example.com --name "Ops Admin"
Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD
```

The password comes from an environment variable so it never appears in shell history or process arguments. The TOTP secret and 10 recovery codes are printed **once**; add the secret to an authenticator app straight away and store the codes offline. Admins can create a fresh set of recovery codes later under **Sessions & security**. In production, run `npm run bootstrap:admin:prod -w @splitkharcha/backend -- ...` after building.

### Sessions and authentication
- Session tokens are 256-bit random values sent in an `HttpOnly`, `SameSite` cookie (`Secure` with a `__Host-` prefix in production). The database stores only their SHA-256 hash.
- Sessions have an idle timeout (default 4 h) and an absolute lifetime (default 7 days). They rotate on login and password change, and logout revokes them on the server.
- A login is shared by all tabs of the same browser profile, as with any cookie-based app. Without **Keep me signed in**, the cookie has no expiry date, so the browser drops it when it closes. With it, the cookie lasts until the absolute lifetime. The server-side limits apply either way.
- Passwords are hashed with Argon2id. Login failures return one generic message, and unknown emails are hashed against a dummy hash so response timing doesn't reveal which accounts exist.
- Admin login requires a TOTP code, and replayed codes are rejected. MFA secrets are encrypted at rest with AES-256-GCM.
- Customers can turn on the same two-step verification. Enrolment only completes after a code from the new secret is verified, and it signs out other sessions. Turning it off needs the password (or a fresh sign-in for Google-only accounts) plus a code. When it is on, Google sign-in stops at an encrypted, 5-minute pending step until a code is entered.
- Recovery codes are stored only as keyed HMAC hashes, work once (consumed atomically), and each use is audited and emailed with the number of codes left.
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
- Only the recipient can confirm a repayment. Repayments recorded by anyone else stay `PENDING` and are excluded from balances, reports and debt simplification until confirmed; rejected ones never count. Confirm and reject are final (there is no undo endpoint), and a confirmed repayment can only be deleted by its payer. Members with an unconfirmed repayment can't be removed, and a group with one can't be archived, until it is resolved. Nothing is auto-confirmed; `POST …/settlements/:id/ask-to-confirm` re-emails the recipient at most once per 24 hours.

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

The integration suites run the real HTTP stack against PostgreSQL and cover authentication and session lifecycle, CSRF, rate limiting, password recovery, cross-customer isolation and IDOR attempts, role separation, group roles, split and balance correctness (SQL aggregation checked against the pure implementation), the database trigger, idempotency, admin MFA and admin data boundaries, invitations, customer two-step verification and recovery codes, repayment confirmation (payment methods, reference rules, duplicate and overpayment warnings, the daily nudge, final decisions, the archive block), live exchange rates (stubbed feed), the external job trigger, and the full Google sign-in flow against a stubbed Google token endpoint (account creation, linking, nonce checks, admin refusal and the MFA step).

CI runs the same steps on every push and pull request (`.github/workflows/ci.yml`) against a PostgreSQL service container.

### End-to-end tests (Playwright)

```powershell
npx playwright install chromium   # first time only
npm run test:e2e
```

The run starts its own API on port 3101 and UI on port 5174, so it doesn't clash with `npm run dev`. Before starting, it migrates the E2E database, **empties every table in it**, and loads the demo seed. The database is `E2E_DATABASE_URL` if set; otherwise it uses the credentials from `backend/.env.test` with the database name `splitkharcha_e2e`. The launcher refuses any database whose name doesn't end in `_e2e`. Rate limits, background jobs, email and Google sign-in are switched off for the run, and the seeded admin gets a fixed, E2E-only TOTP secret.

The specs cover: registration without a role choice, generic login errors, keeping customers out of the admin portal and its API, admin MFA login and alerts, logout, adding expenses, itemised expenses, comments, receipts, UPI links, foreign currency, repeating expenses, CSV and report export, dark mode, data export and preferences, the duplicate-repayment warning, confirming a pending cash repayment, and turning on two-step verification then logging in with a recovery code.

## Deploying on free tiers

| Piece | Option |
| --- | --- |
| Frontend + API | [Vercel](https://vercel.com) (one project: static frontend plus the Express API as a serverless function), region `sin1` |
| PostgreSQL | [Neon](https://neon.tech), Singapore region |
| Email | [Brevo](https://www.brevo.com) SMTP |

Import the repository with the root directory left empty and the framework preset set to **Other**. `vercel.json` overrides the dashboard: the framework is unset, install runs `npm ci` at the repo root, the build compiles the backend and then the frontend, `frontend/dist` is served, and `/api/*` is routed to `api/index.mjs`, which wraps the compiled Express app. The Vite preset is left unset because it expects `vite build` and `dist/` in the project root, and Vite is only installed in `frontend/`. The frontend and the API therefore share one origin, which the CSRF cookie and the `__Host-` session cookies require. The function runs in Singapore (`sin1`) to sit next to the database; keep them in the same region.

**Before each deploy that adds a migration**, apply it from your machine with the direct (non-pooled) connection string: `npm run db:migrate` with `DATABASE_URL` pointing at production. The Vercel build does not run migrations.

**Environment variables** (Vercel → Project → Settings → Environment Variables, Production; never in Git):

- `NODE_ENV=production`
- `APP_URL=https://<your-domain>` and `CORS_ORIGINS=https://<your-domain>` (HTTPS is required)
- `DATABASE_URL`: Neon's **pooled** connection string (host contains `-pooler`) with `sslmode=require&pgbouncer=true&connection_limit=1`, because each serverless instance opens its own connection
- `MFA_ENCRYPTION_KEY` (a new 64-hex key; never reuse the development one)
- `TRUST_PROXY=1` (Vercel's edge sets the client IP; check the IPs recorded in the audit log after deploying)
- `JOBS_ENABLED=false` (there is no long-running process; jobs run from the cron below) and `JOBS_TRIGGER_TOKEN`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, and the Google sign-in variables if used

The API refuses to start in production without SMTP or an HTTPS `APP_URL`, or with admin MFA disabled. Leave `VITE_API_BASE_URL` unset.

Receipts are capped at 4 MB because Vercel functions accept request bodies up to 4.5 MB. Emails sent after a response are registered with Vercel's `waitUntil` so the function is not frozen before they finish.

Then run the admin bootstrap once against the production database.

### Background jobs

Serverless hosts have no long-running process for the in-process scheduler. To keep repeating expenses, alerts, summaries and rate-limit cleanup on time:

1. Set `JOBS_TRIGGER_TOKEN` on the API (a random string of at least 32 characters).
2. In the GitHub repository, add a **secret** `JOBS_TRIGGER_TOKEN` with the same value and a **variable** `JOBS_TRIGGER_URL` set to `https://<your-domain>/api/internal/jobs/run`.

`.github/workflows/jobs.yml` then calls the endpoint every 15 minutes, retrying while the host wakes up. Jobs are idempotent and never overlap, so running them from both the scheduler and the cron is safe. Without the token, the endpoint returns 404.

## Known limitations

- Security rate limits (login, recovery, tokens, uploads and similar) are shared through PostgreSQL; the coarse overall request limit is kept per instance.
- Live exchange rates come from a free daily feed and only pre-fill the rate; the stored rate is whatever the person saves. Balances are never mixed across currencies.
- Receipts are stored in PostgreSQL (4 MB each, 5 per expense). Move them to object storage if volume grows.
- SplitKharcha has no payment gateway: UPI links open the payer's app, and a repayment is confirmed by the recipient, not by the bank.
- Google sign-in is covered by integration tests against a stubbed Google endpoint; check it once with your real OAuth client after deploying.
- The first API request after an idle period starts a new function instance (about a second), and Neon's free tier wakes a suspended database (well under a second).

## License

Private portfolio project unless a license is added.
