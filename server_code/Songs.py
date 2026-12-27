"""Songs: your own songs (list, open, autosave, rename, copy, delete), share links, and the public spotlight.

A song's whole arrangement is one JSON document (tracks, clips, patterns, sections, lyrics) made and edited in the
browser (theme/assets/hb-*.js); the server checks who may read or change it, keeps it in songs.doc, and keeps a few
facts beside it for lists (tempo, key, length). Recorded voices are separate rows (Takes.py).
Demo songs store {"from_recipe": genre, "seed": n} and the browser builds them from the genre recipe.
"""
import json
import re
import secrets

import anvil.server
import anvil.tables as tables
from anvil.tables import app_tables

from . import common as C
from . import DemoData, Duets, Proofs, Reactions, Takes, Versions
from .starter_words import own_words

GENRES = {"hopecore", "mumble", "metal", "pop80", "teenpop", "storypop", "lofi", "house", "synthwave", "reggaeton",
          "poppunk", "drill", "afrobeats", "ballad", "futurebass", "hyperpop", "disco", "boombap"}
NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
MAX_DOC = 600000          # characters of JSON
MAX_SONGS = 300           # per person
ID_RE = re.compile(r"^[A-Za-z0-9_\-\[\],]{1,80}$")
KEY_RE = re.compile(r"^[A-Za-z0-9_\-]{12,40}$")


def _stats(doc):
    """Tempo, key name, bars, seconds and track count from a song document."""
    if not isinstance(doc, dict):
        return {"bpm": 100, "key_name": "C major", "bars": 0, "seconds": 0, "tracks": 0}
    if doc.get("from_recipe"):
        return {"bpm": DemoData.GENRE_BPM.get(doc.get("from_recipe"), 100), "key_name": "", "bars": 56,
                "seconds": int(56 * 4 * 60 / DemoData.GENRE_BPM.get(doc.get("from_recipe"), 100)), "tracks": 5}
    try:
        bpm = max(40, min(220, float(doc.get("bpm") or 100)))
    except (TypeError, ValueError):
        bpm = 100.0
    bars = 0
    for s in doc.get("sections") or []:
        if isinstance(s, dict):
            try:
                bars += int(s.get("bars") or 0)
            except (TypeError, ValueError):
                pass
    key = doc.get("key")
    key_name = "%s %s" % (NOTE_NAMES[int(key) % 12], doc.get("scale") or "major") if isinstance(key, (int, float)) else ""
    tracks = len(doc.get("tracks") or [])
    return {"bpm": round(bpm), "key_name": key_name, "bars": bars, "seconds": int(bars * 4 * 60 / bpm), "tracks": tracks}


SUNG = ("verse", "pre", "chorus", "bridge")
STAGES = {1: "Idea", 2: "Building", 3: "Building", 4: "Almost there", 5: "Finished"}


def finish_count(doc, shared=False):
    """The finish line (the studio shows the same five steps, hb-studio.js S.finish): 1 style picked, 2 your own sound
    (a recorded take or a hummed / beatboxed part), 3 words for the sung sections, 4 a mix check, 5 shared or exported.
    None for demo songs (built from a recipe)."""
    if not isinstance(doc, dict) or doc.get("from_recipe"):
        return None
    done = doc.get("done") if isinstance(doc.get("done"), dict) else {}
    n = 1
    clips = [c for c in doc.get("clips") or [] if isinstance(c, dict)]
    if any(c.get("take") for c in clips) or done.get("hum"):
        n += 1
    lyrics = doc.get("lyrics") if isinstance(doc.get("lyrics"), dict) else {}
    secs = [x for x in doc.get("sections") or [] if isinstance(x, dict)]
    kinds = {}
    for x in secs:
        if x.get("kind") in SUNG:
            kinds[x.get("kind")] = kinds.get(x.get("kind")) or bool(str(lyrics.get(x.get("id")) or "").strip())
    if (all(kinds.values()) if kinds else any(str(v or "").strip() for v in lyrics.values())):
        n += 1
    if done.get("mix"):
        n += 1
    if done.get("out") or shared:
        n += 1
    return n


def _finish_of(r):
    try:
        v = r["finish"]
        return int(v) if v else None
    except Exception:
        return None


def _set_finish(r, doc):
    """Guarded: songs.finish is optional until the schema change is accepted."""
    try:
        r["finish"] = finish_count(doc, bool(r["shared"]))
    except Exception as e:  # no finish column yet; a real failure must still be traceable
        print("Songs._set_finish failed: %r" % (e,))


