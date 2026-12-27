"""Proofs: "You own this song" certificates. A dated record of who made what in a song, and the fingerprint (SHA-256) of the
finished file, with a public page (#proof/<key>) where anybody can check a file against it.

What it is not: a copyright registration, a judgement about who owns what, or legal advice. The page says so. The server
adds the time and works out the facts from the saved song; the fingerprint is worked out in the browser, so the file
itself never comes here, and the page says that too. A proof is a snapshot: later edits don't change it. The owner can
take it down at any time, and deleting the song deletes it. Nobody's email address is ever on it.
"""
import re
import secrets

import anvil.server
import anvil.tables as tables
from anvil.tables import app_tables

from . import common as C
from .starter_words import own_words

KEY_RE = re.compile(r"^[A-Za-z0-9_\-]{16,48}$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
MAX_OPEN = 60             # per person
NOT_READY = "Certificates aren't switched on yet. Please try again later."
GONE = "There is no certificate at this address. Its owner may have taken it down."


def _table():
    try:
        return app_tables.proofs
    except AttributeError:  # table not created yet
        return None


def _day(d):
    return C.iso(d)[:10] if d is not None else ""


def _num(v):
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def facts(song, me):
    """What the saved song shows: the owner's part, what other people sang, and what came with Humbeat. Counts and dates only."""
    doc: dict = song["doc"] if isinstance(song["doc"], dict) else {}
    clips = [c for c in doc.get("clips") or [] if isinstance(c, dict)]
    used = {c.get("take") for c in clips if c.get("take")}
    marks: dict = doc["takes"] if isinstance(doc.get("takes"), dict) else {}
    own: dict = {"takes": 0, "seconds": 0.0, "first": "", "last": ""}
    others: dict = {}
    filed = 0
    for r in app_tables.takes.search(tables.order_by("created", ascending=True), song=song):
        if r["take_id"] not in used:
            continue
        found = marks.get(r["take_id"])
        mark: dict = found if isinstance(found, dict) else {}
        if r["owner"] is not None and r["owner"] != me:
            who = C.public_name(r["owner"], "A friend")
            o = others.setdefault(who, {"name": who, "takes": 0, "seconds": 0.0})
            o["takes"] += 1
            o["seconds"] += _num(r["seconds"])
        elif mark.get("by"):  # the song says a friend sang it, but it came in without their account (a backup file)
            o = others.setdefault("A friend", {"name": "A friend", "takes": 0, "seconds": 0.0})
            o["takes"] += 1
            o["seconds"] += _num(r["seconds"])
        elif mark.get("from") == "file":
            filed += 1
        else:
            own["takes"] += 1
            own["seconds"] += _num(r["seconds"])
            own["first"] = own["first"] or _day(r["created"])
            own["last"] = _day(r["created"])
    pats: dict = doc["patterns"] if isinstance(doc.get("patterns"), dict) else {}
    names = [str((pats.get(c.get("pat")) or {}).get("name") or "") for c in clips if c.get("pat")]
    parts = {k: len({c.get("pat") for c in clips if c.get("pat") and str((pats.get(c.get("pat")) or {}).get("name") or "") == n})
             for k, n in (("hummed", "Hummed melody"), ("beatboxed", "Beatbox"), ("tapped", "Tapped beat"))}
    own["seconds"] = round(own["seconds"])
    src = doc.get("from_song") if isinstance(doc.get("from_song"), dict) else None
    return dict(parts, own=own, from_file=filed, friends=[dict(o, seconds=round(o["seconds"])) for o in others.values()],
                words=own_words(doc), friend_words=C.text(", ".join(str(x) for x in (doc.get("words_by") or {}).values()) if isinstance(doc.get("words_by"), dict) else "", 200),
                tracks=len(doc.get("tracks") or []), sections=len(doc.get("sections") or []), clips=len(names), genre=str(song["genre"] or ""),
                bpm=song["bpm"] or 0, key_name=song["key_name"] or "", seconds=song["seconds"] or 0, started=_day(song["created"]), saved=C.iso(song["updated"]),
                copied_from={"title": C.text(src.get("title"), 80), "by": C.text(src.get("by"), 60)} if src else None)


def _view(r, mine=False):
    out = {"key": r["key"], "title": r["title"] or "Untitled song", "name": r["name"] or "", "facts": r["facts"] or {}, "sha": r["fingerprint"] or "",
           "file": r["file_name"] or "", "size": r["file_size"] or 0, "at": C.iso(r["created"])}
    if mine:
        out["id"] = r.get_id()
    return out


def delete_for(song):
    t = _table()
    if t is not None:
        for r in t.search(song=song):
            r.delete()


def _song(song_id):
    me = C.require_user()
    r = C.row_by_id(app_tables.songs, song_id) if isinstance(song_id, str) and len(song_id) < 80 else None
    return (r if r is not None and r["owner"] == me else None), me


@anvil.server.callable(require_user=True)
def list_proofs(song_id):
    """The certificates of one of your songs, and what a new one would say."""
    song, me = _song(song_id)
    if song is None:
        return C.fail("You can only make certificates for your own songs.")
    t = _table()
    if t is None:
        return C.fail(NOT_READY)
    return C.ok(proofs=[_view(r, True) for r in t.search(tables.order_by("created", ascending=False), song=song, open=True)], facts=facts(song, me),
                title=song["title"] or "Untitled song", name=C.public_name(me, ""))


@anvil.server.callable(require_user=True)
def make_proof(song_id, name, sha, file_name, file_size):
    """name: what the person wants to be called on it (may be empty). sha: SHA-256 of the finished file, from the browser."""
    song, me = _song(song_id)
    if song is None:
        return C.fail("You can only make certificates for your own songs.")
    t = _table()
    if t is None:
        return C.fail(NOT_READY)
    sha = str(sha or "").lower()
    if not SHA_RE.match(sha):
        return C.fail("Choose the finished file first: its fingerprint goes on the certificate.")
    name = C.text(name, 80)
    if "@" in name:
        return C.fail("Write a name, not an email address: this page is public.")
    size = _num(file_size)
    if not 0 < size < 5e9:
        return C.fail("That file is empty or too big.")
    if len(t.search(owner=me, open=True)) >= MAX_OPEN:
        return C.fail("You have %d certificates, the most one account can keep. Take an old one down first." % MAX_OPEN)
    if C.rate_limited("make_proof", 20, 3600):
        return C.fail("That's a lot of certificates in one hour. Take a break and try again later.")
    r = t.add_row(key=secrets.token_urlsafe(18), owner=me, song=song, title=song["title"] or "Untitled song", name=name, facts=facts(song, me), fingerprint=sha,
                  file_name=C.text(file_name, 120), file_size=size, created=C.now(), open=True, is_demo=False)
    return C.ok(proof=_view(r, True))


@anvil.server.callable(require_user=True)
def drop_proof(proof_id):
    """Take a certificate down: its page stops working and the record is deleted."""
    me = C.require_user()
    t = _table()
    r = C.row_by_id(t, proof_id) if t is not None and isinstance(proof_id, str) and len(proof_id) < 80 else None
    if r is None or r["owner"] != me:
        return C.fail("That certificate doesn't exist any more.")
    r.delete()
    return C.ok()


@anvil.server.callable
def get_proof(key):
    """The public page: anybody with the address."""
    key = str(key or "")
    t = _table()
    r = t.get(key=key) if t is not None and KEY_RE.match(key) else None
    if r is None or not r["open"] or r["song"] is None:
        return C.fail(GONE)
    return C.ok(proof=_view(r))
