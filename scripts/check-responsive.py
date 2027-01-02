"""Optional Chromium UI rehearsal against an isolated, disposable memory server.

Requires Python 3, playwright and a local Chromium executable.
Run from the repository root: python scripts/check-responsive.py
Screenshots are saved to the path in UI_SCREENSHOTS (default /tmp/imec-ui).
"""
import json
import os
import shutil
import secrets
import socket
import subprocess
import time
import tempfile
import zipfile
from xml.etree import ElementTree
from pathlib import Path
from urllib.request import Request, build_opener, HTTPCookieProcessor
from http.cookiejar import CookieJar
from playwright.sync_api import sync_playwright

ORIGIN = "http://127.0.0.1:4191"
PASSWORD = secrets.token_urlsafe(24)
SETUP_TOKEN = secrets.token_urlsafe(32)
SIZES = [(320, 568), (360, 640), (375, 667), (390, 844), (414, 896),
         (430, 932), (480, 800), (600, 960), (667, 375), (768, 1024),
         (820, 1180), (844, 390), (1024, 768), (1280, 800), (1440, 900),
         (1920, 1080), (2560, 1440)]
OUT = Path(os.environ.get("UI_SCREENSHOTS", str(Path(tempfile.gettempdir()) / "imec-ui")))
OUT.mkdir(parents=True, exist_ok=True)


def prepare():
    client = build_opener(HTTPCookieProcessor(CookieJar()))
    headers = {"Origin": ORIGIN, "Content-Type": "application/json"}

    def api(payload=None):
        body = json.dumps(payload).encode() if payload is not None else None
        request = Request(f"{ORIGIN}/api/portal", data=body, headers=headers)
        with client.open(request, timeout=20) as response:
            return json.load(response)

    api({"action": "setup", "username": "local.admin", "password": PASSWORD,
         "setupToken": SETUP_TOKEN})
    api({"action": "login", "username": "local.admin", "password": PASSWORD})
    headers["X-CSRF-Token"] = api()["csrf"]
    for user, name, role in [
        ("paper.judge", "Dr. Muhammad Abdullah Very-Long Conference Session Handler Name", "session_handler"),
        ("poster.judge", "Dr. Sarah Noor Poster Evaluation Committee", "poster_evaluator"),
    ]:
        api({"action": "create_user", "username": user, "name": name, "role": role, "password": PASSWORD})
    users = {u["role"]: u["id"] for u in api()["users"]}
    api({"action": "save_session", "code": "SESSION-01",
         "title": "Energy Systems and Sustainable Mechanical Engineering",
         "venue": "Mechanical Engineering AV Hall, Ground Floor, Main Conference Building",
         "date": "2027-01-15", "startTime": "09:00", "endTime": "10:30",
         "assigned": [users["session_handler"]]})
    sid = api()["paperSessions"][0]["id"]
    for i in range(2):
        api({"action": "save_item", "kind": "paper", "code": f"PAPER-{i+1:03d}",
             "title": "Heat transfer and performance optimisation in a high-efficiency sustainable thermal energy recovery system" + (" — long title stress test" if i else ""),
             "sessionId": sid, "authors": "Author A; Author B", "presenter_name": "Author A",
             "affiliation": "University of Engineering and Technology, Department of Mechanical Engineering",
             "contact_phone": "03001234567", "contact_email": "presenter@example.test",
             "presentation": "https://example.test/presentation", "document": "https://example.test/paper",
             "mode": "Online" if i == 0 else "In person", "zoom": "https://zoom.us/j/123456789" if i == 0 else ""})
        api({"action": "save_item", "kind": "poster", "code": f"POST-{i+1:03d}",
             "title": "Design and Experimental Evaluation of Recycled Composite Materials for Renewable Energy Applications",
             "assigned": [users["poster_evaluator"]], "presentation": "https://example.test/poster-presentation",
             "document": "https://example.test/poster"})
    api({"action": "activate_staff_accounts"})


