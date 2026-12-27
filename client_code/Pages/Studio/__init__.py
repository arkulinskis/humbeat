import json

import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import StudioTemplate
from ... import hb, router, songs, state

TABS = ["file", "home", "insert", "record", "voice", "instrument", "effects", "song", "lyrics", "mix"]
# the finish line: (step, name, ribbon tab that does it, what to do)
FINISH = [
    ("style", "Style", "song", "Song > Style tries another style for the same song. This step is done the moment you start."),
    ("sound", "Your sound", "record", "Record your voice, hum a melody or beatbox a beat (Record tab): any one of them ticks this step."),
    ("words", "Words", "lyrics", "Write words for each kind of sung section (a verse, the chorus...) in the Lyrics pane."),
    ("mix", "Mix check", "mix", "Press Auto-mix, or set each track's volume, then listen once from start to end."),
    ("out", "Share or export", "file", "Share a listen link (File > Share) or download the WAV, stems or MIDI."),
]
LENS = [("Part: 1 bar", 4), ("Part: 2 bars", 8), ("Part: 4 bars", 16), ("Part: 8 bars", 32), ("Part: 16 bars", 64)]


def _tab_form(name):
    if name == "file":
        from ...Ribbon.FileTab import FileTab
        return FileTab
    if name == "insert":
        from ...Ribbon.InsertTab import InsertTab
        return InsertTab
    if name == "record":
        from ...Ribbon.RecordTab import RecordTab
        return RecordTab
    if name == "voice":
        from ...Ribbon.VoiceTab import VoiceTab
        return VoiceTab
    if name == "instrument":
        from ...Ribbon.InstrumentTab import InstrumentTab
        return InstrumentTab
    if name == "effects":
        from ...Ribbon.EffectsTab import EffectsTab
        return EffectsTab
    if name == "song":
        from ...Ribbon.SongTab import SongTab
        return SongTab
    if name == "lyrics":
        from ...Ribbon.LyricsTab import LyricsTab
        return LyricsTab
    if name == "mix":
        from ...Ribbon.MixTab import MixTab
        return MixTab
    from ...Ribbon.HomeTab import HomeTab
    return HomeTab


