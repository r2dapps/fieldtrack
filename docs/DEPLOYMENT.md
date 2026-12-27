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

### What the SuperAdmin can do to a company

From the console at `/#/superadmin`: create a company, invite or remove its owner and admins,
**edit** its name and brand colour, **suspend / reactivate** it (while suspended, the rules
refuse every read and write of its data and the app shows "This company is paused"), and
**delete** it once its owner and admins have been removed (pending invitations are cancelled
and the company code is freed). The SuperAdmin still cannot read a company's employees,
attendance or photos, and cannot change its attendance policy or company code.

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
| `tenant_usage/{tenantId}` | Usage totals (counts and photo bytes only) that a company's owner/admin session publishes a few times a day. The only company data the SuperAdmin can read; shown in the "Firebase usage" panel of the console. |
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

When storage fills up, writes fail (check-ins stop saving) until data is removed. Daily
read/write quotas are not a concern at these sizes.

### When storage runs low

Nothing can back up or delete data automatically on Spark: that needs scheduled server code
(Cloud Functions), which is a Blaze feature. The app therefore warns people and gives the
owner the tools:

- **Warning.** The admin Home page shows an amber banner when the company's estimated data
  reaches 70% of 1 GiB and a red one at 90% (`src/domain/usage.ts`). The estimate is refreshed
  when an owner or admin opens Home (at most every 6 hours). It counts that company only, while
  the 1 GiB is shared by every company in the project, so with several companies watch the
  total in the SuperAdmin console as well.
- **Back up.** Logs → "Export CSV" and Salary → "Export CSV" download the records. Photos are
  not part of the CSV files; save the ones that matter from the attendance record first.
- **Delete old attendance.** Owner only: Settings → Data → "Delete old attendance" removes
  records and photos from before the chosen month (keep 1, 3, 6 or 12 months). Employees,
  salary rates and newer attendance stay. "Reset Attendance" below it deletes everything.
- **More space.** The limits cannot be raised on Spark. Switching the Firebase project to
  Blaze (pay as you go) keeps the same free allowance and bills only what goes over it. Nothing
  in the app has to change for that.

### Known gap: wrong-location check-ins (not built yet)

The app cannot tell that an employee checked in at the *wrong place*, because no office or
site location is stored per company or per employee. Today:

- Every check-in records the verified GPS position, the address and a photo, and the admin
  sees them on Home and in Logs.
- A late first check-in must carry a typed reason, and any check-in or check-out can carry an
  optional note ("Different place today? Add a note"). That covers the honest case of someone
  working elsewhere.

Catching the dishonest case needs a **work location with an allowed distance** per employee
(or per company): latitude, longitude and a radius set by the admin; the app then measures
the distance at check-in (`calculateDistanceMeters` in `src/domain/geo.ts` already exists),
marks the record "Outside work location", requires a reason, and shows it to the admin.
Field staff who move between sites would need several allowed locations or the check turned
off. The rules cannot verify the distance on Spark-friendly terms without storing the
location on the employee document and comparing in `firestore.rules`; decide that when
building it.

## 6. Android app (Capacitor)

The Android project lives in `android/`. It wraps the same web app and adds one piece of
native code, `SecureLocationPlugin.java`, which reads the position for check-in / check-out.

### Location you can trust

| Protection | Where |
|---|---|
| Fake-GPS (mock location) fixes are detected by Android and refused | native plugin + `firestore.rules` |
| Emulators are refused in release builds | native plugin |
| Rooted phone / developer options are recorded on the attendance record | native plugin, shown in Logs |
| Check-in time is the server's clock, never the phone's | `firestore.rules` |
| Selfie is taken live in the app (no gallery) with time + GPS stamped on it | camera screen |
| GPS accuracy must be within the company limit | `firestore.rules` |
| Optional: refuse all check-ins from browsers | Settings → Policy → "Check-in only from the Android app" |

A browser can be told to report any position, so turn the last option on for real use.

**Limits.** Without a server (Spark plan) the phone itself reports whether its GPS is fake.
That stops fake-GPS apps on normal phones. It does not stop a skilled person with a rooted
phone that hides the mock flag, or someone who writes their own program against Firestore
with a valid employee password. Closing that gap needs Play Integrity verified by a server
(Firebase App Check helps; full verification needs the paid plan).

### Getting a new version onto phones

Android does not let an app outside the Play Store update itself silently. The options:

1. **Send the new APK** (today). People install it over the old one; their login stays.
   It only installs over the old one if it is signed with the same key, so always build on
   the same machine/keystore.
2. **Update notice in the app.** Publish each APK as a GitHub Release; the app compares its
   version with a small `version.json` on the website at start and shows "Update available —
   Download". The person still taps Install. Not built yet.
3. **Load the website inside the app.** Set `server.url` in `capacitor.config.ts` to the live
   site: the APK becomes a shell that always shows the newest pushed version, with the native
   GPS plugin still working. A new APK is then needed only when native code changes
   (`SecureLocationPlugin.java`, permissions, icon). The app already needs internet, so
   nothing is lost offline. Not switched on yet.
4. **Play Store** (one-time USD 25 developer account) gives real automatic updates.

### Photo, camera and device behaviour

- **Stamp on the photo** (`src/domain/image.ts`): map, place name, postal address, latitude,
  longitude, date/time with GMT offset, and the event / employee / company / accuracy line.
  - The address comes from the phone's own geocoder (`SecureLocationPlugin.reverseGeocode`):
    Android app only. On the website the stamp shows the zone name and coordinates.
  - The map comes from OpenStreetMap's public tile server (`src/domain/mapThumb.ts`): no key,
    no billing. Loading it tells that server roughly where the phone is. Set
    `MAP_ON_PHOTOS = false` to turn it off. For many users, move to a paid tile provider
    (the public server is not meant for heavy app traffic).
  - No address or map (offline, lookup too slow): the photo is still stamped with coordinates.
- **Camera modes** (`GeoCameraModal.tsx`): Selfie, Back, or Both (back camera first, then the
  selfie, which is placed in the top-left corner). A flip button switches front/back. The
  last choice is remembered on the phone.
- **Portrait only**: locked in `AndroidManifest.xml` for the app. A website cannot stop a
  browser rotating, so a phone held sideways sees a "Turn your phone upright" notice
  (`DeviceGuards.tsx`). Tablets and desktops are not restricted.
- **Screen stays on** while the app is open: `FLAG_KEEP_SCREEN_ON` in `MainActivity`, Screen
  Wake Lock API on the web (not available in every browser).
- **Permissions in the APK**: Internet, Camera, Precise + Approximate location. Nothing else.
  Each is asked for the first time it is needed; a blocked one shows what to allow, with an
  "Open settings" button for the camera.
- **Icon and launch screen** are vector drawables in `android/app/src/main/res/drawable`
  (the pin from `public/favicon.svg` on brand blue).

### Build

Requirements: Node 24+, JDK 21, Android SDK platform 37.

```bash
# .env.local must hold the Firebase values with VITE_BACKEND_MODE=firebase
CAPACITOR_BUILD=true npm run build
npx cap sync android
cd android && ./gradlew assembleDebug      # app/build/outputs/apk/debug/app-debug.apk
```

Google sign-in uses a browser popup and does not work inside the Android app; use email +
password logins there. The platform console stays on the web.
