import json

import anvil.js
import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import DuetTemplate
from ... import hb, router, state


class Duet(DuetTemplate):
    """#duet/<key>: a friend's song you were asked to sing on (Duets.py). Listen and record without an account; your takes
    stay in this browser (they survive a reload and signing up) until you send one, which needs a free account."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.key = args[0] if args else ""
        self.duet = hb.NULL
        self.rel = hb.NULL
        self.doc: dict = {}
        self.s: dict = {}
        self.sent: list = []
        self.note: dict = {}
        self.notice_box.visible = False
        self.status_label.visible = False
        self.takes_panel.add_event_handler("x-mine", self._mine)
        r: dict = {"error": "No invitation was named in the link."}
        if self.key:
            r = anvil.server.call("get_duet", self.key)
        self.main_box.visible, self.missing.visible = bool(r.get("ok")), not r.get("ok")
        if not r.get("ok"):
            self.missing_label.text = r.get("error") or ""
            return
        song: dict = r["song"]
        self.by = r["by"]
        state.heading(self.title_label, 1)
        self.title_label.text = 'Sing on "%s"' % song["title"]
        part = r["section_name"] or "the whole song, or any part you like"
        self.ask_label.text = "%s asks you to sing %s.%s" % (self.by, part, (' "%s"' % r["note"]) if r["note"] else "")
        self.kind, self.section, self.guide = r.get("kind") or "any", r["section"], r.get("guide") or {}
        self.line_box.visible = self.kind == "harmony" and bool(self.guide.get("notes"))
        self.words_field.visible = self.kind == "verse"
        if self.kind == "harmony":
            self.ask_label.text = "%s asks you to sing a harmony on %s. Follow the line below.%s" % (self.by, r["section_name"] or "the song", (' "%s"' % r["note"]) if r["note"] else "")
        elif self.kind == "verse":
            self.ask_label.text = "%s left %s open for you. Write the words, then sing them.%s" % (self.by, r["section_name"] or "a part", (' "%s"' % r["note"]) if r["note"] else "")
            state.set_control_attr(self.words_box, "maxlength", "4000")
            self.words_box.text = state.store_get("duetwords." + self.key, "")
        if r["own"]:
            self.ask_label.text = "This is your own invitation, the way your friend sees it."
        doc = hb.doc_from(song.get("doc"))
        doc["takes"] = dict(doc.get("takes") or {})
        for tid, t in (song.get("takes") or {}).items():
            doc["takes"][tid] = dict(doc["takes"].get(tid) or {}, key=t["key"], sec=t["sec"])
        self.doc, self.sent = doc, r["sent"]
        self.from_drop.items = [(x["name"], x["id"]) for x in doc.get("sections") or []]
        self.from_drop.selected_value = r["section"] or (doc["sections"][0]["id"] if doc.get("sections") else None)
        window.document.title = song["title"] + " · Humbeat"

    @handle("", "show")
    def form_show(self, **event_args):
        if self.doc and self.duet is None:
            hooks = {"change": self._changed, "status": self._status, "notice": self._notice}
            self.duet = hb.duet(self.doc, self.key, anvil.server.get_api_origin(), hooks)
            st = self.duet.st
            st.prompterOn = True
            st.mountPrompter(self.dom_nodes["prompter_node"])
            st.mountReadout(self.dom_nodes["time_node"], self.dom_nodes["meter_node"])
            if self.line_box.visible:
                st.followLine(self.dom_nodes["line_node"], hb.js(self.guide["notes"]))
            if self.words_box.text:
                self._words()
            self.rel = hb.HB.relief(self.dom_nodes["relief_node"], st)
            window.HB_STUDIO, window.HB_DUET = st, self.duet
            self._go()
            self._draw()

    def leave(self):
        if self.duet is not None:
            self.rel.dispose()
            self.duet.destroy()
            self.duet = hb.NULL
            window.HB_STUDIO = window.HB_DUET = None

    def _go(self):
        if self.from_drop.selected_value:
            self.duet.st.cmd("section", json.dumps({"id": self.from_drop.selected_value}))

    def _words(self):
        self.duet.st.cmd("lyrics", json.dumps({"id": self.section, "text": self.words_box.text or ""}))
        self.duet.st.prompter.draw()

    @handle("words_box", "change")
    def words_box_change(self, **event_args):
        state.store_set("duetwords." + self.key, self.words_box.text or "")
        if self.duet is not None:
            self._words()

    @handle("line_check", "change")
    def line_check_change(self, **event_args):
        self.duet.st.cmd("hearline", json.dumps({"on": bool(self.line_check.checked)}))

    @handle("from_drop", "change")
    def from_drop_change(self, **event_args):
        self._go()

    @handle("play_button", "click")
    def play_button_click(self, **event_args):
        if self.s.get("mode") == "idle":
            self._go()
        self.duet.st.cmd("play")

    @handle("rec_button", "click")
    def rec_button_click(self, **event_args):
        if self.s.get("mode") == "idle":
            self._go()
        self.duet.st.cmd("record")

    def _changed(self, text, *a):
        self.s = json.loads(text)
        mode = self.s.get("mode")
        self.play_button.text = "Stop" if mode == "play" else "Listen"
        self.play_button.role = ["btn", "btn-lg", "ic-stop" if mode == "play" else "ic-play"]
        self.play_button.enabled = mode != "rec"
        self.rec_button.text = "Stop recording" if mode == "rec" else "Record my voice"
        self.rec_button.role = ["btn", "btn-lg", "btn-primary", "ic-stop" if mode == "rec" else "ic-mic"]
        self._draw()

    def _status(self, text, kind="", *a):
        self.status_label.text = text or ""
        self.status_label.visible = bool(text)
        self.status_label.role = ["st-status"] + (["st-status-" + kind] if kind else [])

    def _notice(self, text, *a):
        n = json.loads(text) if text else None
        self.note = n or {}
        self.notice_box.visible = bool(n)
        if n:
            self.notice_label.text, self.notice_a.text, self.notice_b.text = n["text"], n["a"], n["b"]
            self.notice_b.visible = bool(n["b"])

    @handle("notice_a", "click")
    def notice_a_click(self, **event_args):
        self.duet.st.cmd("notice", '{"pick": "a"}')

    @handle("notice_b", "click")
    def notice_b_click(self, **event_args):
        self.duet.st.cmd("notice", '{"pick": "b"}')

    # ------------------------------------------------------------ takes
    def _draw(self):
        if self.duet is None:
            return
        items = json.loads(str(self.duet.list()))
        items += [{"id": t["id"], "remote": True, "sec": t["seconds"], "used": t["status"] == "used"} for t in self.sent]
        if items != self.takes_panel.items:
            self.takes_panel.items = items
        self.takes_label.visible = not items

    def _mine(self, action=None, item=None, **event_args):
        if item is None:
            return
        if action == "pick":
            self.duet.pick(item["id"])
        elif action == "drop":
            if confirm("It's only on this device, so it's gone for good.", title="Delete this take?", buttons=[("Cancel", False), ("Delete", True)], role="app-dialog"):
                self.duet.remove(item["id"])
        elif action == "back":
            if confirm("%s can't play it any more, also if it was already added to the song. A file they downloaded can't be taken back." % self.by,
                       title="Take this recording back?", buttons=[("Cancel", False), ("Take it back", True)], role="app-dialog") and state.call("take_back_duet", item["id"]):
                self.sent = [t for t in self.sent if t["id"] != item["id"]]
        else:
            self._send(item)
        self._draw()

    def _send(self, item):
        if not state.me():
            state.toast("A free account sends it, so %s knows who sang. Your take waits here." % self.by)
            router.remember_after(router.href("duet", self.key))
            router.go("auth", "signup")
            return
        if not confirm("%s gets this recording%s and may use it in the song and share it. You can take it back here at any time." % (self.by, " and your words" if self.kind == "verse" and (self.words_box.text or "").strip() else ""),
                       title="Send your take?", buttons=[("Not yet", False), ("Send it", True)], role="app-dialog"):
            return
        blob = self.duet.blob(item["id"])
        if not blob:
            state.toast("The recording isn't loaded yet. Try again in a moment.", "error")
            return
        r = state.call("send_duet_take", self.key, item["id"], anvil.js.to_media(blob), item["total"], item["start"], item["offset"], "",
                       (self.words_box.text or "").strip() if self.kind == "verse" else "")
        if r:
            self.duet.markSent(item["id"])
            state.toast("Sent to %s." % self.by, "ok")
            d = anvil.server.call_s("get_duet", self.key)
            if d.get("ok"):
                self.sent = d["sent"]
