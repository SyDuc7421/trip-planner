"""Finds the exact Google Maps place for a place that came from articles, so the web can open it directly."""

import base64
import re
import struct
from collections.abc import Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING
from urllib.parse import quote

from .cities import City
from .scout import FEED, _check_blocked
from .text import norm, street_key

if TYPE_CHECKING:
    from playwright.sync_api import Page

# Words that say what kind of place it is, not which one.
GENERIC = set("quan nha hang restaurant cafe caphe coffee ca phe tiem the and tp thanh pho khu du lich kdl chi nhanh cs co so".split())
DISHES = set(
    "bun banh canh can mi pho com ga bo heo vit lau nuong nem oc hai san seafood uot xeo beo cuon hue rieu cha chay kem che xoi tam nieu"
    " long mam tom muc sua dau hu tieu quang bakery tea tra garden house homestay view".split()
)
LODGING = re.compile(r"\b(hotel|khach san|villa|homestay|hostel|resort|motel|apartment|nha nghi)\b")
MIN_REVIEWS = 20  # without a matching address, a page with fewer reviews is too weak to trust
MIN_SHARE = 0.1  # ignore copies of a place with under 10% of the reviews of the largest match

# One entry per result. Works for both the result list and the page of a single place.
READ_HITS = """() => {
    const feed = document.querySelector('div[role="feed"]');
    if (!feed) {
        const main = document.querySelector('div[role="main"]');
        return location.pathname.startsWith('/maps/place/') && main
            ? [{name: main.getAttribute('aria-label') || '', href: location.href, text: [main.innerText.slice(0, 700),
                document.querySelector('[data-item-id="address"]')?.innerText ?? ''].join('\\n')}] : [];
    }
    return [...feed.querySelectorAll('a[href*="/maps/place/"]')].map(a => {
        let card = a;
        while (card.parentElement !== feed && card.parentElement.querySelectorAll('a[href*="/maps/place/"]').length === 1)
            card = card.parentElement;
        return {name: a.getAttribute('aria-label') || '', href: a.href, text: card.innerText};
    });
}"""


@dataclass(frozen=True)
class Hit:
    place_id: str
    name: str
    rating: float | None
    reviews: int
    text: str  # everything shown for the place, including its address
    lat: float
    lng: float
    closed: bool = False


def id_from_link(href: str) -> str | None:
    """The place ID is the pair of hex numbers in a Maps link, packed in base64."""
    pair = re.search(r"!1s0x([0-9a-f]+):0x([0-9a-f]+)", href)
    if not pair:
        return None
    raw = b"\x0a\x12\x09" + struct.pack("<Q", int(pair[1], 16)) + b"\x11" + struct.pack("<Q", int(pair[2], 16))
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def parse_hit(raw: dict, city: City) -> Hit | None:
    """None if the link is unreadable or the place is outside the city."""
    place_id, spot = id_from_link(raw["href"]), re.search(r"!3d(-?[\d.]+)!4d(-?[\d.]+)", raw["href"])
    if not place_id or not spot:
        return None
    lat, lng = float(spot[1]), float(spot[2])
    if not (city.lat_range[0] <= lat <= city.lat_range[1] and city.lng_range[0] <= lng <= city.lng_range[1]):
        return None
    shown = re.search(r"(\d)[.,](\d)\s*\(([\d.,]+)\)", raw["text"])
    rating, reviews = (float(f"{shown[1]}.{shown[2]}"), int(re.sub(r"\D", "", shown[3]))) if shown else (None, 0)
    closed = bool(re.search(r"đóng (cửa )?vĩnh viễn|permanently closed", raw["text"], re.I))
    return Hit(place_id, raw["name"].strip(), rating, reviews, raw["text"], lat, lng, closed)


