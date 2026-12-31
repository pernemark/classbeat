"""The input of the ``design_draft`` job kind (ADR 0005 section 2). Moved out of
``classbeat.design.kind`` unchanged (#1664, the code-structure rule "split on touch"); ``kind``
re-exports it."""

from typing import ClassVar, Literal, Self
from uuid import UUID

from pydantic import model_validator

from classbeat.agent.brief import Brief
from classbeat.design import revision
from classbeat.design.music_choice import MusicChoice, NoMusicChoice
from classbeat.jobs.inputs import ModelJobInput, jsonb_size


class DesignDraftInput(ModelJobInput):
    CONNECTIONS: ClassVar[tuple[str, ...]] = ("mowl",)
    OPTIONAL_CONNECTIONS: ClassVar[frozenset[str]] = frozenset({"mowl"})  # a sketch only

    brief: Brief
    music: MusicChoice
    mowl_connection_id: UUID | None = None  # ``_only_a_sketch_without_mowl``
    # Set by the Swedebeat hand-off (ADR 0016 section 7). A browser sending it is refused.
    handoff_id: UUID | None = None
    # Set by the interpretation hand-off for a playlist stored with no Spotify connection before
    # roadmap Amendment 25: ``admit`` then does not ask for one. A browser sending it is refused.
    spotify_optional: bool | None = None
    # ADR 0038 section 4: set only by the interpretation hand-off of a composer class with music
    # (``kind_nomusic``: a design with no songs, origin ``sketch``). A browser may not send it.
    mode: Literal["sketch"] | None = None

    @model_validator(mode="after")
    def _brief_fits_the_class(self) -> Self:
        if jsonb_size(self.brief.stored()) > revision.MAX_BRIEF_BYTES:
            raise ValueError("the brief is too long")
        return self

    @model_validator(mode="after")
    def _only_a_sketch_without_mowl(self) -> Self:
        """ADR 0043 section 6: only the sketch, which calls nothing, may have no connection. A
        browser may not send ``mode``, so its design always needs one."""
        if self.mowl_connection_id is None and self.mode != "sketch":
            raise ValueError("only a sketch is designed without a MOWL connection")
        return self

    @model_validator(mode="after")
    def _running_has_music(self) -> Self:
        """ADR 0018 Amendment 7: a running class takes the same music as cycling (a Spotify
        playlist, picked songs or a SwedeBeat mix). Only "No music" and the composer's sketch stay
        cycling only until a running no-music stage exists."""
        if self.brief.sport == "running" and isinstance(self.music, NoMusicChoice):
            raise ValueError("a running class has no no-music design yet")
        return self

    @model_validator(mode="after")
    def _no_hand_off_without_music(self) -> Self:
        """A hand-off designs on a mix (ADR 0016 section 7), never on no music."""
        if self.handoff_id is not None and isinstance(self.music, NoMusicChoice):
            raise ValueError("a hand-off designs on a mix")
        if self.mode is not None and not (
            isinstance(self.music, NoMusicChoice) and self.class_id and self.handoff_id is None
        ):
            raise ValueError("a sketch is designed with no music, on its own class")
        return self