class Studio(StudioTemplate):
    """#studio/<song id> (members), #studio (a visitor's song in this browser), #studio/new/<style>.

    The song lives in the JS studio (hb-studio.js): it draws the timeline and the clip editor and makes every sound.
    This page is the Word-style ribbon (one Form per tab, made the first time it is opened), the track headers
    (a RepeatingPanel), the clip editor's toolbar, the lyrics pane, and saving: the studio calls save(doc) 1.2 s after
    the last change; members' songs go to the server, a visitor's to this browser. Someone else's shared or demo song
    opens as a sandbox: everything works, nothing is saved, "Make it mine" keeps a copy."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.args = list(args)
        self.st = hb.NULL
        self.s: dict = {}
        self.song: dict = {}
        self.doc: dict = {}
        self.song_id = None
        self.can_edit = False
        self.guest = not state.me()
        self.side_on = bool(state.store_get("side", True))
        self.tabs: dict = {}
        self.tab = state.store_get("rbtab", "home")
        if self.tab not in TABS:
            self.tab = "home"
        self._sig = ""
        self._lysig = ""
        self._edsig = ""
        self._mounted = False
        self._fin_n = None
        self._fin_sig = ""
        self.heads_panel.add_event_handler("x-track", self._track)
        self.lyrics_panel.add_event_handler("x-lyrics", self._lyrics)
        self.lyrics_panel.add_event_handler("x-melody", self._melody)
        self.mel_seeds: dict = {}
        self.len_drop.items = LENS
        self.studio_box.visible = False
        self.missing.visible = False
        self.banner.visible = False
        self.notice_box.visible = False
        self.note: dict = {}
        self.hello = ""
        self.relief_on = bool(state.store_get("relief", window.innerWidth >= 760))
        self.rel = hb.NULL
        self.status_label.visible = False
        self._flush = anvil.js.report_exceptions(self._pagehide)
        self._load()

    # ------------------------------------------------------------ loading
    def _load(self):
        a = self.args
        if a and a[0] == "new":
            gid = a[1] if len(a) > 1 else "hopecore"
            if self.guest and songs.guest_doc() and not confirm(
                    "Visitors keep one song in this browser. Start a new %s song instead? Your current one is kept in File > Versions. (Sign up to keep as many as you like.)" % hb.genre(gid)["name"],
                    title="Replace your song?", buttons=[("Keep my song", False), ("Start a new one", True)], role="app-dialog"):
                router.replace("studio")
                return self._open_guest()
            addr = songs.new_song(gid, None)
            if not addr:
                return self._missing("The song couldn't be made.")
            router.replace(*addr)
            if len(addr) > 1:
                return self._open_member(addr[1])
            return self._open_guest()
        if a and a[0] == "today":
            return self._open_daily(a[1] if len(a) > 1 else hb.today())
        if a:
            return self._open_member(a[0])
        if self.guest:
            return self._open_guest()
        d = anvil.server.call("list_songs")
        if d["songs"]:
            router.replace("studio", d["songs"][0]["id"])
            return self._open_member(d["songs"][0]["id"])
        addr = songs.new_song("hopecore", "My first song")
        if addr and len(addr) > 1:
            router.replace(*addr)
            return self._open_member(addr[1])
        return self._missing("The song couldn't be made.")

    def _open_daily(self, date):
        """The loop of the day as a song of your own; opening it again finds the one you started."""
        d = hb.daily(date) if date <= hb.today() else None
        if d is None:
            return self._missing("There is no loop for that day yet.")
        if self.guest:
            old = songs.guest_doc()
            if old and old.get("daily") == date:
                router.replace("studio")
                return self._open_guest()
            if old and not confirm("Visitors keep one song in this browser: the loop takes its place. Your song is kept in File > Versions. (Sign up to keep both.)",
                                   title="Start the loop?", buttons=[("Keep my song open", False), ("Start the loop", True)], role="app-dialog"):
                router.replace("studio")
                return self._open_guest()
        else:
            mine = [x for x in anvil.server.call("list_songs")["songs"] if x["title"] == d["doc"]["title"]]
            if mine:
                router.replace("studio", mine[0]["id"])
                return self._open_member(mine[0]["id"])
        addr = songs.new_from(d["doc"], d["genre"])
        if not addr:
            return self._missing("The loop couldn't be opened.")
        self.hello = d["ask"]
        router.replace(*addr)
        return self._open_member(addr[1]) if len(addr) > 1 else self._open_guest()

    def _open_guest(self):
        doc = songs.guest_doc()
        if not doc:
            songs.save_guest(json.dumps(hb.new_doc("hopecore", "My first song")))
            doc = songs.guest_doc()
            if not doc:
                return self._missing("This browser can't keep a song (its storage is full or switched off). Create a free account to make songs here.")
        self.can_edit = True
        self.song = {"title": doc.get("title"), "genre": doc.get("genre")}
        self._ready(doc)

    def _open_member(self, sid):
        r = anvil.server.call("get_song", sid)
        if not r.get("ok"):
            return self._missing(r.get("error") or "")
        song = r["song"]
        self.song = song
        self.song_id = song["id"]
        self.can_edit = bool(song.get("can_edit"))
        doc = hb.doc_from(song.get("doc"))
        doc["takes"] = dict(doc.get("takes") or {})
        for tid, t in (song.get("takes") or {}).items():
            doc["takes"][tid] = dict(doc["takes"].get(tid) or {}, key=t["key"], sec=t["sec"])
        self._ready(doc)

    def _missing(self, why):
        self.missing.visible = True
        self.studio_box.visible = False
        self.missing_label.text = why or "It may have been deleted, or it's private."

    def _ready(self, doc):
        self.doc = doc
        self.studio_box.visible = True
        self.side.visible = self.side_on
        self.work.classes["no-side"] = not self.side_on
        self.title_box.text = doc.get("title") or ""
        if self.guest:
            self._banner("You're working as a visitor: this song is kept in this browser only. Create a free account to keep it safe, share it and make more.",
                         "Create a free account")
        elif not self.can_edit:
            self._banner('You\'re trying out "%s" by %s. Play with it freely; changes aren\'t saved.' % (self.song.get("title"), self.song.get("by") or "someone"),
                         "Make it mine")
        self.save_label.text = "Saved" if not self.guest and self.can_edit else ("Kept in this browser" if self.guest else "Not saved")

    def _banner(self, text, button):
        self.banner.visible = True
        self.banner_label.text = text
        self.banner_button.text = button

    @handle("", "show")
    def form_show(self, **event_args):
        if self.doc and not self._mounted:
            self._mounted = True
            hooks = {"change": self._changed, "save": self._save, "saved": self._saved, "notice": self._notice, "keepVersion": self._keep_version, "saveTake": self._save_take, "status": self._status, "recorded": self._recorded}
            api = anvil.server.get_api_origin()
            self.st = hb.studio(self.doc, True, self.guest, api, hooks, "guest" if self.guest else (self.song_id or ""), self.song.get("rev") or 0, self.can_edit)
            self.st.mountReadout(self.dom_nodes["time_node"], self.dom_nodes["meter_node"])
            self.st.mountArranger(self.dom_nodes["arr_node"])
            self.st.mountEditor(self.dom_nodes["ed_node"])
            self.st.mountPrompter(self.dom_nodes["prompter_node"])
            window.addEventListener("pagehide", self._flush)
            self.show_tab(self.tab)
            self._changed(self.st.stateJson())
            if self.can_edit and self.song.get("shared"):
                self.cmd("markdone", step="out")  # songs shared before the finish line existed
            window.HB_STUDIO = self.st  # tests reach the studio here
            self._show_relief()
            if self.hello:
                self.status("Your loop of the day. " + self.hello)
            n = self.song.get("waiting") or 0
            if n:
                self._status("%s from friends waiting: Record > Sing with me." % state.plural(n, "take"), "ok")

    def leave(self):
        """The router calls this before another page opens: save now, let go of the microphone and the sound."""
        if self.st is not None:
            window.removeEventListener("pagehide", self._flush)
            if self.rel is not None:
                self.rel.dispose()
                self.rel = hb.NULL
            self.st.destroy()
            self.st = hb.NULL
            window.HB_STUDIO = None

    def _pagehide(self, event=None):
        if self.st is not None:
            self.st.flush()

    # ------------------------------------------------------------ hooks from the studio
    def _changed(self, text, *a):
        self.s = json.loads(text)
        self.sync()

    def fresh(self):
        """The studio's state right now (dialogs that change things and redraw at once)."""
        if self.st is not None:
            self.s = json.loads(self.st.stateJson())
        return self.s

    def _save(self, doc_json, base=0, *a):
        """One save (members). The studio sends them one at a time and decides what happens next. -> JSON {ok, rev} | {conflict} | {refused, error} | {}"""
        try:
            r = anvil.server.call_s("save_song", self.song_id, doc_json, int(base or 0))
        except Exception as e:  # offline, or the server had a problem: the studio keeps the song in this browser and tries again
            print("save_song failed: %r" % (e,))
            return "{}"
        if r.get("ok"):
            return json.dumps({"ok": True, "rev": r.get("rev") or 0})
        return json.dumps({"conflict": True} if r.get("conflict") else {"refused": True, "error": r.get("error") or ""})

    SAVED = {"saving": "Saving...", "saved": "Saved", "browser": "Kept in this browser", "offline": "Not on the server yet, trying again",
             "conflict": "Not saved: changed elsewhere", "full": "Not saved: no room in this browser", "refused": "Not saved"}

    def _saved(self, what, text="", *a):
        self.save_label.text = self.SAVED.get(what, "")
        self.save_label.role = ["st-save"] + (["st-save-bad"] if what in ("offline", "conflict", "full", "refused") else [])
        if what == "refused":
            state.toast(text or "The song couldn't be saved.", "error")

    # one question or message about keeping the song safe, right under the ribbon (hb-studio.js S.notice)
    def _notice(self, text, *a):
        n = json.loads(text) if text else None
        self.note = n or {}
        self.notice_box.visible = bool(n)
        if n:
            self.notice_label.text = n["text"]
            self.notice_a.text, self.notice_b.text = n["a"], n["b"]
            self.notice_a.visible, self.notice_b.visible = bool(n["a"]), bool(n["b"])

    @handle("notice_a", "click")
    def notice_a_click(self, **event_args):
        if self.note.get("kind") == "conflict" and not self.guest:
            r = state.call("duplicate_song", self.song_id, str(window.JSON.stringify(self.st.doc)))
            if r:
                state.toast('Your version is now its own song: "%s".' % r["song"]["title"], "ok")
                self._leave_conflict()
                router.go("studio", r["song"]["id"])
            return
        self.cmd("notice", pick="a")

    @handle("notice_b", "click")
    def notice_b_click(self, **event_args):
        if self.note.get("kind") == "conflict" and not self.guest:
            if self._keep_version(str(window.JSON.stringify(self.st.doc)), "My changes from another tab"):
                state.toast("Your changes are kept in File > Versions.", "ok")
                self._leave_conflict()
                router.go("studio", self.song_id)
            return
        self.cmd("notice", pick="b")

    def _leave_conflict(self):
        self.st.saves = False
        self.st.dropBackup()

    def _keep_version(self, doc_json, name, *a):
        r = state.call("save_version", self.song_id, name, doc_json, True)
        return bool(r)

    # the song in 3D above the timeline (hb-nd.js)
    def _show_relief(self):
        self.relief_box.visible = self.relief_on
        self.relief_button.text = "Hide 3D" if self.relief_on else "Show in 3D"
        state.set_control_attr(self.relief_button, "aria-pressed", "true" if self.relief_on else "false")
        if self.relief_on and self.rel is None and self.st is not None:
            self.rel = hb.HB.relief(self.dom_nodes["relief_node"], self.st)
        elif not self.relief_on and self.rel is not None:
            self.rel.dispose()
            self.rel = hb.NULL

    @handle("relief_button", "click")
    def relief_button_click(self, **event_args):
        self.relief_on = not self.relief_on
        state.store_set("relief", self.relief_on)
        self._show_relief()

    def _save_take(self, take_id, blob, seconds, *a):
        if self.guest or not self.can_edit or not self.song_id:
            return None
        return songs.upload_take(self.song_id, take_id, blob, seconds)

    def _status(self, text, kind="", *a):
        self.status_label.text = text or ""
        self.status_label.visible = bool(text)
        self.status_label.role = ["st-status"] + (["st-status-" + kind] if kind else [])

    def _recorded(self, kind, *a):
        pass

    # ------------------------------------------------------------ for the ribbon tabs and dialogs
    def cmd(self, name, **args):
        if self.st is None:
            return ""
        return self.st.cmd(name, json.dumps(args)) or ""

    def status(self, text):
        self._status(text, "")

    def sync(self):
        s = self.s
        playing = s.get("mode") in ("play", "rec")
        self.play_button.text = "Stop" if playing else "Play"
        self.play_button.role = ["btn", "btn-primary", "ic-stop" if playing else "ic-play", "st-play"]
        rec = s.get("mode") == "rec"
        self.rec_button.text = "Stop recording" if rec else "Record"
        self.rec_button.role = ["btn", "ic-rec", "st-rec"] + (["on"] if rec else [])
        state.set_control_attr(self.rec_button, "aria-pressed", "true" if rec else "false")
        self.studio_box.classes["is-rec"] = rec
        self.studio_box.classes["is-playing"] = playing
        if s.get("title") is not None:
            try:
                typing_now = window.document.activeElement == state.control(self.title_box)
            except Exception:
                typing_now = False
            if not typing_now and self.title_box.text != s["title"]:
                self.title_box.text = s["title"]
        tab = self.tabs.get(self.tab)
        if tab is not None:
            tab.sync(s)
        if s.get("sig") != self._sig:
            key = state.focus_key()
            self._sig = s.get("sig")
            self.heads_panel.items = s.get("tracks") or []
            state.refocus(self.heads_panel, key)
        self._sync_editor(s)
        self._sync_lyrics(s)
        self._sync_finish(s)

    def _sync_finish(self, s):
        f = s.get("finish") or {}
        self.finish_box.visible = bool(s.get("editable"))
        sig = json.dumps([f, s.get("editable")])
        if sig == self._fin_sig:
            return
        self._fin_sig = sig
        n = 0
        for key, name, _tab, _hint in FINISH:
            on = bool(f.get(key))
            n += 1 if on else 0
            node = getattr(self, "fin_" + key)
            node.classes["on"] = on
            state.set_attr(node, "aria-label", "%s: %s" % (name, "done" if on else "to do"))
        self.finish_label.text = "Finished!" if n == 5 else "%d of 5" % n
        self.finish_box.classes["all"] = n == 5
        if self._fin_n is not None and n == 5 and self._fin_n < 5:
            state.toast("Finished! All five steps are done. Share the listen link and see where people react.", "ok")
        self._fin_n = n

    def fin_click(self, event):
        key = event.currentTarget.getAttribute("data-step")
        for k, name, tab, hint in FINISH:
            if k == key:
                if k == "words" and not self.side_on:
                    self.toggle_side()
                self.show_tab(tab)
                done = bool((self.s.get("finish") or {}).get(k))
                self.status(("Done: %s. " % name if done else "") + hint)

    def _sync_editor(self, s):
        c = s.get("clip")
        kind = (c or {}).get("kind")
        sig = json.dumps([c, s.get("editable")])
        if sig == self._edsig:
            return
        self._edsig = sig
        self.ed_tools.visible = bool(c)
        self.ed_help.visible = kind in ("notes", "drums")
        if not c:
            self.ed_name.text = "Clip editor"
            self.ed_info.text = "Select a clip in the timeline"
            return
        tr = s.get("track") or {}
        self.ed_name.text = "%s · %s" % (tr.get("name") or "Track", c.get("name") or "Part")
        bits = ["bar %d" % (int(c["start"] // 4) + 1), state.plural(int(round(c["bars"])) if c["bars"] >= 1 else 1, "bar")]
        if c.get("linked", 0) > 1:
            bits.append("linked to %d clips: edits change all of them" % c["linked"])
        self.ed_info.text = " · ".join(bits)
        self.notes_tools.visible = kind == "notes"
        self.part_tools.visible = kind in ("notes", "drums")
        self.voice_tools.visible = kind == "voice"
        self.unique_button.visible = c.get("linked", 0) > 1
        self.gain_slider.set_quiet(c.get("gain") if c.get("gain") is not None else 1)
        lens = [v for _, v in LENS]
        pl = int(c.get("patLen") or 0)
        if pl and pl not in lens:
            self.len_drop.items = LENS + [("Part: %s" % state.plural(max(1, pl // 4), "bar"), pl)]
        else:
            self.len_drop.items = LENS
        if pl:
            self.len_drop.selected_value = pl
        if kind == "voice":
            self.ed_info.text = " · ".join(bits[:2]) + " · the thin line is what you sang, the thick line what you hear"
        if kind == "drums":
            self.ed_help_text = True
        ed = bool(s.get("editable"))
        for b in (self.semi_down, self.semi_up, self.oct_down, self.oct_up, self.snap_button, self.quant_button, self.unique_button,
                  self.clear_button, self.del_button, self.len_drop):
            b.enabled = ed

    def _sync_lyrics(self, s):
        sig = json.dumps([[x["id"], x["name"], x["bars"]] for x in s.get("sections") or []])
        if sig == self._lysig or self.st is None:
            return
        self._lysig = sig
        words = hb.py(self.st.doc.lyrics) or {}
        self.lyrics_panel.items = [{"id": x["id"], "name": x["name"], "bars": x["bars"], "text": words.get(x["id"], "")} for x in s.get("sections") or []]

    # ------------------------------------------------------------ ribbon tabs
    def tab_click(self, event):
        self.show_tab(event.currentTarget.getAttribute("data-tab"))

    def show_tab(self, name):
        if name not in TABS:
            name = "home"
        self.tab = name
        state.store_set("rbtab", name)
        if name not in self.tabs:
            form = _tab_form(name)(page=self)
            self.tabs[name] = form
            self.ribbon_host.add_component(form)
        for key, form in self.tabs.items():
            form.visible = key == name
        for key in TABS:
            node = getattr(self, "tab_" + key)
            node.classes["on"] = key == name
            state.set_attr(node, "aria-selected", "true" if key == name else "false")
            state.set_attr(node, "tabindex", "0" if key == name else "-1")
        state.set_attr(self.panel_box, "aria-labelledby", "rbt-" + name)
        if self.s:
            self.tabs[name].sync(self.s)

    def toggle_side(self):
        self.side_on = not self.side_on
        state.store_set("side", self.side_on)
        self.side.visible = self.side_on
        self.work.classes["no-side"] = not self.side_on
        self.sync()

    # ------------------------------------------------------------ actions
    @handle("title_box", "lost_focus")
    def title_box_lost_focus(self, **event_args):
        t = (self.title_box.text or "").strip()
        if t and t != self.s.get("title"):
            self.cmd("title", title=t)

    @handle("title_box", "pressed_enter")
    def title_box_pressed_enter(self, **event_args):
        self.title_box_lost_focus()

    @handle("play_button", "click")
    def play_button_click(self, **event_args):
        self.cmd("play")

    @handle("rec_button", "click")
    def rec_button_click(self, **event_args):
        self.cmd("record")

    @handle("banner_button", "click")
    def banner_button_click(self, **event_args):
        if self.guest:
            if self.st is not None:
                self.st.flush()
            router.remember_after("#home")
            router.go("auth", "signup")
        else:
            self.save_copy()

    @handle("add_track_button", "click")
    def add_track_button_click(self, **event_args):
        self.pick_instrument("notes")

    @handle("side_close", "click")
    def side_close_click(self, **event_args):
        self.toggle_side()

    def _track(self, action=None, id=None, value=None, **event_args):
        key = state.focus_key()
        if action == "select":
            self.cmd("selecttrack", id=id)
        elif action == "mute":
            self.cmd("track", id=id, mute=value)
        elif action == "solo":
            self.cmd("track", id=id, solo=value)
        elif action == "vol":
            self.cmd("track", id=id, vol=value)
            return
        self.fresh()
        self.sync()
        state.refocus(self.heads_panel, key)

    def _lyrics(self, id=None, text="", **event_args):
        self.cmd("lyrics", id=id, text=text)

    def _melody(self, id=None, **event_args):
        self.mel_seeds[id] = self.mel_seeds.get(id, 0) + 1
        r = json.loads(self.cmd("melody", id=id, seed=self.mel_seeds[id]) or "{}")
        if r.get("ok"):
            self.status("A melody for %s: %s over %s lines. Press it again for another idea; edit it in the piano roll." % (r["section"], state.plural(r["notes"], "note"), r["lines"]))
        else:
            state.toast(r.get("error") or "No melody this time.", "error")

    # clip editor bar
    @handle("semi_down", "click")
    def semi_down_click(self, **event_args):
        self.cmd("transpose", semi=-1)

    @handle("semi_up", "click")
    def semi_up_click(self, **event_args):
        self.cmd("transpose", semi=1)

    @handle("oct_down", "click")
    def oct_down_click(self, **event_args):
        self.cmd("transpose", semi=-12)

    @handle("oct_up", "click")
    def oct_up_click(self, **event_args):
        self.cmd("transpose", semi=12)

    @handle("snap_button", "click")
    def snap_button_click(self, **event_args):
        self.cmd("snapkey")

    @handle("quant_button", "click")
    def quant_button_click(self, **event_args):
        self.cmd("quantize", grid=0.25)

    @handle("len_drop", "change")
    def len_drop_change(self, **event_args):
        self.cmd("patlen", beats=self.len_drop.selected_value)

    @handle("unique_button", "click")
    def unique_button_click(self, **event_args):
        self.cmd("unique")

    @handle("clear_button", "click")
    def clear_button_click(self, **event_args):
        self.cmd("clear")

    @handle("del_button", "click")
    def del_button_click(self, **event_args):
        self.cmd("delete")

    @handle("gain_slider", "change")
    def gain_slider_change(self, value, final, **event_args):
        self.cmd("clipgain", value=value)

    # dialogs and song-level actions
    def pick_instrument(self, kind):
        from ...Dialogs.PickInstrument import PickInstrument
        inst = alert(PickInstrument(kind=kind), buttons=[], large=True, role="app-dialog")
        if inst:
            self.cmd("addtrack", kind=kind, inst=inst)
            self.status("Track added. Insert > Starter part fills it in this song's style, or double-click its lane to draw your own part.")

    def open_hum(self, kind):
        from ...Dialogs.Hum import Hum
        if self.st is None:
            return
        if self.s.get("mode") != "idle":
            self.cmd("stop")
        alert(Hum(page=self, kind=kind), buttons=[], large=True, role="app-dialog")
        self.fresh()
        self.sync()

    def _dialog(self, form, **how):
        r = alert(form, buttons=[], role="app-dialog", **how)
        self.fresh()
        self.sync()
        return r

    def _still(self):
        if self.s.get("mode") != "idle":
            self.cmd("stop")

    def open_taps(self):
        from ...Dialogs.Taps import Taps
        if self.st is not None:
            self._still()
            self._dialog(Taps(page=self), large=True)

    def open_cut(self):
        from ...Dialogs.ReelCut import ReelCut
        if self.st is not None:
            self._still()
            self._dialog(ReelCut(page=self))

    def open_video(self):
        from ...Dialogs.VideoFit import VideoFit
        if self.st is not None:
            self._still()
            self._dialog(VideoFit(page=self), large=True)

    def open_own(self):
        if self.guest or not self.can_edit or not self.song_id:
            state.toast("Create a free account and keep this song in it: then it can have a certificate.", "error")
            return
        from ...Dialogs.OwnSong import OwnSong
        self.st.flush()
        self._dialog(OwnSong(page=self), large=True)

    def open_sections(self):
        from ...Dialogs.Sections import Sections
        alert(Sections(page=self), buttons=[], large=True, role="app-dialog")
        self.fresh()
        self.sync()

    def open_chords(self):
        from ...Dialogs.Chords import Chords
        alert(Chords(page=self), buttons=[], large=True, role="app-dialog")
        self.fresh()
        self.sync()

    def share(self):
        if self.guest or not self.can_edit or not self.song_id:
            state.toast("Sign up (free) to share your songs with a link.", "error")
            return
        from ...Dialogs.Share import Share
        if self.st is not None:
            self.st.flush()
        if alert(Share(song_id=self.song_id), buttons=[], role="app-dialog"):
            self.cmd("markdone", step="out")

    def open_export(self):
        from ...Dialogs.Export import Export
        o = alert(Export(sections=self.fresh().get("sections") or []), buttons=[], role="app-dialog")
        if o:
            self.cmd("export", **o)

    def open_versions(self):
        from ...Dialogs.Versions import Versions
        if not self.guest and not (self.can_edit and self.song_id):
            state.toast("Make this song yours first (File > Make it mine).", "error")
            return
        doc = alert(Versions(page=self), buttons=[], role="app-dialog")
        if doc:
            self.st.loadDoc(doc["doc"])
            self._lysig = ""
            self.sync()
            self.status('"%s" is back. Undo (Ctrl+Z) returns to where you were.' % doc["name"])

    def open_sing(self):
        """Sing with me: invite a friend, hear what they sent, add it."""
        if self.guest or not self.can_edit or not self.song_id:
            state.toast("Create a free account and keep this song in it: then a friend can sing on it.", "error")
            return
        from ...Dialogs.SingWithMe import SingWithMe
        self.st.flush()
        alert(SingWithMe(page=self), buttons=[], role="app-dialog", large=True)
        self.fresh()
        self.sync()

    def open_backup(self):
        if self.guest and not confirm("Visitors keep one song in this browser: the backup takes its place. The song you have now is kept in File > Versions.",
                                      title="Open a backup?", buttons=[("Cancel", False), ("Choose the file", True)], role="app-dialog"):
            return
        if self.st is not None:
            self.st.flush()
        addr = songs.open_backup()
        if addr:
            state.toast("The backup is open as a song.", "ok")
            router.go(*addr)

    def new_song(self):
        from ...Dialogs.NewSong import NewSong
        r = alert(NewSong(), buttons=[], large=True, role="app-dialog")
        if not r:
            return
        if self.guest and not confirm("Visitors keep one song in this browser: the new one takes its place. This one is kept in File > Versions. Sign up to keep both.",
                                      title="Replace your song?", buttons=[("Cancel", False), ("Replace it", True)], role="app-dialog"):
            return
        if self.st is not None:
            self.st.flush()
        addr = songs.new_song(r["genre"], r["title"], r["empty"])
        if addr:
            router.go(*addr)

    def save_copy(self):
        if self.guest:
            if self.st is not None:
                self.st.flush()
            router.remember_after("#home")
            state.toast("Create a free account: this song moves into it.")
            router.go("auth", "signup")
            return
        if self.st is None or not self.song_id:
            return
        r = state.call("duplicate_song", self.song_id, str(window.JSON.stringify(self.st.doc)))
        if r:
            state.toast("Saved as \"%s\" in your songs." % r["song"]["title"], "ok")
            router.go("studio", r["song"]["id"])

    def delete_song(self):
        if not self.can_edit or not self.song_id:
            return
        if confirm("The song and its recordings are deleted for good.", title="Delete this song?",
                   buttons=[("Cancel", False), ("Delete", True)], role="app-dialog"):
            if state.call("delete_song", self.song_id) is not None:
                if self.st is not None:
                    self.st.destroy()
                    self.st = hb.NULL
                state.toast("Deleted.", "ok")
                router.go("home")

    def test_mic(self):
        try:
            hb.HB.voice.openMic()
            self.status("Microphone on. Sing a little and watch the meter next to the time (top right).")
        except Exception as e:
            state.toast("No microphone: %s" % e, "error")
