"""Where songs live: members' songs on the server (Songs.py / Takes.py), a visitor's one song in this browser
(the document in localStorage, its recordings in IndexedDB). The studio and the Songs page go through here."""
import json

import anvil.js
import anvil.server
from anvil.js import window

from . import hb, state

GUEST_KEY = "guest.song"


def guest_doc():
    """The visitor's song from this browser (a JS object in storage -> a plain Python dict), or None."""
    raw = window.HB.safe.loadGuest()
    if not raw or raw == "null":
        return None
    try:
        d = json.loads(raw)
    except ValueError:
        return None
    return d if isinstance(d, dict) and d.get("tracks") is not None else None


def save_guest(doc_json):
    """A new song in the visitor's one place (the song that was there becomes a version). -> False if there is no room."""
    try:
        return bool(window.HB.safe.newGuest(doc_json))
    except Exception as e:
        print("save_guest failed: %r" % (e,))
        state.toast("This browser has no room to keep the song. Free some space, or create a free account.", "error")
        return False


def clear_guest():
    window.HB.safe.clearGuest()


def new_song(genre, title, empty=False):
    """Make a song from a style. -> the address to open ('#studio/<id>' for members, '#studio' for visitors)."""
    doc = hb.new_doc(genre, title or None, empty)
    if title:
        doc["title"] = title
    return new_from(doc, genre)


def new_from(doc, genre):
    """A ready song document becomes a new song. -> the address to open, or None (the reason is shown)."""
    if not state.me():
        return ["studio"] if save_guest(json.dumps(doc)) else None
    r = state.call("create_song", doc["title"], genre, json.dumps(doc))
    if not r:
        return None
    return ["studio", r["song"]["id"]]


def upload_take(song_id, take_id, blob, seconds):
    """A recording (WAV Blob) into a member's song. -> its key, or None."""
    media = anvil.js.to_media(blob)
    r = anvil.server.call_s("save_take", song_id, take_id, media, seconds)
    if isinstance(r, dict) and r.get("ok"):
        return r["key"]
    if isinstance(r, dict):
        state.toast(r.get("error") or "The recording could not be saved.", "error")
    return None


def import_guest():
    """After signing up: the song made as a visitor moves into the account, recordings included. -> new song id."""
    doc = guest_doc()
    if not doc:
        return None
    sid, moved, missed = _move_in(doc, lambda tid: window.HB.store.get(tid))
    if not sid:
        return None  # the error is shown; keep the visitor's song in this browser
    if missed:  # keep the visitor copy and its recordings rather than lose the ones that didn't upload
        state.toast("%d recording(s) could not be moved. Your visitor copy is kept in this browser." % missed, "error")
        return sid
    clear_guest()
    for tid in moved:
        try:
            window.HB.store["del"](tid)
        except Exception as e:
            print("visitor recording not tidied: %r" % (e,))
    return sid


def open_backup():
    """A .humbeat file from this device becomes a new song. -> the address to open, or None (cancelled, or the reason is shown)."""
    try:
        text = window.HB.pickBackup()
    except Exception as e:
        state.toast(str(getattr(e, "message", None) or e), "error")
        return None
    if not text:
        return None
    doc = json.loads(str(text))
    for meta in (doc.get("takes") or {}).values():
        meta["from"] = "file"  # certificates (Proofs.py) can't say who made these
    if state.me():
        sid, moved, missed = _move_in(doc, lambda tid: window.HB.backupTakes[tid] if window.HB.backupTakes else None)
        if missed:
            state.toast("%d recording(s) in the file could not be brought in. Keep the file." % missed, "error")
        return ["studio", sid] if sid else None
    try:
        window.HB.keepBackupTakes()
    except Exception as e:
        print("backup recordings: %r" % (e,))
        state.toast("This browser has no room for the recordings in that file.", "error")
        return None
    return ["studio"] if save_guest(json.dumps(doc)) else None


def _move_in(doc, get_blob):
    """A whole song from this browser or a file into the account. -> (new song id or None, moved takes, how many missed)"""
    r = state.call("create_song", doc.get("title") or "My first song", doc.get("genre") or "hopecore", json.dumps(dict(doc, takes={})))
    if not r:
        return None, {}, 0
    sid = r["song"]["id"]
    takes = doc.get("takes") or {}
    moved = {}
    for tid, meta in takes.items():
        try:
            blob = get_blob(tid)
        except Exception as e:
            print("recording %s could not be read: %r" % (tid, e))
            blob = None
        if not blob:
            continue
        key = upload_take(sid, tid, blob, meta.get("sec") or 0)
        if key:
            moved[tid] = dict(meta, key=key)
            moved[tid].pop("local", None)
    missed = len(takes) - len(moved)
    doc["takes"] = moved
    if state.call("save_song", sid, json.dumps(doc)) is None:
        return None, {}, 0
    return sid, moved, missed
