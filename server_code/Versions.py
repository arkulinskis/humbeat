"""Versions: earlier states of a song you can go back to (File > Versions).

Automatic ones are made by save_song: at most one every 10 minutes while you work, holding what the song was BEFORE that
save (the newest 10 stay). Named ones are saved by hand and stay until you delete them. Restoring happens in the
browser (an undoable step), so it can't destroy anything by itself. Recordings used by any version are never cleaned up.
The table is optional until the schema change is accepted (guards), so saving a song never depends on it.
"""
import datetime as dt

import anvil.server
import anvil.tables as tables
from anvil.tables import app_tables

from . import common as C
from . import Lifetime

AUTO_EVERY = 600          # seconds between automatic versions
AUTO_KEEP = 10
NAMED_FREE, NAMED_PAID = 5, 50
NOT_READY = "Versions aren't switched on yet. Please try again later."


def _table():
    try:
        return app_tables.versions
    except AttributeError:  # table not created yet
        return None


def _rows(song):
    t = _table()
    return [] if t is None else list(t.search(tables.order_by("created", ascending=False), song=song))


def _aware(d):
    return d.replace(tzinfo=dt.timezone.utc) if d is not None and d.tzinfo is None else d


def before_save(song, old_doc):
    """Called by save_song with the document it is about to replace."""
    t = _table()
    if t is None or not isinstance(old_doc, dict) or old_doc.get("from_recipe") or not old_doc.get("tracks"):
        return
    autos = [r for r in _rows(song) if r["auto"]]
    if autos and (C.now() - _aware(autos[0]["created"])).total_seconds() < AUTO_EVERY:
        return
    t.add_row(song=song, name="Automatic", auto=True, doc=old_doc, created=C.now(), is_demo=False)
    for r in autos[AUTO_KEEP - 1:]:
        r.delete()


def takes_used(song):
    """Ids of the recordings any version of this song plays."""
    used = set()
    for r in _rows(song):
        for c in (r["doc"] or {}).get("clips") or []:
            if isinstance(c, dict) and c.get("take"):
                used.add(c["take"])
    return used


def delete_for(song):
    for r in _rows(song):
        r.delete()


def _mine(song_id):
    me = C.require_user()
    r = C.row_by_id(app_tables.songs, song_id) if isinstance(song_id, str) and len(song_id) < 80 else None
    return (r, me) if r is not None and r["owner"] == me else (None, me)


def _limit(me):
    return NAMED_PAID if Lifetime.unlocked(me) else NAMED_FREE


def _facts(r):
    d = r["doc"] or {}
    return {"id": r.get_id(), "name": r["name"] or "Version", "auto": bool(r["auto"]), "at": C.iso(r["created"]), "title": d.get("title") or "",
            "tracks": len(d.get("tracks") or []), "bars": sum(int(s.get("bars") or 0) for s in d.get("sections") or [] if isinstance(s, dict)),
            "takes": len({c.get("take") for c in d.get("clips") or [] if isinstance(c, dict) and c.get("take")})}


@anvil.server.callable(require_user=True)
def list_versions(song_id):
    song, me = _mine(song_id)
    if song is None:
        return C.fail("You can only see versions of your own songs.")
    if _table() is None:
        return C.fail(NOT_READY)
    rows = _rows(song)
    return C.ok(versions=[_facts(r) for r in rows], named=sum(1 for r in rows if not r["auto"]), limit=_limit(me))


@anvil.server.callable(require_user=True)
def save_version(song_id, name, doc, rescue=False):
    """Keep this state of your song under a name. rescue: unsaved changes found in a browser; never refused for the limit."""
    from . import Songs
    song, me = _mine(song_id)
    if song is None:
        return C.fail("You can only save versions of your own songs.")
    t = _table()
    if t is None:
        return C.fail(NOT_READY)
    clean, err = Songs._clean_doc(doc)
    if err or clean is None:
        return C.fail(err or "The song arrived damaged.")
    if C.rate_limited("save_version", 60, 3600):
        return C.fail("That's a lot of versions in one hour. Take a break and try again later.")
    limit = _limit(me)
    if not rescue and sum(1 for r in _rows(song) if not r["auto"]) >= limit:
        return dict(C.fail("This song has %d named versions, the most it can keep. Delete one you no longer need." % limit), full=True, limit=limit)
    r = t.add_row(song=song, name=C.text(name, 60) or "Version", auto=bool(rescue), doc=clean, created=C.now(), is_demo=False)
    return C.ok(version=_facts(r))


def _one(version_id):
    me = C.require_user()
    t = _table()
    r = C.row_by_id(t, version_id) if t is not None and isinstance(version_id, str) and len(version_id) < 80 else None
    return r if r is not None and r["song"] is not None and r["song"]["owner"] == me else None


@anvil.server.callable(require_user=True)
def get_version(version_id):
    r = _one(version_id)
    if r is None:
        return C.fail("That version doesn't exist any more.")
    from . import Takes
    doc = dict(r["doc"] or {})
    keys = Takes.takes_for(r["song"])
    doc["takes"] = {k: dict(v, **keys.get(k, {})) for k, v in (doc.get("takes") or {}).items() if isinstance(v, dict)}
    return C.ok(doc=doc, name=r["name"] or "Version")


@anvil.server.callable(require_user=True)
def delete_version(version_id):
    r = _one(version_id)
    if r is None:
        return C.fail("That version doesn't exist any more.")
    r.delete()
    return C.ok()
