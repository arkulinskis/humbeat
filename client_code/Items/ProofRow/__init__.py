from anvil import *
from anvil.js import window

from ._anvil_designer import ProofRowTemplate
from ... import proof_text, state


class ProofRow(ProofRowTemplate):
    """One certificate of a song (Dialogs/OwnSong). Raises x-proof on the list to take it down."""

    def __init__(self, **properties):
        super().__init__(**properties)
        self.name_label.text = proof_text.moment(self.item["at"])
        self.file_label.text = self.item["file"]
        state.set_attr(self.open_link, "href", self.item["url"])

    @handle("copy_button", "click")
    def copy_button_click(self, **event_args):
        try:
            window.navigator.clipboard.writeText(self.item["url"])
            state.toast("Link copied.", "ok")
        except Exception as e:
            print("copy link: %r" % (e,))
            state.toast("Open the certificate and copy its address.")

    @handle("drop_button", "click")
    def drop_button_click(self, **event_args):
        self.parent.raise_event("x-proof", item=self.item)
