"""Decides whether an extracted place matches a stored one."""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from rapidfuzz import fuzz

from .cities import City
from .models import PlaceFact
from .text import norm, norm_name, street_key

SIMILAR = 90


@dataclass(frozen=True)
class Known:
    id: int
    norm_name: str
    street_key: str | None
    kind: str


@dataclass(frozen=True)
class Match:
    action: Literal["merge", "new", "ask"]
    ids: tuple[int, ...]


def match(fact: PlaceFact, known: Sequence[Known], city: City) -> Match:
    """known only contains places in the same city."""
    name, key = norm_name(fact.name), street_key(fact.address, city)

    same = [k for k in known if k.norm_name == name]
    if key:
        for k in same:
            if k.street_key == key:
                return Match("merge", (k.id,))
    # Without an address the kind must match too: a noodle shop and a cafe can share a name.
    if len(same) == 1 and not (key and same[0].street_key) and same[0].kind == fact.kind:
        return Match("merge", (same[0].id,))
    if same:
        # Different address or kind: either another place or a mistake in one article.
        return Match("ask", tuple(k.id for k in same))

    similar = [
        k.id
        for k in known
        if (not key or not k.street_key or same_street(k.street_key, key))
        and (fuzz.ratio(k.norm_name, name) >= SIMILAR or _contains(k.norm_name, name, city))
    ]
    return Match("ask", tuple(similar)) if similar else Match("new", ())


def same_street(a: str, b: str) -> bool:
    return _street(a) == _street(b)


def _street(key: str) -> str:
    """Drops the street number, since articles often disagree: "44 yersin" and "27/44 yersin" both become "yersin"."""
    return re.sub(r"^((hem|ngo|kiet) )?\S+ ", "", key)


def _contains(a: str, b: str, city: City) -> bool:
    """Every word of one name is in the other, like "Lẩu bò Quán Gỗ" and "Lẩu bò Quán Gỗ (Ba Toa)"."""
    x, y = set(a.split()), set(b.split())
    shared = x & y
    return shared in (x, y) and len(shared - set(norm(city.name).split())) >= 2
