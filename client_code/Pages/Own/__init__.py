from ._anvil_designer import OwnTemplate


class Own(OwnTemplate):
    """#own: whose song it is, in plain words, with the sources. Static copy; the facts were checked on the date it names."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
