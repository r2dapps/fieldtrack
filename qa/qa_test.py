"""
FieldTrack browser QA (Playwright).

  pip install playwright && playwright install chromium

  # Signed-out checks against the live site (default):
  python qa/qa_test.py

  # Full walkthrough of every screen against a local preview build with demo data
  # (start it first:  VITE_BACKEND_MODE=local npm run dev -- --port 5199):
  python qa/qa_test.py --base http://localhost:5199/fieldtrack/ --preview

Screenshots and report.json are written to qa/out/<run name>/.
The live run never signs in and never writes data: it only loads pages and submits
deliberately wrong credentials.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

LIVE = "https://r2dapps.github.io/fieldtrack/"
VIEWPORTS = {"mobile": {"width": 390, "height": 844}, "desktop": {"width": 1366, "height": 800}}


class Run:
    def __init__(self, base: str, out: Path):
        self.base = base.rstrip("/") + "/"
        self.out = out
        self.results: list[dict] = []
        self.console: list[str] = []
        self.shot_no = 0

    def url(self, route: str) -> str:
        return f"{self.base}#{route}"

    def check(self, name: str, ok: bool, detail: str = "") -> None:
        self.results.append({"name": name, "ok": bool(ok), "detail": detail})
        print(f"  {'PASS' if ok else 'FAIL'}  {name}" + (f"  — {detail}" if detail and not ok else ""))

    def shot(self, page: Page, name: str, full: bool = True) -> None:
        self.shot_no += 1
        page.screenshot(path=str(self.out / f"{self.shot_no:02d}_{name}.png"), full_page=full)

    def goto(self, page: Page, route: str) -> None:
        page.goto("about:blank")  # a hash-only navigation would not remount the app
        page.goto(self.url(route))
        settle(page)


def settle(page: Page, ms: int = 1800) -> None:
    """Wait past the 1.2 s splash screen and any first data load."""
    try:
        page.wait_for_load_state("networkidle", timeout=10000)
    except Exception:
        pass
    page.wait_for_timeout(ms)


def route_of(page: Page) -> str:
    return page.url.split("#", 1)[1] if "#" in page.url else ""


def text(page: Page) -> str:
    return page.inner_text("body")


def overflow_px(page: Page) -> int:
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def small_tap_targets(page: Page) -> list[str]:
    """Visible buttons/links/inputs smaller than 40 px in height (hard to tap on a phone)."""
    return page.evaluate(
        """() => [...document.querySelectorAll('button, a, input, select')]
            .filter(e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
                return r.width > 0 && r.height > 0 && r.height < 40 && s.visibility !== 'hidden' && e.type !== 'checkbox'; })
            .map(e => (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.tagName).trim().slice(0, 40)
                 + ' (' + Math.round(e.getBoundingClientRect().height) + 'px)')"""
    )


# --------------------------------------------------------------------------- signed-out checks
def signed_out_suite(run: Run, page: Page, vp: str, preview: bool) -> None:
    print(f"\n[{vp}] signed-out screens")

    # First paint: how long does the visitor stare at the splash?
    t0 = time.time()
    page.goto(run.url("/login"))
    page.wait_for_timeout(300)
    run.shot(page, f"{vp}_first_300ms", full=False)
    page.get_by_label("Company code").wait_for(state="visible", timeout=15000)
    run.check(f"{vp}: login usable within 3 s of opening", time.time() - t0 < 3, f"{time.time() - t0:.1f}s")

    # ---- employee portal
    run.goto(page, "/login")
    run.shot(page, f"{vp}_employee_login")
    body = text(page)
    run.check(f"{vp}: employee portal shows its 3 fields", page.locator("form input").count() == 3)
    run.check(f"{vp}: no 'Create Company' anywhere on employee portal", "Create Company" not in body)
    run.check(f"{vp}: no SuperAdmin/Platform wording on employee portal", not re.search("superadmin|platform", body, re.I))
    run.check(f"{vp}: no horizontal scroll on employee portal", overflow_px(page) <= 0, f"{overflow_px(page)}px")
    small = small_tap_targets(page)
    run.check(f"{vp}: tap targets at least 40 px tall (employee portal)", not small, "; ".join(small))
    for label in ("Company code", "Employee ID or mobile number", "Password"):
        el = page.get_by_label(label, exact=True)
        ac = el.get_attribute("autocomplete")
        run.check(f"{vp}: '{label}' field has an autocomplete hint", bool(ac), f"autocomplete={ac}")

    # empty submit → browser validation should keep us on the page
    page.get_by_role("button", name=re.compile("Sign In")).click()
    page.wait_for_timeout(400)
    run.check(f"{vp}: empty employee form is not submitted", route_of(page) == "/login")

    # wrong company code / wrong password
    page.get_by_label("Company code").fill("NOPE-99")
    page.get_by_label("Employee ID or mobile number").fill("FT-999")
    page.get_by_label("Password", exact=True).fill("wrong-password")
    page.get_by_role("button", name=re.compile("Sign In")).click()
    try:
        page.get_by_role("alert").first.wait_for(timeout=15000)
        msg = page.get_by_role("alert").first.inner_text()
    except Exception:
        msg = ""
    run.shot(page, f"{vp}_employee_wrong_credentials")
    run.check(f"{vp}: wrong employee login shows a readable error", bool(msg) and "auth/" not in msg and "Firebase" not in msg, msg)
    run.check(f"{vp}: typed values survive a failed sign-in", page.get_by_label("Company code").input_value() == "NOPE-99")

    # password eye toggle
    pw = page.get_by_label("Password", exact=True)
    page.get_by_label("Show password").click()
    run.check(f"{vp}: show-password toggle reveals the password", pw.get_attribute("type") == "text")

    # ---- admin portal
    page.get_by_role("link", name=re.compile("Admin Portal")).click()
    settle(page, 600)
    run.check(f"{vp}: 'Admin Portal' link opens /admin/login", route_of(page) == "/admin/login")
    run.goto(page, "/admin/login")
    run.shot(page, f"{vp}_admin_login")
    body = text(page)
    run.check(f"{vp}: no 'Create Company' on admin portal", "Create Company" not in body)
    run.check(f"{vp}: no SuperAdmin/Platform wording on admin portal", not re.search("superadmin|platform", body, re.I))
    run.check(f"{vp}: no link to /superadmin on admin portal", page.locator('a[href*="superadmin"]').count() == 0)
    if not preview:
        run.check(f"{vp}: admin portal offers Google sign-in", page.get_by_role("button", name="Continue with Google").count() == 1)
    if not preview:  # the demo build sends no email, so it hides the link
        run.check(f"{vp}: admin portal has a 'Forgot password' path", bool(re.search("forgot", body, re.I)))
    run.check(f"{vp}: no horizontal scroll on admin portal", overflow_px(page) <= 0)

    page.get_by_label("Email").fill("nobody@example.com")
    page.get_by_label("Password", exact=True).fill("wrong-password")
    page.get_by_role("button", name=re.compile("Sign In")).click()
    try:
        page.get_by_role("alert").first.wait_for(timeout=15000)
        msg = page.get_by_role("alert").first.inner_text()
    except Exception:
        msg = ""
    run.shot(page, f"{vp}_admin_wrong_credentials")
    run.check(f"{vp}: wrong admin login shows a readable error", bool(msg) and "auth/" not in msg and "Firebase" not in msg, msg)

    # ---- platform console
    run.goto(page, "/superadmin")
    run.shot(page, f"{vp}_superadmin_signed_out")
    body = text(page)
    run.check(f"{vp}: /superadmin stays on its own address when signed out", route_of(page) == "/superadmin")
    run.check(f"{vp}: /superadmin shows a sign-in button and no password form", page.locator("input").count() == 0 and page.get_by_role("button").count() == 1)
    run.check(f"{vp}: /superadmin has no links to other portals", page.locator("a").count() == 0)
    run.check(f"{vp}: /superadmin shows no company data or 'Create Company'", "Create Company" not in body and "Create Tenant" not in body)

    # ---- guards: protected pages bounce to the right login
    for route, expect in [("/admin", "/admin/login"), ("/admin/employees", "/admin/login"), ("/admin/settings", "/admin/login"),
                          ("/admin/logs", "/admin/login"), ("/field", "/login"), ("/", "/login"), ("/no-such-page", "/login")]:
        run.goto(page, route)
        run.check(f"{vp}: signed-out {route} → {expect}", route_of(page) == expect, f"landed on {route_of(page)}")

    title = page.title()
    run.check(f"{vp}: page has a meaningful title", bool(title) and "vite" not in title.lower(), title)


# --------------------------------------------------------------------------- preview walkthrough
def preview_suite(run: Run, page: Page, vp: str) -> None:
    print(f"\n[{vp}] signed-in walkthrough (local preview data)")

    def audit(name: str) -> None:
        settle(page, 700)
        run.shot(page, f"{vp}_{name}")
        run.check(f"{vp}: no horizontal scroll on {name}", overflow_px(page) <= 0, f"{overflow_px(page)}px")
        if vp == "mobile":
            small = small_tap_targets(page)
            run.check(f"{vp}: tap targets at least 40 px tall on {name}", len(small) <= 0, f"{len(small)}: " + "; ".join(small[:8]))

    # ---- owner
    run.goto(page, "/admin/login")
    page.get_by_role("button", name="Admin Demo").click()
    page.get_by_role("button", name=re.compile("Sign In")).click()
    page.wait_for_url(re.compile(r"#/admin$"), timeout=10000)
    audit("owner_dashboard")
    for route, name in [("/admin/calendar", "owner_calendar"), ("/admin/employees", "owner_employees"),
                        ("/admin/logs", "owner_logs"), ("/admin/salary", "owner_salary"), ("/admin/settings", "owner_settings")]:
        page.goto(run.url(route))
        audit(name)
    run.check(f"{vp}: owner sees no link to the platform console", page.locator('a[href*="superadmin"]').count() == 0)
    page.goto(run.url("/superadmin"))
    settle(page, 500)
    run.check(f"{vp}: owner typing /superadmin is sent back to /admin", route_of(page) == "/admin", route_of(page))
    page.goto(run.url("/field"))
    settle(page, 500)
    run.check(f"{vp}: owner typing /field is sent back to /admin", route_of(page) == "/admin", route_of(page))

    # settings tabs
    page.goto(run.url("/admin/settings"))
    settle(page, 500)
    tabs = page.locator("main button, [role=tab]").all_inner_texts()
    for tab in ("Policy", "Admins", "Usage", "Audit"):
        btn = page.get_by_role("button", name=re.compile(f"^{tab}", re.I))
        if btn.count():
            btn.first.click()
            audit(f"owner_settings_{tab.lower()}")
    # add-employee form
    page.goto(run.url("/admin/employees"))
    settle(page, 500)
    add = page.get_by_role("button", name="Add employee")
    if add.count():
        add.first.click()
        audit("owner_add_employee_form")
        save = page.get_by_role("button", name="Create employee")
        save.click()
        page.wait_for_timeout(500)
        run.shot(page, f"{vp}_owner_add_employee_empty_submit")
        page.get_by_role("button", name="Close").click()
        edit = page.get_by_role("button", name=re.compile("^Edit "))
        run.check(f"{vp}: team rows have a labelled Edit button", edit.count() > 0)
        if edit.count():
            edit.first.click()
            audit("owner_edit_employee_form")
    sign_out(page)

    # ---- employee, with a fake camera and a GPS fix
    run.goto(page, "/login")
    page.get_by_role("button", name="Employee Demo").click()
    page.get_by_role("button", name=re.compile("Sign In")).click()
    page.wait_for_url(re.compile(r"#/field$"), timeout=10000)
    audit("employee_home")
    page.goto(run.url("/admin"))
    settle(page, 500)
    run.check(f"{vp}: employee typing /admin is sent back to /field", route_of(page) == "/field", route_of(page))
    cta = page.get_by_role("button", name=re.compile("check.?in|check.?out", re.I))
    run.check(f"{vp}: employee home has one obvious check-in/out button", cta.count() >= 1, f"{cta.count()} found")
    if cta.count():
        reason = page.get_by_label(re.compile("Reason for coming late"))
        if reason.count():
            cta.first.click()
            page.wait_for_timeout(500)
            run.check(f"{vp}: a late check-in without a reason is refused", "Write the reason" in text(page) and page.get_by_role("button", name="Take photo").count() == 0)
            reason.fill("Traffic on the way (QA)")
        else:
            page.get_by_role("button", name=re.compile("Add a note")).click()
            page.get_by_label(re.compile("Note for your manager")).fill("At a different site (QA)")
        cta.first.click()
        page.wait_for_timeout(800)
        opened = page.get_by_role("button", name="Take photo")
        try:
            opened.wait_for(timeout=8000)
        except Exception:
            pass
        run.check(f"{vp}: one tap on check-in/out opens the camera (no separate 'Locate' step)", opened.count() == 1)
        page.wait_for_timeout(1500)
        audit("employee_camera_step")
        page.get_by_role("button", name="Take photo").click()
        page.wait_for_timeout(1500)
        audit("employee_photo_review")
        page.get_by_role("button", name="Use Photo").click()
        page.wait_for_timeout(2500)
        audit("employee_after_submit")
        run.check(f"{vp}: after submitting, the screen confirms what happened", bool(re.search("checked (in|out)|done|completed|success", text(page), re.I)), text(page)[:120].replace("\n", " | "))
    for tab in ("History", "Profile"):
        t = page.get_by_role("link", name=tab).or_(page.get_by_role("button", name=tab))
        if t.count():
            t.first.click()
            audit(f"employee_{tab.lower()}")
    sign_out(page)

    # ---- platform console
    run.goto(page, "/superadmin")
    page.get_by_role("button").first.click()
    settle(page, 800)
    audit("superadmin_console")
    run.check(f"{vp}: preview superadmin lands on /superadmin", route_of(page) == "/superadmin", route_of(page))


# --------------------------------------------------------------------------- real-backend journey
def live_journey(run: Run, page: Page, vp: str, creds_path: Path) -> None:
    """Owner -> adds an employee -> employee checks in and out -> admin sees it. Real Firebase."""
    print(f"\n[{vp}] signed-in journey on the real backend")
    creds = json.loads(creds_path.read_text(encoding="utf-8"))
    owner = next(p for p in creds["people"] if p["role"] == "owner")
    admin = next((p for p in creds["people"] if p["role"] == "admin"), None)
    emp = creds.setdefault("qaEmployee", {"code": "QA-001", "phone": "+919000000001", "password": "qa-test-" + str(int(time.time()) % 100000)})

    def admin_login(person: dict) -> None:
        run.goto(page, "/admin/login")
        page.get_by_label("Email").fill(person["email"])
        page.get_by_label("Password", exact=True).fill(person["password"])
        page.get_by_role("button", name=re.compile("Sign In")).click()
        page.wait_for_url(re.compile(r"#/admin$"), timeout=30000)
        settle(page, 1500)

    def logout() -> None:
        # The header button asks first; the dialog's own button confirms.
        page.get_by_role("button", name="Sign out").first.click()
        page.get_by_role("dialog").get_by_role("button", name="Sign out").click()
        settle(page, 800)

    # ---- owner
    admin_login(owner)
    run.check(f"{vp}: owner signs in with email + password", route_of(page) == "/admin")
    run.shot(page, f"{vp}_live_owner_dashboard")
    page.goto(run.url("/admin/settings"))
    settle(page, 800)
    tabs = text(page)
    run.check(f"{vp}: owner sees Brand, Policy, Admins and Data settings", all(t in tabs for t in ("Brand", "Policy", "Admins", "Data")))
    page.get_by_role("button", name=re.compile("^Admins")).click()
    settle(page, 1500)
    run.shot(page, f"{vp}_live_owner_admins")
    if admin:
        run.check(f"{vp}: the admin is listed under Settings > Admins", admin["email"] in text(page))
    page.get_by_role("button", name=re.compile("^Usage")).click()
    settle(page, 2000)
    run.shot(page, f"{vp}_live_owner_usage")

    page.goto(run.url("/admin/employees"))
    settle(page, 1000)
    if emp["code"] not in text(page):
        page.get_by_role("button", name="Add employee").click()
        page.get_by_label("Full name").fill("QA Test")
        page.get_by_label("Employee ID").fill(emp["code"])
        page.get_by_label("Mobile number").fill(emp["phone"])
        page.get_by_label("Password").fill(emp["password"])
        page.get_by_label("Work zone").fill("QA Zone")
        page.get_by_role("button", name="Create employee").click()
        page.get_by_text(emp["code"]).first.wait_for(timeout=30000)
        creds_path.write_text(json.dumps(creds, indent=2), encoding="utf-8")
    run.check(f"{vp}: owner can add an employee", emp["code"] in text(page))
    run.check(f"{vp}: owner is still signed in as owner after adding an employee", route_of(page) == "/admin/employees")
    run.shot(page, f"{vp}_live_owner_team")
    page.goto(run.url("/superadmin"))
    settle(page, 800)
    run.check(f"{vp}: owner cannot open /superadmin", route_of(page) == "/admin", route_of(page))
    page.goto(run.url("/admin"))
    settle(page, 500)
    logout()

    # ---- employee
    run.goto(page, "/login")
    page.get_by_label("Company code").fill(creds["companyCode"])
    page.get_by_label("Employee ID or mobile number").fill(emp["code"])
    page.get_by_label("Password", exact=True).fill(emp["password"])
    page.get_by_role("button", name=re.compile("Sign In")).click()
    page.wait_for_url(re.compile(r"#/field$"), timeout=30000)
    settle(page, 2500)
    run.check(f"{vp}: employee signs in with company code + Employee ID", route_of(page) == "/field")
    for expected in ("Checked in", "Checked out"):
        label = "Check In" if expected == "Checked in" else "Check Out"
        btn = page.get_by_role("button", name=label)
        if not btn.count():  # left over from an earlier run
            continue
        late_reason = page.get_by_label(re.compile("Reason for coming late"))
        if late_reason.count():
            late_reason.fill("QA run")
        btn.click()
        page.get_by_role("button", name="Take photo").click(timeout=20000)
        page.get_by_role("button", name="Use Photo").click(timeout=20000)
        try:
            page.get_by_text(expected, exact=True).wait_for(timeout=30000)
            ok, detail = True, ""
        except Exception:
            ok, detail = False, text(page)[:200].replace("\n", " | ")
        run.check(f"{vp}: employee action '{label}' saves ({expected})", ok, detail)
        run.shot(page, f"{vp}_live_employee_{expected.lower().replace(' ', '_')}")
        page.wait_for_timeout(1500)
    page.get_by_role("button", name="History").click()
    settle(page, 800)
    run.shot(page, f"{vp}_live_employee_history")
    run.check(f"{vp}: employee history shows the photo taken", page.locator("main img").count() > 0)
    page.goto(run.url("/admin/employees"))
    settle(page, 800)
    run.check(f"{vp}: employee cannot open the admin area", route_of(page) == "/field", route_of(page))
    page.get_by_role("button", name="Sign out").first.click()
    page.get_by_role("dialog").get_by_role("button", name="Sign out").click()
    settle(page, 800)

    # ---- admin
    if admin:
        admin_login(admin)
        run.check(f"{vp}: admin signs in with email + password", route_of(page) == "/admin")
        run.shot(page, f"{vp}_live_admin_dashboard")
        run.check(f"{vp}: admin dashboard shows the employee's attendance", "QA Test" in text(page))
        page.goto(run.url("/admin/logs"))
        settle(page, 1000)
        run.shot(page, f"{vp}_live_admin_logs")
        page.goto(run.url("/admin/calendar"))
        settle(page, 2500)
        run.shot(page, f"{vp}_live_admin_calendar")
        page.goto(run.url("/admin/settings"))
        settle(page, 800)
        body = text(page)
        run.check(f"{vp}: admin does not get Brand, Policy or Admins settings", not any(re.search(rf"\b{t}\b", body) for t in ("Brand", "Policy", "Admins")), body[:120].replace("\n", " | "))
        page.get_by_role("button", name=re.compile("^Data")).click()
        settle(page, 1500)
        run.check(f"{vp}: admin sees the activity log but no 'Reset' button", page.get_by_role("button", name="Reset").count() == 0 and "Audit Log" in text(page))
        run.shot(page, f"{vp}_live_admin_settings")
        page.goto(run.url("/admin/employees"))
        settle(page, 800)
        page.get_by_role("button", name=re.compile("^Edit ")).first.click()
        run.check(f"{vp}: admin has no 'Delete employee' button", page.get_by_role("button", name="Delete employee").count() == 0)
        page.get_by_role("button", name="Close").click()
        logout()

    # ---- the platform console stays closed to passwords
    run.goto(page, "/superadmin")
    run.check(f"{vp}: /superadmin offers no password sign-in", page.locator("input").count() == 0)


def sign_out(page: Page) -> None:
    page.evaluate("localStorage.removeItem('fieldtrack.session'); Object.keys(localStorage).filter(k => /session|auth/i.test(k)).forEach(k => localStorage.removeItem(k))")
    page.context.clear_cookies()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=LIVE)
    ap.add_argument("--preview", action="store_true", help="also walk the signed-in screens (local preview build only)")
    ap.add_argument("--name", default=None)
    ap.add_argument("--creds", default=None, help="credentials file from scripts/provision_company.py: run the signed-in journey on the real backend (writes one test employee and attendance record)")
    args = ap.parse_args()
    if args.preview and "github.io" in args.base:
        print("--preview needs a local preview build; it will not run against the live site.")
        return 2

    out = Path(__file__).parent / "out" / (args.name or ("preview" if args.preview else "journey" if args.creds else "live"))
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.png"):
        old.unlink()
    run = Run(args.base, out)

    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
        for vp, size in VIEWPORTS.items():
            ctx = browser.new_context(
                viewport=size, is_mobile=vp == "mobile", has_touch=vp == "mobile",
                device_scale_factor=2 if vp == "mobile" else 1,
                permissions=["geolocation", "camera"], geolocation={"latitude": 17.385, "longitude": 78.4867, "accuracy": 12},
            )
            page = ctx.new_page()
            page.on("console", lambda m, vp=vp: run.console.append(f"[{vp}] {m.type}: {m.text}") if m.type in ("error", "warning") else None)
            page.on("pageerror", lambda e, vp=vp: run.console.append(f"[{vp}] pageerror: {e}"))
            try:
                if args.creds:
                    if vp == "mobile":  # one pass is enough: it writes real data
                        live_journey(run, page, vp, Path(args.creds))
                    ctx.close()
                    continue
                signed_out_suite(run, page, vp, args.preview)
                if args.preview:
                    ctx.clear_cookies()
                    page.evaluate("localStorage.clear()")
                    preview_suite(run, page, vp)
            except Exception as exc:  # keep the evidence, report, carry on with the next viewport
                run.shot(page, f"{vp}_CRASH")
                run.check(f"{vp}: suite ran to the end", False, str(exc).splitlines()[0])
            ctx.close()
        browser.close()

    failed = [r for r in run.results if not r["ok"]]
    (out / "report.json").write_text(json.dumps({"base": run.base, "results": run.results, "console": run.console}, indent=2), encoding="utf-8")
    print(f"\n{len(run.results) - len(failed)} passed, {len(failed)} failed. Console errors/warnings: {len(run.console)}")
    for line in run.console[:15]:
        print("  ", line[:200])
    print(f"Screenshots and report.json: {out}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