def rev_of(doc):
    """The song's revision: +1 on every save, kept inside the document (no column needed)."""
    try:
        return int((doc or {}).get("rev") or 0)
    except (TypeError, ValueError, AttributeError):
        return 0


def _clean_doc(doc):
    """The browser's JSON text (or dict) -> a dict we are willing to store, or a message."""
    if isinstance(doc, str):
        if len(doc) > MAX_DOC:
            return None, "This song has grown too big to save (over 600 KB). Remove some unused parts."
        try:
            doc = json.loads(doc)
        except ValueError:
            return None, "The song arrived damaged. Please try again."
    if not isinstance(doc, dict):
        return None, "The song arrived damaged. Please try again."
    if len(json.dumps(doc)) > MAX_DOC:
        return None, "This song has grown too big to save (over 600 KB). Remove some unused parts."
    for key, kind, limit in (("tracks", list, 32), ("clips", list, 3000), ("sections", list, 64)):
        v = doc.get(key)
        if v is not None and (not isinstance(v, kind) or len(v) > limit):
            return None, "That song has too many %s (the limit is %d)." % (key, limit)
    if not isinstance(doc.get("patterns", {}), dict) or len(doc.get("patterns", {})) > 1500:
        return None, "That song has too many parts."
    doc["title"] = C.text(doc.get("title") or "Untitled song", 80) or "Untitled song"
    return doc, None


def _summary(r, me):
    mine = me is not None and r["owner"] is not None and r["owner"] == me
    out = {"id": r.get_id(), "title": r["title"] or "Untitled song", "genre": r["genre"] or "hopecore", "bpm": r["bpm"] or 100,
           "key_name": r["key_name"] or "", "bars": r["bars"] or 0, "seconds": r["seconds"] or 0, "tracks": r["tracks"] or 0,
           "cover_seed": r["cover_seed"] or 1, "shared": bool(r["shared"]), "featured": bool(r["featured"]), "plays": r["plays"] or 0,
           "updated": C.iso(r["updated"]), "created": C.iso(r["created"]), "demo": bool(r["is_demo"]), "mine": mine,
           "by": C.name_of(r["owner"]) if mine else C.public_name(r["owner"])}
    if mine:
        out["share_key"] = r["share_key"] if r["shared"] else None
        n = _finish_of(r)
        out["finish"] = n
        out["stage"] = STAGES.get(n or 0, "")
        out["reacts"] = Reactions.count_of(r)
    return out


def _row(song_id):
    if not isinstance(song_id, str) or not ID_RE.match(song_id):
        return None
    return C.row_by_id(app_tables.songs, song_id)


def _readable(r, me):
    """Your own songs, and anyone's shared, featured or demo songs (opened as a copy you can't save over)."""
    return r is not None and ((me is not None and r["owner"] == me) or r["shared"] or r["featured"] or r["is_demo"])


@anvil.server.callable(require_user=True)
def list_songs():
    me = C.require_user()
    rows = app_tables.songs.search(tables.order_by("updated", ascending=False), owner=me)
    return {"songs": [_summary(r, me) for r in rows[:MAX_SONGS]], "total": len(rows)}


@anvil.server.callable
def get_spotlight():
    """Shared songs the admin featured (and the demo songs), newest first: the Songs and Styles pages show them."""
    DemoData.ensure_loaded()
    me = C.me()
    rows = [r for r in app_tables.songs.search(tables.order_by("updated", ascending=False), featured=True) if r["shared"]]
    return {"songs": [_summary(r, me) for r in rows[:24]]}


@anvil.server.callable
def get_song(song_id):
    me = C.me()
    r = _row(song_id)
    if not _readable(r, me) or r is None:
        return C.fail("That song doesn't exist, or it's private.")
    mine = me is not None and r["owner"] == me
    return C.ok(song=dict(_summary(r, me), doc=r["doc"] or {}, takes=Takes.takes_for(r), can_edit=mine, rev=rev_of(r["doc"]),
                          waiting=Duets.waiting(r) if mine else 0))


