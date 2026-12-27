"""Duets: "Sing with me" links. You make a link for a song (or one section of it); a friend opens #duet/<key>, hears the
song in the browser, records their own voice over it and sends the take. You listen and add it to the song, or not.

Listening and recording need no account; sending does, so every voice on the server belongs to somebody who agreed to
the terms. The singer can take their recording back at any time, also after it was added. A sent take waits in
duet_takes with its own random key (played through /_/api/take/<key>, Takes.py); adding it copies it into the song.
"""
import secrets

import anvil
import anvil.server
import anvil.tables as tables
from anvil.tables import app_tables

from . import common as C
from . import Lifetime, Takes

OPEN_FREE, OPEN_PAID = 2, 20      # open links per person
PER_SINGER, PER_DUET = 5, 40      # takes waiting on one link
KINDS = ("any", "harmony", "verse")   # sing what you like, follow a harmony line, write your own words for an open part
MAX_GUIDE = 400                       # notes in a harmony line
GONE = "This invitation is closed. Ask your friend for a new link."
NOT_READY = "Singing together isn't switched on yet. Please try again later."


def _ready():
    try:
        return app_tables.duets is not None and app_tables.duet_takes is not None
    except AttributeError:  # tables not created yet
        return False


def _song(song_id):
    me = C.require_user()
    r = C.row_by_id(app_tables.songs, song_id) if isinstance(song_id, str) and len(song_id) < 80 else None
    return (r if r is not None and r["owner"] == me else None), me


def _by_key(key):
    key = str(key or "")
    if not Takes.KEY_RE.match(key) or not _ready():
        return None
    r = app_tables.duets.get(key=key)
    return r if r is not None and r["open"] and r["song"] is not None else None


def _opt(r, column, default=""):
    """A column added later: empty until the schema change is accepted."""
    try:
        return r[column] or default
    except Exception:
        return default


def _guide(g):
    """The harmony line the browser worked out: [{t, d, p}] in beats and MIDI notes, or None if it isn't one."""
    if not isinstance(g, dict) or not isinstance(g.get("notes"), list) or not 0 < len(g["notes"]) <= MAX_GUIDE:
        return None
    out = []
    for n in g["notes"]:
        try:
            t, d, p = float(n["t"]), float(n["d"]), int(n["p"])
        except (TypeError, ValueError, KeyError):
            return None
        if not (0 <= t < 5000 and 0 < d <= 64 and 0 <= p <= 127):
            return None
        out.append({"t": round(t, 3), "d": round(d, 3), "p": p})
    return {"notes": out, "name": C.text(g.get("name"), 40)}


def singer_name(r):
    return C.public_name(r["singer"], "A friend")


def _section_name(doc, sid):
    for s in (doc or {}).get("sections") or []:
        if isinstance(s, dict) and s.get("id") == sid:
            return str(s.get("name") or "")
    return ""


def _take(r, mine=False):
    return {"id": r.get_id(), "by": singer_name(r), "words": _opt(r, "words"), "section": _opt(r["duet"], "section") if r["duet"] is not None else "", "seconds": r["seconds"] or 0, "note": r["note"] or "", "key": r["key"],
            "status": r["status"] or "new", "at": C.iso(r["created"]), "start": r["start"] or 0, "mine": mine}


def waiting(song):
    """How many takes from friends the owner has not used yet (0 before the tables exist)."""
    if not _ready():
        return 0
    return len(app_tables.duet_takes.search(song=song, status="new"))


def delete_for(song):
    if not _ready():
        return
    for r in app_tables.duet_takes.search(song=song):
        r.delete()
    for r in app_tables.duets.search(song=song):
        r.delete()


