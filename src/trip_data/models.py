"""Shared data types."""

from dataclasses import dataclass
from datetime import date
from enum import StrEnum


class Kind(StrEnum):
    FOOD = "food"
    CAFE = "cafe"
    SIGHT = "sight"
    ACTIVITY = "activity"


class DayType(StrEnum):
    WEEKDAY = "weekday"
    WEEKEND = "weekend"
    HOLIDAY = "holiday"
    UNKNOWN = "unknown"


class Unit(StrEnum):
    PERSON = "person"
    ITEM = "item"
    GROUP = "group"
    NIGHT = "night"
    DAY = "day"


class Verdict(StrEnum):
    """The admin's verdict after reading the reviews."""

    UNREVIEWED = "unreviewed"
    NORMAL = "normal"
    SUSPECT = "suspect"
    SEEDED = "seeded"


class Crowd(StrEnum):
    QUIET = "quiet"
    MEDIUM = "medium"
    BUSY = "busy"
    UNKNOWN = "unknown"


@dataclass(frozen=True)
class Page:
    url: str
    domain: str
    title: str
    text: str
    published_on: date | None
    etag: str | None = None
    last_modified: str | None = None


@dataclass(frozen=True)
class PriceFact:
    item: str
    low: int
    high: int
    unit: Unit
    day_type: DayType
    quote: str


@dataclass(frozen=True)
class PlaceFact:
    name: str
    address: str | None
    kind: Kind
    indoor: bool | None
    opening_hours: str | None
    own_business: bool
    quote: str
    prices: tuple[PriceFact, ...]


@dataclass(frozen=True)
class PageFacts:
    sponsored: bool
    places: tuple[PlaceFact, ...]