def check_layout(page, title, screenshot_widths=()):
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(35)
        problems = page.evaluate("""() => {
          const problems=[];
          if (document.documentElement.scrollWidth > innerWidth + 1) problems.push('document horizontally overflows');
          const selectors = ['.panel','.form-grid','.rating-grid','.module-nav','.person','.actions','.table-scroll','.login','.caption','.stats','.bar','.account','.score-criterion','.choice-text'];
          for (const el of document.querySelectorAll(selectors.join(','))) {
            if (!el.getClientRects().length) continue;
            if (el.scrollWidth > el.clientWidth+2 && !(el.classList.contains('landscape-scroll') && getComputedStyle(el).overflowX==='auto')) problems.push(el.className+' overflows by '+(el.scrollWidth-el.clientWidth));
          }
          for (const el of document.querySelectorAll('button, .module-nav a, .matrix-choice, input:not([type=radio]):not([type=checkbox]), select, textarea')) {
            if (!el.getClientRects().length) continue;
            const r=el.getBoundingClientRect();
            if (r.height<43.5) problems.push('short tap target '+el.tagName+' '+el.textContent.slice(0,30)+' '+r.height);
            if ((r.left<-1 || r.right>innerWidth+1) && !el.closest('.landscape-scroll')) problems.push('control outside viewport '+el.tagName);
          }
          for(const table of document.querySelectorAll('.landscape-table')) {
            if(getComputedStyle(table).display!=='table' || getComputedStyle(table.tHead).display!=='table-header-group') problems.push('landscape table lost its header');
            if(table.tBodies[0].rows[0] && getComputedStyle(table.tBodies[0].rows[0]).display!=='table-row') problems.push('landscape table changed to cards');
          }
          return problems;
        }""")
        assert not problems, f"{title} at {width}x{height}: {problems}"
        if width in screenshot_widths:
            page.screenshot(path=str(OUT / f"{title}-{width}.png"), full_page=True)
    print(f"PASS {title}: {len(SIZES)} sizes", flush=True)


def login(page, username):
    start=time.monotonic()
    page.goto(ORIGIN)
    page.locator('input[name="username"]').fill(username)
    page.locator('input[name="password"]').fill(PASSWORD)
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.get_by_role("button", name="Sign out").wait_for()
    print("Local open and login",username,round(time.monotonic()-start,2),flush=True)


