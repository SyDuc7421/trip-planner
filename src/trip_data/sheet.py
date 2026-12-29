"""Reads a hand-made spreadsheet of places to eat and turns it into web data. No database: the sheet is a list of tips, not a source."""

import csv
import json
import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from itertools import pairwise
from pathlib import Path
from statistics import median
from typing import TYPE_CHECKING
from urllib.parse import quote

from .cities import City
from .food import dishes
from .geo import Spot
from .maps_link import DISHES, LODGING, Hit, _at_address, _words, pick, search
from .maps_page import agrees
from .models import Kind
from .scout import Candidate, passes
from .text import norm, street_key

if TYPE_CHECKING:
    from playwright.sync_api import Page

type Boundary = list[list[Spot]]  # lines that together enclose an area, in any order

TITLE = "Food tour SG"
URL = "https://docs.google.com/spreadsheets/d/1uJk8tFBuAJDHo8XD7J69vzjufjPwGyXqxsU5kzA2R-8/edit?gid=0#gid=0"
MIN_RATING = 4.0
# Places found by keyword only. The scan returns far more than anyone can look at, and also shops, banks and restaurants, so the name must fit.
MIN_REVIEWS = {Kind.FOOD: 100, Kind.CAFE: 100, Kind.SIGHT: 150}
PARISH = re.compile(r"\b(nha tho|giao xu)\b")  # every neighbourhood has one; only the well-known ones are worth a visit
MIN_PARISH_REVIEWS = 500
FITS = {
    Kind.CAFE: re.compile(r"\b(cafe|caphe|ca phe|coffee|kafe|caffe|cafein|tra sua|tea|tiem tra|roaster\w*|barista|espresso|rooftop|starbucks|katinat|phuc long|phe la)\b"),
    Kind.SIGHT: re.compile(
        r"\b(chua|tu vien|thien tu|mieu|den|dinh|hoi quan|quoc tu|nha tho|vuong cung|giao xu|cong vien|thao cam vien|vuon thu|ho con rua|quang truong"
        r"|bao tang|museum|gallery|trien lam|di tich|cot co|ben nha rong|ben bach dang|buu dien|nha hat|dia dao|pho di bo|duong sach|cho|market|mall|center|centre"
        r"|vincom|gigamall|vivocity|union square|khu du lich|suoi tien|dam sen|khu vui choi|jump arena|tiniworld|timezone|snow town|vietopia|landmark|skydeck)\b"
    ),
}
OTHER = re.compile(r"\b(cho thue|van phong|cong chung|can ho|laptop|sieu thi|ngan hang|kfc|nguyen lieu|coffee|cafe|nha hang|cgv|hop qua|cong ty)\b")
DISTRICT_KM = {"thuduc": 12, "q7": 8, "tanphu": 8}  # how far a house number may be from the middle of its district; 4 for the others
SAME_KM = 0.1  # two places with one name this close are the same place

# District in the sheet or in an address: key in public/cities/saigon.js, name to show. Checked in this order.
DISTRICTS = [
    (r"thu dau mot|di an|thuan an", None, None),  # outside the city
    (r"quan 10|q ?10", "q10", "Quận 10"), (r"quan 11|q ?11", "q11", "Quận 11"),
    (r"thu duc|quan [29]|q ?[29]", "thuduc", "Thủ Đức"),
    (r"quan 12|q ?12|hoc mon", "q12", "Quận 12"), (r"quan 1|q ?1", "q1", "Quận 1"), (r"quan 3|q ?3", "q3", "Quận 3"), (r"quan 4|q ?4", "q4", "Quận 4"),
    (r"quan 5|q ?5", "q5", "Quận 5"), (r"quan 6|q ?6", "q6", "Quận 6"), (r"quan 7|q ?7", "q7", "Quận 7"),
    (r"quan 8|q ?8", "q8", "Quận 8"), (r"nha be", "q7", "Nhà Bè"),
    (r"binh thanh", "binhthanh", "Bình Thạnh"), (r"phu nhuan", "phunhuan", "Phú Nhuận"), (r"go vap", "govap", "Gò Vấp"),
    (r"tan binh", "tanbinh", "Tân Bình"), (r"tan phu", "tanphu", "Tân Phú"), (r"binh tan", "tanphu", "Bình Tân"),
]  # fmt: skip


