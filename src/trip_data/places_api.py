"""Place IDs from Google (IDs only, per policy) and coordinates from OpenStreetMap."""

import time
from collections.abc import Callable
from urllib.parse import quote, quote_plus

import httpx

from .cities import City

GOOGLE_SEARCH = "https://places.googleapis.com/v1/places:searchText"
OSM_SEARCH = "https://nominatim.openstreetmap.org/search"

_last_osm_call = float("-inf")


def google_ids(client: httpx.Client, query: str, api_key: str) -> list[str]:
    response = client.post(
        GOOGLE_SEARCH,
        json={"textQuery": query, "languageCode": "vi"},
        headers={"X-Goog-Api-Key": api_key, "X-Goog-FieldMask": "places.id"},
    )
    response.raise_for_status()
    return [p["id"] for p in response.json().get("places", [])]


def maps_link(place_id: str) -> str:
    return f"https://www.google.com/maps/search/?api=1&query=Google&query_place_id={quote(place_id)}"


def maps_search(name: str, address: str | None, city: City) -> str:
    return f"https://www.google.com/maps/search/?api=1&query={quote_plus(f'{name} {address or ""} {city.name}')}"


def osm_locate(
    client: httpx.Client,
    address: str,
    user_agent: str,
    city: City,
    sleep: Callable[[float], None] = time.sleep,
) -> tuple[float, float] | None:
    """Coordinates of an address, or None if not found or outside the city."""
    global _last_osm_call
    wait = 1.0 - (time.monotonic() - _last_osm_call)
    if wait > 0:
        sleep(wait)
    _last_osm_call = time.monotonic()
    response = client.get(
        OSM_SEARCH,
        params={"q": address, "format": "jsonv2", "limit": 1, "countrycodes": "vn"},
        headers={"User-Agent": user_agent},
    )
    response.raise_for_status()
    for hit in response.json():
        lat, lng = float(hit["lat"]), float(hit["lon"])
        if city.lat_range[0] <= lat <= city.lat_range[1] and city.lng_range[0] <= lng <= city.lng_range[1]:
            return lat, lng
    return None
