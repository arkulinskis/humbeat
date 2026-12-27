import json

import anvil.js
from anvil import *
from anvil.js import window

from ._anvil_designer import TodayTemplate
from ... import hb, proof_text, router, state


class Today(TodayTemplate):
    """#today, #today/<date>: the loop of the day, worked out from the visitor's own date by HB.dsp.daily (nothing runs in the
    background and nobody gets a message). The last seven days stay open. "Finish it" -> #studio/today/<date>."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        now = hb.today()
        date = args[0] if args else now
        d = hb.daily(date) if date <= now else None
        if d is None:
            date, d = now, hb.daily(now)
        self.day = d
        self.rel = hb.NULL
        state.heading(self.title_label, 1)
        self.title_label.text = "Loop of the day" if date == now else "The loop of %s" % proof_text.day(date)
        self.facts_label.text = "%s, %d BPM, eight bars, %d seconds. %s" % (d["name"], d["bpm"], d["seconds"], proof_text.day(date) if date == now else "")
        self.ask_label.text = d["ask"]
        state.set_attr(self.start_link, "href", router.href("studio", "today", date))
        rows = []
        for back in range(7):
            x = hb.today(back)
            rows.append('<li><a href="%s"%s><b>%s</b> %s</a></li>' % (router.href("today", x), ' aria-current="page"' if x == date else "",
                                                                        "Today" if not back else state.short_date(x), window.UI.esc(hb.daily(x)["name"])))
        self.dom_nodes["days"].innerHTML = "".join(rows)

    @handle("", "show")
    def form_show(self, **event_args):
        if self.rel is None:
            self.rel = hb.HB.reliefDemo(self.dom_nodes["relief_node"], hb.js({"doc": self.day["doc"]}), anvil.js.report_exceptions(self._changed))

    def leave(self):
        if self.rel is not None:
            self.rel.dispose()
            self.rel = hb.NULL

    def _changed(self, text, *a):
        on = json.loads(text).get("mode") == "play"
        self.play_button.text = "Stop" if on else "Play the loop"
        self.play_button.role = ["btn", "btn-lg", "ic-stop" if on else "ic-play"]

    @handle("play_button", "click")
    def play_button_click(self, **event_args):
        if self.rel is not None:
            self.rel.toggle()
