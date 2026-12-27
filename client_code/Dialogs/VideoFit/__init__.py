import json

import anvil.js
from anvil import *
from anvil.js import window

from ._anvil_designer import VideoFitTemplate
from ... import hb, lifetime, loudness, state

FREE_SECONDS = 15.5


class VideoFit(VideoFitTemplate):
    """File > Fit to a video: a clip from this device, its cuts found and adjustable, the song's beats moved to meet them
    within what still sounds right, and the same picture written out with the song as its sound (HB.VideoFit, hb-video.js).
    Nothing is uploaded. Playing is free for every clip, and so is the finished video up to 15 seconds."""

    def __init__(self, page, **properties):
        super().__init__(**properties)
        self.page = page
        self.fit = hb.NULL
        self.clip: dict = {}
        self.locked = bool(lifetime.badge())
        secs = page.fresh().get("sections") or []
        self.from_drop.items = [(x["name"], x["id"]) for x in secs]
        self.from_drop.selected_value = secs[0]["id"] if secs else None
        self.loud_drop.items = loudness.items(self.locked)
        self.loud_drop.selected_value = "mix"
        self.error_label.visible = False
        state.live(self.say_label)
        state.live(self.error_label, urgent=True)
        self._steps()

    def _steps(self):
        on = bool(self.clip)
        self.empty_box.visible, self.work_box.visible = not on, on
        self.save_button.visible = self.times_button.visible = on
        self.drop_button.enabled = False

    @handle("", "show")
    def form_show(self, **event_args):
        if self.fit is None:
            self.fit = anvil.js.new(hb.HB.VideoFit, self.page.st, self.dom_nodes["video"], self.dom_nodes["strip"], anvil.js.report_exceptions(self._heard))
            window.HB_FIT = self.fit  # tests reach the video tool here

    @handle("", "hide")
    def form_hide(self, **event_args):
        if self.fit is not None:
            self.fit.destroy()
            self.fit = hb.NULL
            window.HB_FIT = None

    def _error(self, text):
        self.error_label.text = text or ""
        self.error_label.visible = bool(text)

    def _busy(self, on):
        for b in (self.play_button, self.add_button, self.save_button, self.other_button, self.times_button):
            b.enabled = not on

    def _heard(self, text, *a):
        x = json.loads(text)
        if "step" in x:
            self.say_label.text = "Looking for cuts... %d%%" % x["step"]
        elif "mix" in x:
            self.say_label.text = "Mixing the song... %d%%" % x["mix"]
        elif x.get("write"):
            self.say_label.text = "Writing the video..."
        elif x.get("played"):
            self._playing(False)
        if "sel" in x:
            s = x["sel"]
            self.drop_button.enabled = bool(s)
            if s and not x.get("changed"):
                self.say_label.text = "Cut %d at %.2f s. Drag it, or move it with the arrow keys." % (s["n"], s["t"])
        if x.get("changed"):
            self._plan()

    def _pick(self):
        self._error("")
        got = str(self.fit.pick() or "")
        if got:
            self.opened(got)

    def opened(self, text):
        r = json.loads(text)
        if not r.get("ok"):
            self.clip = {}
            self._steps()
            self._error(r.get("error"))
            return
        self.clip = r
        self._error("")
        self._steps()
        self._busy(True)
        try:
            f = json.loads(str(self.fit.find()))
        finally:
            self._busy(False)
        if not f.get("ok") and f.get("error"):
            self._error(f["error"])
        self._plan()

    @handle("pick_button", "click")
    def pick_button_click(self, **event_args):
        self._pick()

    @handle("other_button", "click")
    def other_button_click(self, **event_args):
        self._pick()

    def _plan(self):
        if self.fit is None or not self.clip:
            return
        p = json.loads(str(self.fit.plan(hb.js({"section": self.from_drop.selected_value, "stretch": bool(self.stretch_box.checked)}))))
        if not p.get("ok"):
            return
        n = p["cuts"]
        if not n:
            text = "No cuts found, so the song keeps its own tempo and ends with the clip. Add a cut where something happens."
        elif p["on"] == n:
            text = "%s on a beat." % ("The cut lands" if n == 1 else "All %d cuts land" % n)
        else:
            text = "%d of %d cuts land on a beat. The striped ones would need the tempo to bend too far to sound right." % (p["on"], n)
        if p["least"] or p["most"]:
            text += " The tempo moves between %+.1f%% and %+.1f%%." % (p["least"], p["most"])
        self.say_label.text = text + " Last chord at %.1f s of %.1f s." % (p["end"], p["seconds"])
        self.keep_label.text = ("Your clip's own sound is left out of the new video. " if self.clip.get("sound") else "") + (
            "The download is free up to 15 seconds; longer clips need the one-time unlock." if self.locked and self.clip["seconds"] > FREE_SECONDS else "The picture isn't re-made, so it keeps its quality.")

    def _playing(self, on):
        self.play_button.text = "Stop" if on else "Play with the song"
        self.play_button.role = ["btn", "btn-primary", "ic-stop" if on else "ic-play"]

    @handle("play_button", "click")
    def play_button_click(self, **event_args):
        self._error("")
        self.play_button.enabled = False
        try:
            got = str(self.fit.play() or "")
        finally:
            self.play_button.enabled = True
        r = json.loads(got) if got else {}
        self._playing(bool(r.get("ok")))
        self._plan()
        if r.get("error"):
            self._error(r["error"])

    @handle("add_button", "click")
    def add_button_click(self, **event_args):
        if self.fit.addCut():
            self._plan()
        else:
            state.toast("There is a cut here already, or it's too close to the start or the end.")

    @handle("drop_button", "click")
    def drop_button_click(self, **event_args):
        self.fit.dropCut()

    @handle("from_drop", "change")
    def from_drop_change(self, **event_args):
        self.fit.halt()
        self._playing(False)
        self._plan()

    @handle("stretch_box", "change")
    def stretch_box_change(self, **event_args):
        self.from_drop_change()

    @handle("loud_drop", "change")
    def loud_drop_change(self, **event_args):
        if self.loud_drop.selected_value != "mix" and not lifetime.gate("Loudness for a platform"):
            self.loud_drop.selected_value = "mix"

    @handle("times_button", "click")
    def times_button_click(self, **event_args):
        try:
            window.navigator.clipboard.writeText(self.fit.beatTimes())
            state.toast("Copied: the second of every beat, for your video app.", "ok")
        except Exception as e:
            print("beat times: %r" % (e,))
            state.toast("The browser didn't allow copying.", "error")

    @handle("save_button", "click")
    def save_button_click(self, **event_args):
        if self.clip.get("seconds", 0) > FREE_SECONDS and not lifetime.gate("A video longer than 15 seconds"):
            return
        self._error("")
        self._playing(False)
        self._busy(True)
        try:
            r = json.loads(str(self.fit.save(hb.js(loudness.options(self.loud_drop.selected_value)))))
        finally:
            self._busy(False)
        if r.get("ok"):
            self.say_label.text = "%s is in your downloads (%s MB, %s sound)." % (r["name"], r["mb"], r["kind"])
        else:
            self._error(r.get("error") or "The video could not be written.")

    @handle("cancel_button", "click")
    def cancel_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
