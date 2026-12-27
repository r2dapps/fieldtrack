"""Writes a plain-English testing guide for each company owner / admin.

Reads the logins from qa/credentials.local.json (created by provision_company.py) and
writes one text file per person into handover/, next to a copy of the Android app.
Each file holds only that person's own password. handover/ is git-ignored.

    python scripts/make_tester_guide.py [--site https://example.com/fieldtrack/] [--apk path/to/app.apk]
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SITE = "https://r2dapps.github.io/fieldtrack/"
DEFAULT_APK = ROOT / "android/app/build/outputs/apk/demo/app-demo.apk"

GUIDE = """\
FIELDTRACK - HOW TO TEST IT
===========================

For: {email}   (your role: {role})

FieldTrack is an attendance app. An employee opens it on their phone, taps one
button, and takes a photo. The app records the time, the place (GPS) and the
photo. You, as {role_article}, can see everyone's attendance from the website or
from the app.

This guide takes about 15 minutes. You need:
  - An Android phone with internet.
  - The file "FieldTrack.apk" that was sent to you together with this guide.
  - iPhone users: see "IPHONE USERS" near the end. There is no file to install.

There are 4 parts:
  Part 1. Install the app on your phone
  Part 2. Log in as {role_article} and add yourself as an employee
  Part 3. Log in as that employee and mark attendance
  Part 4. See the attendance as {role_article}


YOUR LOGIN DETAILS
------------------
  Website (admin) : {site}#/admin/login
  Email           : {email}
  Password        : {password}
  Company code    : {code}

Please keep the password private. If you want to change it, open the website
link above and tap "Forgot password?". A reset link will come to your email.


PART 1. INSTALL THE APP ON YOUR PHONE
-------------------------------------
 1. On your phone, find the file "FieldTrack.apk". If it came on WhatsApp,
    tap the file in the chat. If it came by email, tap the attachment.

 2. Your phone may say "For your security, your phone is not allowed to
    install unknown apps from this source". This is normal for any app that
    does not come from the Play Store.
      - Tap "Settings".
      - Turn ON "Allow from this source".
      - Press the Back button once.

 3. Tap "Install".

 4. Your phone may show a warning from "Play Protect" saying it does not
    recognise the app. Tap "More details", then "Install anyway".
    (This appears because the app is still in testing and is not yet on
    the Play Store.)

 5. When it says "App installed", tap "Open".
    You will see a blue screen with a white location pin, then the login
    screen. The app is called "FieldTrack" in your list of apps.


PART 2. LOG IN AS {role_upper} AND ADD YOURSELF AS AN EMPLOYEE
---------------------------------------------------------------
You can do this part on the phone app or on a computer. Both are the same.

On a computer: open this link in Chrome
    {site}#/admin/login
On the phone app: at the bottom of the login screen, tap "Admin Portal".

 1. Type your Email and your Password from the box above.
    Tap "Sign In".

 2. You are now on the admin Home page. The menu has six items:
      Home      - today's summary: who is present, late, or absent.
                  It updates by itself. You do not need to refresh.
      Calendar  - attendance day by day for the month
      Team      - the list of employees
      Logs      - every check-in and check-out, with photo and place
      Salary    - hours worked and salary for each employee, by month
      Settings  - company name, rules, and other admins

 3. Tap "Team", then tap "Add employee".

 4. Fill in the form. To test, add yourself:
      Full name      : your name
      Employee ID    : for example  EMP-001
      Mobile number  : your mobile number
      Password       : choose one, at least 8 letters or numbers.
                       Write it down. You need it in Part 3.
      Work zone      : for example  Head Office
      Salary per hour: for example  100  (rupees for one hour of work)
    The other boxes can be left empty.
    For an employee you already added: Team > "Edit" > type the
    "Salary per hour" > "Save".

 5. Tap "Create employee". The new employee appears in the Team list.

 6. Tap "Sign out" at the top right. The app asks "Sign out?".
    Tap "Sign out" to leave, or "Cancel" to stay.


PART 3. LOG IN AS THE EMPLOYEE AND MARK ATTENDANCE
--------------------------------------------------
Do this part on the phone app. This is what every employee will do each day.

 1. Open the FieldTrack app. On the login screen ("EMPLOYEE PORTAL") type:
      Company code                  : {code}
      Employee ID or mobile number  : the Employee ID you made (EMP-001)
      Password                      : the employee password you chose
    Tap "Sign In".

 2. The phone asks "Allow FieldTrack to access this device's location?".
      - Choose "Precise".
      - Tap "While using the app".
    If the screen says "Location is turned off", pull down the top of your
    phone screen, turn on "Location", then tap "Try again" in the app.

 3. Wait a few seconds. At the bottom you will see the name of the place
    where you are, the address, and the word "verified".
    Tip: standing near a window or outdoors gives a more exact location.

 4. If it is after the company's "Late after" time (9:30 AM unless you
    change it in Settings), a box "Reason for coming late" appears. The
    employee must type the reason before checking in.
    If it is not late, the employee can still tap "Different place today?
    Add a note" to tell you why they are somewhere else.

    Tap the big blue button "Check In".

 5. The phone asks to use the camera. Tap "While using the app".

 6. The camera opens. Under the picture there are three choices:
      Selfie  - the front camera (your face)
      Back    - the back camera (the place in front of you)
      Both    - first a photo of the place, then a photo of your face.
                Both go into one picture.
    The round arrows button on the right switches front and back camera.

 7. Tap the big white round button to take the photo.

 8. Look at the photo. At the bottom of the photo you will see a small map,
    the place name, the address, Lat and Long numbers, the date and the time.
      - Happy with it? Tap "Use Photo".
      - Not happy? Tap "Retake".

 9. The top right now says "Working". You are checked in.

