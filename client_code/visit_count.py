"""Counts visits, also from people who never sign up (APP_MAKER standard, 2026-12-23).

After SECONDS with the page open and visible, one server call (AppStatus.count_visit) adds 1 to today's number in the
`visit_days` table. Nothing about the visitor is kept: no address, no id, no cookie, nothing written in the browser, so
the numbers are visits, not unique people. Browsers driven by a program (tests, crawlers) are left out here; admins,
demo and test accounts are left out on the server.

startup.py calls visit_count.start() after session_guard.start(). Tests: window.__visits.send().
Same file in every app: APP_MAKER/template-forms/client_code/visit_count.py (tools/app_status_rollout.py visits).
"""
import anvil.server
from anvil.js import window

SECONDS = 10
ROBOTS = ("headless", "bot", "crawl", "spider", "lighthouse")
_s: dict = {"on": False, "sent": False}


def _robot():
    agent = str(window.navigator.userAgent or "").lower()
    return bool(window.navigator.webdriver) or any(w in agent for w in ROBOTS)


def _send():
    if _s["sent"]:
        return False
    _s["sent"] = True
    try:
        return anvil.server.call_s("count_visit")
    except Exception:  # offline or a server hiccup: a missed count must never bother the visitor
        return False


def _tick():
    if window.document.visibilityState == "hidden":  # opened in a background tab: wait until it's looked at
        window.setTimeout(_tick, SECONDS * 1000)
    else:
        _send()


def start():
    if _s["on"]:
        return
    _s["on"] = True
    window.__visits = {"send": _send, "robot": _robot}
    if not _robot():
        window.setTimeout(_tick, SECONDS * 1000)