@dataclass(frozen=True)
class Row:
    id: int
    name: str
    kind: Kind
    dish: str | None
    address: str | None
    area: str | None
    opening_hours: str | None
    price: tuple[int, int] | None
    note: str | None


# ---- hours and prices ----

_TIME = r"(\d{1,2})(?:\s?([:;hg])\s?([0-5]\d)?)?"
_SPAN = re.compile(rf"(?<!\d){_TIME}\s*(?:sáng|trưa|chiều)?\s*(?:-|–|_|tới|đến)\s*{_TIME}(?![\dhg])\s*(khuya|sáng hôm sau|sán?g|trưa)?")
_DAY = r"(?:thứ\s?([2-7])|t([2-7])|(chủ nhật|cn))(?!\w)"
_CLOSED = re.compile(rf"nghỉ\s*(?:vào\s*)?{_DAY}(?:\s*hàng tuần)?(?:,?\s*(?:và\s*)?(?:ngày\s*)?rằm\s*1\s*[-,]\s*15)?|{_DAY}\s*nghỉ")
_DAY_MINUTES = 1440


def _clean(text: str) -> str:
    return " ".join(unicodedata.normalize("NFC", text).split())


def parse_hours(text: str, note: str = "") -> str | None:
    """'6-10h30; 14h30-18h30 (Thứ 6 nghỉ)' becomes '06:00–10:30, 14:30–18:30 (nghỉ thứ 6)'.
    None unless every word is understood: 'until sold out' does not say when a place closes."""
    s = _clean(text).lower()
    if s == "24/24":
        return "24/7"
    closed = _CLOSED.search(s) or _CLOSED.search(_clean(note).lower())
    s = _CLOSED.sub(" ", s)
    spans = []
    for m in _SPAN.finditer(s):
        h1, mark1, m1, h2, mark2, m2, when = m.groups()
        start, end = int(h1) * 60 + int(m1 or 0), int(h2) * 60 + int(m2 or 0)
        if when == "khuya" and h2 == "12":
            end = _DAY_MINUTES
        if not (mark1 or mark2) or start >= _DAY_MINUTES or end > _DAY_MINUTES:
            return None
        spans.append((start, _DAY_MINUTES if end == _DAY_MINUTES - 1 else end))
    if not spans or re.sub(r"[\s|,;.()]|(?<!\w)và(?!\w)", "", _SPAN.sub(" ", s)):
        return None
    # "00:01-02:00 | 16:00-23:59" is one evening that runs past midnight.
    late = next((x for x in spans if x[1] == _DAY_MINUTES), None)
    early = next((x for x in spans if x[0] <= 1), None)
    if late and early and late != early:
        spans = [x for x in spans if x not in (late, early)] + [(late[0], early[1])]
    if any((end - start) % _DAY_MINUTES > 20 * 60 for start, end in spans):
        return None  # "15h-12h" more likely means midnight or a typing mistake
    if any(start == end for start, end in spans):
        return None
    shown = ", ".join(f"{a // 60:02}:{a % 60:02}–{b // 60 % 24:02}:{b % 60:02}" for a, b in sorted(spans))
    if closed:
        day = next((g for g in closed.groups() if g), "")
        shown += f" (nghỉ {f'thứ {day}' if day.isdigit() else 'chủ nhật'})"
    return shown


def parse_price(text: str) -> tuple[int, int] | None:
    """'22-31k' or '5.000đ - 15.000đ' as (low, high). None for anything vaguer, such as 'từ 17k'."""
    s = _clean(text).lower().removesuffix("/phần")
    if not re.fullmatch(r"\d+(\.000)?\s*[kđ]?(\s*-\s*\d+(\.000)?\s*[kđ]?){0,2}\.?", s):
        return None
    amounts = [int(n.replace(".", "")) for n in re.findall(r"\d+(?:\.000)?", s)]
    amounts = [n * 1000 if n < 1000 else n for n in amounts]
    return (amounts[0], amounts[-1]) if amounts == sorted(amounts) else None


