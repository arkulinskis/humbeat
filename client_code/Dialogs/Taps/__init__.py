import json

import anvil.js
from anvil import *
from anvil.js import window

from ._anvil_designer import TapsTemplate
from ... import hb, state

GRIDS = [("16th notes", 0.25), ("8th notes", 0.5), ("Quarter notes", 1.0), ("Triplets", 1 / 3)]
KEYS = {"f": "kick", "j": "snare", "k": "hat"}
NAMES = {"kick": "kick", "snare": "snare", "hat": "hi-hat"}


class Taps(TapsTemplate):
    """Record > Tap the drums: teach three table sounds (four taps each), tap a beat through the microphone, or on the pads
    or the keys F, J and K; then tidy the timing by as much as you like and move any hit to another drum (HB.Taps, hb-tools.js)."""

    def __init__(self, page, **properties):
        super().__init__(**properties)
        self.page = page
        self.st = page.st
        self.taps = anvil.js.new(hb.HB.Taps, self.st, {"on": anvil.js.report_exceptions(self._heard)})
        self.taught: dict = {}
        self.grid_drop.items = GRIDS
        self.grid_drop.selected_value = 0.25
        self.kit_drop.items = [(k["name"], k["id"]) for k in hb.kits()]
        self.kit_drop.selected_value = "acoustic"
        self.tidy_slider.set_quiet(0.8)
        self.tidy = 0.8
        self.replace_button.visible = (page.s.get("track") or {}).get("kind") == "drums"
        state.live(self.teach_label)
        self.pad_nodes = {"kick": self.dom_nodes["p_kick"], "snare": self.dom_nodes["p_snare"], "hat": self.dom_nodes["p_hat"]}
        for node in self.pad_nodes.values():
            node.addEventListener("pointerdown", anvil.js.report_exceptions(self._pad))
        self._key = anvil.js.report_exceptions(self._on_key)
        self._step("start")

    def _step(self, name):
        self.step_teach.visible = self.step_ready.visible = name == "start"
        self.step_rec.visible = name == "rec"
        self.step_done.visible = name == "done"
        self.mic_button.enabled = True
        self.mic_button.text = "Tap on the table" if len(self.taught) == 3 else "Tap without teaching"

    @handle("", "show")
    def form_show(self, **event_args):
        window.document.addEventListener("keydown", self._key)
        state.set_control_attr(self.kit_drop, "aria-label", "Drum kit")
        state.set_control_attr(self.grid_drop, "aria-label", "Snap to")

    @handle("", "hide")
    def form_hide(self, **event_args):
        window.document.removeEventListener("keydown", self._key)
        if self.st._rec:
            self.st.humStop()
        self.taps.destroy()

    # ------------------------------------------------------------ teach
    def _heard(self, text, *a):
        x = json.loads(text)
        if x.get("error"):
            self.teach_label.text = x["error"]
            self._labels()
        elif x.get("teach"):
            lane = x["teach"]
            left = 4 - int(x.get("n") or 0)
            getattr(self, lane + "_label").text = "%d of 4" % (4 - left)
            self.teach_label.text = "No more taps came through. Try again, a bit louder." if x.get("late") else "Listening: %s." % state.plural(left, "more tap", "more taps")
        elif x.get("taught"):
            self.taught[x["taught"]] = True
            if x.get("mix"):
                self.teach_label.text = "The %s sound nearly the same. Teach one of them again with a different part of your hand, or go on: you can move any hit afterwards." % x["mix"].replace("hat", "hi-hat")
            elif x.get("all"):
                self.teach_label.text = "Humbeat knows your three sounds. Tap your beat."
            else:
                self.teach_label.text = "Got the %s." % NAMES[x["taught"]]
            self._labels()

    def _labels(self):
        for lane in NAMES:
            on = lane in self.taught
            getattr(self, lane + "_label").text = "Ready" if on else ""
            getattr(self, lane + "_button").text = ("Teach it again" if on else "Teach the " + NAMES[lane])
        self._step("start")

    def _teach(self, lane):
        self.taught.pop(lane, None)
        getattr(self, lane + "_label").text = "0 of 4"
        self.teach_label.text = "Listening for four taps of your %s." % NAMES[lane]
        self.taps.teach(lane)

    @handle("kick_button", "click")
    def kick_button_click(self, **event_args):
        self._teach("kick")

    @handle("snare_button", "click")
    def snare_button_click(self, **event_args):
        self._teach("snare")

    @handle("hat_button", "click")
    def hat_button_click(self, **event_args):
        self._teach("hat")

    # ------------------------------------------------------------ tap
    def _start(self, mic):
        self.mic = mic
        if not self.taps.start(mic, bool(self.song_box.checked)):
            state.toast("Humbeat couldn't use your microphone. Allow it in the browser's address bar, or tap on the screen.", "error")
            return
        self.pads.visible = not mic
        self._step("rec")
        self.rec_label.text = "Get ready..."
        self.tick.interval = 0.2
        state.focus(self.stop_button)

    @handle("mic_button", "click")
    def mic_button_click(self, **event_args):
        self._start(True)

    @handle("pad_button", "click")
    def pad_button_click(self, **event_args):
        self._start(False)

    def _pad(self, event):
        event.preventDefault()
        self.taps.hit(event.currentTarget.getAttribute("data-lane"), self.kit_drop.selected_value, event.timeStamp)

    def _on_key(self, event):
        lane = KEYS.get(str(event.key).lower())
        if lane and self.step_rec.visible and not self.mic and not event.repeat:
            event.preventDefault()
            self.taps.hit(lane, self.kit_drop.selected_value, event.timeStamp)
            self.pad_nodes[lane].classList.add("hit")
            window.setTimeout(lambda: self.pad_nodes[lane].classList.remove("hit"), 90)

    @handle("tick", "tick")
    def tick_tick(self, **event_args):
        n = hb.HB.audio.counting()
        self.rec_label.text = "Count-in: %d" % n if n else "Tap!"

    @handle("stop_button", "click")
    def stop_button_click(self, **event_args):
        self.tick.interval = 0
        if not self.st.humStop():
            self._step("start")
            return
        self._step("done")
        self._result()

    # ------------------------------------------------------------ the beat
    def _result(self, *a):
        r = json.loads(self.st.humResult(json.dumps({"grid": self.grid_drop.selected_value, "tidy": self.tidy})))
        empty = not r.get("count")
        if empty:
            self.result_label.text = "No taps came through. Try again closer to the microphone, or use the pads."
        else:
            self.result_label.text = "%s, %s and %s over %s. Your taps were %d ms off the beat on average.%s" % (
                state.plural(r["kicks"], "kick"), state.plural(r["snares"], "snare"), state.plural(r["hats"], "hi-hat"), state.plural(int(r["beats"] // 4) or 1, "bar"), r["off"],
                " %s with a dashed edge could be another drum: press one to change it." % state.plural(r["unsure"], "hit") if r.get("unsure") else "")
        self.st.tapGrid(self.dom_nodes["grid"], anvil.js.report_exceptions(self._result))
        for b in (self.use_button, self.replace_button, self.listen_button):
            b.enabled = not empty

    @handle("tidy_slider", "change")
    def tidy_slider_change(self, value, final, **event_args):
        self.tidy = value
        self._result()

    @handle("grid_drop", "change")
    def grid_drop_change(self, **event_args):
        self._result()

    @handle("kit_drop", "change")
    def kit_drop_change(self, **event_args):
        hb.HB.quiet()
        self.st.tapHear(self.kit_drop.selected_value)

    @handle("listen_button", "click")
    def listen_button_click(self, **event_args):
        self.st.tapHear(self.kit_drop.selected_value)

    @handle("again_button", "click")
    def again_button_click(self, **event_args):
        self._step("start")

    @handle("cancel_button", "click")
    def cancel_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)

    def _use(self, mode):
        if self.st.humUse(hb.js({"inst": self.kit_drop.selected_value, "mode": mode})):
            self.page.status("Your beat is in the song. Every hit is on the drum grid below, to move or remove.")
            self.raise_event("x-close-alert", value=True)

    @handle("use_button", "click")
    def use_button_click(self, **event_args):
        self._use("new")

    @handle("replace_button", "click")
    def replace_button_click(self, **event_args):
        self._use("replace")
