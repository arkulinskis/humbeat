# Humbeat

Make any song in your browser. Pick a style (millennial hopecore, mumble rap, heavy metal, 80s dance pop, Y2K teen pop,
storyteller pop and 12 more) and a full arrangement plays straight away; record your own voice with auto-tune and a voice
menu; hum a melody and it becomes notes for any instrument; beatbox and it becomes a drum part; shape it all with a
ribbon like a word processor's (File, Home, Insert, Record, Voice, Instrument, Effects, Song, Lyrics, Mix). Built on
[Anvil](https://anvil.works) as native Anvil Forms; every sound is synthesised in the browser (no samples).

- **App repo:** github.com/arkulinskis/humbeat (branch `master`). Anvil pulls `master`.
- **Live:** https://humbeat.arvifun.com

## What it does

**Styles (18 genre recipes, `theme/assets/hb-music.js`)**: Millennial Hopecore, Mumble Rap, Heavy Metal, 80s Dance Pop,
Y2K Teen Pop, Storyteller Pop, Lo-fi Hip Hop, House, Synthwave, Reggaeton, Pop Punk, Drill, Afrobeats, Piano Ballad, Future
Bass, Hyperpop, Disco Funk, Boom Bap. Each has a tempo, key and scale, swing, a drum groove at three intensities, chord
progressions per section, bass / chord / hook styles, instruments, a vocal preset, a song form with transitions, which
parts play in which section, starter lyrics, song-starter ideas, and a plain-words "what makes this style" sheet.

**The studio (`#studio`)**
- Timeline: a sections bar (click to jump), a bar ruler (click to seek), one lane per track with clips (drag to move,
  right edge to resize, left edge trims a recording, double-click an empty lane for a new part), playhead, loop.
- Track headers: colour, name, instrument, Mute, Solo, volume.
- Clip editor: piano roll (click to add, drag to move / lengthen, double- or right-click to delete, key notes shaded,
  preview sounds), drum grid (8 lanes, click / drag to paint, Shift for ghost notes), voice view (waveform + the pitch you
  sang + the corrected pitch you hear). Transpose, octave, quantize, snap to key, part length, make unique, clear.
- Linked parts: every chorus can share one part; editing it changes all of them (× N on the clip).
- Ribbon: **File** (new, your songs, save a copy / make it mine, share link, WAV, MIDI, clean up recordings, delete),
  **Home** (play, record, to start, loop section, click, clipboard, undo / redo, tempo + tap, key, scale, zoom, follow,
  lyrics pane), **Insert** (instrument / drum / voice tracks, starter part in the song's style, empty clip, sections,
  hum a melody, beatbox a beat), **Record** (record voice, hum, beatbox, count-in, click, lyrics prompter, mic test,
  timing fix), **Voice** (19 presets, auto-tune amount + retune speed, pitch, character, harmony, double, reverb, echo),
  **Instrument** (26 synthesised instruments in 8 families, 10 drum kits, octave, hear it), **Effects** (reverb, echo,
  drive, warmth, air, punch, tone, wide, lo-fi + 8 presets), **Song** (style + restyle, sections dialog, chords dialog,
  section length + transition, swing), **Lyrics** (pane, prompter, Datamuse rhymes / near rhymes, song starters),
  **Mix** (auto-mix, track volume / pan, master, unmute / clear solo, export).
- Keyboard: Space, R, Ctrl+Z / Shift+Z / Y, Ctrl+C / X / V / D, Delete, + / -, Home.
- Lyrics pane: words per section with a syllable count per line; the prompter shows the current line while you record.
- **Melody from words** (Lyrics tab, or Melody on a lyrics block): each line is split into syllables with a stress guess,
  fitted to the section's bars (stresses on beats, a long last note, a breath between lines) and given a tune from the
  chords under it (odd lines arch, even lines answer). It lands on a "Melody guide" track; each note shows its syllable
  in the piano roll; "Another idea" re-rolls it.
- **Finish line**: a strip under the ribbon with five steps (Style, Your sound = a take or a hummed / beatboxed part,
  Words for each kind of sung section, Mix check = Auto-mix or any volume / pan change, Share or export). Pressing a
  step opens the ribbon tab that does it; all five = a "Finished!" stamp. Song cards show the stage (Idea, Building,
  Almost there, Finished). Steps live in `doc.done` (dates) + the doc itself; `songs.finish` keeps the count for lists.
- **Measure my delay** (Record tab): 8 clicks through the speakers, the microphone finds each one, and Timing fix is set
  from the median round trip (or a friendly "couldn't hear the clicks" with the slider as the fallback).
- Export: WAV (offline render of the whole mix), MIDI (every instrument part, General MIDI drums) and **stems**: one WAV per
  track, the transition effects and the full mix, in one ZIP (File or Mix tab).

- **The song in 3D** (`theme/assets/hb-nd.js`, also on the landing, listen and invitation pages): time runs along a tray, one
  lane per track, a raised block per clip, a bar per note (place = pitch), a recording is its real waveform, fuller
  sections stand higher. The lime bar and the notes follow the real sound; a click jumps there, and the same jumps are
  buttons under it. "Hide 3D" in the studio (off by default on phones). The sound is scheduled ahead before anything heavy is drawn.
- **Nothing gets lost** (`theme/assets/hb-safe.js`): a recording is written to the browser's storage while you sing and offered
  back after a crash or a closed tab; uploads retry; a full browser, an offline server or a change in another tab is said
  out loud under the ribbon with a way out. Members' songs carry a revision number: an older tab can't overwrite a newer save.
- **Versions** (File): automatic every 10 minutes of work (10 kept) and named ones (5 free, 50 with lifetime access); going
  back is one undo step. **Backup file** (`.humbeat`): the song and its recordings in one file, opened again with File > Open a backup.
- **MP3 or WAV** (File, Mix): made on the device in a worker (`hb-export-worker.js`, `hb-master.js`: BS.1770 loudness and a
  true-peak limiter). "Where is it going?" sets the level each service publishes (`client_code/loudness.py`, with sources and the day
  they were checked; where a service publishes none the dialog says so) and the finished file is measured. Free: MP3 192, WAV 16-bit.
  Lifetime access: MP3 320, WAV 24-bit, loudness for a platform, one section.
- **15, 30 or 60 seconds** (File, `Dialogs/ReelCut`): exactly that long, whole bars, the last chord rings out, no word cut in half
  (`HB.dsp.reelPlan / reelDoc / voiceCut`, `A.renderExact`). Listening and the 15 s file are free.
- **Fit to a video** (File, `Dialogs/VideoFit`, `hb-video.js`): finds the cuts of a clip on the device, bends the tempo by up to 6% (4% with a
  voice) so they land on beats, ends with the picture, and writes the same MP4 / MOV with the song as its sound. Free up to 15 s.
- **Rescue my hum** (`Components/HumRescue`, `HB.NoteLine`): the pitch you hummed with the notes on it; guessed notes are marked; drag, touch
  or keys change pitch and length; hear hum and note together; one press into the key; undo. Also on the landing with an example.
- **Build the song** (Song > Sections, `HB.Blocks`): sections as blocks to drag, duplicate and remove; clips, recordings and words move along
  (`HB.dsp.arrange`; a recording over two sections is cut in the nearest pause).
- **Tap the drums** (Record, `Dialogs/Taps`): teach three table sounds, tap a beat, or use the pads or F, J, K; tidy the timing by any amount.
- **Clean-up** (Voice): room noise down, loud and quiet words evened out, "Hear it without"; the recording itself never changes.
- **Loop of the day** (`#today`, `#studio/today/<date>`): eight bars worked out from the visitor's own date (`HB.dsp.daily`), no background job.
- **Own this song** (File, `server_code/Proofs.py`, `#proof/<key>`, `#own`): a dated page of what you made with the finished file's SHA-256;
  anyone can check a file on their own device; friends' takes are listed as theirs; it can be taken down. `#own` explains the limits.
- **Sing with me** (Record, `#duet/<key>`, `server_code/Duets.py`): a link where a friend hears the song, records their own voice over
  it without an account and sends the take with a free one; the owner hears it and adds it as its own voice track. The
  friend can take it back, the owner can close the link (2 open links free, 20 with lifetime access). An invitation can ask for a
  harmony (a line to follow, worked out from your tune) or leave a verse open for the friend's own words.

**Price**: $29 once (`server_code/lifetime_config.py`, `Lifetime.py`, `client_code/lifetime.py`). Everything is open until the App Secret
`stripe_secret_key` is set. Versions and invitation limits are checked on the server; export options are checked in the page,
because the file is made in the browser. Admin > Overview > Lifetime sales.

**MP3 encoder**: [lamejs](https://github.com/shijinyu/lamejs) 1.2.7 (`theme/assets/hb-lame.min.js`, unmodified, LGPL-3.0, licence in
`hb-lame-LICENSE.txt`), based on [LAME](https://lame.sourceforge.net). Credited in the export dialog.

**Voice (`theme/assets/hb-voice.js`)**: raw-sample recorder (aligned to the beat, stored as 32 kHz WAV), YIN pitch
tracking, TD-PSOLA pitch shifting: auto-tune with retune speed (0 = the hard trap snap), robot monotone, pitch,
character (formants), harmonies a third / fifth / sixth / octave in the scale or a 3-voice choir, doubling.
**Hum to notes**: notes, timing on a grid, key snapping, folding into the instrument's range, key detection.
**Beatbox to drums**: onsets classified into kick / snare / hat.

**Sound (`theme/assets/hb-audio.js`)**: subtractive, FM, additive piano / organ, Karplus-Strong guitars and bass, 808 with
glides, choir formants; drum kits (acoustic, rock, metal, 808 trap, 909 house, gated 80s, pop, lo-fi, brushes, afro);
per-track chain (drive, tone, EQ, compressor, chorus, crusher, pan, volume, sends) + reverb and tempo-synced echo buses +
limiter; transitions between sections (drum fill, snare build, riser, filter sweep, reverse cymbal, beat drop, impact).

**Songs (`#home`)**: your songs as riso-print covers (open, share, copy, delete), New song (pick and hear a style, full
starter song or just a beat), moving a visitor's song (with its recordings) into the account, the spotlight of shared songs.

**Visitors** use the studio without an account: one song kept in the browser (localStorage + IndexedDB for recordings).

**Sharing (`#listen/<key>`)**: a public listen page that plays the song live with its recordings and the words of each
section; plays are counted. Others can open it in the studio as a sandbox and keep a copy. **Reactions**: listeners
tap Fire, Love, Laugh or Chills at a moment (no account, no words, nothing to moderate); every tap is a marker on the
strip under the Play button (with a playhead), and the owner sees the count on the song card and the moment people
react to most in the Share dialog. **Made by a person**: what the owner sang (takes, minutes), hummed, wrote and
arranged, and when, plus a line that Humbeat makes no AI-generated audio.

**Styles (`#styles/<id>`)** and **Learn (`#learn`)**: the ingredients of every style with its chorus to hear, and a
production guide (tracks, tempo / key / scale, chords, drums, bass, hooks, recording, auto-tune, effects, structure and
transitions, lyrics, mixing, shortcuts).

**Admin**: overview (people, songs, shared songs, recordings), Songs (spotlight on/off, stop sharing = moderation),
users, demo data (10 fictional shared songs built from recipes), older feedback. Feedback goes to Prepsto (`hyng2w2`).

## Setting it up in Anvil (once)

1. Anvil editor: **Create app → Clone from GitHub**, paste `https://github.com/arkulinskis/humbeat`.
2. Check the **Users** service (email + password, Continue with Google, sign-up on).
3. Accept the **Schema Mismatch** alert with **"The schema of the source code is correct"** (tables songs, takes, duets, duet_takes, versions, proofs, lifetime_purchases).
4. Run it, sign up with the admin email first, then **Publish**.

<!-- libraries:start -->
## Libraries and outside services

What this project uses besides its own code. Generated by `APP_MAKER/tools/libraries.py`; to change it, edit `APP_MAKER/libraries/catalog.py` and re-run the script.

| Name | How it gets in | Used here for |
|---|---|---|
| [YouTube embeds](https://developers.google.com/youtube/player_parameters) | Outside web service | Plays a YouTube video inside the page (the privacy-friendlier youtube-nocookie address). |
| [Google Fonts](https://fonts.google.com) | Loaded from a CDN | Darker Grotesque, Instrument Sans, JetBrains Mono |

**Built into the browser:** Canvas 2D, Web Audio API, Camera, microphone and screen, localStorage, Clipboard, File downloads (Blob), IndexedDB.

**Anvil platform:** Anvil, Anvil Data Tables, Anvil JS bridge (anvil.js), Anvil Secrets, Anvil Users, Anvil Email, Anvil Google service, Anvil HTTP, Anvil timezones (anvil.tz).

**Build and test tools (not shipped):** axe-core, Node.js, Headless Chrome (DevTools Protocol), PyYAML.

<!-- libraries:end -->

## Working on it

See `.claude/skills/humbeat/SKILL.md`. In short:

```
python tools/check.py                    # validator, JS syntax, engine tests (voice + songs), asset hashes, server tests
python -I tools/ui_test.py               # the real app in the Anvil App Server (Docker) driven by headless Chrome
python -I tools/ui_test.py --shots DIR   # + screenshots of every page (desktop/phone, light/dark, guest/member)
git push origin master                   # deploy
```

## Project layout

```
client_code/    startup, router, state, auth, legal, hb (the engines' Python face), songs (where songs live), rb (ribbon helpers)
                Layouts/Shell; Pages/ Landing Auth Home Studio Styles Learn Listen Duet Today Own Proof Profile Admin
                Ribbon/ FileTab HomeTab InsertTab RecordTab VoiceTab InstrumentTab EffectsTab SongTab LyricsTab MixTab
                Components/ Cover CoverRoll Slider HumRescue;  Dialogs/ NewSong PickInstrument Hum Sections Chords Share Versions Export SingWithMe Taps ReelCut VideoFit OwnSong
                Items/ SongCard StyleTile StyleCard TrackHead LyricBlock InstTile PresetTile WordChip ProgChip ProofRow AdminSongRow ...
server_code/    Songs.py, Takes.py (recordings + /_/api/take/<key>), Versions.py, Duets.py, Proofs.py, Lifetime.py, DemoData.py, Admin.py, Accounts.py, Feedback.py, common.py, ...
theme/assets/   hb-music.js (theory, genres), hb-audio.js (synths, scheduler, export), hb-voice.js (recording, pitch, hum),
                hb-studio.js (the studio + its views), hb-art.js (covers, hero), hb-nd.js (the song in 3D),
                hb-dsp.js (tested sums: hum doubts, taps, cuts, tempo map, clean-up, daily loop), hb-tools.js, hb-video.js,
                hb-safe.js (journal, backups), hb-master.js + hb-export-worker.js + hb-lame.min.js (MP3, loudness), app.css, app-kit.js, theme.css, icons
tools/          check.py, ui_test.py + ui/*.js, testing/ (test_server.py, voice_test.js, engine_test.js, hum.wav), live/drive.mjs
```
