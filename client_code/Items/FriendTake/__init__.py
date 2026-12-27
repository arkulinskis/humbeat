from anvil import *

from ._anvil_designer import FriendTakeTemplate
from ... import state


class FriendTake(FriendTakeTemplate):
    """A recording a friend sent (Dialogs/SingWithMe). Raises x-take on the list with action hear | add | drop."""

    def __init__(self, **properties):
        super().__init__(**properties)
        it = self.item
        self.name_label.text = it["by"]
        self.meta_label.text = " · ".join([b for b in ["%d s" % int(it["seconds"]), state.ago(it["at"]), "in the song" if it["status"] == "used" else "", "with words" if it.get("words") else "", it.get("note") or ""] if b])
        self.words_label.text = it.get("words") or ""
        self.words_label.visible = bool(it.get("words"))
        self.hear_button.text = "Stop" if it.get("playing") else "Hear it"
        self.hear_button.role = ["btn", "btn-sm", "ic-stop" if it.get("playing") else "ic-play"]
        self.add_button.text = "Add again" if it["status"] == "used" else "Add to the song"

    @handle("hear_button", "click")
    def hear_button_click(self, **event_args):
        self.parent.raise_event("x-take", action="hear", item=self.item)

    @handle("add_button", "click")
    def add_button_click(self, **event_args):
        self.parent.raise_event("x-take", action="add", item=self.item)

    @handle("drop_button", "click")
    def drop_button_click(self, **event_args):
        self.parent.raise_event("x-take", action="drop", item=self.item)
