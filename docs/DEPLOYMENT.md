# FieldTrack Deployment & Architecture Guide

## 1. Environment Variables
Copy `.env.example` to `.env.local` and supply your Firebase project values:

```bash
cp .env.example .env.local
```

Set `VITE_BACKEND_MODE=firebase` to switch from local preview mode to Firebase. Never commit `.env.local` or any Firebase Admin SDK private key JSON.

## 2. Firebase Setup
1. Create a Firebase project and enable:
   - **Authentication:** Email/Password + Phone Auth
   - **Cloud Firestore** (production mode)
   - **Firebase Storage**
   - **Cloud Functions (2nd gen)** — requires Blaze pay-as-you-go billing
   - **Firebase App Check** — reCAPTCHA Enterprise (Web) & Play Integrity (Android)
2. Deploy security rules, indexes, and functions:
   ```bash
   cd functions && npm install && npm run build && cd ..
   firebase deploy --only firestore:rules,firestore:indexes,storage:rules,functions
   ```

## 3. OTP & Cost Considerations
- SMS OTP charges vary by country and Firebase Auth pricing.
- FieldTrack avoids sending OTP on every login: OTP is used **only** for initial mobile verification (when enabled in **Settings → Policy → Require OTP verification**) and account recovery.
- Companies wishing to avoid SMS cost can leave OTP verification disabled and activate employees directly as admin.

## 4. Estimated Monthly Usage Model (Assumptions)
Assumes 26 working days/month, 2 punches/day/employee, compressed JPEG ~250 KB/photo, calendar uses precomputed `daily_summaries`, no continuous GPS background writes:

| Employees | Attendance Docs/mo | Photos/mo | Storage Added/mo | Approx. Writes/mo |
|---|---|---|---|---|
| 5 | 260 | 520 | ~130 MB | ~1,600 |
| 25 | 1,300 | 2,600 | ~650 MB | ~8,000 |
| 50 | 2,600 | 5,200 | ~1.3 GB | ~16,000 |
| 100 | 5,200 | 10,400 | ~2.6 GB | ~32,000 |

*Estimates only — not authoritative Firebase billing. Configure Firestore TTL/retention and Storage lifecycle policies to control long-term storage growth.*

## 5. Android APK Conversion (Capacitor)
```bash
# Build web bundle with relative base path for Capacitor
CAPACITOR_BUILD=true npm run build

# One-time Android project setup
npx cap add android
npx cap sync android
npx cap open android
```
Required Android permissions (`android/app/src/main/AndroidManifest.xml`):
- `CAMERA`
- `ACCESS_FINE_LOCATION`
- `ACCESS_COARSE_LOCATION`
- `INTERNET`

No background location permission is requested or required (GPS is captured strictly at Check-In and Check-Out).
