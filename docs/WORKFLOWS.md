# SplitKharcha: roles, workflows and tasks

SplitKharcha has two application roles with deliberately different powers.

- **Customers** do all the money work: groups, expenses, repayments and balances.
- **Admins** run the platform (accounts, security, audit logs, alerts and settings). By default they **cannot** see anyone's expenses or balances.

Inside a group there is a second, separate role: **Owner** or **Member**.

Every rule below is enforced by the API on each request, using the role stored in the database. The UI hides screens only for convenience; hiding a screen is not the security boundary.

---

## Customer workflow

```mermaid
flowchart TD
  A[Visit landing page] --> B{Sign up}
  B -- Email + password --> C[Verify email via link]
  B -- Continue with Google --> D
  C --> D[Log in]
  D --> E[Dashboard: owed / owe / net per currency, monthly chart, recent expenses]
  E --> F{Has a group?}
  F -- No --> G[Create group, pick currency, become Owner]
  F -- Invited --> H[Open invite link, preview, Join or Not now]
  G --> I[Add members by email or share invite link]
  H --> J[Group page]
  I --> J
  J --> K[Add expense: equal / exact / percentage / shares / itemised, optional foreign currency, receipt, repeat]
  J --> L[Balances: net balances + suggested minimum repayments]
  L --> M[Pay via UPI link, then record the repayment]
  L --> R[Remind a member who owes you]
  J --> N[Comments, activity feed, CSV export, printable report]
  M --> O[Balances reach zero, settled]
  O --> P[Owner archives group, or member leaves once balance is zero]
```

### 1. Get started
- **Register at `/register`.** The server always assigns the CUSTOMER role; the form has no role field, and the API ignores any role sent to it.
- **Or use "Continue with Google"** (when the server has Google credentials configured). Google sign-in:
  - links to an existing customer with the same verified email, or creates a new customer if registration is open;
  - is **never** accepted for admin accounts.
- **Verify your email, then log in.** If you opened a protected link while logged out, you return to it after logging in.

### 2. Join or create a group
- **Create a group:** pick its currency (INR, USD, EUR, GBP and others). You become its Owner.
  - The currency can only be changed before the first expense or repayment is recorded.
- **Join a group:** open an invite link, see who invited you and how many members the group has, then choose **Join group** or **Not now**.

### 3. Track spending
- **Add an expense.** Any member can add one, split in one of five ways:
  - **Equally** among chosen people.
  - **Exact amounts** per person.
  - **Percentages** (they must total 100%).
  - **Shares**, e.g. 2:1:1 for someone who stayed two nights.
  - **Itemised**: list the bill's items, tick who shared each one, and add tax and tip. Tax and tip are spread in proportion to each person's items.
- **The split must add up exactly.** The server checks it to the smallest currency unit, and a database trigger checks it again.
- **Foreign currency:** an expense paid in another currency records the original amount and a fixed rate, then is converted exactly into the group currency. These expenses can be split equally, by percentage or by shares.
  - Choosing the currency pre-fills **today's live rate**; press **Use today's rate** to refresh it. You can always type your own rate (for example the one on your card statement), and the saved rate never changes afterwards.
- **Receipts:** attach up to 5 photos or PDFs (4 MB each) to an expense.
  - Only group members can view them.
  - Files are checked by their contents, not just their name.
- **Comments:** members can discuss an expense. You can delete your own comments, and Owners can delete any comment.
- **Repeating expenses:** rent and subscriptions can repeat weekly or monthly, with an optional end date.
  - Each occurrence is added automatically on its date.
  - The creator or an Owner can pause, resume or stop the series.
  - A series pauses itself if a member it involves leaves the group.
- **Edit and delete:** members can edit or delete their own expenses; Owners can edit or delete any expense.
- **Find expenses:** search and filter by category, payer, participant, date or amount.

### 4. Settle up
- **Balances tab:** shows each person's net position (positive means they are owed) and the smallest set of repayments that settles everyone.
- **Pay via UPI** (INR groups, when the payee has added a UPI ID): opens your UPI app with the payee, amount and note filled in.
  - SplitKharcha never handles the money.
  - After paying, press **Record** and add the **UPI transaction ID** (UTR) from your UPI app.
