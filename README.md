# FieldTrack

Attendance for teams that work in the field. An employee checks in and out with a live photo
and a verified GPS position; the company's owner and admins see it within seconds, with the
address, a map, working hours and salary.

One installation serves many companies (multi-tenant). It runs entirely on the **Firebase
Spark (free) plan**: Firebase Authentication and Cloud Firestore only, with no server code,
no Storage bucket and no billing account.

**Live site:** https://r2dapps.github.io/fieldtrack/

| Portal | URL | Who signs in |
|--------|-----|--------------|
| Employee | https://r2dapps.github.io/fieldtrack/#/login | Company code + Employee ID or mobile number + password |
| Owner / Admin | https://r2dapps.github.io/fieldtrack/#/admin/login | Email + password, or the invited Google account |
| SuperAdmin (platform operator) | https://r2dapps.github.io/fieldtrack/#/superadmin | Google account listed in `platform_admins` only |

The SuperAdmin page is deliberately not linked from anywhere in the app; open it by URL.

## How people use it

| Who | Where | What they do |
|-----|-------|--------------|
| Employee | Android app (recommended), or the website on any phone | Check in and out with a photo, see their history and this month's totals |
| Owner / Admin | Website or Android app | Watch today's attendance live, manage the team, review logs, salary and settings |
| SuperAdmin | Website | Create, rename, pause and delete companies; watch the free-plan usage |

- **Android:** a small APK (about 1.2 MB) built with Capacitor. Only the Android app can
  detect a fake GPS and print the address on the photo.
- **iPhone:** there is no iOS app. Open the site in Safari → Share → **Add to Home Screen**;
  it then opens full-screen like an app. The fake-GPS check and the address on the photo do
  not work there, so keep "Check-in only from the Android app" off if iPhones are in use.

## Features

### Employee

- **One big button.** Check In / Check Out opens the camera; the location is found
  automatically.
- **Live photo only.** Front camera, back camera, or both in one picture. No gallery uploads.
  The photo is stamped with a small map, the address, latitude/longitude, date and time.
- **Fake GPS blocked** in the Android app (mock locations and emulators are refused; a rooted
  phone is recorded on the attendance record).
- **Reason for coming late.** If the first check-in of the day is after the company's
  "Late after" time, the employee must type a reason. At any other time they can add an
  optional note, for example when working at a different place.
- **History and Profile** with photos, places, days present, hours worked and late days.
- Portrait only, and the screen stays awake while the app is open.

### Owner / Admin

- **Home with live updates.** Check-ins and check-outs appear within seconds without
  refreshing; who is working, late (with the reason) and not checked in.
- **Team.** Add, edit, deactivate and delete employees, reset their password, and set each
  person's **salary per hour**.
- **Logs.** Every check-in and check-out with photo, address, map link and GPS source.
  Filter by period and status, export to CSV.
- **Calendar.** Attendance day by day for the month; correct times with a recorded reason.
- **Salary.** Pick a month and one employee or everyone: hours worked × salary per hour,
  with a per-day breakdown and CSV export. Days without a check-out are flagged, not paid.
- **Settings.** Branding, "Late after" time, GPS accuracy limit, app-only check-in, other
  admins, usage, audit log, and (owner only) **Delete old attendance** or a full reset.
- **Storage warning.** Home shows a warning at 70% and 90% of the free 1 GB, with the steps
  to export and delete old data.
- **Sign out** is in the same place on every screen and always asks for confirmation.

### SuperAdmin (platform operator)

- Create a company with its code and owner; rename, pause (suspend) or delete it.
- See each company's employees, records, photos and estimated storage against the free-plan
  limits. The operator cannot read a company's employees, attendance or photos.

### Under the hood

- **Roles:** SuperAdmin, Owner, Admin and Employee, enforced by `firestore.rules` and tested
  on the Firebase emulators. Companies are isolated from each other.
- **Server time, not phone time:** check-in and check-out times are stamped by Firestore.
- **Audit log:** append-only record of management actions.
- **Swappable backend:** all screens talk to `src/repositories/contracts.ts`; there is a
  Firebase adapter and a local demo adapter, so another backend can be added later.

## Limits to know

- **Free plan:** 1 GB stored (photos included), 50,000 reads and 20,000 writes a day, shared
  by all companies. These only rise on Firebase's paid Blaze plan. Nothing backs up or
  deletes data automatically; the app warns and the owner deletes old attendance.
- **Wrong-location check-ins are not detected.** No office or site location is stored yet,
  so the app records where someone was but cannot say it was the wrong place.
- **App updates are manual.** A new APK has to be sent and installed over the old one.
- **Fake-GPS protection is on the phone itself**, with no server to verify it.

Details, estimates and the options for each are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Run it locally

```bash
npm install
npm run dev          # demo mode with sample data, no Firebase needed
npm test             # unit tests
npm run test:rules   # security rules + data layer on the Firebase emulators
npm run build
```

Demo-mode accounts (local sample data only, not the live site):

| Role | Login | Password |
|------|-------|----------|
| Owner | `admin@fieldtrack.app` | `password123` |
| Invited admin (added in Settings → Admins) | the invited email | `password123` |
| Employee (ID) | `FT-101` | `password123` |
| Employee (mobile) | `+919811223344` | `password123` |
| SuperAdmin | open `/#/superadmin` → "Continue (preview demo)" | — |

The login pages also have "Admin Demo" and "Employee Demo" buttons that fill these in.

## More

- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Firebase setup, roles and rules, free-plan
  limits, building the Android APK, and the known gaps.
- `qa/qa_test.py`: browser walkthrough of every screen.
- `scripts/make_tester_guide.py`: builds the `handover/` folder (APK + a step-by-step guide
  per tester). That folder is git-ignored because the guides contain logins.
