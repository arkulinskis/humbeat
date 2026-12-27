import json
from time import sleep

from anvil import *

from ._anvil_designer import FileTabTemplate
from ... import hb, rb, state


class FileTab(FileTabTemplate):
    """File: new, your songs, a copy, share, certificate, export (file, short cut, video), clean up, delete."""

    def __init__(self, page=None, **properties):
        self.page = page if page is not None else hb.NULL
        super().__init__(**properties)

    def sync(self, s):
        member = bool(state.me())
        own = bool(self.page.can_edit and member)
        self.songs_button.visible = member
        self.share_button.enabled = own
        self.delete_button.enabled = own
        self.clean_button.enabled = bool(s.get("editable")) and s.get("takes", 0) > 0
        self.copy_button.text = "Save a copy" if own else ("Make it mine" if member else "Sign up to keep it")

    @handle("new_button", "click")
    def new_button_click(self, **event_args):
        self.page.new_song()

    @handle("songs_button", "click")
    def songs_button_click(self, **event_args):
        from ... import router
        router.go("home")

    @handle("copy_button", "click")
    def copy_button_click(self, **event_args):
        self.page.save_copy()

    @handle("share_button", "click")
    def share_button_click(self, **event_args):
        self.page.share()

    @handle("export_button", "click")
    def export_button_click(self, **event_args):
        self.page.open_export()

    @handle("cut_button", "click")
    def cut_button_click(self, **event_args):
        self.page.open_cut()

    @handle("video_button", "click")
    def video_button_click(self, **event_args):
        self.page.open_video()

    @handle("own_button", "click")
    def own_button_click(self, **event_args):
        self.page.open_own()

    @handle("versions_button", "click")
    def versions_button_click(self, **event_args):
        self.page.open_versions()

    @handle("backup_button", "click")
    def backup_button_click(self, **event_args):
        self.page.cmd("backup")

    @handle("open_button", "click")
    def open_button_click(self, **event_args):
        self.page.open_backup()

    @handle("stems_button", "click")
    def stems_button_click(self, **event_args):
        self.page.cmd("stems")

    @handle("midi_button", "click")
    def midi_button_click(self, **event_args):
        self.page.cmd("midi")

    @handle("clean_button", "click")
    def clean_button_click(self, **event_args):
        if not confirm("Recordings that no clip in this song uses are deleted for good. The ones used by a version in File > Versions stay.",
                       title="Clean up recordings?", buttons=[("Cancel", False), ("Clean up", True)], role="app-dialog"):
            return
        n = json.loads(self.page.cmd("cleantakes") or "{}").get("removed", 0)
        if n and self.page.can_edit and self.page.song_id:
            for _ in range(40):  # the server looks at the saved song, so let the save arrive first
                if self.page.st.idle():
                    break
                sleep(0.25)
            r = state.call("clean_takes", self.page.song_id)
            if not r:
                return
            n = r["removed"]
        state.toast("Removed %s." % state.plural(n, "recording") if n else "Nothing to clean up: every recording is in use.", "ok")

    @handle("delete_button", "click")
    def delete_button_click(self, **event_args):
        self.page.delete_song()
