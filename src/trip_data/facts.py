"""Picks the value to show from what articles say. People's decisions are in decisions.py."""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from psycopg import Connection

from .cities import CITIES, City
from .hours import hours_key
from .text import norm, street_key
from .trust import SourceRef, independent_groups

FACT_FIELDS = ("address", "opening_hours", "indoor")
FRESH_DAYS = 365


@dataclass(frozen=True)
class Said:
    value: object
    key: object  # equal for values that mean the same
    source_id: int | None  # None: older than per-article facts


def pick(said: Sequence[Said], sources: Sequence[SourceRef], today: date) -> object:
    """The value most independent groups agree on, looking only at articles from the last year if there are any."""
    ranked = rank(said, sources, today)
    return ranked[0][0].value if ranked else None


def rank(said: Sequence[Said], sources: Sequence[SourceRef], today: date) -> list[list[Said]]:
    """Values that could be shown, best first. Each entry holds everyone who said the same, best wording first."""
    group_of = {id: n for n, group in enumerate(independent_groups(sources)) for id in group}
    published = {s.id: s.published_on for s in sources}
    pool = (
        [s for s in said if s.source_id in group_of]
        or [s for s in said if s.source_id is not None]  # only sponsored articles or the place's own site
        or list(said)
    )

    def day(s: Said) -> date:
        return published.get(s.source_id) or date.min

    pool = [s for s in pool if 0 <= (today - day(s)).days <= FRESH_DAYS] or pool
    by_key: dict[object, list[Said]] = defaultdict(list)
    for s in pool:
        by_key[s.key].append(s)

    def strength(group: list[Said]) -> tuple[int, date, int]:
        return len({group_of.get(s.source_id) for s in group}), max(map(day, group)), -min(s.source_id or 0 for s in group)

    return [
        sorted(group, key=lambda s: (day(s), -(s.source_id or 0)), reverse=True)
        for group in sorted(by_key.values(), key=strength, reverse=True)
    ]


def load_sources(conn: Connection, place_id: int) -> list[SourceRef]:
    """Articles that mention the place, each with every place it mentions."""
    rows = conn.execute(
        """SELECT s.id, s.domain, s.shingles, s.published_on, s.sponsored OR m.own_business,
                  ARRAY(SELECT place_id FROM mention WHERE source_id = s.id)
           FROM mention m JOIN source s ON s.id = m.source_id
           WHERE m.place_id = %s ORDER BY s.id""",
        (place_id,),
    )
    return [
        SourceRef(id, domain, frozenset(shingle), frozenset(places), published, excluded)
        for id, domain, shingle, published, excluded, places in rows
    ]


def from_articles(conn: Connection, place_id: int, today: date, fields: Sequence[str] = FACT_FIELDS) -> dict[str, object]:
    sources = load_sources(conn, place_id)
    return {field: pick(values, sources, today) for field, values in load_said(conn, place_id, fields).items()}


def load_said(conn: Connection, place_id: int, fields: Sequence[str] = FACT_FIELDS) -> dict[str, list[Said]]:
    city = CITIES[conn.execute("SELECT city FROM place WHERE id = %s", (place_id,)).fetchone()[0]]
    said: dict[str, list[Said]] = {f: [] for f in fields}
    for field, value, source_id in conn.execute(
        "SELECT field, value, source_id FROM fact WHERE place_id = %s ORDER BY id", (place_id,)
    ):
        if field in said:
            said[field].append(Said(value, same_key(field, value, city), source_id))
    if "address" in said:
        # An address with street and number is more useful than "Phường 3", however many articles say that.
        said["address"] = [s for s in said["address"] if street_key(s.value, city)] or said["address"]
    return said


def same_key(field: str, value: object, city: City) -> object:
    """Equal for values that mean the same."""
    if field == "address":
        return street_key(value, city) or norm(value)
    return hours_key(value) if field == "opening_hours" else value


def put(conn: Connection, place_id: int, field: str, value: object) -> None:
    """Sets a column of place, with what depends on it."""
    if field != "address":
        conn.execute(f"UPDATE place SET {field} = %s WHERE id = %s", (value, place_id))
        return
    city, old_key = conn.execute("SELECT city, street_key FROM place WHERE id = %s", (place_id,)).fetchone()
    key = street_key(value, CITIES[city])
    conn.execute("UPDATE place SET address = %s, street_key = %s WHERE id = %s", (value, key, place_id))
    if old_key and key != old_key:
        conn.execute("UPDATE place SET lat = NULL, lng = NULL WHERE id = %s", (place_id,))  # `trip locate` looks again
