"""Trust rules: independent sources, scores, display levels. No database access."""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from enum import StrEnum
from hashlib import blake2b

from .models import Verdict
from .text import norm

SHINGLE_WORDS = 5
COPIED_TEXT = 0.6
COPIED_LIST = 0.8
COPIED_LIST_MIN = 5

MIN_SOURCES = 3
MIN_TRIPS = 3
GOOD_SCORE = 0.65
BAD_SCORE = 0.5
RECENT_DAYS = 183


NOT_ASSESSED = "chưa xét có mạo hiểm hay không"
NO_LICENCE = "hoạt động mạo hiểm chưa rõ giấy phép và bảo hiểm"


class Level(StrEnum):
    REJECTED = "rejected"
    NOMINATED = "nominated"
    MULTI_SOURCE = "multi_source"
    VISITED = "visited"


@dataclass(frozen=True)
class SourceRef:
    id: int
    domain: str
    shingles: frozenset[int]
    places: frozenset[int]
    published_on: date | None
    excluded: bool  # sponsored, or written by the place itself


@dataclass(frozen=True)
class Vote:
    trip_id: int | None  # None: an outsider, not tied to a trip
    value: float  # 0, 0.5 or 1
    has_receipt: bool


@dataclass(frozen=True)
class PlaceState:
    sources: int
    verdict: Verdict
    votes: tuple[Vote, ...]
    phone_open: bool
    recent_article: bool
    access_ok: bool | None
    risky: bool | None  # None: not assessed yet
    licence_ok: bool | None
    still_quiet: bool
    visited_pick: bool = False  # the person running the app went there and recommends it


def shingles(text: str) -> frozenset[int]:
    """Article fingerprint: each run of 5 consecutive words becomes a 64-bit number."""
    words = norm(text).split()
    return frozenset(
        int.from_bytes(blake2b(" ".join(words[i : i + SHINGLE_WORDS]).encode(), digest_size=8).digest(), signed=True)
        for i in range(len(words) - SHINGLE_WORDS + 1)
    )


def is_recent(day: date | None, today: date) -> bool:
    return day is not None and 0 <= (today - day).days <= RECENT_DAYS


def _jaccard(a: frozenset[int], b: frozenset[int]) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


def _same_origin(a: SourceRef, b: SourceRef) -> bool:
    return (
        a.domain == b.domain
        or _jaccard(a.shingles, b.shingles) >= COPIED_TEXT
        or (min(len(a.places), len(b.places)) >= COPIED_LIST_MIN and _jaccard(a.places, b.places) >= COPIED_LIST)
    )


def independent_groups(sources: Sequence[SourceRef]) -> list[frozenset[int]]:
    """Groups articles with the same origin. Each group counts as one source."""
    groups: list[list[SourceRef]] = []
    for s in sources:
        if s.excluded:
            continue
        related = [g for g in groups if any(_same_origin(s, other) for other in g)]
        groups = [g for g in groups if g not in related]
        groups.append([s, *(x for g in related for x in g)])
    return [frozenset(s.id for s in g) for g in groups]


def _trip_votes(votes: Sequence[Vote]) -> list[Vote]:
    """One vote per trip, by majority; a tie counts as 0.5."""
    by_trip: dict[int, list[Vote]] = defaultdict(list)
    for v in votes:
        if v.trip_id is not None:
            by_trip[v.trip_id].append(v)
    result = []
    for trip_id, members in by_trip.items():
        mean = sum(v.value for v in members) / len(members)
        value = 0.5 if mean == 0.5 else float(mean > 0.5)
        result.append(Vote(trip_id, value, any(v.has_receipt for v in members)))
    return result


def score(blog_sources: int, votes: Sequence[Vote]) -> float:
    weight = good = min(0.5 * blog_sources, 2.0)  # a blog source counts as a vote of 1
    for v in _trip_votes(votes):
        w = 2.0 if v.has_receipt else 1.0
        weight += w
        good += w * v.value
    outsiders = [v.value for v in votes if v.trip_id is None]
    if outsiders:
        w = min(0.2 * len(outsiders), 1.0)
        weight += w
        good += w * sum(outsiders) / len(outsiders)
    return (1.5 + good) / (3 + weight)


def level(p: PlaceState) -> Level:
    if p.verdict is Verdict.SEEDED:
        return Level.REJECTED
    if len(_trip_votes(p.votes)) >= MIN_TRIPS:
        s = score(p.sources, p.votes)
        if s < BAD_SCORE:
            return Level.REJECTED
        if s >= GOOD_SCORE:
            return Level.VISITED
    elif p.verdict is Verdict.SUSPECT:
        return Level.NOMINATED
    return Level.MULTI_SOURCE if p.sources >= MIN_SOURCES else Level.NOMINATED


def is_little_known(p: PlaceState) -> bool:
    return (
        1 <= p.sources < MIN_SOURCES
        and p.verdict is Verdict.NORMAL
        and (p.phone_open or p.recent_article)
        and p.access_ok is True
        and (len(_trip_votes(p.votes)) < MIN_TRIPS or p.still_quiet)
        and level(p) is not Level.REJECTED
    )


def suggestable(p: PlaceState) -> tuple[bool, str | None]:
    """Whether it may be auto-picked for a plan, and if not, why."""
    current = level(p)
    if current is Level.REJECTED:
        return False, "bị loại vì seeding hoặc phiếu thấp"
    if p.access_ok is False:
        return False, "không vào được hợp pháp hoặc an toàn"
    if p.risky is None:
        return False, NOT_ASSESSED
    if p.risky and p.licence_ok is not True:
        return False, NO_LICENCE
    # Having been there makes up for missing sources, not for suspicious reviews.
    vouched = p.visited_pick and p.verdict is not Verdict.SUSPECT
    if current is Level.NOMINATED and not vouched and not is_little_known(p):
        return False, "chưa đủ nguồn"
    return True, None


def is_private(p: PlaceState) -> bool:
    """Little-known places stay off the public list, unless someone went there and chose to recommend them."""
    return is_little_known(p) and not p.visited_pick


def price_is_good(prices: Sequence[tuple[str, date | None, int | None]], today: date) -> bool:
    """prices: (origin, date, independent source group); group None is a source that does not count."""
    recent = [(origin, group) for origin, day, group in prices if is_recent(day, today)]
    if any(origin in ("phone", "trip") for origin, _ in recent):
        return True
    return len({group for _, group in recent if group is not None}) >= MIN_SOURCES
