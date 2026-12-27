"""A certificate's facts (server_code/Proofs.py facts()) as plain sentences, for the dialog and the public page."""
from . import hb, state


def _span(a, b):
    if not a:
        return ""
    return ", on %s" % day(a) if a == b or not b else ", between %s and %s" % (day(a), day(b))


def day(iso):
    y, m, d = iso[:10].split("-")
    return "%d %s" % (int(d), state.month_year("%s-%s" % (y, m)))


def moment(iso):
    """'2026-12-26T14:03:11+00:00' -> '26 December 2026, 14:03 UTC' (the server's clock)."""
    return "%s, %s UTC" % (day(iso), iso[11:16]) if iso else ""


def mine(f):
    """What the song shows the owner made."""
    own, out = f.get("own") or {}, []
    if own.get("takes"):
        out.append("Recorded %s, %s in all%s." % (state.plural(own["takes"], "take"), state.plural(own["seconds"], "second"), _span(own.get("first"), own.get("last"))))
    for key, one, many in (("hummed", "Hummed a melody that became notes.", "Hummed %d melodies that became notes."),
                           ("beatboxed", "Beatboxed a drum part.", "Beatboxed %d drum parts."), ("tapped", "Tapped a drum part.", "Tapped %d drum parts.")):
        n = f.get(key) or 0
        if n:
            out.append(one if n == 1 else many % n)
    if f.get("words"):
        out.append("Wrote %s of lyrics." % state.plural(f["words"], "word"))
    out.append("Arranged %s in %s, at %d BPM%s." % (state.plural(f.get("tracks") or 0, "track"), state.plural(f.get("sections") or 0, "section"), int(f.get("bpm") or 0),
                                                 " in " + f["key_name"] if f.get("key_name") else ""))
    if f.get("started"):
        out.append("Started the song on %s." % day(f["started"]))
    return out


def others(f):
    """What belongs to somebody else, or can't be told."""
    out = ["%s sang %s (%s). %s to them." % (x["name"], state.plural(x["takes"], "take"), state.plural(x["seconds"], "second"), "That recording belongs" if x["takes"] == 1 else "Those recordings belong")
           for x in f.get("friends") or []]
    if f.get("friend_words"):
        out.append("Some of the words are by %s." % f["friend_words"])
    if f.get("from_file"):
        out.append("%s came in from a file, so Humbeat can't say who made them." % state.plural(f["from_file"], "recording"))
    if f.get("copied_from"):
        out.append('The song started as a copy of "%s" by %s.' % (f["copied_from"].get("title") or "a song", f["copied_from"].get("by") or "someone"))
    return out


def app_part(f):
    return "Humbeat supplied the %s starter arrangement and the instrument sounds. The sounds are worked out by the app's own code: no samples of other people's records, and no made-up voices." % hb.genre(f.get("genre") or "hopecore")["name"]
