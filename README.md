# FieldTrack

Mobile-first, multi-tenant GPS & selfie employee attendance SaaS built with React, TypeScript, Tailwind CSS, Capacitor-ready structure, and Firebase architecture.

**Live Preview:** https://r2dapps.github.io/fieldtrack/

| Portal | URL | Who signs in |
|--------|-----|--------------|
| Employee | https://r2dapps.github.io/fieldtrack/#/login | Company code + Employee ID or mobile + password |
| Owner / Admin | https://r2dapps.github.io/fieldtrack/#/admin/login | Email + password, or the invited Google account |
| SuperAdmin (platform operator) | https://r2dapps.github.io/fieldtrack/#/superadmin | Google account listed in `platform_admins` only |

The SuperAdmin page is deliberately not linked from anywhere in the app; open it by URL.

## Core Features

- **Runs on the Firebase Spark (free) plan:** Firebase Authentication + Cloud Firestore only. No Cloud Functions, no Storage bucket, no billing account.
- **Multi-Tenant & White-Label:** Companies created by the platform operator, tenant-scoped isolation, custom app display name, company name, brand colors, and timezone (`Asia/Kolkata` default).
- **Role-Based Access Control:** SuperAdmin (platform), Owner, Admin and Employee, enforced by `firestore.rules`. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#4-roles--access-control-rbac).
- **Employee Auth:** Company Code + **Employee ID** or **mobile number** + password, resolving to the same account. Owners/admins sign in with Google.
- **Geo-Tagged Front Camera:** Mandatory fresh front-facing selfie at both Check-In and Check-Out (no gallery upload), compressed and stored with the GPS fix.
- **Working Hours Engine:** Separate `sessionStatus` (`working` / `completed` / `incomplete`) and `punctuality` (`on_time` / `late`), computed from server-stamped times.
- **Monthly Attendance Calendar:** Click any date to view attendance, check-in/out photos, GPS map links, and durations.
- **Usage, Audit Log & Safe Reset:** Tenant-scoped record counts, append-only audit log, and owner-only attendance data reset.
- **Android Ready (Capacitor):** Configured via `capacitor.config.ts` and environment-aware `vite.config.ts`.

## Local Preview Accounts

| Role | Login | Password |
|------|-------|----------|
| Owner | `admin@fieldtrack.app` | `password123` |
| SuperAdmin | open `/#/superadmin` → "Continue (preview demo)" | — |
| Invited admin (added in Settings → Admins) | the invited email | `password123` |
| Employee (ID) | `FT-101` | `password123` |
| Employee (Mobile) | `+919811223344` | `password123` |
| Pending OTP Employee (local preview only) | `+919844556677` (OTP: `482910`) | — |

## Commands

```bash
npm install
npm run dev
npm test
npm run test:rules   # security rules + data layer on the Firebase emulators
npm run build
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Firebase setup, roles, security rules, Spark-plan limits, and Capacitor Android APK instructions.
