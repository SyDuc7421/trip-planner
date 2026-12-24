"""Tìm quán ứng viên trên Google Maps, bằng trình duyệt thật hoặc Places API. Kết quả nằm trong file CSV, không vào database."""

import csv
import re
from collections.abc import Iterable
from dataclasses import asdict, dataclass, fields
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import quote, urlsplit

import httpx

from .cities import City
from .constants import SCOUT_TIERS
from .places_api import GOOGLE_SEARCH, maps_link

if TYPE_CHECKING:
    from playwright.sync_api import Page

FEED = 'div[role="feed"]'
WAIT_FOR_PERSON_MS = 120_000  # đủ để người dùng tự bấm trang xin đồng ý cookie
SCROLL_PAUSE_MS = 1_500
MAX_IDLE_SCROLLS = 5
MAX_SCROLLS = 100

# Mỗi quán là một link /maps/place/; nhãn sao nằm trong thẻ bao quanh gần nhất chỉ chứa quán đó.
READ_CARDS = """feed => [...feed.querySelectorAll('a[href*="/maps/place/"]')].map(a => {
    let card = a;
    while (card.parentElement !== feed && card.parentElement.querySelectorAll('a[href*="/maps/place/"]').length === 1)
        card = card.parentElement;
    const labels = [...card.querySelectorAll('[role="img"][aria-label]')].map(e => e.getAttribute('aria-label'));
    return {name: a.getAttribute('aria-label') || '', href: a.href, labels};
})"""


class Blocked(Exception):
    """Google chặn hoặc đòi CAPTCHA."""


class NoList(Exception):
    """Trang không hiện danh sách kết quả."""


@dataclass(frozen=True)
class Candidate:
    place_id: str
    name: str
    rating: float | None
    reviews: int | None  # None: không đọc được, khác với 0
    link: str
    # Chỉ Places API mới có các mục dưới đây.
    address: str | None = None
    types: tuple[str, ...] = ()  # loại chính đứng đầu
    opening_hours: str | None = None
    checked_on: str | None = None


def parse_label(label: str) -> tuple[float | None, int | None]:
    """'4,5 sao 1.234 bài đánh giá' hoặc '4.5 stars 1,234 Reviews' thành (4.5, 1234)."""
    label = label.replace("\xa0", " ").lower()
    stars = re.search(r"(\d(?:[.,]\d)?) *(?:sao|stars?)\b", label)
    count = re.search(r"(\d[\d.,]*) *(k|n|nghìn)? *(?:bài|lượt|đánh giá|reviews?)", label)
    rating = float(stars[1].replace(",", ".")) if stars else None
    if not count:
        return rating, None
    if count[2]:
        return rating, round(float(count[1].replace(",", ".")) * 1000)
    return rating, int(re.sub(r"[.,]", "", count[1]))


def parse_card(card: dict, city: City) -> Candidate | None:
    """None nếu link không có place ID hoặc quán nằm ngoài thành phố."""
    place_id = re.search(r"!19s([\w-]+)", card["href"])
    if not place_id:
        return None
    spot = re.search(r"!3d(-?[\d.]+)!4d(-?[\d.]+)", card["href"])
    if spot:
        lat, lng = float(spot[1]), float(spot[2])
        if not (city.lat_range[0] <= lat <= city.lat_range[1] and city.lng_range[0] <= lng <= city.lng_range[1]):
            return None
    rating = reviews = None
    for label in card["labels"]:
        rating, reviews = parse_label(label)
        if rating is not None:
            break
    return Candidate(place_id[1], card["name"].strip(), rating, reviews, card["href"])


def passes(c: Candidate) -> bool:
    """Theo SCOUT_TIERS. Không rõ số lượt thì xét mức sao thấp nhất rồi để người xem kiểm tra,
    vì Google ẩn số này với khách chưa đăng nhập."""
    if c.rating is None:
        return False
    if c.reviews is None:
        return c.rating >= min(rating for _, rating in SCOUT_TIERS)
    return next((c.rating >= rating for reviews, rating in SCOUT_TIERS if c.reviews >= reviews), False)


def search(page: "Page", query: str, city: City) -> list[Candidate]:
    """Mở một truy vấn, cuộn tới hết danh sách rồi đọc các quán."""
    from playwright.sync_api import TimeoutError as PlaywrightTimeout

    lat, lng = sum(city.lat_range) / 2, sum(city.lng_range) / 2
    url = f"https://www.google.com/maps/search/{quote(query, safe='')}/@{lat:.4f},{lng:.4f},13z?hl=vi"
    page.goto(url, wait_until="domcontentloaded")
    _check_blocked(page)
    feed = page.locator(FEED).first
    try:
        feed.wait_for(timeout=WAIT_FOR_PERSON_MS)
    except PlaywrightTimeout as e:
        _check_blocked(page)
        raise NoList("không thấy danh sách kết quả") from e
    seen = idle = 0
    for _ in range(MAX_SCROLLS):
        feed.evaluate("e => e.scrollTo(0, e.scrollHeight)")
        page.wait_for_timeout(SCROLL_PAUSE_MS)
        _check_blocked(page)
        count = feed.locator('a[href*="/maps/place/"]').count()
        idle = 0 if count > seen else idle + 1
        seen = count
        if idle >= MAX_IDLE_SCROLLS:
            break
    found = (parse_card(card, city) for card in feed.evaluate(READ_CARDS))
    return list({c.place_id: c for c in found if c}.values())


