"""Quyết định một địa điểm vừa trích có trùng với nơi đã lưu hay không."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from rapidfuzz import fuzz

from .models import PlaceFact
from .text import norm_name, street_key

SIMILAR = 90


@dataclass(frozen=True)
class Known:
    id: int
    norm_name: str
    street_key: str | None


@dataclass(frozen=True)
class Match:
    action: Literal["merge", "new", "ask"]
    ids: tuple[int, ...]


def match(fact: PlaceFact, known: Sequence[Known]) -> Match:
    name, key = norm_name(fact.name), street_key(fact.address)

    same = [k for k in known if k.norm_name == name]
    if key:
        for k in same:
            if k.street_key == key:
                return Match("merge", (k.id,))
    # Còn lại: các nơi trùng tên mà không loại được nhờ địa chỉ.
    unsure = [k.id for k in same if not key or not k.street_key]
    if len(same) == 1 and unsure:
        return Match("merge", (unsure[0],))
    if unsure:
        return Match("ask", tuple(unsure))

    similar = [
        k.id
        for k in known
        if k.norm_name != name
        and (not key or not k.street_key or k.street_key == key)
        and fuzz.ratio(k.norm_name, name) >= SIMILAR
    ]
    return Match("ask", tuple(similar)) if similar else Match("new", ())