@anvil.server.callable(require_user=True)
def create_song(title, genre, doc):
    me = C.require_user()
    if genre not in GENRES:
        genre = "hopecore"
    clean, err = _clean_doc(doc)
    if err or clean is None:
        return C.fail(err or "The song arrived damaged.")
    if C.rate_limited("create_song", 40, 3600):
        return C.fail("That's a lot of new songs in one hour. Take a break and try again later.")
    if len(app_tables.songs.search(owner=me)) >= MAX_SONGS:
        return C.fail("You have %d songs, the most one account can keep. Delete some old ones first." % MAX_SONGS)
    clean["title"] = C.text(title, 80) or clean["title"]
    clean["takes"] = {}
    clean["rev"] = 1
    st = _stats(clean)
    r = app_tables.songs.add_row(owner=me, title=clean["title"], genre=genre, doc=clean, cover_seed=secrets.randbelow(99999) + 1,
                                 shared=False, featured=False, plays=0, created=C.now(), updated=C.now(), is_demo=False, **st)
    _set_finish(r, clean)
    return C.ok(song=_summary(r, me))


@anvil.server.callable(require_user=True)
def save_song(song_id, doc, base=None):
    """base: the revision the browser's version was made from. If the song was saved somewhere else since, nothing is
    overwritten and the reply says conflict. (None = an older page that doesn't send it.)"""
    me = C.require_user()
    r = _row(song_id)
    if r is None or r["owner"] != me:
        return C.fail("You can only save your own songs.")
    clean, err = _clean_doc(doc)
    if err or clean is None:
        return C.fail(err or "The song arrived damaged.")
    try:
        Versions.before_save(r, r["doc"])
    except Exception as e:  # an automatic version is a bonus: the save itself must go on, but say what broke
        print("Versions.before_save failed: %r" % (e,))
    if not _store(song_id, clean, base):
        return dict(C.fail("This song was changed in another tab or on another device."), conflict=True)
    return C.ok(updated=C.iso(r["updated"]), finish=_finish_of(r), rev=clean["rev"])


@tables.in_transaction
def _store(song_id, clean, base):
    """Check the revision and write in one step, so two saves at the same moment can't both win. The row is read again
    inside the transaction: one fetched before it may already be out of date."""
    r = C.row_by_id(app_tables.songs, song_id)
    if r is None:
        return False
    now = rev_of(r["doc"])
    try:
        if base is not None and int(base) != now:
            return False
    except (TypeError, ValueError):
        return False
    clean["rev"] = now + 1
    if (r["doc"] or {}).get("from_song"):  # where a copied song came from can't be edited away
        clean["from_song"] = r["doc"]["from_song"]
    genre = clean.get("genre") if clean.get("genre") in GENRES else r["genre"]
    r.update(doc=clean, title=clean["title"], genre=genre, updated=C.now(), **_stats(clean))
    _set_finish(r, clean)
    return True


@anvil.server.callable(require_user=True)
def rename_song(song_id, title):
    me = C.require_user()
    r = _row(song_id)
    if r is None or r["owner"] != me:
        return C.fail("You can only rename your own songs.")
    title = C.text(title, 80)
    if len(title) < 1:
        return C.fail("Give the song a name.")
    _rename(song_id, title)
    return C.ok(song=_summary(_row(song_id), me))


@tables.in_transaction
def _rename(song_id, title):
    r = C.row_by_id(app_tables.songs, song_id)
    if r is not None:
        r.update(title=title, doc=dict(r["doc"] or {}, title=title), updated=C.now())


@anvil.server.callable(require_user=True)
def delete_song(song_id):
    me = C.require_user()
    r = _row(song_id)
    if r is None:
        return C.ok()
    if r["owner"] != me and not C.is_admin(me):
        return C.fail("You can only delete your own songs.")
    Proofs.delete_for(r)
    Duets.delete_for(r)
    Versions.delete_for(r)
    Takes.delete_for(r)
    Reactions.delete_for(r)
    r.delete()
    return C.ok()


