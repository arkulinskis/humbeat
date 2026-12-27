"""What lifetime access means in THIS app (Lifetime.py is the same in every app; this file is the app's own).

    APP_NAME   shown on the offer and on the Stripe receipt
    FREE       what everyone gets (shown on the offer, so people see what they keep)
    PAID       what the one-time price unlocks (shown on the offer); keep each line short
    PRICE      the one-time price in US dollars
    CAPS       fair-use limits for lifetime buyers per month, e.g. {"scans": 20} (check with Lifetime.within_cap)
    FREE_CAPS  the same limits for free users, e.g. {"scans": 3}
Written by tools/lifetime_rollout.py from APP_MAKER/money/lifetime/plan.json; edit freely afterwards.
"""
APP_NAME = "Humbeat"
FREE = [
    "All 18 styles, every instrument, recording and auto-tune",
    "All your songs saved, shared and sung with friends",
    "MP3, WAV, separate tracks and MIDI",
    "15 second cuts, videos up to 15 seconds, and certificates",
]
PAID = [
    "24-bit WAV and best-quality MP3 (320 kbps)",
    "Loudness set for Spotify, SoundCloud, podcasts and more",
    "Cuts of 30 and 60 seconds that end on the last chord",
    "The song under videos of up to 3 minutes",
    "Export one part of a song on its own",
    "50 named versions per song instead of 5",
    "20 open invitations to sing with you instead of 2",
]
PRICE = 29
CAPS = {}
FREE_CAPS = {}
