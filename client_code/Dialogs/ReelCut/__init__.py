import json

import anvil.js
from anvil import *

from ._anvil_designer import ReelCutTemplate
from ... import hb, lifetime, loudness, state

LENGTHS = (15, 30, 60)
FILES = {"mp3": {"format": "mp3", "kbps": 192}, "wav": {"format": "wav16"}}


class ReelCut(ReelCutTemplate):
    """File > 15, 30 or 60 seconds: a cut of exactly that length that ends on the last chord and never inside a word
    (HB.dsp.reelPlan, voiceCut; st.cutListen / cutExport in hb-tools.js). Listening is free at every length and so is the
    15 second file; 30 and 60 seconds and the loudness come with the one-time unlock."""

    def __init__(self, page, **properties):
        super().__init__(**properties)
        self.page = page
        self.st = page.st
        self.sec, self.file, self.playing = 15, "mp3", False
        secs = page.fresh().get("sections") or []
        self.from_drop.items = [(x["name"], x["id"]) for x in secs]
        best = [x["id"] for x in secs if x.get("kind") in ("chorus", "drop")]
        self.from_drop.selected_value = (best or [x["id"] for x in secs] or [None])[0]
        self.locked = bool(lifetime.badge())
        self.loud_drop.items = loudness.items(self.locked)
        self.loud_drop.selected_value = "mix"
        self.said = ""
        state.live(self.info_label)
        self._draw()

    @handle("", "show")
    def form_show(self, **event_args):
        state.set_control_attr(self.from_drop, "id", "rc-from")
        state.set_control_attr(self.loud_drop, "id", "rc-loud")

    @handle("", "hide")
    def form_hide(self, **event_args):
        hb.HB.quiet()

    def _draw(self):
        for n in LENGTHS:
            self._seg(getattr(self, "l_%d" % n), self.sec == n, self.locked and n > 15)
        for k in FILES:
            self._seg(getattr(self, "f_" + k), self.file == k, False)
        key = self.loud_drop.selected_value or "mix"
        self.info_label.text = self.said or ("" if key == "mix" else loudness.hint(key))
        self.src_link.visible = bool(loudness.url(key)) and not self.said
        state.set_attr(self.src_link, "href", loudness.url(key) or "#own")
        self.listen_button.text = "Stop" if self.playing else "Listen"
        self.listen_button.role = ["btn", "ic-stop" if self.playing else "ic-play"]

    def _seg(self, button, on, locked):
        button.role = ["seg"] + (["on"] if on else []) + (["ic-lock"] if locked else [])
        state.set_control_attr(button, "aria-pressed", "true" if on else "false")

    def _reset(self):
        hb.HB.quiet()
        self.playing, self.said = False, ""
        self._draw()

    def _len(self, n):
        self.sec = n
        self._reset()

    @handle("l_15", "click")
    def l_15_click(self, **event_args):
        self._len(15)

    @handle("l_30", "click")
    def l_30_click(self, **event_args):
        self._len(30)

    @handle("l_60", "click")
    def l_60_click(self, **event_args):
        self._len(60)

    @handle("f_mp3", "click")
    def f_mp3_click(self, **event_args):
        self.file = "mp3"
        self._draw()

    @handle("f_wav", "click")
    def f_wav_click(self, **event_args):
        self.file = "wav"
        self._draw()

    @handle("from_drop", "change")
    def from_drop_change(self, **event_args):
        self._reset()

    @handle("loud_drop", "change")
    def loud_drop_change(self, **event_args):
        if self.loud_drop.selected_value != "mix" and not lifetime.gate("Loudness for a platform"):
            self.loud_drop.selected_value = "mix"
        self.said = ""
        self._draw()

    def _ended(self, *a):
        self.playing = False
        self._draw()

    def _busy(self, on):
        self.go_button.enabled = self.listen_button.enabled = not on

    @handle("listen_button", "click")
    def listen_button_click(self, **event_args):
        if self.playing:
            hb.HB.quiet()
            self._ended()
            return
        self._busy(True)
        self.info_label.text = "Mixing the cut..."
        try:
            r = json.loads(str(self.st.cutListen(hb.js({"sec": self.sec, "section": self.from_drop.selected_value}), anvil.js.report_exceptions(self._ended))))
        finally:
            self._busy(False)
        if not r.get("ok"):
            self.said = r.get("error") or "The cut could not be made."
        else:
            self.playing = True
            words = "" if not r["sung"] else (" No word is cut off." if r["clean"] else " One sung line is longer than the cut, so it fades out. Another start may fit better.")
            self.said = "Exactly %d seconds: %s bars, the last chord at %s s, then it rings for %s s.%s" % (self.sec, ("%g" % r["bars"]), r["hit"], r["ring"], words)
        self._draw()

    @handle("go_button", "click")
    def go_button_click(self, **event_args):
        if self.sec > 15 and not lifetime.gate("Cuts of 30 and 60 seconds"):
            return
        hb.HB.quiet()
        self.playing = False
        self._busy(True)
        self.info_label.text = "Making the file..."
        try:
            o = dict(FILES[self.file], **loudness.options(self.loud_drop.selected_value), sec=self.sec, section=self.from_drop.selected_value)
            r = json.loads(str(self.st.cutExport(hb.js(o))))
        finally:
            self._busy(False)
        if r.get("ok"):
            self.raise_event("x-close-alert", value=True)
            return
        self.said = r.get("error") or "The file could not be made."
        self._draw()

    @handle("cancel_button", "click")
    def cancel_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