- **Remind:** someone who is owed money can email a member who owes them.
  - At most once per person per group every 24 hours.
  - The amount is calculated by the server.
  - Members can turn reminders off.
  - Not allowed while that member has a repayment to you awaiting your confirmation; respond to it first.
- **Record a repayment:** this only logs that a payment happened. Members can record repayments they are part of; Owners can also record repayments between others.
  - **Paid with** is required: Cash, UPI, Bank transfer, Card or Other.
  - The reference field follows the method: none for cash (add a note instead), a 12-digit UTR for UPI, the IMPS/NEFT/RTGS reference for bank transfers. A reference can't be reused for another repayment between the same two people.
  - **Check before recording:** the server flags a repayment that matches one already awaiting confirmation (same people and amount), or that is more than the payer currently owes the recipient (counting repayments still awaiting confirmation). You can still press **Record anyway**; the audit log notes that the warning was accepted.
- **Confirmation by the recipient:**
  - A repayment recorded by the person who received the money counts straight away.
  - Recorded by anyone else, it shows **Awaiting [recipient]** and does **not** change balances yet. The recipient gets an email and a banner in the group.
  - The Balances tab shows these amounts ("paid, awaiting confirmation") and lowers the suggested repayment by them, so nobody pays twice.
  - The recipient checks their bank or UPI app (or that they have the cash), then presses **Confirm** (balances update) or **Not received**, with an optional note (balances stay as they were, and the payer is emailed).
  - **Decisions are final.** Neither choice can be undone, so the app never disagrees with what both people saw. If rejected money turns up later, it is recorded again as a new repayment.
  - Nothing is ever confirmed automatically. After 24 hours the payer (or whoever recorded it) can press **Ask to confirm** to email the recipient again, at most once a day.
  - Whoever recorded it (or an Owner) can delete a pending or rejected repayment.
  - A **confirmed** repayment can only be deleted by the person who paid it, because only they lose out. The recipient and Owners can't delete it, as that would undo the confirmation.
  - A member can't be removed, and the group can't be archived, while a repayment is awaiting confirmation.

### 5. Review and export
- **Activity tab:** a timeline of what happened in the group (expenses, repayments, members, receipts, comments, reminders, repeating expenses).
- **Export:**
  - **CSV** files of the expenses or the repayments.
  - A **printable report**: use "Print / Save as PDF" to get a PDF.
  - Exports are rate-limited and recorded in the activity feed.

### 6. Manage your account
- **Profile:**
  - display name;
  - theme (Light, Dark or System);
  - password: change it, or set one if you signed up with Google.
- **Preferences:**
  - payment reminders on or off;
  - weekly summary email on or off (sent only when you have balances or new expenses);
  - your UPI ID.
- **Your data:**
  - **Download your data:** an Excel file of your profile, groups, expenses, repayments and comments, with no secrets.
  - **Delete your account:**
    - Needs your password, or a recent Google sign-in if you have no password.
    - Blocked while any balance is non-zero, or while you are the last Owner of a group that has other members.
    - Groups where you are the only member are deleted.
    - In shared groups, your past expenses stay but show **"Deleted user"**.
- **Sessions & security:** see every device you're signed in on, and sign out one or all of them.
- **Two-step verification (optional):**
  - Confirm your password, scan the QR code with an authenticator app, and enter the 6-digit code to turn it on. Other devices are signed out.
  - You get **10 recovery codes**, shown once. Copy or download them. Each one logs you in once if your phone is lost; you're emailed whenever one is used.
  - From then on, logging in (including with Google) also asks for a code. Choose **Use a recovery code** if you can't use the app.
  - You can create a new set of recovery codes, or turn two-step verification off, with a current code.
- **Install the app:** SplitKharcha can be installed to your home screen. Offline, it shows the dashboard, groups, balances and expenses you last viewed. Changes need a connection.
  - The offline copy is wiped when you log out or your session ends.

