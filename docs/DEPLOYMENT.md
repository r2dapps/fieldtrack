# FieldTrack Deployment & Architecture Guide

FieldTrack runs entirely on the **Firebase Spark (free) plan**. It uses only
**Firebase Authentication** and **Cloud Firestore**. There are no Cloud Functions, no
Cloud Storage bucket and no custom claims, so nothing in this project requires billing.

## 1. Environment variables

Copy `.env.example` to `.env.local` and fill in your Firebase web config:

```bash
cp .env.example .env.local
```

Set `VITE_BACKEND_MODE=firebase` to use Firebase; leave it as `local` for the in-browser
preview with demo data. The Firebase web config values are public identifiers, not secrets —
access is controlled by `firestore.rules`. Never commit `.env.local` or a service-account key.

## 2. One-time Firebase Console setup

1. **Authentication → Sign-in method:** enable **Email/Password** and **Google**.
2. **Authentication → Settings → Authorized domains:** add the domain the app is served from
   (for GitHub Pages: `<your-org>.github.io`).
3. **Firestore Database:** create the database in production mode.
4. **Create the first SuperAdmin.** In Firestore, create the collection `platform_admins` and
   add one document per platform operator:
   - **Document ID:** the operator's Google email, in lowercase (e.g. `you@example.com`)
   - **Fields:** anything, e.g. `note` = `"platform operator"`

   This collection can only be edited in the Console; the app can never write to it. Deleting
   a document removes that person's SuperAdmin access immediately.

## 3. Deploy rules and indexes

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only firestore:rules,firestore:indexes
```

`.firebaserc` selects the project. Index builds take a few minutes; until they finish,
list screens may show a "query requires an index" error.

> **Order matters.** Deploy rules and indexes *before* publishing a new web build. The web
> app and `firestore.rules` are a matched pair.

The web app itself is published by `.github/workflows/deploy.yml` (GitHub Pages) on push to `main`.

## 4. Roles & access control (RBAC)

| Capability | SuperAdmin | Owner | Admin | Employee |
|---|:-:|:-:|:-:|:-:|
| Create companies, assign / replace a company's owner | ✅ | | | |
| Invite / remove company admins | ✅ | ✅ | | |
| Branding, attendance policy | | ✅ | | |
| Reset attendance data, delete employees | | ✅ | | |
| Dashboard, calendar, logs, usage, audit log | | ✅ | ✅ | |
| Create / edit / deactivate employees, reset passwords, correct attendance | | ✅ | ✅ | |
| Check in / check out, own history | | | | ✅ |

Each portal admits only its own kind of account: a SuperAdmin account is turned away at the
Admin Portal, and company accounts are turned away at `/#/superadmin`.

SuperAdmin is a platform role only: it can list companies and manage who owns/administers
them, but it **cannot read** a company's employees, attendance or photos.

### URLs

| Who | URL (hash routes) | Signs in with |
|---|---|---|
| SuperAdmin | `/#/superadmin` (typed by hand; no link anywhere in the app) | Google |
| Owner / Admin | `/#/admin/login` → lands on `/#/admin` | The invited Google account, or email + password if provisioned |
| Employee | `/#/login` → lands on `/#/field` | Company Code + Employee ID or mobile + password |

### How a person gets a role

- **SuperAdmin:** a `platform_admins/{email}` document created in the Firebase Console (step 2.4).
- **Companies** are created only by a SuperAdmin from the platform console. There is no
  self-service sign-up; the rules reject company creation by anyone else.
- **Owner / Admin:** a SuperAdmin (owner or admin) or the company owner (admins only)
  invites a Google email. The invite is stored in `admin_invites/{email}` and is accepted
  automatically the first time that verified Google account signs in.
- **Employee:** created by an owner/admin in **Employees**. No email is needed; the app creates
  an internal login for them.

### Password logins for owners and admins (optional)

Invited owners/admins normally sign in with Google. For people who should use an email and
password instead (or for a test company), an operator signed in to the Firebase CLI runs:

```bash
python scripts/provision_company.py --project <project-id> --company "Acme" --code ACME-01 \
    --owner boss@example.com --admin ops@example.com
```

It creates the company, the Firebase Auth accounts and the role records, prints the generated
passwords once and saves them to the git-ignored `qa/credentials.local.json`. Re-running it
resets the passwords. No emails or passwords are stored in the repository. People can change
their password with "Forgot password?" on the Admin Portal.

The platform console (`/#/superadmin`) only ever opens for a **Google** sign-in: a password
login gets company access only, even if its email is on the `platform_admins` list.

