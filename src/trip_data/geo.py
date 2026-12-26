"""Positions of the places on the web, read from what the Google Maps scans already saved."""

import csv
import re
from collections.abc import Collection, Iterable
from pathlib import Path

from .cities import City

type Spot = tuple[float, float]  # latitude, longitude


def _spot(lat: str, lng: str) -> Spot | None:
    try:
        return float(lat), float(lng)
    except ValueError:
        return None


def read_candidates(path: Path) -> dict[str, Spot]:
    """From `trip scout`: the position is part of the Maps link. Links from the API have none."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        found = ((r["place_id"], re.search(r"!3d(-?[\d.]+)!4d(-?[\d.]+)", r["link"])) for r in csv.DictReader(f))
        return _known((place_id, _spot(m[1], m[2]) if m else None) for place_id, m in found)


def read_links(path: Path) -> dict[str, Spot]:
    """From `trip link`: no header; the last three columns are latitude, longitude and place ID."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        return _known((r[9], _spot(r[7], r[8])) for r in csv.reader(f) if len(r) == 10)


def _known(pairs: Iterable[tuple[str, Spot | None]]) -> dict[str, Spot]:
    return {place_id: spot for place_id, spot in pairs if place_id and spot}


def build(spots: dict[str, Spot], web_ids: Collection[str], city: City) -> dict[str, list[float]]:
    """Only places on the web and inside the city. 5 decimals is about 1 m."""
    return {
        place_id: [round(lat, 5), round(lng, 5)]
        for place_id, (lat, lng) in sorted(spots.items())
        if place_id in web_ids
        and city.lat_range[0] <= lat <= city.lat_range[1]
        and city.lng_range[0] <= lng <= city.lng_range[1]
    }
