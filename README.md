# FieldTrack

Mobile-first, multi-tenant GPS & selfie employee attendance SaaS built with React, TypeScript, Tailwind CSS, Capacitor-ready structure, and Firebase architecture.

**Live Preview:** https://r2dapps.github.io/fieldtrack/

## Core Features

- **Multi-Tenant & White-Label:** Company self-service registration, tenant-scoped isolation, custom app display name, company name, logo slot, brand colors, and timezone (`Asia/Kolkata` default).
- **Employee Auth:** Login with **Employee ID + password** or **mobile number + password** resolving to the same account, plus optional **Phone OTP verification** with resend cooldown.
- **Geo-Tagged Front Camera:** Mandatory fresh front-facing selfie capture at both Check-In and Check-Out (no gallery upload), image compression (≤ 2 MB JPEG), original image preservation + optional watermarked copy.
- **Working Hours Engine:** Separate `sessionStatus` (`working` / `completed` / `incomplete`) and `punctuality` (`on_time` / `late`) so late arrivals are never overwritten on checkout.
- **Monthly Attendance Calendar:** Fast `daily_summaries`-backed calendar grid; click any date to view employee attendance, check-in/out photos, GPS map links, and durations.
- **Usage Telemetry & Safe Reset:** Tenant-scoped estimated storage/usage counters, audit logs, and tenant-only attendance data reset.
- **Android Ready (Capacitor):** Configured via `capacitor.config.ts` and environment-aware `vite.config.ts`.

## Local Preview Accounts

| Role | Login | Password |
|------|-------|----------|
| Admin | `admin@fieldtrack.app` | `password123` |
| Employee (ID) | `FT-101` | `password123` |
| Employee (Mobile) | `+919811223344` | `password123` |
| Pending OTP Employee | `+919844556677` (OTP: `482910`) | — |

## Commands

```bash
npm install
npm run dev
npm test
npm run build
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Firebase setup, security rules, Cloud Functions, cost model, and Capacitor Android APK instructions.