### What Owners can do in a group

| Task | Owner | Member |
| --- | --- | --- |
| View the group, add expenses, comment, attach receipts | Yes | Yes |
| Record own repayments, send reminders, export | Yes | Yes |
| Confirm or reject a repayment made to them | Yes | Yes |
| Edit or delete anyone's expense, repayment or comment | Yes | Only their own |
| Pause or stop anyone's repeating expense | Yes | Only their own |
| Edit group details or currency, archive or restore | Yes | No |
| Add or remove members, promote someone to Owner | Yes | No |
| Create or revoke invite links | Yes | No |
| Leave the group | Only if another Owner remains and their balance is zero | Only if their balance is zero |

---

## Admin workflow

```mermaid
flowchart TD
  A[Server operator runs npm run bootstrap:admin] --> B[Admin account created + authenticator TOTP secret]
  B --> C[Log in: password + 6-digit authenticator code]
  C --> D[Admin dashboard: counts, failed logins, open alerts, system health]
  D --> S[Security alerts: review, investigate, acknowledge with note]
  D --> E[Users: search and filter, open user detail]
  E --> F[Suspend or reactivate customer, reason required, audited]
  D --> J[Audit logs: account and security events only]
  D --> K[Reports: 12-month trends, last 7 days of activity]
  D --> L[Settings: registration on/off, announcement banner, invite expiry]
```

### 1. Account creation
- **No public sign-up for admins.** Someone with server access runs `npm run bootstrap:admin`.
- **Every admin login needs a password and an authenticator code.** Google sign-in is refused for admin accounts.
- **Recovery codes:** the bootstrap command prints 10 single-use recovery codes along with the TOTP secret. An admin who loses their phone can log in with one, then create a new set under **Sessions & security**. Admins cannot turn MFA off.

### 2. Dashboard
- **Platform-wide counts:** customers by status, new sign-ups, groups, expenses, active sessions, failed logins in the last 24 hours, and open security alerts.
- **System health:** database status and response time, uptime and memory use.

### 3. Security alerts
Automatic checks run every 5 minutes, and an admin can also run them with **Check now**. Each alert names a rule, a subject (an IP address or account) and a count over a time window. Admins get an email when a new alert opens.

| Rule | Threshold | Severity |
| --- | --- | --- |
| Failed logins from one IP | 20 in 1 hour | Medium |
| Failed logins on one account | 10 in 1 hour | Medium |
| Admin MFA failures | 3 in 1 hour | High |
| Password reset spike | 30 in 1 hour | Medium |
| Mass suspensions by one admin | 5 in 1 hour | High |

After investigating, an admin **acknowledges** the alert with an optional note; that action is audited. The same alert is not raised twice within one time window.

### 4. Users
- **Search and filter users.**
- **A user's detail page** shows only:
  - profile information (name, email, status, verification, MFA, last login, active session count);
  - account and security events.
- **No group names, group counts, expenses, repayments or balances**, for any admin.
- **Deleted accounts appear anonymised.**
- **Opening a user's detail page is itself audited.**

### 5. Suspend or reactivate
- **Requires a written reason** of at least 10 characters, and is audited.
- **Suspension signs the customer out of every device** immediately.
- **Admins cannot change their own account or another admin's account.**

### 6. Customer data is private, even from admins
- **There is no admin route to a group's members, expenses, repayments, balances, comments or receipts.** Admin accounts don't have the customer permission, so every `/api/v1/groups`, `/dashboard`, `/invitations` and `/fx` call returns **403** for them.
- **Audit logs shown to admins are limited to account and security events** (sign-ups, logins, MFA, password resets, sessions, profile changes, admin actions). This is an allowlist, so group activity (expenses, repayments, members, comments, invitations, reminders, exports) is never shown, even when filtered by action name.
- **The dashboard and reports show platform-wide totals only** (for example "1,204 expenses this month"), never a person's or a group's figures.
- **Support for a money dispute happens between the group members.** They can export their own group CSV or report and share it if they choose.

