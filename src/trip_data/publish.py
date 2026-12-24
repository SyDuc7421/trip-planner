"""Publishes Places API candidates to the web in a file separate from the verified data."""

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date

from .cities import City
from .models import Kind, PlaceFact
from .resolve import Known, match, same_street
from .scout import Candidate, passes
from .text import norm_name, street_key

CAFE_TYPES = {"cafe", "coffee_shop", "tea_house", "cat_cafe", "dog_cafe"}
FOOD_TYPES = {
    "restaurant", "food_court", "bakery", "dessert_shop", "dessert_restaurant", "ice_cream_shop", "meal_takeaway",
    "meal_delivery", "steak_house", "sandwich_shop", "juice_shop", "diner", "bistro", "bar_and_grill",
    "confectionery", "pastry_shop", "cake_shop", "snack_bar", "noodle_shop",
}  # fmt: skip
INDOOR_TYPES = {
    "museum", "art_museum", "history_museum", "art_gallery", "art_studio", "movie_theater", "video_arcade",
    "amusement_center", "indoor_playground", "bowling_alley", "aquarium", "planetarium",
}  # fmt: skip
SIGHT_TYPES = {"tourist_attraction", "historical_landmark", "historical_place", "cultural_landmark", "garden", "farm"}


@dataclass
class Result:
    ratings: dict[str, dict] = field(default_factory=dict)  # id in the app data: rating
    places: list[dict] = field(default_factory=list)  # only on Google
    unclear: list[tuple[Candidate, tuple[int, ...]]] = field(default_factory=list)  # may duplicate an existing place
    other_type: list[Candidate] = field(default_factory=list)
    incomplete: int = 0  # missing review count or type, meaning it came from the browser


def kind_of(types: Sequence[str]) -> tuple[Kind, bool | None] | None:
    """Place kind and whether it is indoors, from the first (primary) type. None: shops, hotels, unknown types."""
    main = types[0] if types else ""
    if main in CAFE_TYPES:
        return Kind.CAFE, None
    if main in FOOD_TYPES or main.endswith("_restaurant"):
        return Kind.FOOD, None
    if main in INDOOR_TYPES:
        return Kind.SIGHT, True
    if main in SIGHT_TYPES:
        return Kind.SIGHT, None
    return None


def build(candidates: Sequence[Candidate], known: Sequence[dict], decisions: dict[str, str], city: City) -> Result:
    """known holds the places in the web JSON. decisions maps a place ID to an app id, "moi" (new) or "bo" (skip)."""
    result = Result()
    index = [Known(p["id"], norm_name(p["name"]), street_key(p["address"], city), p["kind"]) for p in known]
    ids = {k.id for k in index}
    # Most reviewed first: if two candidates match one place, it gets the one with more reviews.
    for c in sorted(candidates, key=lambda c: (-(c.reviews or 0), c.place_id)):
        decision = decisions.get(c.place_id)
        if decision == "bo":
            continue
        if c.reviews is None or not c.types:
            result.incomplete += 1
            continue
        if not passes(c):
            continue
        found = kind_of(c.types)
        if decision is None and found is None:
            result.other_type.append(c)
            continue
        kind, indoor = found or (Kind.SIGHT, None)
        if decision is not None and decision != "moi":
            if int(decision) not in ids:
                raise ValueError(f"{c.place_id}: không có nơi nào mang id {decision}")
            matched, options = int(decision), ()
        elif decision == "moi":
            matched, options = None, ()
        else:
            matched, options = _find(c, kind, index, city)
        if options or (matched is not None and str(matched) in result.ratings):
            result.unclear.append((c, options or (matched,)))
            continue
        google = {"rating": c.rating, "reviews": c.reviews, "link": c.link, "checked_on": c.checked_on}
        if matched is not None:
            result.ratings[str(matched)] = google
            continue
        result.places.append(
            {
                "id": c.place_id,
                "name": c.name,
                "kind": kind,
                "address": c.address,
                "opening_hours": c.opening_hours,
                "indoor": indoor,
                "google": google,
            }
        )
    return result


def _find(c: Candidate, kind: Kind, known: Sequence[Known], city: City) -> tuple[int | None, tuple[int, ...]]:
    """(id of a certain match, ids that need a human look). Both empty means a new place."""
    fact = PlaceFact(c.name, c.address, kind, None, None, False, "", ())
    found = match(fact, known, city)
    if found.action == "merge":
        return found.ids[0], ()
    key = street_key(c.address, city)
    options = [k for k in known if k.id in found.ids]
    exact = [k.id for k in options if key and k.street_key == key]
    if len(exact) == 1:
        return exact[0], ()
    # Google gives a clearly different street: another place or another branch.
    maybe = tuple(k.id for k in options if not (key and k.street_key) or same_street(k.street_key, key))
    return None, maybe


def to_json(result: Result, city: City, today: date) -> dict:
    return {
        "city": city.id,
        "exported_on": today.isoformat(),
        "ratings": result.ratings,
        "places": sorted(result.places, key=lambda p: p["id"]),
    }


def read_decisions(lines: Sequence[str]) -> dict[str, str]:
    """Each line: a place ID, then an app id, "moi" (new) or "bo" (skip). Text after # is a comment."""
    decisions = {}
    for line in lines:
        words = line.split("#", 1)[0].split()
        if len(words) != 2 or not (words[1] in ("moi", "bo") or words[1].isdecimal()):
            raise ValueError(f"không hiểu dòng: {line}")
        decisions[words[0]] = words[1]
    return decisions
