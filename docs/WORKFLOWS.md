# SpendCircle: roles, workflows and tasks

SpendCircle has two application roles with deliberately different powers.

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
- **Receipts:** attach up to 5 photos or PDFs (5 MB each) to an expense.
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
  - SpendCircle never handles the money.
  - After paying, you record the repayment yourself.
- **Remind:** someone who is owed money can email a member who owes them.
  - At most once per person per group every 24 hours.
  - The amount is calculated by the server.
  - Members can turn reminders off.
- **Record a repayment:** this only logs that a payment happened. Members can record repayments they are part of; Owners can also record repayments between others.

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
  - **Download your data:** a JSON file of your profile, groups, expenses, repayments and comments, with no secrets.
  - **Delete your account:**
    - Needs your password, or a recent Google sign-in if you have no password.
    - Blocked while any balance is non-zero, or while you are the last Owner of a group that has other members.
    - Groups where you are the only member are deleted.
    - In shared groups, your past expenses stay but show **"Deleted user"**.
- **Sessions & security:** see every device you're signed in on, and sign out one or all of them.
- **Install the app:** SpendCircle can be installed to your home screen. Offline, it shows the dashboard, groups, balances and expenses you last viewed. Changes need a connection.
  - The offline copy is wiped when you log out or your session ends.

### What Owners can do in a group

| Task | Owner | Member |
| --- | --- | --- |
| View the group, add expenses, comment, attach receipts | Yes | Yes |
| Record own repayments, send reminders, export | Yes | Yes |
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
  E --> G{Need a group's finances? e.g. dispute or support ticket}
  G --> H[Exceptional access: written reason + optional ticket ID]
  H --> I[Audit entry written first, then balances / expenses / repayments shown]
  D --> J[Audit logs: filter by action, person, date]
  D --> K[Reports: 12-month trends, last 7 days of activity]
  D --> L[Settings: registration on/off, announcement banner, invite expiry]
```

### 1. Account creation
- **No public sign-up for admins.** Someone with server access runs `npm run bootstrap:admin`.
- **Every admin login needs a password and an authenticator code.** Google sign-in is refused for admin accounts.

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
| Exceptional financial access by one admin | 3 in 24 hours | High |
| Password reset spike | 30 in 1 hour | Medium |
| Mass suspensions by one admin | 5 in 1 hour | High |

After investigating, an admin **acknowledges** the alert with an optional note; that action is audited. The same alert is not raised twice within one time window.

### 4. Users
- **Search and filter users.**
- **A user's detail page** shows only:
  - profile information;
  - group names and member counts;
  - a few activity counts;
  - security events.
- **Deleted accounts appear anonymised.**
- **Opening a user's detail page is itself audited.**

### 5. Suspend or reactivate
- **Requires a written reason** of at least 10 characters, and is audited.
- **Suspension signs the customer out of every device** immediately.
- **Admins cannot change their own account or another admin's account.**

### 6. Exceptional financial access
- **The only way an admin can see a group's balances, expenses or repayments.**
- **Requires a justification** of at least 20 characters, plus an optional ticket reference.
- **The audit entry is written before any data is returned.**
- **Repeated use raises a high-severity alert.**

### 7. Audit logs, reports and settings
- **Audit logs:** filter by action, person or date.
- **Reports:** monthly totals over 12 months, and the most common actions over the last 7 days.
- **Settings:**
  - turn public registration on or off (this also stops new Google sign-ups);
  - show an announcement banner;
  - set how long invite links last.

### What admins can never do
- See passwords, password hashes, reset tokens, session tokens or MFA secrets.
- Set another user's password.
- See finances without an audited reason.
- Sign in with Google.
- Be created through public registration.

---

## Background jobs

The API runs three jobs in-process when `JOBS_ENABLED=true` (the default). Each job is safe to run on several instances at once.

| Job | Every | What it does |
| --- | --- | --- |
| Repeating expenses | 15 minutes | Adds due occurrences, catching up at most 12 per series per run |
| Security alerts | 5 minutes | Evaluates the rules above and emails admins about new alerts |
| Weekly summary | 1 hour | Emails opted-in customers whose last summary was at least 7 days ago |

To run them once by hand, for example from a cron job on a host that sleeps when idle, use `npm run jobs:run -w @spendcircle/backend` in development or `npm run jobs:run:prod -w @spendcircle/backend` after building.

---

## Feature status

| # | Feature | Status |
| --- | --- | --- |
| 1 | Multiple currencies per group | Done |
| 2 | Receipt attachments | Done (stored in Postgres, 5 MB each, 5 per expense) |
| 3 | Repeating expenses | Done |
| 4 | Shares-based and itemised splits | Done |
| 5 | Payment reminders and weekly summary, with opt-out | Done |
| 6 | CSV export and printable (PDF) report | Done |
| 7 | Comments and group activity feed | Done |
| 8 | UPI payment links (recording only) | Done |
| 9 | Customer MFA and admin recovery codes | Not started |
| 10 | Sign in with Google | Done (needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) |
| 11 | Account deletion and data export | Done |
| 12 | Second admin tier (support role) | Not started |
| 13 | Two-admin approval for financial access | Not started |
| 14 | Suspicious-activity alerts | Done |
| 15 | Installable app (PWA) with offline balances | Done (service worker runs in production builds only) |
| 16 | Dark mode | Done |
| 17 | Playwright end-to-end tests | Written; not yet run (see the README) |