# ---- the sheet ----


def district(text: str) -> tuple[str | None, str | None] | None:
    """(area key, name). (None, None) is outside the city; None means the text names no district."""
    s = norm(text)
    return next(((key, name) for pattern, key, name in DISTRICTS if re.search(rf"\b({pattern})\b", s)), None)


def read(path: Path, city: City) -> list[Row]:
    """One row per branch when the sheet lists several addresses. Rows that say nothing about where the place is are left out."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        raw = list(csv.DictReader(f))
    rows, seen = [], set()
    for r in raw:
        name = _clean(r["Tên quán"])
        if len(name) > 120:
            continue  # a pasted post, not a place
        for i, (address, area) in enumerate(_addresses(r["Tên đường"], r["Quận"])):
            key = (norm(name), street_key(address, city) or norm(address or ""), area)
            if key in seen:
                continue
            seen.add(key)
            number = int(r["STT"])
            rows.append(_row(number if i == 0 else number * 1000 + i, name, address, area, r))
    return rows


def _addresses(text: str, column: str) -> list[tuple[str | None, str]]:
    lines = [re.sub(r"^(\W+|(chi nhánh|xe) \d+ ?: ?)+", "", _clean(x), flags=re.I).strip(" ,.") for x in text.splitlines()]
    lines = [x for x in lines if x]
    branches = [x for x in lines if re.search(r"\d", x)] or [" ".join(lines)]
    found = []
    for line in branches:
        # The street comes first, so only what follows it can name a district: "12 Quận 8" but not "Nguyễn Tân Phú".
        where = district(line.partition(",")[2] or line) if len(branches) > 1 or not column.strip() else None
        where = where or (district(column) if column.strip() else None)
        if not where or not where[0]:
            continue
        key, name = where
        found.append((line if district(line) == where else ", ".join(filter(None, [line, name])), key))
    return found


def _row(id: int, name: str, address: str | None, area: str, r: dict[str, str]) -> Row:
    hours, price, note, dish = (_clean(r[k]) for k in ("Giờ mở cửa", "Khoảng giá", "Note", "Tên món"))
    if (parse_price(hours) and not parse_hours(hours)) or (parse_hours(price) and not hours):
        hours, price = price if parse_hours(price) else "", hours if parse_price(hours) else ""  # typed in the wrong column
    opening_hours, amounts = parse_hours(hours, note), parse_price(price)
    notes = [
        note.strip(" ."),
        f"Giờ ghi trong danh sách: {hours}" if hours and not opening_hours else "",
        f"Giá ghi trong danh sách: {price}" if not amounts and re.search(r"\dk|bình dân|sinh viên", price, re.I) else "",
    ]
    drinks = norm(r["Phân loại món"]) == "quan nuoc" or re.search(r"\b(cafe|ca phe|tra sua)\b", norm(dish))
    return Row(id, name, Kind.CAFE if drinks else Kind.FOOD, dish or None, address, area, opening_hours, amounts, ". ".join(filter(None, notes)) or None)


# ---- Google Maps ----


def find(page: "Page", row: Row, city: City) -> tuple[Hit | None, str]:
    """Names in the sheet are often descriptions, so when no page has the name, "street" gives the position of the house number.
    A page with the same name at another address may be another branch and is not used."""
    hits = search(page, row.name, row.address, city)
    hit, how = pick(row.name, row.address, hits, city)
    if how != "address":
        hits += search(page, "", row.address, city)
        hit, how = pick(row.name, row.address, hits, city)
    if how == "address" or (how == "closed" and _words(row.name, city) & _words(hit.name, city)):
        return hit, how
    if same := [h for h in hits if not h.closed and _same_alley(row, h, city)]:
        return max(same, key=lambda h: h.reviews), "address"
    key = street_key(row.address, city)
    there = next((h for h in hits if _at_address(h.text, key, city)), None)
    return there, "street" if there else "none"


def _same_alley(row: Row, hit: Hit, city: City) -> bool:
    """Google often has 682 where the sheet has 682/20. That is enough when a word of the name other than the dish matches too."""

    def base(text: str | None) -> tuple[str, str] | None:
        m = re.match(r"(?:hem )?(\d+)\S* (.+)", street_key(re.sub(r"^(\d+)[A-Z]{1,3}(?=/)", r"\1", (text or "").strip()), city) or "")
        return (m[1], m[2]) if m else None

    wanted = base(row.address)
    own_words = (_words(row.name, city) - DISHES) & _words(hit.name, city)
    return bool(wanted and own_words) and any(base(part) == wanted for part in re.split(r"[\n·]", hit.text))


# ---- web data ----


@dataclass(frozen=True)
class Found:
    """What `trip sheet --scan` found on Google Maps for a row."""

    how: str
    rating: float | None
    spot: Spot | None
    place_id: str | None


def read_scan(path: Path) -> dict[int, Found]:
    found = {}
    with path.open(encoding="utf-8", newline="") as f:
        for id, _, _, how, _, rating, _, lat, lng, place_id in csv.reader(f):
            found[int(id)] = Found(how, float(rating) if rating else None, (float(lat), float(lng)) if lat else None, place_id or None)
    return found


def build(rows: Sequence[Row], scan: dict[int, Found], today: date, city: City) -> tuple[dict, dict[str, int]]:
    """The web data and how many rows were left out, by reason."""
    places, taken, dropped = [], set(), {"closed": 0, "rating": 0, "duplicate": 0}
    for row in rows:
        hit = scan.get(row.id)
        if hit and hit.how == "closed":
            dropped["closed"] += 1
            continue
        exact = hit if hit and hit.how == "address" else None  # the same name elsewhere may be another branch
        if exact and exact.rating is not None and exact.rating < MIN_RATING:
            dropped["rating"] += 1
            continue
        if exact and exact.place_id in taken:
            dropped["duplicate"] += 1
            continue
        if exact:
            taken.add(exact.place_id)
        price = {"item": (row.dish or "món chính").lower(), "unit": "person", "day_type": "any", "origin": "sheet", "observed_on": None, "domain": TITLE}
        places.append(
            {
                "id": row.id, "name": row.name, "kind": row.kind, "dish": row.dish, "address": row.address, "area": row.area,
                "opening_hours": row.opening_hours, "note": row.note, "indoor": None, "lat": None, "lng": None,
                "google_place_id": exact.place_id if exact else None, "listed": True, "reviewed": False, "called_on": None,
                "level": "nominated", "source_count": 0, "suggest": False, "why_not": None, "price_good": False, "sources": [],
                "prices": [price | {"low": row.price[0], "high": row.price[1]}] if row.price else [],
            }  # fmt: skip
        )
    return {"city": city.id, "exported_on": today.isoformat(), "list": {"title": TITLE, "url": URL}, "places": places}, dropped


def read_hours(path: Path) -> dict[str, tuple[str, str | None]]:
    """What `trip sheet --details` read on the page of each place: (status, opening hours)."""
    return {r[0]: (r[2], r[3] or None) for r in _rows(path)}


def read_spots(path: Path) -> dict[int, Spot]:
    """Positions of addresses, only where Google understood the address as the sheet has it."""
    return {int(r[0]): (float(r[4]), float(r[5])) for r in _rows(path) if r[4] and agrees(r[2], r[3])}


def _rows(path: Path) -> list[list[str]]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.reader(f))


def add_hours(places: list[dict], hours: dict[str, tuple[str, str | None]]) -> list[dict]:
    """Drops places that closed for good and fills in missing opening hours, saying that they come from Google."""
    out = []
    for p in places:
        status, text = hours.get(p.get("google_place_id") or p["id"], ("", None))
        if status != "closed":
            out.append(p | {"opening_hours": text, "hours_from": "google"} if text and not p["opening_hours"] else p)
    return out


def areas_first(places: Sequence[dict], areas: Sequence[str]) -> list[dict]:
    return sorted(places, key=lambda p: areas.index(p["area"]) if p["area"] in areas else len(areas))


def position_key(place: dict) -> str:
    """Key of a place in the positions file, as withSpots() in finder.js reads it."""
    return place["google_place_id"] or str(place["id"])


def positions(web: dict, scan: dict[int, Found], located: dict[int, Spot] | None = None) -> dict[str, Spot]:
    """Streets in different districts share names, so a position known only by house number must be near the other places of its district."""
    hits = [(p, hit) for p in web["places"] if (hit := scan.get(p["id"])) and hit.spot]
    sure: dict[str, list[Spot]] = {}
    for p, hit in hits:
        if hit.how == "address":
            sure.setdefault(p["area"], []).append(hit.spot)
    middle = {area: (median(s[0] for s in spots), median(s[1] for s in spots)) for area, spots in sure.items()}
    found = {position_key(p): hit.spot for p, hit in hits if hit.how == "address"}
    for p in web["places"]:
        spot = (located or {}).get(p["id"]) or next((hit.spot for q, hit in hits if q is p and hit.how == "street"), None)
        if spot and p["area"] in middle and _km(spot, middle[p["area"]]) <= DISTRICT_KM.get(p["area"], 4):
            found.setdefault(position_key(p), spot)
    return found


def read_districts(path: Path) -> dict[str, Boundary]:
    return json.loads(path.read_text("utf-8"))["districts"]


def district_at(spot: Spot, districts: dict[str, Boundary]) -> str | None:
    """A point is inside when a line going east from it crosses the boundary an odd number of times. That also holds for two districts
    under one key: a line they share counts twice."""
    lat, lng = spot

    def crosses(a: Spot, b: Spot) -> bool:
        return (a[0] > lat) != (b[0] > lat) and lng < a[1] + (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0])

    return next((key for key, lines in districts.items() if sum(crosses(a, b) for line in lines for a, b in pairwise(line)) % 2), None)


def build_google(
    found: Iterable[tuple[Kind, Candidate, Spot]], web: dict, spots: dict[str, Spot], districts: dict[str, Boundary], today: date, city: City
) -> dict:
    """Places found by keyword, without those the sheet already has."""
    named: dict[str, list[Spot]] = {}
    for p in web["places"]:
        if spot := spots.get(position_key(p)):
            named.setdefault(norm(p["name"]), []).append(spot)
    skip, places = {p["google_place_id"] for p in web["places"]}, {}
    listed: dict[str, list[dict]] = {}
    for p in web["places"]:
        if key := street_key(p.get("address"), city):
            listed.setdefault(key, []).append(p)
    for kind, c, spot in found:
        if c.place_id in skip or c.place_id in places or not _fits(kind, c):
            continue
        if any(_words(p["name"], city) & _words(c.name, city) for p in listed.get(street_key(c.address, city) or "", [])):
            continue  # the sheet has it, without its Google page
        if any(_km(spot, s) <= SAME_KM for s in named.get(norm(c.name), [])):
            continue
        link = f"https://www.google.com/maps/search/?api=1&query={quote(c.name, safe='')}&query_place_id={c.place_id}"
        places[c.place_id] = {
            "id": c.place_id, "name": c.name, "kind": kind, "address": None, "opening_hours": None, "indoor": None,
            "area": district_at(spot, districts), "google": {"link": link},
        }  # fmt: skip
        if kind == Kind.FOOD:
            places[c.place_id]["dish"] = ", ".join(dishes(c.name, c.category))
    return {"city": city.id, "exported_on": today.isoformat(), "ratings": {}, "places": [places[k] for k in sorted(places)]}


def _fits(kind: Kind, c: Candidate) -> bool:
    name = norm(c.name)
    enough = MIN_PARISH_REVIEWS if PARISH.search(name) else MIN_REVIEWS[kind]
    if not passes(c) or (c.reviews or 0) < enough or LODGING.search(name):
        return False
    if kind == Kind.FOOD:
        return bool(dishes(c.name, c.category))
    if not FITS[kind].search(name):
        return False
    return not OTHER.search(re.sub(FITS[kind], " ", name) if kind == Kind.CAFE else name)


def _km(a: Spot, b: Spot) -> float:
    return (((a[0] - b[0]) * 111) ** 2 + ((a[1] - b[1]) * 109) ** 2) ** 0.5  # flat is close enough at this size