@anvil.server.callable(require_user=True)
def duplicate_song(song_id, doc=None):
    """A copy in your account: of your own song, or of a shared / demo song you opened (with its recordings).
    doc: the browser's current version (a demo built from its recipe, or edits you made before copying)."""
    me = C.require_user()
    r = _row(song_id)
    if not _readable(r, me) or r is None:
        return C.fail("That song doesn't exist, or it's private.")
    if len(app_tables.songs.search(owner=me)) >= MAX_SONGS:
        return C.fail("You have %d songs, the most one account can keep. Delete some old ones first." % MAX_SONGS)
    if C.rate_limited("create_song", 40, 3600):
        return C.fail("That's a lot of new songs in one hour. Take a break and try again later.")
    src = doc if doc else r["doc"]
    clean, err = _clean_doc(src)
    if err or clean is None:
        return C.fail(err or "The song arrived damaged.")
    mine = r["owner"] == me
    clean["rev"] = 1
    if not mine:
        clean["from_song"] = {"title": r["title"] or "Untitled song", "by": C.public_name(r["owner"])}
    elif (r["doc"] or {}).get("from_song"):
        clean["from_song"] = r["doc"]["from_song"]
    clean["title"] = C.text(("Copy of " if mine else "") + clean["title"], 80)
    n = app_tables.songs.add_row(owner=me, title=clean["title"], genre=r["genre"], doc=clean, cover_seed=secrets.randbelow(99999) + 1,
                                 shared=False, featured=False, plays=0, created=C.now(), updated=C.now(), is_demo=False, **_stats(clean))
    keys = Takes.copy_takes(r, n)
    if keys:
        clean["takes"] = {k: dict(v, key=keys.get(k, v.get("key"))) for k, v in (clean.get("takes") or {}).items() if isinstance(v, dict)}
        n["doc"] = clean
    _set_finish(n, clean)
    return C.ok(song=_summary(n, me))


@anvil.server.callable(require_user=True)
def share_song(song_id, on):
    """Turn the public listen link on (a new address each time) or off (the old address stops working)."""
    me = C.require_user()
    r = _row(song_id)
    if r is None or r["owner"] != me:
        return C.fail("You can only share your own songs.")
    if on:
        r.update(shared=True, share_key=secrets.token_urlsafe(12))
    else:
        r.update(shared=False, share_key=None, featured=False)
    _set_finish(r, r["doc"])
    return C.ok(song=_summary(r, me))


@anvil.server.callable
def get_shared(key):
    """The listen page: a shared song by its link, for anyone (no account needed)."""
    key = str(key or "")
    r = app_tables.songs.get(share_key=key) if KEY_RE.match(key) else None
    if r is None or not r["shared"]:
        return C.fail("This link doesn't work any more. The owner may have stopped sharing the song.")
    me = C.me()
    takes = Takes.takes_for(r)
    marks, totals = Reactions.buckets(r)
    return C.ok(song=dict(_summary(r, me), doc=r["doc"] or {}, takes=takes, made=made_by(r, takes)),
                reactions={"marks": marks, "totals": totals, "total": sum(totals.values())})


def _date(d):
    return "%d %s %d" % (d.day, d.strftime("%b"), d.year) if d else ""


def made_by(r, takes=None):
    """Facts for the listen page's "Made by a person" panel (None for demo songs): what this person recorded,
    wrote and arranged, and when. Only counts, never claims."""
    doc: dict = r["doc"] or {}
    if not isinstance(doc, dict) or doc.get("from_recipe"):
        return None
    clips = [c for c in doc.get("clips") or [] if isinstance(c, dict)]
    used = set(c.get("take") for c in clips if c.get("take"))
    doc_takes: dict = doc["takes"] if isinstance(doc.get("takes"), dict) else {}
    sung, own, friends = 0.0, 0, []
    for tid in used:
        t = doc_takes.get(tid) or {}
        if isinstance(t, dict) and t.get("by"):  # sung by a friend through an invitation (Duets.py): their credit, not the owner's
            friends.append(str(t["by"])[:60])
            continue
        own += 1
        try:
            sung += float(t.get("sec") or (takes or {}).get(tid, {}).get("sec") or 0)
        except (TypeError, ValueError, AttributeError):
            pass
    words = own_words(doc)
    pats: dict = doc["patterns"] if isinstance(doc.get("patterns"), dict) else {}
    hummed = sum(1 for c in clips if c.get("pat") and str((pats.get(c.get("pat")) or {}).get("name") or "") in ("Hummed melody", "Beatbox", "Tapped beat"))
    return {"takes": own, "friends": sorted(set(friends)), "sung": int(round(sung)), "words": words, "tracks": len(doc.get("tracks") or []),
            "hummed": hummed, "started": _date(r["created"]), "updated": _date(r["updated"]), "by": C.public_name(r["owner"], "The maker")}


@anvil.server.callable
def record_play(key):
    key = str(key or "")
    r = app_tables.songs.get(share_key=key) if KEY_RE.match(key) else None
    if r is None or not r["shared"] or C.rate_limited("play_" + key, 3, 600):
        return C.ok()
    return C.ok(plays=_count_play(r.get_id()))


@tables.in_transaction
def _count_play(row_id):
    r = C.row_by_id(app_tables.songs, row_id)
    if r is None:
        return 0
    r["plays"] = (r["plays"] or 0) + 1
    return r["plays"]
