import json
from time import sleep

import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import SingWithMeTemplate
from ... import hb, lifetime, router, state

NEW = "+new"


KINDS = [("Anything they like", "any"), ("A harmony to my tune", "harmony"), ("Their own verse", "verse")]
LINES = [("A third above", "third"), ("A fifth above", "fifth"), ("A sixth above", "sixth"), ("A third below", "below")]
KIND_HINT = {"any": "",
             "harmony": "Humbeat works out the harmony from your tune. Your friend sees it scroll by, hears it on a flute, and sings along. If you move sections later, make a new link.",
             "verse": "Your friend writes the words and sings them in that part. The words come to you with the take, under their name."}


class SingWithMe(SingWithMeTemplate):
    """Record > Sing with me (Duets.py): make and close invitation links, hear the takes friends sent, add them to the song."""

    def __init__(self, page=None, **properties):
        self.page = page if page is not None else hb.NULL
        super().__init__(**properties)
        self.kind_drop.items = KINDS
        self.kind_drop.selected_value = "any"
        self.line_drop.items = LINES
        self.line_drop.selected_value = "third"
        self._parts()
        state.set_control_attr(self.note_box, "maxlength", "300")
        self.links_panel.add_event_handler("x-invite", self._invite)
        self.takes_panel.add_event_handler("x-take", self._take)
        self.sound = anvil.js.new(window.Audio)
        self.playing = None
        self.api = str(anvil.server.get_api_origin())
        self._show(state.call("list_duets", self.page.song_id))

    def _show(self, r):
        self.make_button.enabled = bool(r) or self.make_button.enabled
        if not r:
            self.takes_box.visible = False
            return
        base = window.location.href.split("#")[0].split("?")[0]
        self.links_panel.items = [dict(x, url=base + router.href("duet", x["key"])) for x in r["links"]]
        self.takes = r["takes"]
        self._show_takes()

    def _show_takes(self):
        self.takes_box.visible = bool(self.takes)
        self.takes_panel.items = [dict(t, playing=t["id"] == self.playing) for t in self.takes]

    def _parts(self):
        """The places that fit the kind of invitation; an open verse can also be a new one."""
        kind = self.kind_drop.selected_value
        secs = self.page.fresh().get("sections") or []
        named = [(x["name"], x["id"]) for x in secs]
        if kind == "verse":
            self.part_drop.items = named + [("A new verse", NEW)]
            free = [x["id"] for x in secs if x.get("kind") == "verse"][1:]
            self.part_drop.selected_value = free[0] if free else NEW
        else:
            self.part_drop.items = [("The whole song", "")] + [("Only " + n, i) for n, i in named]
            self.part_drop.selected_value = ""
        self.line_field.visible = kind == "harmony"
        self.kind_label.text = KIND_HINT[kind]
        self.kind_label.visible = bool(KIND_HINT[kind])

    @handle("kind_drop", "change")
    def kind_drop_change(self, **event_args):
        self._parts()

    def _new_verse(self):
        """An empty verse before the ending, saved before the invitation points at it. -> its id"""
        secs = self.page.fresh().get("sections") or []
        body = [x["id"] for x in secs if x.get("kind") != "outro"] or [x["id"] for x in secs]
        sid = json.loads(self.page.cmd("newsection", kind="verse", after=body[-1]) or "{}").get("id")
        self.page.st.flush()
        for _ in range(60):
            if self.page.st.idle():
                break
            sleep(0.25)
        return sid

    @handle("make_button", "click")
    def make_button_click(self, **event_args):
        kind, part, guide = self.kind_drop.selected_value, self.part_drop.selected_value or "", None
        if kind == "harmony":
            guide = json.loads(self.page.cmd("guide", section=part, kind=self.line_drop.selected_value) or "{}")
            if not guide.get("ok"):
                state.toast(guide.get("error") or "There is no tune to make a harmony to yet.", "error")
                return
        if part == NEW:
            part = self._new_verse()
            if not part:
                state.toast("The song has no room for another section.", "error")
                return
        r = anvil.server.call("create_duet", self.page.song_id, part, self.note_box.text or "", kind, guide)
        if part and r.get("ok"):
            self._parts()
        if not r.get("ok"):
            if r.get("full") and lifetime.gate_on() and not lifetime.unlocked():
                lifetime.offer("More open invitations")
            else:
                state.toast(r.get("error") or "That didn't work.", "error")
            return
        self.note_box.text = ""
        self._show(r)
        state.toast("Your link is ready. Copy it and send it to your friend.", "ok")

    def _invite(self, item=None, **event_args):
        if item and state.call("close_duet", item["id"]):
            self._show(state.call("list_duets", self.page.song_id))

    def _take(self, action=None, item=None, **event_args):
        if item is None:
            return
        if action == "hear":
            self.sound.pause()
            if self.playing == item["id"]:
                self.playing = None
            else:
                self.playing = item["id"]
                self.sound.src = self.api + "/take/" + item["key"]
                try:
                    self.sound.play()
                except Exception as e:
                    print("friend take: %r" % (e,))
                    self.playing = None
                    state.toast("That recording couldn't be played. Your friend may have taken it back.", "error")
            self._show_takes()
        elif action == "add":
            self.sound.pause()
            r = state.call("use_duet_take", item["id"])
            if not r:
                return
            done = json.loads(self.page.cmd("friendtake", **r["take"]) or "{}").get("ok")
            state.toast("%s is in the song, on its own voice track." % r["take"]["by"] if done else "That take is already in the song.", "ok")
            self.raise_event("x-close-alert", value=True)
        elif action == "drop":
            if confirm("The recording leaves this list. If you added it to the song, it stays in the song.", title="Remove this take?",
                       buttons=[("Cancel", False), ("Remove", True)], role="app-dialog") and state.call("drop_duet_take", item["id"]):
                self._show(state.call("list_duets", self.page.song_id))

    @handle("", "hide")
    def form_hide(self, **event_args):
        self.sound.pause()

    @handle("done_button", "click")
    def done_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
