import json
from time import sleep

from anvil import *
from anvil.js import window

from ._anvil_designer import OwnSongTemplate
from ... import hb, proof_text, router, state


class OwnSong(OwnSongTemplate):
    """File > Own this song: make a certificate (server_code/Proofs.py), copy its link, take it down. The facts come from the
    song as the server has it; the file's fingerprint is worked out in the browser and the file never leaves it."""

    def __init__(self, page, **properties):
        super().__init__(**properties)
        self.page = page
        self.proofs_panel.add_event_handler("x-proof", self._drop)
        state.set_control_attr(self.name_box, "maxlength", "80")
        self.file = json.loads(page.cmd("lastfile") or "{}")
        for _ in range(40):  # the facts are read from the saved song, so let the last change arrive first
            if page.st.idle():
                break
            sleep(0.25)
        self.r: dict = state.call("list_proofs", page.song_id) or {}
        self.form_box.visible = bool(self.r)
        if self.r:
            f = self.r["facts"]
            self.mine_label.text = "\n".join(proof_text.mine(f))
            self.others_label.text = "\n".join(proof_text.others(f) + [proof_text.app_part(f)])
            self.name_box.text = self.r.get("name") or ""
        self._file()
        self._list()

    def _file(self):
        if self.file.get("sha"):
            self.file_label.text = self.file["name"]
            self.file_button.text = "Another file"
        else:
            self.file_label.text = "None yet. Export the song first, or choose a file you have."
        self.make_button.enabled = bool(self.file.get("sha"))

    def _list(self):
        base = window.location.href.split("#")[0].split("?")[0]
        self.proofs = [dict(p, url=base + router.href("proof", p["key"])) for p in self.r.get("proofs") or []]
        self.proofs_panel.items = self.proofs
        self.list_box.visible = bool(self.proofs)

    @handle("file_button", "click")
    def file_button_click(self, **event_args):
        try:
            got = str(hb.HB.pickPrint() or "")
        except Exception as e:
            state.toast(str(getattr(e, "message", None) or e), "error")
            return
        if got:
            self.file = json.loads(got)
            self._file()

    @handle("make_button", "click")
    def make_button_click(self, **event_args):
        r = state.call("make_proof", self.page.song_id, self.name_box.text or "", self.file["sha"], self.file["name"], self.file["size"])
        if r:
            self.r["proofs"] = [r["proof"]] + (self.r.get("proofs") or [])
            self._list()
            self.list_box.scroll_into_view()
            state.toast("Your certificate is ready.", "ok")

    def _drop(self, item=None, **event_args):
        if item and confirm("Its page stops working and the record is deleted. A certificate you make later gets a later date.", title="Take this certificate down?",
                            buttons=[("Keep it", False), ("Take it down", True)], role="app-dialog") and state.call("drop_proof", item["id"]):
            self.r["proofs"] = [p for p in self.r["proofs"] if p["id"] != item["id"]]
            self._list()

    @handle("done_button", "click")
    def done_button_click(self, **event_args):
        self.raise_event("x-close-alert", value=None)
