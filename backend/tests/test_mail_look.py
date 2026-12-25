"""ADR 0043: the mails are black and white; the old violet look must not come back.

The frontend's ``styles/oldLook.test.ts`` reads the mail sources too. This one reads what is sent,
and runs when only the backend changed.
"""

import re

import pytest

from classbeat.emails import REGISTRY, Kind
from mailgolden import sample_message

PALETTE = {"#141414", "#ffffff", "#efefec", "#585855", "#c9c9c4"}
NOT_PAINT = re.compile(r"gradient\(|box-shadow|text-shadow|rgba?\(|hsla?\(", re.IGNORECASE)


@pytest.mark.parametrize("kind", REGISTRY.values(), ids=lambda kind: kind.id)
def test_a_mail_uses_only_the_black_and_white_palette(kind: Kind) -> None:
    html = sample_message(kind).html
    assert html is not None
    used = {colour.lower() for colour in re.findall(r"#[0-9a-fA-F]{6}\b", html)}
    assert used <= PALETTE, used - PALETTE
    assert NOT_PAINT.search(html) is None
