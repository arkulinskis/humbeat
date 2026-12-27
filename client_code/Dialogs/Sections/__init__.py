import json

import anvil.js
from anvil import *

from ._anvil_designer import SectionsTemplate
from ... import hb, state


class Sections(SectionsTemplate):
    """Build the song: every section is a block (HB.Blocks in hb-tools.js) to drag, copy or remove, by mouse, touch or keys.
    Clips, recordings and words move with their section (HB.dsp.arrange), and every step can be undone."""

    def __init__(self, page, **properties):
        super().__init__(**properties)
        self.page = page
        self.board = hb.NULL
        self.sel = None
        self.kinds = hb.section_kinds()
        self.kind_drop.items = [("Another kind", None)] + [k for k in self.kinds if k[1] not in ("verse", "chorus", "break")]
        self.edit_kind.items = self.kinds
        self.trans_drop.items = [(t[1], t[0]) for t in hb.transitions()]
        self.edit_box.visible = False

    @handle("", "show")
    def form_show(self, **event_args):
        state.set_control_attr(self.kind_drop, "aria-label", "Add another kind of section")
        if self.board is None:
            self.board = anvil.js.new(hb.HB.Blocks, self.dom_nodes["blocks"], self.page.st, anvil.js.report_exceptions(self._act))
            self._pick(((self.page.fresh().get("section")) or {}).get("id"))

    @handle("", "hide")
    def form_hide(self, **event_args):
        if self.board is not None:
            self.board.destroy()
            self.board = hb.NULL
        if self.page.fresh().get("mode") == "play":
            self.page.cmd("stop")

    def _act(self, what, id=None, to=None, *a):
        if what == "pick":
            self.sel = id
        elif what == "move":
            self.page.cmd("placesection", id=id, to=to)
        elif what == "copy":
            self.sel = json.loads(self.page.cmd("copysection", id=id) or "{}").get("id") or self.sel
        elif what == "remove":
            self._remove(id)
        elif what == "undo":
            self.page.cmd("undo")
        if what != "pick":
            self.board.sel = self.sel
        self._sync()

    def _remove(self, id):
        secs = self.page.fresh().get("sections") or []
        if len(secs) < 2:
            state.toast("A song needs at least one section.")
            return
        i = [x["id"] for x in secs].index(id)
        self.page.cmd("removesection", id=id)
        self.sel = secs[i + 1]["id"] if i + 1 < len(secs) else secs[i - 1]["id"]

    def _pick(self, id):
        self.sel = id
        self._redraw()

    def _redraw(self):
        self._sync()
        if self.board is not None:
            self.board.sel = self.sel
            self.board.draw()

    def _sync(self):
        s = self.page.fresh()
        secs = s.get("sections") or []
        if self.sel not in [x["id"] for x in secs]:
            self.sel = secs[0]["id"] if secs else None
        self.len_label.text = "%s · %s" % (state.plural(s.get("bars") or 0, "bar"), s.get("lengthText") or "")
        self.undo_button.enabled = bool(s.get("canUndo"))
        self.edit_box.visible = bool(self.sel)
        for i, x in enumerate(secs):
            if x["id"] == self.sel:
                self.name_box.text = x["name"]
                self.edit_kind.selected_value = x["kind"]
                self.trans_drop.selected_value = x.get("trans") or "none"
                self.bars_label.text = state.plural(int(x["bars"]), "bar")
                self.bars = int(x["bars"])
                self.at = i
                self.left_button.enabled = i > 0
                self.right_button.enabled = i < len(secs) - 1
                self.remove_button.enabled = len(secs) > 1
                self.less_button.enabled = self.bars > 1

    def _set(self, **args):
        self.page.cmd("setsection", id=self.sel, **args)
        self._redraw()

    def _add(self, kind):
        r = json.loads(self.page.cmd("newsection", kind=kind, after=self.sel) or "{}")
        self._pick(r.get("id") or self.sel)

    @handle("verse_button", "click")
    def verse_button_click(self, **event_args):
        self._add("verse")

    @handle("chorus_button", "click")
    def chorus_button_click(self, **event_args):
        self._add("chorus")

    @handle("break_button", "click")
    def break_button_click(self, **event_args):
        self._add("break")

    @handle("kind_drop", "change")
    def kind_drop_change(self, **event_args):
        if self.kind_drop.selected_value:
            self._add(self.kind_drop.selected_value)
            self.kind_drop.selected_value = None

    @handle("undo_button", "click")
    def undo_button_click(self, **event_args):
        self.page.cmd("undo")
        self._redraw()

    @handle("play_button", "click")
    def play_button_click(self, **event_args):
        self.page.cmd("playsection", id=self.sel)

    @handle("left_button", "click")
    def left_button_click(self, **event_args):
        self.page.cmd("placesection", id=self.sel, to=self.at - 1)
        self._redraw()

    @handle("right_button", "click")
    def right_button_click(self, **event_args):
        self.page.cmd("placesection", id=self.sel, to=self.at + 1)
        self._redraw()

    @handle("copy_button", "click")
    def copy_button_click(self, **event_args):
        self._act("copy", self.sel)
        self._redraw()

    @handle("remove_button", "click")
    def remove_button_click(self, **event_args):
        self._remove(self.sel)
        self._redraw()

    @handle("name_box", "lost_focus")
    def name_box_lost_focus(self, **event_args):
        name = (self.name_box.text or "").strip()
        if name and self.sel and name != next((x["name"] for x in self.page.fresh().get("sections") or [] if x["id"] == self.sel), name):
            self._set(name=name)

    @handle("name_box", "pressed_enter")
    def name_box_pressed_enter(self, **event_args):
        self.name_box_lost_focus()

    @handle("edit_kind", "change")
    def edit_kind_change(self, **event_args):
        self._set(kind=self.edit_kind.selected_value)

    @handle("trans_drop", "change")
    def trans_drop_change(self, **event_args):
        self._set(trans=self.trans_drop.selected_value)

    @handle("less_button", "click")
    def less_button_click(self, **event_args):
        self._set(bars=max(1, self.bars - (4 if self.bars > 4 else 1)))

    @handle("more_button", "click")
    def more_button_click(self, **event_args):
        self._set(bars=min(64, self.bars + 4))

    @handle("done_button", "click")
    def done_button_click(self, **event_args):
        self.name_box_lost_focus()
        self.raise_event("x-close-alert", value=True)
