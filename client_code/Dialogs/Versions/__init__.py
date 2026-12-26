import json

import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import VersionsTemplate
from ... import hb, lifetime, state


class Versions(VersionsTemplate):
    """File > Versions: keep the song under a name, go back to an earlier state. Members' versions are on the server
    (Versions.py), a visitor's in this browser (hb-safe.js). Closes with {doc: json text, name} to restore, or None."""

    def __init__(self, page=None, **properties):
        self.page = page if page is not None else hb.NULL
        super().__init__(**properties)
        self.guest = bool(self.page.guest)
        state.set_control_attr(self.name_box, "maxlength", "60")
        self.rows.add_event_handler("x-version", self._act)
        self._load()

    def _load(self):
        if self.guest:
            items = json.loads(str(window.HB.safe.versions()))
            self.count_label.text = "Kept in this browser (the newest 12). With a free account they are kept on the server."
        else:
            r = state.call("list_versions", self.page.song_id)
            if not r:
                self.rows.items, self.empty_label.visible, self.count_label.text = [], False, ""
                self.keep_button.enabled = False
                return
            items = r["versions"]
            self.count_label.text = "%d of %d named versions used, plus the ten newest automatic ones." % (r["named"], r["limit"])
        self.rows.items = items
        self.empty_label.visible = not items

    @handle("name_box", "pressed_enter")
    def name_box_pressed_enter(self, **event_args):
        self.keep_button_click()

    @handle("keep_button", "click")
    def keep_button_click(self, **event_args):
        name = (self.name_box.text or "").strip() or "My version"
        text = str(window.JSON.stringify(self.page.st.doc))
        if self.guest:
            try:
                window.HB.safe.addVersion(text, name, False)
            except Exception as e:
                print("addVersion failed: %r" % (e,))
                state.toast("This browser has no room for another version. Download a backup instead.", "error")
                return
        else:
            r = anvil.server.call("save_version", self.page.song_id, name, text)
            if not r.get("ok"):
                if r.get("full") and lifetime.gate_on() and not lifetime.unlocked():
                    lifetime.offer("More named versions")
                else:
                    state.toast(r.get("error") or "That didn't work.", "error")
                return
        self.name_box.text = ""
        state.toast("Kept.", "ok")
        self._load()

    def _act(self, action=None, item=None, **event_args):
        if item is None:
            return
        if action == "delete":
            if self.guest:
                window.HB.safe.dropVersion(item["id"])
            elif state.call("delete_version", item["id"]) is None:
                return
            self._load()
            return
        if self.guest:
            text = window.HB.safe.version(item["id"])
            text = str(text) if text else ""
        else:
            r = state.call("get_version", item["id"])
            text = json.dumps(r["doc"]) if r else ""
        if text:
            self.raise_event("x-close-alert", value={"doc": text, "name": item["name"]})

    @handle("done_button", "click")
    def done_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
