"""Where a song is going, and how loud it should be there. Only values the services publish themselves are called theirs
(checked 26 December 2026); where a service publishes none, the hint says so. Used by File > MP3 or WAV, the exact cuts
and the video. Changing a value: check the page behind `url` first."""

CHECKED = "26 December 2026"
# key: (name in the list, LUFS or 0 = leave it, true peak in dBTP, what to say, the page that says it)
PLACES = {
    "mix": ("As mixed", 0, -1, "The volume you hear in the studio, unchanged.", ""),
    "spotify": ("Spotify", -14, -1, "Spotify plays songs at -14 LUFS and asks for true peaks under -1 dBTP.",
                "https://support.spotify.com/us/artists/article/loudness-normalization/"),
    "soundcloud": ("SoundCloud", -14, -1, "SoundCloud recommends -14 LUFS with true peaks under -1 dBTP.",
                   "https://help.soundcloud.com/hc/en-us/articles/360053660014"),
    "podcast": ("Apple Podcasts", -16, -1, "Apple asks podcasts for -16 LKFS, give or take 1, with true peaks under -1 dB.",
                "https://podcasters.apple.com/support/audio-requirements"),
    "social": ("TikTok, Reels or YouTube", -14, -1, "TikTok, Instagram and YouTube don't publish a number. Humbeat uses -14 LUFS with peaks under -1 dBTP, a common choice and not their rule.", ""),
    "applemusic": ("Apple Music, Amazon or TIDAL", -14, -1, "We found no number these services publish for artists. Humbeat uses -14 LUFS with peaks under -1 dBTP, a common choice and not their rule.", ""),
    "loud": ("A car or a party (loud)", -10, -1, "Set to -10 LUFS. Streaming services will turn it down again.", ""),
}


def items(locked):
    """[(text, key)] for a DropDown; the paid ones say so while they are locked."""
    return [(p[0] + (" (unlock)" if locked and k != "mix" else ""), k) for k, p in PLACES.items()]


def options(key):
    p = PLACES.get(key) or PLACES["mix"]
    return {"target": p[1], "ceil": p[2]}


def hint(key):
    p = PLACES.get(key) or PLACES["mix"]
    return p[3] + (" Checked %s." % CHECKED if p[4] else "")


def url(key):
    return (PLACES.get(key) or PLACES["mix"])[4]