def search_api(client: httpx.Client, query: str, api_key: str, city: City) -> list[Candidate]:
    """Text Search (New), tối đa 60 quán mỗi từ khóa. Mỗi trang 20 quán là một lượt gọi tính phí."""
    wanted = (
        "id", "displayName", "rating", "userRatingCount", "googleMapsUri", "formattedAddress", "primaryType", "types",
        "businessStatus", "regularOpeningHours.periods",
    )  # fmt: skip
    body = {
        "textQuery": query,
        "languageCode": "vi",
        "pageSize": 20,
        # Google làm tròn lên theo bước 0,5 nên phải làm tròn xuống trước
        "minRating": int(min(rating for _, rating in SCOUT_TIERS) * 2) / 2,
        "locationRestriction": {
            "rectangle": {
                "low": {"latitude": city.lat_range[0], "longitude": city.lng_range[0]},
                "high": {"latitude": city.lat_range[1], "longitude": city.lng_range[1]},
            }
        },
    }
    headers = {
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": ",".join([*(f"places.{f}" for f in wanted), "nextPageToken"]),
    }
    found: dict[str, Candidate] = {}
    for _ in range(3):
        response = client.post(GOOGLE_SEARCH, json=body, headers=headers)
        response.raise_for_status()
        data = response.json()
        for p in data.get("places", []):
            if p.get("businessStatus", "OPERATIONAL") != "OPERATIONAL":
                continue
            types = [p["primaryType"]] if "primaryType" in p else []
            found[p["id"]] = Candidate(
                place_id=p["id"],
                name=p.get("displayName", {}).get("text", "").strip(),
                rating=p.get("rating"),
                reviews=p.get("userRatingCount", 0),  # Google bỏ trường này khi quán chưa có đánh giá nào
                link=p.get("googleMapsUri") or maps_link(p["id"]),
                address=p.get("formattedAddress"),
                types=tuple(dict.fromkeys(types + p.get("types", []))),
                opening_hours=hours_text(p.get("regularOpeningHours", {}).get("periods", [])),
                checked_on=date.today().isoformat(),
            )
        if not data.get("nextPageToken"):
            break
        body["pageToken"] = data["nextPageToken"]
    return list(found.values())


def hours_text(periods: list[dict]) -> str | None:
    """Giờ mở cửa nếu cả 7 ngày giống nhau, ví dụ "06:00-10:00, 15:00-20:00". Khác nhau thì None, để không ghi sai."""
    if len(periods) == 1 and "close" not in periods[0]:
        return "Cả ngày"
    days: dict[int, list[str]] = {}
    for p in periods:
        if "close" not in p:
            return None
        start, end = (f"{t.get('hour', 0):02}:{t.get('minute', 0):02}" for t in (p["open"], p["close"]))
        days.setdefault(p["open"].get("day", 0), []).append(f"{start}-{end}")
    shapes = {tuple(sorted(spans)) for spans in days.values()}
    return ", ".join(shapes.pop()) if len(days) == 7 and len(shapes) == 1 else None


def _check_blocked(page: "Page") -> None:
    if urlsplit(page.url).path.startswith("/sorry"):
        raise Blocked("Google đòi CAPTCHA")


def save(path: Path, candidates: Iterable[Candidate]) -> int:
    """Gộp vào file CSV theo place ID, trả về số quán mới."""
    columns = [f.name for f in fields(Candidate)]
    rows: dict[str, dict] = {}
    if path.exists():
        with path.open(encoding="utf-8-sig", newline="") as f:
            rows = {r["place_id"]: r for r in csv.DictReader(f)}
    before = len(rows)
    for c in candidates:
        new = asdict(c) | {"types": " ".join(c.types)}
        # Lần chạy bằng trình duyệt không được xóa mất thông tin đã lấy từ API.
        rows[c.place_id] = rows.get(c.place_id, {}) | {k: v for k, v in new.items() if v not in (None, "")}
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:  # BOM để Excel đọc đúng tiếng Việt
        writer = csv.DictWriter(f, columns)
        writer.writeheader()
        writer.writerows(rows.values())
    return len(rows) - before


def load(path: Path) -> list[Candidate]:
    with path.open(encoding="utf-8-sig", newline="") as f:
        return [
            Candidate(
                place_id=r["place_id"],
                name=r["name"],
                rating=float(r["rating"]) if r["rating"] else None,
                reviews=int(r["reviews"]) if r["reviews"] else None,
                link=r["link"],
                address=r.get("address") or None,
                types=tuple((r.get("types") or "").split()),
                opening_hours=r.get("opening_hours") or None,
                checked_on=r.get("checked_on") or None,
            )
            for r in csv.DictReader(f)
        ]
