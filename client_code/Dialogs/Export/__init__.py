from anvil import *

from ._anvil_designer import ExportTemplate
from ... import lifetime, state

FILES = {"mp3": {"format": "mp3", "kbps": 192}, "wav": {"format": "wav16"}, "mp3hq": {"format": "mp3", "kbps": 320}, "wavhq": {"format": "wav24"}}
FILE_HINT = {"mp3": "192 kbps: small enough to send to anyone.", "wav": "CD quality, for any music app or video editor.",
             "mp3hq": "320 kbps, the best an MP3 can be.", "wavhq": "24-bit, what a distributor or a mixing engineer asks for."}
LOUD = {"mix": 0, "stream": -14, "loud": -10}
LOUD_HINT = {"mix": "The volume you hear in the studio.", "stream": "Set to -14 LUFS, the level streaming services play at, so nobody turns it down.",
             "loud": "Set to -10 LUFS, for a car or a party. Peaks are held under -1 dB."}
PAID_FILES, PAID_LOUD = ("mp3hq", "wavhq"), ("stream", "loud")


class Export(ExportTemplate):
    """File > MP3 or WAV. MP3 192 and WAV 16-bit of the whole song are free; best quality, loudness and a single section
    are part of the one-time unlock. The file is made in the browser. Closes with the studio's export options, or None."""

    def __init__(self, sections=(), **properties):
        super().__init__(**properties)
        self.file, self.loud = "mp3", "mix"
        locked = bool(lifetime.badge())
        mark = " (unlock)" if locked else ""
        self.part_drop.items = [("The whole song", "")] + [("Only %s%s" % (s["name"], mark), s["id"]) for s in sections]
        self.part_drop.selected_value = ""
        state.set_control_attr(self.part_drop, "id", "xp-part")
        self.locked = locked
        self._draw()

    def _draw(self):
        for name in FILES:
            self._seg(getattr(self, "f_" + name), self.file == name, self.locked and name in PAID_FILES)
        for name in LOUD:
            self._seg(getattr(self, "l_" + name), self.loud == name, self.locked and name in PAID_LOUD)
        self.hint_label.text = FILE_HINT[self.file] + " " + LOUD_HINT[self.loud]

    def _seg(self, button, on, locked):
        button.role = ["seg"] + (["on"] if on else []) + (["ic-lock"] if locked else [])
        state.set_control_attr(button, "aria-pressed", "true" if on else "false")

    def _pick(self, what, value, paid):
        if value in paid and not lifetime.gate("Release-quality export"):
            return
        setattr(self, what, value)
        self._draw()

    @handle("f_mp3", "click")
    def f_mp3_click(self, **event_args):
        self._pick("file", "mp3", PAID_FILES)

    @handle("f_wav", "click")
    def f_wav_click(self, **event_args):
        self._pick("file", "wav", PAID_FILES)

    @handle("f_mp3hq", "click")
    def f_mp3hq_click(self, **event_args):
        self._pick("file", "mp3hq", PAID_FILES)

    @handle("f_wavhq", "click")
    def f_wavhq_click(self, **event_args):
        self._pick("file", "wavhq", PAID_FILES)

    @handle("l_mix", "click")
    def l_mix_click(self, **event_args):
        self._pick("loud", "mix", PAID_LOUD)

    @handle("l_stream", "click")
    def l_stream_click(self, **event_args):
        self._pick("loud", "stream", PAID_LOUD)

    @handle("l_loud", "click")
    def l_loud_click(self, **event_args):
        self._pick("loud", "loud", PAID_LOUD)

    @handle("part_drop", "change")
    def part_drop_change(self, **event_args):
        if self.part_drop.selected_value and not lifetime.gate("Exporting one section"):
            self.part_drop.selected_value = ""

    @handle("cancel_button", "click")
    def cancel_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)

    @handle("go_button", "click")
    def go_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=dict(FILES[self.file], target=LOUD[self.loud], section=self.part_drop.selected_value or ""))