10. Tap "History" at the bottom. Tap the first row. You see the photo, the
    time and the place. "Save picture" puts the photo in your phone gallery,
    in an album called FieldTrack.

11. Tap "Profile" at the bottom to see the employee's details and this
    month's totals.

12. To finish the day: tap "Clock" at the bottom, tap the dark button
    "Check Out", and take a photo the same way.

13. Tap "Sign out" at the top right, then "Sign out" again to confirm.
    It is in the same place on every screen.


PART 4. SEE THE ATTENDANCE AS {role_upper}
-------------------------------------------
 1. Log in as {role_article} again (same as Part 2, step 1).

 2. "Home" shows today's numbers. Keep it open: when an employee checks
    in or out, it appears within a few seconds. The line "Live - updated"
    under the date shows the time of the last update. A late employee's
    reason is shown under their name ("Reason: ...").

 3. Tap "Logs". You see the check-in and check-out you just made.
      - The buttons at the top ("Today", "Yesterday", "Last 7 days",
        "This month", "Pick dates") choose which days you see.
      - Tap the small arrow ">" on the right of a row to open the full
        record: both photos, the times, the address and a map link.
      - Tap the small photo to see it big, with the map, address and time.
      - "App GPS" means it came from the phone app, where a fake location
        is detected. "Browser GPS (unverified)" means it came from a
        website, where the location cannot be checked.
      - "Export CSV" downloads the list as a file you can open in Excel.

 4. Tap "Calendar" to see the month.

 5. Tap "Salary".
      - Choose the month with the arrows, and one employee or "Everyone".
      - Salary = hours worked x salary per hour.
      - Tap an employee to see each day.
      - A day without a check-out is not paid until you fix its times in
        "Calendar". The page tells you when this happens.
      - "Export CSV" downloads the month as a file you can open in Excel.

 6. Tap "Settings", then "Policy", to change the "Late after" time.


IPHONE USERS
------------
There is no iPhone app file. iPhone users use the website, and can put it on
the home screen so it opens like an app:
 1. Open Safari (not Chrome) and go to:  {site}
 2. Tap the Share button (a square with an arrow pointing up).
 3. Scroll down and tap "Add to Home Screen", then "Add".
 4. Open "FieldTrack" from the home screen and log in the same way.
 5. When asked, allow Location and Camera.
On iPhone the fake-location check and the address on the photo do not work;
the photo still has the Lat and Long numbers, the time and a map link.
In Settings > Policy, keep "Check-in only from the Android app" turned OFF,
or iPhone users will not be able to check in.


THINGS YOU MAY NOTICE
---------------------
  - The app only works upright (portrait). It does not turn sideways.
  - The screen stays on while the app is open.
  - The app needs internet. Without internet it cannot save attendance.
  - Photos take space. If Home ever shows a red or yellow box "Storage is
    filling up", download your records (Logs and Salary, "Export CSV"),
    then the owner opens Settings > Data > "Delete old attendance".
  - If an employee uses a "fake GPS" app, FieldTrack refuses the check-in.
  - If the map or the address is missing on a photo, the internet was slow
    at that moment. The Lat and Long numbers and the time are always there.
  - Employees can also log in on the website, but the address on the photo
    and the fake-location check work only in the phone app.


IF SOMETHING GOES WRONG
-----------------------
  "Wrong password"            Check capital and small letters. For your own
                              login use "Forgot password?" on the website.
                              For an employee: Team > tap the employee's
                              Edit button > "Reset password".
  "Location not found"        Turn on Location on the phone, go near a
                              window, tap "Try again".
  "Fake GPS blocked"          A fake location app is running on the phone.
                              Close or uninstall it, then tap "Try again".
  "Camera is blocked"         Tap "Open settings" > Permissions > Camera >
                              "Allow only while using the app".
  The app will not install    Repeat Part 1, steps 2 and 4.
  Anything else               Take a screenshot and send it to the person
                              who gave you this guide.


WHAT TO TELL US AFTER TESTING
-----------------------------
  1. Was anything confusing or hard to find?
  2. Was the place name and address on the photo correct?
  3. What else should the employee or the admin be able to see or do?
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--creds", default=str(ROOT / "qa/credentials.local.json"))
    parser.add_argument("--site", default=DEFAULT_SITE)
    parser.add_argument("--apk", default=str(DEFAULT_APK))
    parser.add_argument("--out", default=str(ROOT / "handover"))
    args = parser.parse_args()

    creds = json.loads(Path(args.creds).read_text(encoding="utf-8"))
    site = args.site if args.site.endswith("/") else args.site + "/"
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    apk = Path(args.apk)
    if apk.exists():
        shutil.copyfile(apk, out / "FieldTrack.apk")
        print(f"copied  {out / 'FieldTrack.apk'}  ({apk.stat().st_size / 1_000_000:.2f} MB)")
    else:
        print(f"WARNING: no APK at {apk}; build it first (docs/DEPLOYMENT.md, section 6)")

    for person in creds["people"]:
        role = person["role"]
        text = GUIDE.format(
            email=person["email"],
            password=person["password"],
            role=role,
            role_upper=role.upper(),
            role_article="the owner" if role == "owner" else "an admin",
            code=creds["companyCode"],
            site=site,
        )
        name = person["email"].split("@")[0].replace(".", "-")
        target = out / f"FieldTrack-Testing-Guide-{name}.txt"
        # CRLF so it also reads correctly in Windows Notepad.
        target.write_text(text, encoding="utf-8", newline="\r\n")
        print(f"wrote   {target}")


if __name__ == "__main__":
    main()
