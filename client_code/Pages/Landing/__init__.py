import json

import anvil.js
from anvil import *

from ._anvil_designer import LandingTemplate
from ... import hb, lifetime, state

DEMOS = ["storypop", "metal", "lofi", "house", "afrobeats"]

# The app's video on the Addanapp YouTube channel (APP_MAKER/youtube/manifest.json), shown in the Watch section.
YT_VIDEO = "7pLf6RSNuMA"
# The step-by-step how-to video (APP_MAKER/youtube/watch_both.py), the second frame in the Watch section.
YT_HOWTO = "LB206jsTcSw"


class Landing(LandingTemplate):
    """#landing (Persuade): an example song as a 3D relief you can play, jump around in and hear in other styles
    (HB.reliefDemo in hb-nd.js), how it works, singing together, the styles with the rolling covers
    (Components/CoverRoll), the voice menu, the price (only while the lifetime gate is on), questions, the videos.
    Static copy lives in the template."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        me = state.me()
        self.guest_cta.visible = not me
        self.member_cta.visible = bool(me)
        self.faq_paid.visible = lifetime.gate_on()
        self.price_box.visible = lifetime.gate_on() and not lifetime.unlocked()
        self.demo = hb.NULL
        self._demo_text(DEMOS[0], False)
        self.dom_nodes["yt_cover"].addEventListener("click", self._play)
        self.dom_nodes["yt_cover_howto"].addEventListener("click", self._play_howto)

    # ------------------------------------------------------------ the example song
    @handle("", "show")
    def form_show(self, **event_args):
        if self.demo is None:
            hb.HB.whenSeen(self.dom_nodes["demo_after"], anvil.js.report_exceptions(self._rescue))
            self.demo = hb.HB.reliefDemo(self.dom_nodes["demo_node"], {"genre": DEMOS[0], "dark": True, "change": anvil.js.report_exceptions(self._demo_changed)})

    def _rescue(self, *a):
        """The hum editor with an example tune, worked out only when somebody scrolls that far."""
        self.rescue.open(lambda canvas, change: anvil.js.new(hb.HB.NoteLine, canvas, hb.HB.exampleHum(), change))

    def leave(self):
        if self.demo is not None:
            self.demo.dispose()
            self.demo = hb.NULL

    def _demo_text(self, gid, on):
        g = hb.genre(gid)
        self.demo_gid = gid
        self.demo_label.text = "Example song in %s. Click any part to jump there." % g["name"]
        self.demo_button.text = "Stop" if on else "Play the example"
        self.demo_button.role = ["btn", "btn-primary", "btn-lg", "demo-play", "ic-stop" if on else "ic-play"]
        for k in DEMOS:
            state.set_attr(getattr(self, "d_" + k), "aria-pressed", "true" if k == gid else "false")

    def _demo_changed(self, text, *a):
        self._demo_text(self.demo_gid, json.loads(text).get("mode") == "play")

    @handle("demo_button", "click")
    def demo_button_click(self, **event_args):
        if self.demo is not None:
            self.demo.toggle()

    def demo_style(self, event):
        gid = str(event.currentTarget.getAttribute("data-g"))
        if self.demo is not None:
            self._demo_text(gid, True)
            self.demo.set(gid, True)

    @handle("price_button", "click")
    def price_button_click(self, **event_args):
        lifetime.offer()

    def _play(self, event):
        """Swap the video's cover for YouTube's player (privacy-enhanced); nothing loads from YouTube before this click."""
        self.dom_nodes["yt_frame"].innerHTML = (
            '<iframe src="https://www.youtube-nocookie.com/embed/' + YT_VIDEO + '?autoplay=1&rel=0&playsinline=1" '
            'title="Humbeat video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen '
            'referrerpolicy="strict-origin-when-cross-origin"></iframe>')


    def _play_howto(self, event):
        """Swap the how-to video's cover for YouTube's player (privacy-enhanced); nothing loads from YouTube before this click."""
        self.dom_nodes["yt_frame_howto"].innerHTML = (
            '<iframe src="https://www.youtube-nocookie.com/embed/' + YT_HOWTO + '?autoplay=1&rel=0&playsinline=1" '
            'title="Humbeat how-to video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen '
            'referrerpolicy="strict-origin-when-cross-origin"></iframe>')