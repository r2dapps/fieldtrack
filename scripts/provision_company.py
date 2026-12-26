"""
Create (or update) a company whose owner/admins sign in with EMAIL + PASSWORD.

The app itself only creates companies from the platform console and invites people by
Google account. This script is the operator's back door for test companies and for people
who should use a password instead: it creates the Firebase Auth accounts, the company and
the role records directly, using the Firebase CLI login of whoever runs it.

No emails or passwords live in this file. Pass them on the command line; the generated
passwords are printed once and saved to a git-ignored file.

  firebase login                       # once, as a project owner
  python scripts/provision_company.py --project <project-id> --company "Acme" --code ACME-01 \
      --owner boss@example.com --admin ops@example.com --admin hr@example.com

Give a password yourself with email:password. Running it again resets the passwords and
leaves existing data alone.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

WORDS = ["river", "mango", "tiger", "cloud", "lotus", "amber", "cedar", "coral", "delta", "ember", "maple", "pearl"]
DEFAULT_SETTINGS = {  # keep in step with DEFAULT_SETTINGS in src/repositories/firebaseAdapter.ts
    "timezone": "Asia/Kolkata",
    "lateCutoffMinutes": 570,
    "maxGpsAccuracyMeters": 150,
    "requirePhoneOtpVerification": False,
    "requirePhotoWatermark": True,
    "autoFlagIncompleteAfterHours": 16,
    "retentionDays": 365,
}


def cli_token() -> str:
    """Access token of the Firebase CLI login (the CLI refreshes it when asked for anything)."""
    subprocess.run("firebase projects:list", shell=True, capture_output=True)
    cfg = Path(os.path.expanduser("~/.config/configstore/firebase-tools.json"))
    try:
        return json.loads(cfg.read_text(encoding="utf-8"))["tokens"]["access_token"]
    except Exception:
        sys.exit("Not signed in to the Firebase CLI. Run: firebase login")


class Api:
    def __init__(self, project: str):
        self.project = project
        self.headers = {
            "Authorization": f"Bearer {cli_token()}",
            "Content-Type": "application/json",
            "x-goog-user-project": project,
        }
        self.docs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
        self.auth = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"

    def call(self, method: str, url: str, body: dict | None = None) -> dict | None:
        req = urllib.request.Request(url, method=method, headers=self.headers,
                                     data=json.dumps(body).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(req) as res:
                return json.load(res)
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            sys.exit(f"{method} {url.split('?')[0]} failed ({err.code}): {err.read().decode()[:400]}")

    # ---- Firestore
    def get(self, path: str) -> dict | None:
        return self.call("GET", f"{self.docs}/{urllib.parse.quote(path)}")

    def put(self, path: str, data: dict) -> None:
        self.call("PATCH", f"{self.docs}/{urllib.parse.quote(path)}", {"fields": {k: enc(v) for k, v in data.items()}})

    def set_field(self, path: str, field: str, value) -> None:
        self.call("PATCH", f"{self.docs}/{urllib.parse.quote(path)}?updateMask.fieldPaths={field}",
                  {"fields": {field: enc(value)}})

    # ---- Auth
    def account(self, email: str) -> dict | None:
        res = self.call("POST", f"{self.auth}/accounts:lookup", {"email": [email]}) or {}
        return (res.get("users") or [None])[0]

    def upsert_account(self, email: str, password: str) -> str:
        existing = self.account(email)
        if existing:
            self.call("POST", f"{self.auth}/accounts:update",
                      {"localId": existing["localId"], "password": password, "emailVerified": True})
            return existing["localId"]
        created = self.call("POST", f"{self.auth}/accounts",
                            {"email": email, "password": password, "emailVerified": True,
                             "displayName": email.split("@")[0]})
        return created["localId"]


class Now:
    """Marker for a Firestore timestamp of the current moment."""


def enc(v):
    if isinstance(v, Now):
        return {"timestampValue": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}
    if v is None:
        return {"nullValue": None}
    if isinstance(v, bool):
        return {"booleanValue": v}
    if isinstance(v, int):
        return {"integerValue": str(v)}
    if isinstance(v, dict):
        return {"mapValue": {"fields": {k: enc(x) for k, x in v.items()}}}
    return {"stringValue": str(v)}


def dec(field: dict):
    return next(iter(field.values()))


def split(arg: str) -> tuple[str, str]:
    email, _, password = arg.partition(":")
    email = email.strip().lower()
    if "@" not in email:
        sys.exit(f"Not an email address: {arg}")
    return email, password or f"{secrets.choice(WORDS)}-{secrets.choice(WORDS)}-{secrets.randbelow(9000) + 1000}"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project", required=True)
    ap.add_argument("--company", required=True, help="company name")
    ap.add_argument("--code", required=True, help="company code employees type to sign in, e.g. ACME-01")
    ap.add_argument("--owner", required=True, metavar="EMAIL[:PASSWORD]")
    ap.add_argument("--admin", action="append", default=[], metavar="EMAIL[:PASSWORD]")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "qa" / "credentials.local.json"))
    args = ap.parse_args()

    code = args.code.strip().upper()
    people = [("owner", *split(args.owner))] + [("admin", *split(a)) for a in args.admin]
    api = Api(args.project)
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    reserved = api.get(f"company_codes/{code}")
    if reserved:
        tenant_id = dec(reserved["fields"]["tenantId"])
        print(f"Company code {code} already exists; updating its people (company data untouched).")
    else:
        tenant_id = secrets.token_hex(10)
        api.put(f"tenants/{tenant_id}", {
            "id": tenant_id, "companyCode": code, "ownerUid": "",
            "branding": {"appDisplayName": args.company, "companyName": args.company, "logoUrl": None,
                         "primaryColor": "#2563eb", "secondaryColor": "#0f172a"},
            "settings": DEFAULT_SETTINGS, "status": "active", "createdAt": now, "updatedAt": now,
        })
        api.put(f"company_codes/{code}", {"tenantId": tenant_id, "companyCode": code, "createdAt": now})
        print(f"Created company {args.company!r} ({code}).")

    saved = []
    for role, email, password in people:
        uid = api.upsert_account(email, password)
        profile = api.get(f"users/{uid}")
        if profile and dec(profile["fields"]["tenantId"]) != tenant_id:
            print(f"  SKIPPED {email}: already belongs to another company.")
            continue
        if not profile:
            api.put(f"users/{uid}", {"uid": uid, "tenantId": tenant_id, "role": role, "email": email,
                                     "displayName": email.split("@")[0], "createdAt": Now()})
        elif dec(profile["fields"]["role"]) != role:
            role = dec(profile["fields"]["role"])  # roles are not changed by a re-run
        if role == "owner":
            api.set_field(f"tenants/{tenant_id}", "ownerUid", uid)
        saved.append({"role": role, "email": email, "password": password})
        print(f"  {role:5}  {email}  password: {password}")

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"project": args.project, "company": args.company, "companyCode": code,
                               "tenantId": tenant_id, "people": saved}, indent=2), encoding="utf-8")
    print(f"\nSaved to {out} (git-ignored). They sign in at the Admin Portal with email + password.")


if __name__ == "__main__":
    main()
