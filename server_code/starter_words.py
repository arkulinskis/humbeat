"""The example lines every new song starts with (from the recipes in theme/assets/hb-music.js; tools/testing/dsp_test.js checks
this list is complete). They are Humbeat's, so they never count as words the person wrote."""
LINES = {
    "(hum along, no words needed)",
    "All my worries float away",
    "And I remember all of it",
    "And it gets lighter, it gets lighter",
    "Baila, baila, all night long",
    "Chrome horizon, engines low",
    "City lights are calling out my name",
    "Cold wind, grey streets, I stay on my feet",
    "Come and dance with me, my love",
    "Drive into the light",
    "Drive into the night",
    "Every little step, I get a little brighter",
    "Every single word you said",
    "Every step I take, I feel the same",
    "Everything I got, I made it on my own",
    "Everything is good enough",
    "Feel it coming up through the floor",
    "Get up, get down, the night is ours",
    "Glitter in my phone screen, pixel heart",
    "Hold on, hold on",
    "Iron sky above the wire",
    "Late bus home, the window holds my face",
    "Mirror ball is spinning slow",
    "Move it to the floor, tonight",
    "Move with me, we start a storm",
    "No days off, no days off",
    "Not gonna be your second world",
    "Notebook full of what I never said",
    "Nothing in the world feels this right",
    "Now I let it out instead",
    "Oh, I am not that kind of girl",
    "Pages of notes that I never told",
    "Paper planes over the city",
    "Phone face down, no sound (no sound)",
    "Pull up slow, I keep it low",
    "Rain on the window, coffee gone cold",
    "Rise! Louder than thunder",
    "Rise! Out of the ashes",
    "Saying all the things you never do",
    "Sneakers on the dashboard, nowhere left to go",
    "Sunshine on my skin today",
    "Ten years from now I hope I like this place",
    "The city hums a song I know",
    "The night is not that long",
    "The radio still playing our song on repeat",
    "There is a light on in the hallway",
    "This is how we do it, from the ground",
    "This town is getting smaller and everybody knows",
    "Turn it up, turn it up, til it falls apart",
    "Under the moon, the street is warm",
    "We were born to walk through fire",
    "We were never gonna grow up",
    "We were never gonna slow down",
    "Woke up in a new town (yeah)",
    "You keep on texting me at two",
    "You left it on for me",
    "Your jacket on the passenger seat",
}


def own_words(doc):
    """How many words the person wrote: not the untouched example lines, not the parts a friend wrote (words_by)."""
    lyrics, by = doc.get("lyrics"), doc.get("words_by")
    if not isinstance(lyrics, dict):
        return 0
    n = 0
    for sid, text in lyrics.items():
        if isinstance(by, dict) and by.get(sid):
            continue
        for line in str(text or "").split("\n"):
            line = line.strip()
            if line and line not in LINES:
                n += len(line.split())
    return n
