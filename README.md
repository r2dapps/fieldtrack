# FieldTrack

Mobile-first GPS field employee attendance web app with an admin console, employee CRUD, per-employee attendance history, and Firebase-ready authentication interfaces (Gmail & Phone OTP).

**Live Preview:** https://r2dapps.github.io/fieldtrack/

## Features

- **Launch Splash Screen** and native-style **bottom icon navigation**
- **Authentication:** Gmail and Phone Number OTP flows (local mock adapter ready to swap to Firebase Auth)
- **Admin Console:** Overview KPIs, team directory (create, edit, toggle active/inactive, delete), global logs with CSV export, and per-employee GPS history
- **Field Employee View:** Live shift clock, one-tap circular Check In / Check Out button, browser GPS capture with accuracy and map links, personal history, and profile tab

## Preview Accounts

| Role | Gmail | Phone | OTP |
|------|-------|-------|-----|
| Admin | `admin@fieldtrack.app` | `+919800000001` | `482910` |
| Employee | `aarav.mehta@fieldtrack.app` | `+919811223344` | `482910` |

## Local Development

```bash
npm install
npm run dev
npm test
npm run build
```