def main():
    with socket.socket() as probe:
        if probe.connect_ex(("127.0.0.1", 4191)) == 0:
            raise RuntimeError("Port 4191 is already in use; refusing to test an existing server.")
    env = os.environ.copy()
    for key in ("VERCEL", "NODE_ENV", "DATABASE_URL"):
        env.pop(key, None)
    env.update(DEV_MEMORY="true", SETUP_TOKEN=SETUP_TOKEN, PORT="4191", APP_ORIGIN=ORIGIN)
    server = subprocess.Popen(["node","server.mjs"], env=env,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(80):
            try:
                with build_opener().open(ORIGIN, timeout=1):
                    break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError("Memory test server did not start")
        prepare()
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=os.environ.get("CHROMIUM") or shutil.which("chromium"),
                args=["--no-sandbox"], headless=True)
            errors = []
            def new_page():
                page = browser.new_page(viewport={"width":390,"height":844}, device_scale_factor=1)
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.on("console", lambda msg: errors.append(msg.text) if msg.type=="error" and ("Content Security Policy" in msg.text or "Refused to" in msg.text) else None)
                page.on("dialog", lambda dialog: dialog.accept())
                return page
            visitor = new_page()
            visitor.goto(ORIGIN)
            visitor.get_by_role("button",name="Sign in",exact=True).wait_for()
            check_layout(visitor,"login",(390,1440))
            visitor.close()
            admin = new_page()
            login(admin,"local.admin")
            for name in ["home","users","sessions","papers","posters","bulk","rubrics","results"]:
                admin.goto(ORIGIN + "?page=" + name)
                admin.locator(".page-heading h1").wait_for()
                check_layout(admin,"admin-"+name,(390,1440) if name=="home" else (320,) if name=="users" else ())
                if name in ("sessions","papers","posters","results"):
                    admin.set_viewport_size({"width":390,"height":844})
                    search=admin.locator("#records-search")
                    search.fill("zz-no-match")
                    admin.get_by_text("No matching",exact=False).first.wait_for()
                    search.fill("")
                    actions={"sessions":["Create session","Edit session"],"papers":["Add paper","Edit paper details","Change session"],"posters":["Add poster","Edit poster details","Assign evaluators"],"results":[]}
                    for action in actions[name]:
                        admin.get_by_role("button",name=action,exact=True).first.click()
                        admin.locator("dialog[open] form").wait_for(timeout=2000)
                        assert admin.locator("dialog").evaluate("(d)=>d.scrollWidth<=d.clientWidth+1"),action
                        admin.get_by_role("button",name="Cancel",exact=True).click()
                    print("PASS search and controls",name,flush=True)
                    if name in ("papers","posters","sessions","results"):
                        assert admin.locator('#directory a[href^="tel:"], #directory .team-info').count()==0
                        assert admin.get_by_role("link",name="Download presentation").count()==0
                        assert admin.get_by_role("link",name="Download document").count()==0
                        assert admin.locator("#directory .landscape-table").count() >= 1
                    if name=="results":
                        assert admin.locator("#directory .roster, #directory .team-info, #directory a").count()==0
                        assert admin.get_by_role("columnheader",name="Contact number").count()==2
                        assert not admin.locator("#report-scope").is_visible()
                        for scope in ["all","paper","poster","sessions","staff","pending"]:
                            if scope!="all":
                                if not admin.locator("#report-scope").is_visible():
                                    admin.get_by_text("More Excel reports",exact=True).click()
                                admin.locator("#report-scope").select_option(scope)
                            with admin.expect_download() as info:
                                admin.get_by_role("button",name="Download full Excel" if scope=="all" else "Download report",exact=True).click()
                            dl=info.value
                            assert dl.suggested_filename==("IMEC-complete-report.xlsx" if scope=="all" else f"IMEC-{scope}-report.xlsx")
                            with zipfile.ZipFile(dl.path()) as archive:
                                workbook=ElementTree.fromstring(archive.read("xl/workbook.xml"))
                                names=[sheet.attrib["name"] for sheet in workbook.findall(".//{*}sheet")]
                                assert "Summary" in names and "Pending work" in names
                                if scope=="all":
                                    assert len(names)==10
                                elif scope in ("paper","sessions"):
                                    assert "Posters" not in names and "Poster evaluations" not in names
                                elif scope=="poster":
                                    assert "Papers" not in names and "Paper evaluations" not in names
                            print("PASS Excel download",scope,flush=True)
            admin.goto(ORIGIN+"?page=users")
            admin.get_by_role("button",name="Preview assignments").first.click()
            admin.locator("dialog[open]").wait_for()
            check_layout(admin,"admin-preview",(390,))
            admin.get_by_role("button",name="Back to admin").click()
            admin.close()
            paper = new_page()
            login(paper,"paper.judge")
            paper.get_by_text("My paper sessions").wait_for()
            check_layout(paper,"paper-handler",(320,390,1440))
            paper.set_viewport_size({"width":390,"height":844})
            assert paper.locator('a[href="tel:+923001234567"]').first.is_visible()
            assert paper.locator('a[href="https://wa.me/923001234567"]').first.is_visible()
            assert paper.locator(".staff-list thead th").all_inner_texts()==["Paper code","Title","Presenter","Affiliation","Contact number","Participation","Online meeting","Files","Evaluation"]
            assert paper.get_by_role("link",name="Join Zoom",exact=True).count()==1
            assert paper.get_by_role("link",name="Download presentation",exact=True).count()==2
            assert paper.locator(".staff-list tbody tr").count()==2
            assert paper.locator(".landscape-scroll").first.evaluate("(el)=>el.scrollWidth>el.clientWidth")
            check_layout(paper,"paper-contact-open",(390,1440))
            paper.set_viewport_size({"width":390,"height":844})
            paper.get_by_role("button",name="Enter marks").first.click()
            paper.locator('dialog input[name="total"]').fill("40")
            check_layout(paper,"paper-popup",(390,))
            paper.set_viewport_size({"width":390,"height":844})
            paper.get_by_role("button",name="Submit evaluation").click()
            paper.get_by_text("Submitted · 40 marks",exact=True).wait_for()
            print("PASS mobile paper submission",flush=True)
            paper.close()
            poster = new_page()
            login(poster,"poster.judge")
            poster.get_by_text("Poster evaluation",exact=True).wait_for()
            check_layout(poster,"poster-evaluator",(320,390,1440))
            poster.set_viewport_size({"width":390,"height":844})
            for criterion in poster.locator(".score-criterion").all():
                criterion.locator(".matrix-choice").nth(3).click()
            assert poster.locator("#criteriaProgress").inner_text()=="4 / 4 criteria"
            assert poster.locator("#matrixTotal").inner_text()=="75"
            poster.get_by_role("button",name="Submit evaluation").click()
            poster.get_by_text("Evaluation submitted successfully.",exact=True).wait_for()
            print("PASS mobile poster submission",flush=True)
            poster.close()
            browser.close()
            assert not errors, errors
            print(f"PASS total {14*len(SIZES)} layout checks plus mobile scoring and strict CSP",flush=True)
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    main()