# ------------------------------------------------------------------ the song's owner
@anvil.server.callable(require_user=True)
def create_duet(song_id, section, note, kind="any", guide=None):
    """kind harmony needs guide (the line to follow), kind verse needs a section (the open part)."""
    song, me = _song(song_id)
    if song is None:
        return C.fail("You can only invite people into your own songs.")
    if not _ready():
        return C.fail(NOT_READY)
    limit = OPEN_PAID if Lifetime.unlocked(me) else OPEN_FREE
    if len(app_tables.duets.search(owner=me, open=True)) >= limit:
        return dict(C.fail("You have %d open invitations, the most you can have at once. Close one first." % limit), full=True, limit=limit)
    if C.rate_limited("create_duet", 30, 3600):
        return C.fail("That's a lot of invitations in one hour. Take a break and try again later.")
    section = C.text(section, 40)
    if section and not _section_name(song["doc"], section):
        section = ""
    if kind not in KINDS:
        return C.fail("Pick what your friend should sing.")
    line = _guide(guide) if kind == "harmony" else None
    if kind == "harmony" and line is None:
        return C.fail("There is no line to follow yet. Record or hum the tune first, then ask for a harmony to it.")
    if kind == "verse" and not section:
        return C.fail("Pick the part your friend should write.")
    extra = {} if kind == "any" else {"kind": kind, "guide": line}
    app_tables.duets.add_row(song=song, owner=me, key=secrets.token_urlsafe(18), section=section, note=C.text(note, 300, multiline=True),
                             open=True, created=C.now(), is_demo=False, **extra)
    return list_duets(song_id)


@anvil.server.callable(require_user=True)
def list_duets(song_id):
    song, me = _song(song_id)
    if song is None:
        return C.fail("You can only see invitations to your own songs.")
    if not _ready():
        return C.fail(NOT_READY)
    newest = tables.order_by("created", ascending=False)
    links = [{"id": r.get_id(), "key": r["key"], "note": r["note"] or "", "section": _section_name(song["doc"], r["section"]) or "The whole song", "at": C.iso(r["created"]), "kind": _opt(r, "kind", "any")}
             for r in app_tables.duets.search(newest, song=song, open=True)]
    return C.ok(links=links, takes=[_take(r) for r in app_tables.duet_takes.search(newest, song=song)])


@anvil.server.callable(require_user=True)
def close_duet(duet_id):
    """The link stops working. Takes already sent stay with the owner."""
    me = C.require_user()
    r = C.row_by_id(app_tables.duets, duet_id) if _ready() else None
    if r is None or r["owner"] != me:
        return C.fail("That invitation doesn't exist any more.")
    r["open"] = False
    return C.ok()


def _owned_take(take_id):
    me = C.require_user()
    r = C.row_by_id(app_tables.duet_takes, take_id) if _ready() else None
    return r if r is not None and r["song"] is not None and r["song"]["owner"] == me else None


@anvil.server.callable(require_user=True)
def use_duet_take(take_id):
    """Copy a friend's take into the song's own recordings. -> what the studio needs to place the clip"""
    r = _owned_take(take_id)
    if r is None:
        return C.fail("That recording isn't here any more. Your friend may have taken it back.")
    song = r["song"]
    if len(app_tables.takes.search(song=song)) >= Takes.MAX_TAKES:
        return C.fail("This song has %d recordings, the most it can keep. Use File > Clean up recordings first." % Takes.MAX_TAKES)
    key = _use(r.get_id())
    if key is None:
        return C.fail("That recording isn't here any more. Your friend may have taken it back.")
    return C.ok(take={"id": r["take_id"], "key": key, "sec": r["seconds"] or 0, "start": r["start"] or 0, "offset": r["offset"] or 0, "by": singer_name(r),
                      "words": _opt(r, "words"), "section": _opt(r["duet"], "section") if r["duet"] is not None else ""})


@tables.in_transaction
def _use(row_id):
    """In one step, so a double click makes one copy and a take that is being taken back isn't copied. -> its key in the song"""
    r = C.row_by_id(app_tables.duet_takes, row_id)
    if r is None:
        return None
    old = app_tables.takes.get(song=r["song"], take_id=r["take_id"])
    if old is not None:
        key = old["key"]
    else:
        key = Takes._key()
        app_tables.takes.add_row(song=r["song"], owner=r["singer"], take_id=r["take_id"], audio=r["audio"], seconds=r["seconds"], key=key, created=C.now(), is_demo=False)
    r["status"] = "used"
    return key


