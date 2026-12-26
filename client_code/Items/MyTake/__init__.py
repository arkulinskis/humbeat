from anvil import *

from ._anvil_designer import MyTakeTemplate


class MyTake(MyTakeTemplate):
    """One of your own takes on a friend's song (Pages/Duet): still in this browser, or sent. Raises x-mine on the list
    with action pick | send | drop | back."""

    def __init__(self, **properties):
        super().__init__(**properties)
        it = self.item
        gone = bool(it.get("remote"))
        self.name_label.text = "With your friend" if gone else "Take %d" % it["n"]
        self.meta_label.text = " · ".join([b for b in ["%d s" % int(it["sec"]), it.get("where") or "", "your friend added it to the song" if it.get("used") else
                                                       ("sent" if it.get("sent") or gone else "only on this device")] if b])
        self.pick_button.visible = not gone
        self.pick_button.text = "Playing in the song" if it.get("on") else "Hear this one"
        self.pick_button.enabled = not it.get("on")
        self.send_button.visible = not gone and not it.get("sent")
        self.drop_button.text = "Take it back" if gone else "Delete this take"
        self.drop_button.role = ["btn", "btn-sm", "btn-ghost"] if gone else ["btn", "btn-sm", "btn-icon", "btn-ghost", "ic-trash"]

    @handle("pick_button", "click")
    def pick_button_click(self, **event_args):
        self.parent.raise_event("x-mine", action="pick", item=self.item)

    @handle("send_button", "click")
    def send_button_click(self, **event_args):
        self.parent.raise_event("x-mine", action="send", item=self.item)

    @handle("drop_button", "click")
    def drop_button_click(self, **event_args):
        self.parent.raise_event("x-mine", action="back" if self.item.get("remote") else "drop", item=self.item)
