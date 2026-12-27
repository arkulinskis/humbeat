import json

import anvil.server
from anvil import *
from anvil.js import window

from ._anvil_designer import ProofTemplate
from ... import hb, proof_text, state


class Proof(ProofTemplate):
    """#proof/<key>: a certificate, for anybody with the address. A file is checked on the visitor's own device."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        r: dict = anvil.server.call("get_proof", args[0]) if args else {"error": "No certificate was named in the link."}
        self.sheet.visible, self.missing.visible = bool(r.get("ok")), not r.get("ok")
        if not r.get("ok"):
            self.missing_label.text = r.get("error") or ""
            return
        p: dict = r["proof"]
        self.sha = p["sha"]
        f = p["facts"]
        state.heading(self.title_label, 1)
        state.live(self.result_label)
        self.title_label.text = p["title"]
        self.by_label.text = "by " + p["name"] if p["name"] else "The maker chose not to give a name."
        self.at_label.text = proof_text.moment(p["at"])
        self.mine_label.text = "\n".join(proof_text.mine(f))
        them = proof_text.others(f)
        self.dom_nodes["others_box"].hidden = not them
        self.others_label.text = "\n".join(them)
        self.app_label.text = proof_text.app_part(f)
        size = int(p["size"])
        self.file_label.text = "%s, %s bytes. Its SHA-256 fingerprint:" % (p["file"] or "A file", "{:,}".format(size))
        sha = self.sha
        blocks = []
        for i in range(0, 64, 8):
            blocks.append(sha[i:i + 8])
        self.sha_label.text = " ".join(blocks)
        window.document.title = "%s · Certificate · Humbeat" % p["title"]

    @handle("check_button", "click")
    def check_button_click(self, **event_args):
        try:
            got = str(hb.HB.pickPrint() or "")
        except Exception as e:
            state.toast(str(getattr(e, "message", None) or e), "error")
            return
        if not got:
            return
        x = json.loads(got)
        same = x["sha"] == self.sha
        self.result_label.role = ["pr-result", "pr-yes" if same else "pr-no"]
        self.result_label.text = ('"%s" is the file on this certificate, bit for bit.' if same
                                  else '"%s" is a different file. Saving, converting or uploading a song somewhere changes its fingerprint, so check the original.') % x["name"]

    @handle("print_button", "click")
    def print_button_click(self, **event_args):
        window.print()