### Browser QA

```bash
pip install playwright && playwright install chromium
python qa/qa_test.py                                   # live site, signed out, read-only
python qa/qa_test.py --base <local preview url> --preview   # every screen, demo data
python qa/qa_test.py --base <url> --creds qa/credentials.local.json   # real backend journey
```

The `--creds` run writes one test employee and one attendance record into that company.

### Data model

| Path | Purpose |
|---|---|
| `platform_admins/{email}` | SuperAdmin list. Console-only. |
| `users/{uid}` | The role record: `tenantId`, `role`, `employeeId`. Every rule reads it. Deleting it revokes access at once. |
| `admin_invites/{email}` | Pending owner/admin invitations. |
| `company_codes/{CODE}` | Reserves company codes; public lookup for employee login. |
| `login_identifiers/{tenant}:code:{ID}` / `:phone:{number}` | Maps Employee ID / mobile to a login. Fetch-by-key only, never listable. |
| `tenants/{id}` | Company profile, branding, policy. |
| `tenants/{id}/employees` | Employee profiles. |
| `tenants/{id}/attendance_sessions` | One document per check-in/check-out. |
| `tenants/{id}/attendance_photos` | Full-size selfies (compressed JPEG stored in the document). |
| `tenants/{id}/audit_logs` | Append-only activity log. |

### Where it is enforced

1. **`firestore.rules`** — the only real enforcement. Every read and write is checked against
   the caller's `users/{uid}` record. Highlights:
   - A company's data is readable only by that company's members; employees see only their own
     profile and attendance.
   - Check-in must carry the server time, valid GPS within the company's accuracy limit and a
     photo, for an active employee who is not already checked in.
   - Role records can never be edited, only created through a valid invite/registration or
     deleted by someone allowed to remove that person.
   - Anything not explicitly allowed is denied.
2. **Client** — routes and buttons are hidden by permission (`src/domain/rbac.ts`,
   `RequirePermission`, `can()`). This is convenience only; it is the sole check in local preview.

### Testing the rules

```bash
npm run test:rules
```

Runs the Auth + Firestore emulators (needs the Firebase CLI and Java 25+) and executes
`tests/rules.emulator.spec.ts` (direct allow/deny cases) and `tests/adapter.emulator.spec.ts`
(the app's real data layer through a full SuperAdmin → Owner → Admin → Employee story).
`npm test` skips both when no emulator is running.

## 5. Spark-plan trade-offs

Without server code, some things are done differently. Know these before relying on the app:

- **Audit log is written by the client.** Rules guarantee entries are append-only, stamped with
  the server time and the real signed-in user, but a signed-in manager who bypasses the app
  could perform an action without logging it.
- **Late / on-time and working hours are computed on read** from the server-stamped check-in
  and check-out times and the company policy. Changing the policy changes how past days display.
- **Photos live in Firestore.** Each punch stores a ~20 KB thumbnail and a ≤ 280 KB full image.
  Spark gives 1 GiB of Firestore storage in total — see the table below.
- **Resetting an employee's password issues them a new internal login** (history is kept).
  The old Firebase Auth account remains listed in the Console but has no access; delete such
  orphans from **Authentication → Users** occasionally if you wish.
- **Deleted employees / removed admins** likewise lose access instantly, but their Firebase
  Auth account stays in the Console until removed by hand.
- **No phone OTP.** SMS sign-in is not used. New employees are active immediately.
- **Usage screen** shows live record counts, not billing figures.

### Spark quotas vs. usage (estimates)

Assumes 26 working days/month, one check-in and one check-out per employee per day,
~250 KB stored per punch. Spark limits: 1 GiB stored, 50,000 reads/day, 20,000 writes/day.

| Employees | Punches / month | Storage added / month | Months until 1 GiB |
|---|---|---|---|
| 5 | 260 | ~65 MB | ~15 |
| 25 | 1,300 | ~325 MB | ~3 |
| 50 | 2,600 | ~650 MB | ~1.5 |

When storage fills up, writes fail until data is removed (**Settings → Reset attendance data**
or deleting old `attendance_photos` documents in the Console). Daily read/write quotas are
not a concern at these sizes.

## 6. Android APK (Capacitor)

```bash
CAPACITOR_BUILD=true npm run build
npx cap add android      # one time
npx cap sync android
npx cap open android
```

Required permissions in `android/app/src/main/AndroidManifest.xml`: `CAMERA`,
`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `INTERNET`. No background location is
requested; GPS is captured only at check-in and check-out.