def search(page: "Page", name: str, address: str | None, city: City) -> list[Hit]:
    lat, lng = sum(city.lat_range) / 2, sum(city.lng_range) / 2
    where = address if street_key(address, city) else None  # "Đường Phạm Văn Đồng" alone leads the search astray
    query = ", ".join(filter(None, [name, where, None if where and city.name in where else city.name]))
    page.goto(f"https://www.google.com/maps/search/{quote(query, safe='')}/@{lat:.4f},{lng:.4f},13z?hl=vi", wait_until="domcontentloaded")
    _check_blocked(page)
    try:
        page.wait_for_function(
            f"() => document.querySelector('{FEED}') || (location.pathname.startsWith('/maps/place/') && /!3d/.test(location.href))",
            timeout=12_000,
        )
    except Exception as e:  # Playwright is optional, so its error class cannot be imported here
        if type(e).__name__ != "TimeoutError":
            raise
        _check_blocked(page)
        return []
    page.wait_for_timeout(1_200)  # ratings and addresses appear a little later
    hits = {h.place_id: h for raw in page.evaluate(READ_HITS) if (h := parse_hit(raw, city))}
    return list(hits.values())


def _words(name: str, city: City) -> set[str]:
    skip = GENERIC | set(norm(city.name).split())
    return {w for w in re.findall(r"\w+", norm(name)) if w not in skip}


def _at_address(text: str, key: str, city: City) -> bool:
    """True if a part of the shown text is the same house number and street."""
    parts = (re.sub(r"(?i)hai tháng (tư|4)", "2/4", part) for part in re.split(r"[\n·]", text))
    return any(street_key(part, city) == key for part in parts)


def pick(name: str, address: str | None, hits: Sequence[Hit], city: City) -> tuple[Hit | None, str]:
    """The best match and how it matched: "address", "name", "moved" (same name, other address),
    "closed" (only a page at this address that Google marks as closed for good) or "none".

    A hit must first be the right place. Only among equally good matches does the highest rating win.
    """
    wanted, key = _words(name, city), street_key(re.sub(r"(?i)hai tháng (tư|4)", "2/4", address or ""), city)
    tiers: dict[str, list[Hit]] = {"address": [], "name": [], "moved": []}
    for h in hits:
        if h.closed:
            continue
        if LODGING.search(norm(h.name)) and not LODGING.search(norm(name)):
            continue  # "Hòn Chồng Hotel" is not "Hòn Chồng Cafe"
        found = _words(h.name, city)
        special = wanted - DISHES
        contained = bool(wanted) and (wanted <= found or (bool(found) and found <= wanted))
        if key and _at_address(h.text, key, city) and (contained or special & found or not special and wanted & found):
            tiers["address"].append(h)
        elif h.reviews >= MIN_REVIEWS and wanted and (wanted == found or (special and wanted <= found and len(wanted) >= 2)):
            tiers["moved" if key else "name"].append(h)
    gone = [h for h in hits if h.closed and key and _at_address(h.text, key, city)]
    if any(wanted and wanted <= _words(h.name, city) for h in gone):
        tiers["moved"] = []  # it closed, so a like-named place elsewhere is another business
    for how, group in tiers.items():
        if not group:
            continue
        most = max(h.reviews for h in group)
        group = [h for h in group if h.reviews >= most * MIN_SHARE]
        if how != "address":  # "VinWonders" beats "VinWonders gift shop"
            group = [h for h in group if _words(h.name, city) == wanted] or group
        return max(group, key=lambda h: (h.rating or 0, h.reviews)), how
    return (gone[0], "closed") if gone else (None, "none")


def find(page: "Page", name: str, address: str | None, city: City) -> tuple[Hit | None, str]:
    """Searches with the address, then by name alone, since an outdated address can hide the place."""
    hit, how = pick(name, address, search(page, name, address, city), city)
    if (hit and how != "closed") or not street_key(address, city):
        return hit, how
    page.wait_for_timeout(2_000)
    again, how_again = pick(name, address, search(page, name, None, city), city)
    return (again, how_again) if again else (hit, how)
