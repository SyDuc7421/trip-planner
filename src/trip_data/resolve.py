"""Quyết định một địa điểm vừa trích có trùng với nơi đã lưu hay không."""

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
    """known chỉ gồm các nơi trong cùng thành phố."""
    name, key = norm_name(fact.name), street_key(fact.address, city)

    same = [k for k in known if k.norm_name == name]
    if key:
        for k in same:
            if k.street_key == key:
                return Match("merge", (k.id,))
    # Thiếu địa chỉ thì tên phải đi cùng loại: quán bún bò và tiệm cà phê có thể trùng tên.
    if len(same) == 1 and not (key and same[0].street_key) and same[0].kind == fact.kind:
        return Match("merge", (same[0].id,))
    if same:
        # Khác địa chỉ hoặc khác loại: có thể là nơi khác, cũng có thể một bài ghi sai.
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
    """Bỏ số nhà, vì các bài hay ghi lệch: "44 yersin" và "27/44 yersin" cùng là "yersin"."""
    return re.sub(r"^((hem|ngo|kiet) )?\S+ ", "", key)


def _contains(a: str, b: str, city: City) -> bool:
    """Mọi từ của tên này có trong tên kia, như "Lẩu bò Quán Gỗ" và "Lẩu bò Quán Gỗ (Ba Toa)"."""
    x, y = set(a.split()), set(b.split())
    shared = x & y
    return shared in (x, y) and len(shared - set(norm(city.name).split())) >= 2