### 7. Audit logs, reports and settings
- **Audit logs:** account and security events only; filter by action, person or date.
- **Reports:** monthly totals over 12 months, and the most common actions over the last 7 days.
- **Settings:**
  - turn public registration on or off (this also stops new Google sign-ups);
  - show an announcement banner;
  - set how long invite links last.

### What admins can never do
- See passwords, password hashes, reset tokens, session tokens or MFA secrets.
- Set another user's password.
- See any customer's groups, expenses, repayments, balances, comments or receipts.
- Use the customer portal or its API (every customer page shows "Page not found" to an admin).
- Sign in with Google.
- Be created through public registration.

### Which pages each role can open
Every API route checks the role stored on the server for the session; the role in the browser, the URL or the request body is never trusted. In the browser, a signed-in user who types the other portal's URL sees the same **Page not found** as for a made-up URL, so guessing paths reveals nothing.

| Path | Customer | Admin | Not signed in |
| --- | --- | --- | --- |
| `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email` | Yes (signed-in users are sent to their portal from login and register) | Yes | Yes |
| `/app/*` (dashboard, groups, expenses, repayments, reports, profile, sessions) | Yes | Page not found | Sent to login |
| `/invite` | Yes | Page not found | Sent to login |
| `/admin/*` (dashboard, users, alerts, audit logs, reports, settings, profile, sessions) | Page not found | Yes | Sent to login |
| API `/api/v1/groups`, `/dashboard`, `/invitations`, `/fx` | Yes (group routes also need membership; non-members get 404) | 403 | 401 |
| API `/api/v1/admin/*` | 403 | Yes | 401 |
| API `/api/v1/account/*`, `/auth/*` | Own account only | Own account only | Login, register and reset only |

A `?next=` link after login is followed only if it belongs to the user's own portal.

---

## Background jobs

The API runs three jobs in-process when `JOBS_ENABLED=true` (the default). Each job is safe to run on several instances at once.

| Job | Every | What it does |
| --- | --- | --- |
| Repeating expenses | 15 minutes | Adds due occurrences, catching up at most 12 per series per run |
| Security alerts | 5 minutes | Evaluates the rules above and emails admins about new alerts |
| Weekly summary | 1 hour | Emails opted-in customers whose last summary was at least 7 days ago |

To run them once by hand, use `npm run jobs:run -w @splitkharcha/backend` in development or `npm run jobs:run:prod -w @splitkharcha/backend` after building.

On hosts that sleep when idle, set `JOBS_TRIGGER_TOKEN` and let an external cron call `POST /api/internal/jobs/run` with `Authorization: Bearer <token>`. The included GitHub Actions workflow (`.github/workflows/jobs.yml`) does this every 15 minutes once the `JOBS_TRIGGER_URL` variable and `JOBS_TRIGGER_TOKEN` secret are set in the repository.

---

## Feature status

| # | Feature | Status |
| --- | --- | --- |
| 1 | Multiple currencies per group | Done |
| 2 | Receipt attachments | Done (stored in Postgres, 4 MB each, 5 per expense) |
| 3 | Repeating expenses | Done |
| 4 | Shares-based and itemised splits | Done |
| 5 | Payment reminders and weekly summary, with opt-out | Done |
| 6 | CSV export and printable (PDF) report | Done |
| 7 | Comments and group activity feed | Done |
| 8 | UPI payment links, with recipient confirmation and UTR | Done (no payment gateway) |
| 9 | Customer MFA and admin recovery codes | Done |
| 10 | Sign in with Google | Done (needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) |
| 11 | Account deletion and data export | Done |
| 12 | Second admin tier (support role) | Not started |
| 13 | Admin access to customer finances | Removed by design: admins can't see customer financial data |
| 14 | Suspicious-activity alerts | Done |
| 15 | Installable app (PWA) with offline balances | Done (service worker runs in production builds only) |
| 16 | Dark mode | Done |
| 17 | Playwright end-to-end tests | Done (run with `npm run test:e2e`) |