@anvil.server.callable(require_user=True)
def drop_duet_take(take_id):
    """The owner removes a take from the list (a copy already added to the song stays in the song)."""
    r = _owned_take(take_id)
    if r is None:
        return C.fail("That recording isn't here any more.")
    r.delete()
    return C.ok()


# ------------------------------------------------------------------ the friend
@anvil.server.callable
def get_duet(key):
    """The song behind an invitation, for anyone with the link, and the takes this person already sent."""
    d = _by_key(key)
    if d is None:
        return C.fail(GONE)
    song, me = d["song"], C.me()
    doc = song["doc"] or {}
    mine = [_take(r, True) for r in app_tables.duet_takes.search(tables.order_by("created", ascending=False), duet=d, singer=me)] if me is not None else []
    return C.ok(song={"title": song["title"] or "Untitled song", "genre": song["genre"] or "hopecore", "doc": doc, "takes": Takes.takes_for(song), "cover_seed": song["cover_seed"] or 1},
                by=C.public_name(d["owner"], "Your friend"), kind=_opt(d, "kind", "any"), guide=_opt(d, "guide", None), note=d["note"] or "", section=d["section"] or "", section_name=_section_name(doc, d["section"]),
                sent=mine, own=me is not None and d["owner"] == me)


@anvil.server.callable(require_user=True)
def send_duet_take(key, take_id, audio, seconds, start, offset, note, words=""):
    me = C.require_user()
    d = _by_key(key)
    if d is None:
        return C.fail(GONE)
    err = Takes.audio_problem(audio)
    if err:
        return C.fail(err)
    take_id = str(take_id or "")
    if not Takes.TAKE_RE.match(take_id):
        return C.fail("That recording has a broken name. Please record it again.")
    try:
        seconds, start, offset = float(seconds), float(start), float(offset)
    except (TypeError, ValueError):
        return C.fail("That recording arrived damaged. Please try again.")
    if not (0 < seconds <= Takes.MAX_SECONDS and 0 <= start <= 20000 and 0 <= offset <= seconds):
        return C.fail("That recording arrived damaged. Please try again.")
    if app_tables.duet_takes.get(duet=d, take_id=take_id) is not None:
        return C.ok(again=True)   # sent twice (a double click, or a retry after a lost answer)
    if len(app_tables.duet_takes.search(duet=d, singer=me)) >= PER_SINGER:
        return C.fail("You have sent %d takes to this song, the most one person can. Take one back first." % PER_SINGER)
    if len(app_tables.duet_takes.search(duet=d)) >= PER_DUET:
        return C.fail("This invitation is full. Ask your friend for a new link.")
    if C.rate_limited("send_duet", 20, 3600):
        return C.fail("That's a lot of recordings in one hour. Take a break and try again later.")
    extra = {"words": C.text(words, 4000, multiline=True)} if words and _opt(d, "kind") == "verse" else {}
    app_tables.duet_takes.add_row(duet=d, song=d["song"], singer=me, singer_name=C.public_name(me, "A friend"), take_id=take_id, key=Takes._key(),
                                  audio=anvil.BlobMedia("audio/wav", audio.get_bytes(), name=take_id + ".wav"), seconds=round(seconds, 1), start=start,
                                  offset=round(offset, 3), note=C.text(note, 200), status="new", created=C.now(), is_demo=False, **extra)
    return C.ok()


@anvil.server.callable(require_user=True)
def take_back_duet(take_id):
    """The singer deletes their recording, also from the song it was added to."""
    me = C.require_user()
    r = C.row_by_id(app_tables.duet_takes, take_id) if _ready() else None
    if r is None or r["singer"] != me:
        return C.fail("That recording isn't here any more.")
    used = app_tables.takes.get(song=r["song"], take_id=r["take_id"])
    if used is not None and used["owner"] == me:
        used.delete()
    r.delete()
    return C.ok()
