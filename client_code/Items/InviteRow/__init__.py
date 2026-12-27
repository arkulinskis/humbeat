from anvil import *
from anvil.js import window

from ._anvil_designer import InviteRowTemplate
from ... import state


class InviteRow(InviteRowTemplate):
    """One open "Sing with me" link. Raises x-invite on the list to close it."""

    def __init__(self, **properties):
        super().__init__(**properties)
        what = {"harmony": "Harmony, ", "verse": "Their verse, "}.get(self.item.get("kind") or "", "")
        self.part_label.text = what + self.item["section"] + (": " + self.item["note"] if self.item.get("note") else "")
        self.link_box.text = self.item["url"]
        state.set_control_attr(self.link_box, "readonly", "readonly")
        state.set_control_attr(self.link_box, "aria-label", "Invitation link")

    @handle("copy_button", "click")
    def copy_button_click(self, **event_args):
        try:
            window.navigator.clipboard.writeText(self.item["url"])
            state.toast("Link copied.", "ok")
        except Exception:
            state.toast("Select the link and copy it (Ctrl+C).")

    @handle("close_button", "click")
    def close_button_click(self, **event_args):
        self.parent.raise_event("x-invite", item=self.item)
