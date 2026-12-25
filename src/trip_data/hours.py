"""Compares opening hours written in different ways."""

import re

from .text import _fold

_TIME = re.compile(
    r"(?<![\d:.])(\d{1,2})(?:\s*(?:h|gio|g)\s*(\d{2})?(?=[ap]m\b|\W|$)|[:.](\d{2})(?!\d))"
    r"(?:\s*(am|pm|sang|trua|chieu|toi|dem)\b)?"
)
_BARE_RANGE = re.compile(r"(?<![\w:.])(\d{1,2})(\s*(?:-|–|—|den|toi)\s*\d{1,2}\s*h)")
_RANGE = re.compile(r"(\d\d:\d\d)\s*(?:-|–|—|~|den|toi)\s*(\d\d:\d\d|nua dem)")

# Says nothing more than the hours themselves do.
_EVERY_DAY = re.compile(r"\b(?:(?:hang|moi) ngay|tat ca cac ngay)(?: trong tuan)?\b")


def _clock(m: re.Match) -> str:
    hour, minute, part = int(m[1]), int(m[2] or m[3] or 0), m[4]
    if hour < 12 and (part in ("pm", "chieu", "toi") or (part == "dem" and hour >= 6) or (part == "trua" and hour < 4)):
        hour += 12
    return f"{hour % 24:02}:{minute:02}"


def hours_key(text: str) -> str:
    """The same key for "08h00 – 22h00", "8:00 - 22:00" and "từ 8h sáng đến 10h tối". Unknown words stay in the key."""
    s = _TIME.sub(_clock, _BARE_RANGE.sub(r"\1h\2", _fold(text)))
    s = _RANGE.sub(lambda m: f"{m[1]}-{m[2].replace('nua dem', '00:00')}", s)
    if re.search(r"\d\d:\d\d", s):
        s = _EVERY_DAY.sub(" ", s)
    s = re.sub(r"\b(tu|va|sang|trua|chieu|toi)\b:?\s*(?=\d\d:\d\d-)|\b(gio )?mo cua\b", " ", s)
    return " ".join(re.sub(r"[^\w:-]+|(?<!\d)[:-]|[:-](?!\d)", " ", s).split())
