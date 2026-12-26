from anvil import *

from ._anvil_designer import VersionRowTemplate
from ... import state


class VersionRow(VersionRowTemplate):
    """One kept version (Dialogs/Versions). Raises x-version on the list with action back | delete."""

    def __init__(self, **properties):
        super().__init__(**properties)
        it = self.item
        self.name_label.text = it["name"]
        bits = [state.ago(it.get("at"))]
        if it.get("tracks"):
            bits.append(state.plural(it["tracks"], "track"))
        if it.get("takes"):
            bits.append(state.plural(it["takes"], "recording"))
        self.meta_label.text = " · ".join(b for b in bits if b)

    @handle("back_button", "click")
    def back_button_click(self, **event_args):
        self.parent.raise_event("x-version", action="back", item=self.item)

    @handle("delete_button", "click")
    def delete_button_click(self, **event_args):
        self.parent.raise_event("x-version", action="delete", item=self.item)
