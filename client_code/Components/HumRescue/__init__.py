import json

import anvil.js
from anvil import *

from ._anvil_designer import HumRescueTemplate
from ... import hb, state


class HumRescue(HumRescueTemplate):
    """Rescue my hum: the hummed pitch line with the notes on it (HB.NoteLine in hb-tools.js draws and edits). Guessed notes are
    marked; every change can be undone. open(make) with make(canvas, change) -> HB.NoteLine; again(notes) after a new detection."""

    def __init__(self, **properties):
        self.line = hb.NULL
        super().__init__(**properties)
        self.acts.visible = False
        state.live(self.sum_label)

    def open(self, make):
        self.close()
        self.line = make(self.dom_nodes["cv"], anvil.js.report_exceptions(self._changed))
        self._changed()

    def again(self, notes):
        """The same hum listened to with other settings: one step of undo."""
        if self.line is not None:
            self.line.keep()
            self.line.set(notes)

    def redraw(self):
        if self.line is not None:
            self.line.draw()
            self._changed()

    def close(self):
        if self.line is not None:
            self.line.destroy()
            self.line = hb.NULL

    @handle("", "hide")
    def form_hide(self, **event_args):
        self.close()

    def _changed(self, *a):
        if self.line is None:
            return
        s = json.loads(str(self.line.state()))
        n = s["note"]
        self.sum_label.text = "%s · %s" % (state.plural(s["count"], "note"), "every note is clear" if not s["guessed"] else
                                           "%d to check: Humbeat guessed %s" % (s["guessed"], "it" if s["guessed"] == 1 else "them"))
        self.guess_button.visible = bool(s["guessed"])
        self.undo_button.enabled = bool(s["canUndo"])
        on = s["playing"]
        for b, key, text, icon in ((self.tune_button, "tune", "Play the notes", "ic-play"), (self.hum_button, "tune-hum", "Play my hum", "ic-hum"),
                                   (self.both_button, "tune-both", "Both together", "ic-layers")):
            b.text = "Stop" if on == key else text
            b.role = ["btn", "btn-sm", "ic-stop" if on == key else icon]
        self.acts.visible = bool(n)
        if not n:
            self.note_label.text = "Tap a note to change it, or drag it up and down. Drag its right end to make it longer."
            return
        bits = ["%s, %s" % (n["name"], state.plural(n["beats"], "beat"))]
        if n["sung"]:
            bits.append("you hummed %s" % n["sung"])
        if not n["inKey"]:
            bits.append("outside %s" % s["keyName"])
        self.note_label.text = " · ".join(bits) + (". " + ". ".join(n["why"]) + "." if n["why"] else ".")
        self.ok_button.visible = bool(n["why"])
        self.key_button.enabled = not n["inKey"]

    @handle("tune_button", "click")
    def tune_button_click(self, **event_args):
        self._act("tune")

    @handle("hum_button", "click")
    def hum_button_click(self, **event_args):
        self._act("tune-hum")

    @handle("both_button", "click")
    def both_button_click(self, **event_args):
        self._act("tune-both")

    @handle("guess_button", "click")
    def guess_button_click(self, **event_args):
        self._act("guess")

    @handle("undo_button", "click")
    def undo_button_click(self, **event_args):
        self._act("undo")

    @handle("down_button", "click")
    def down_button_click(self, **event_args):
        self._act("down")

    @handle("up_button", "click")
    def up_button_click(self, **event_args):
        self._act("up")

    @handle("shorter_button", "click")
    def shorter_button_click(self, **event_args):
        self._act("shorter")

    @handle("longer_button", "click")
    def longer_button_click(self, **event_args):
        self._act("longer")

    @handle("octdown_button", "click")
    def octdown_button_click(self, **event_args):
        self._act("octdown")

    @handle("octup_button", "click")
    def octup_button_click(self, **event_args):
        self._act("octup")

    @handle("key_button", "click")
    def key_button_click(self, **event_args):
        self._act("key")

    @handle("ok_button", "click")
    def ok_button_click(self, **event_args):
        self._act("ok")

    @handle("del_button", "click")
    def del_button_click(self, **event_args):
        self._act("delete")

    def _act(self, what):
        if self.line is not None:
            self.line.act(what)
