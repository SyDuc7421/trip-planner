"""Reads one place or one address at a time from Google Maps: opening hours by weekday, and the position of an address."""

import re
from difflib import SequenceMatcher
from typing import TYPE_CHECKING
from urllib.parse import quote

from .cities import City
from .geo import Spot
from .scout import _check_blocked
from .text import norm

if TYPE_CHECKING:
    from playwright.sync_api import Page

DAYS = ("Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật")
SHORT = ("T2", "T3", "T4", "T5", "T6", "T7", "CN")
NEAR_NUMBERS = 10  # house numbers this close are within about 50 m of each other

# ---- opening hours ----

READ_PLACE = """() => ({
    days: [...document.querySelectorAll('table [aria-label]')].map(e => e.getAttribute('aria-label')).filter(l => /^(Thứ|Chủ Nhật)/.test(l)),
    text: document.querySelector('div[role="main"]')?.innerText.slice(0, 1500) ?? '',
})"""


def _spans(text: str) -> str | None:
    if re.search(r"mở cửa cả ngày", text, re.I):
        return "24/7"
    found = re.findall(r"(\d{1,2}:\d\d) đến (\d{1,2}:\d\d)", text)
    if found:
        return ", ".join(f"{a.zfill(5)}–{b.zfill(5)}" for a, b in found)
    return "đóng cửa" if re.search(r"đóng cửa", text, re.I) else None


def week_text(labels: list[str]) -> str | None:
    """'Thứ Hai,08:00 đến 22:30, Sao chép giờ mở cửa' for each day becomes '08:00–22:30' or 'T2–T6: 08:00–17:00, T7: đóng cửa, ...'.
    None unless all 7 days are readable. A public holiday shows its own hours, so that day takes the usual ones if the other days agree."""
    week: list[str | None] = [None] * 7
    holidays = set()
    for label in labels:
        day = next((i for i, name in enumerate(DAYS) if label.startswith(name)), None)
        if day is None:
            continue
        week[day] = _spans(label)
        if re.match(r"[^,]*\(", label):
            holidays.add(day)
    usual = {spans for i, spans in enumerate(week) if i not in holidays}
    for day in holidays:
        if week[day] not in usual:
            week[day] = next(iter(usual)) if len(usual) == 1 else None
    if None in week:
        return None
    if len(set(week)) == 1:
        return week[0] if week[0] != "đóng cửa" else None
    runs: list[list[int]] = []
    for i in range(7):
        if runs and week[runs[-1][0]] == week[i]:
            runs[-1].append(i)
        else:
            runs.append([i])
    shown = ((SHORT[r[0]] if len(r) == 1 else f"{SHORT[r[0]]}–{SHORT[r[-1]]}", week[r[0]]) for r in runs)
    return ", ".join(f"{days}: {'00:00–24:00' if spans == '24/7' else spans}" for days, spans in shown)


def read_hours(page: "Page", place_id: str) -> tuple[str, str | None]:
    """("open", hours), ("none", None) when no readable hours are shown, ("closed", None) for good, or ("failed", None)."""
    page.goto(f"https://www.google.com/maps/place/?q=place_id:{place_id}&hl=vi", wait_until="domcontentloaded")
    _check_blocked(page)
    if not _wait(page, "() => document.querySelector('div[role=main] h1')?.innerText", 12_000):
        return "failed", None
    _wait(page, "() => document.querySelectorAll('table [aria-label]').length >= 7", 3_500)
    seen = page.evaluate(READ_PLACE)
    if re.search(r"đóng (cửa )?vĩnh viễn", seen["text"], re.I):
        return "closed", None
    hours = week_text(seen["days"])
    return ("open", hours) if hours else ("none", None)


def _wait(page: "Page", condition: str, timeout: int) -> bool:
    try:
        page.wait_for_function(condition, timeout=timeout)
    except Exception as e:  # Playwright is optional, so its error class cannot be imported here
        if type(e).__name__ != "TimeoutError":
            raise
        _check_blocked(page)
        return False
    return True


# ---- position of an address ----

SHORTHAND = [
    (r"(?<=[a-zà-ỹ])(?=P(hường|\.))", " "),
    (r"\bCMT ?8\b", "Cách Mạng Tháng 8"), (r"\bXVNT\b", "Xô Viết Nghệ Tĩnh"), (r"\b(C/c|CC)(?=\s+[^\W\d])", "Chung cư"), (r"\s+-\s+(?=\d)", "-"),
    (r"^(((đầu|cuối) )?hẻm|[đd]ối diện|số)\s+(?=\d)", ""), (r"\s*\([^)]*\)", ""), (r"^(\d+)\s+(?=bis\b)", r"\1"),
]  # fmt: skip
LANDMARK = re.compile(r"\b(chung cu|cu xa|cho|kdc) (.+)")


def tidy(address: str) -> str:
    for pattern, new in SHORTHAND:
        address = re.sub(pattern, new, address, flags=re.I)
    return address.strip(" ,")


def _house(part: str) -> tuple[int, str] | None:
    m = re.match(r"\s*[A-Z]{0,2}(\d+)\S*\s+(?:Hẻm \d\S*\s+)?(.+)", part)
    if not m:
        return None
    street = re.sub(r"^((d|duong) )?(so )?", "", norm(m[2].partition("/")[0])).replace("thang tam", "thang 8")
    return int(m[1]), re.split(r" (?:phuong|quan|p|q|q\d+|tp|tan binh|binh thanh|phu nhuan|go vap|tan phu|thu duc)\b", street)[0]


def agrees(address: str, found: str) -> str | None:
    """How the address Google understood fits ours: "house" (same number), "near" (a close number), "landmark" (same market or block), or None."""
    address = tidy(address)
    if norm(found).removesuffix(" viet nam").removesuffix(" ho chi minh") == norm(address).removesuffix(" ho chi minh"):
        return None  # our own words back: Google did not find the address, and the position is a guess
    parts = address.split(",")
    mark = next((m for part in parts if (m := LANDMARK.search(norm(part)))), None)
    if mark and (LANDMARK.search(norm(parts[0])) or not _house(parts[0]) or re.match(r"\S+ lô ", parts[0], re.I)):
        kind, name = mark[1], re.split(r" (?:phuong|quan|duong)\b", mark[2])[0]
        same = f"cho {name}" in norm(found) if kind == "cho" else name in norm(found) and kind in norm(found)
        return "landmark" if same else None
    found = re.sub(r"(^|, )(\d+\S*), (?=\D)", r"\1\2 ", found)  # "465, Trần Hưng Đạo"
    ours, theirs = ([h for part in text.split(",") if (h := _house(part))] for text in (address, found))
    gaps = [abs(a[0] - b[0]) for a in ours for b in theirs if _same_street(a[1], b[1])]
    return None if not gaps or min(gaps) > NEAR_NUMBERS else "near" if min(gaps) else "house"


def _same_street(a: str, b: str) -> bool:
    if re.search(r"\d", a + b):
        return a == b  # "đường 13" is not "đường 15"
    # The sheet has typing mistakes, but in short names one letter is another street: Nguyễn Du, Nguyễn Duy.
    return a == b or (min(len(a), len(b)) >= 12 and SequenceMatcher(None, a, b).ratio() >= 0.88)


def locate(page: "Page", address: str, city: City) -> tuple[str, Spot | None]:
    """The address Google understood and its position, to be checked with agrees(). Uses directions, since the search shows a list of shops instead of the address."""
    query = quote(f"{tidy(address)}, {'' if 'HCM' in address else 'Hồ Chí Minh' if city.id == 'saigon' else city.name}", safe="")
    page.goto(f"https://www.google.com/maps/dir/{query}/{quote(city.name, safe='')}/?hl=vi", wait_until="domcontentloaded")
    _check_blocked(page)
    if not _wait(page, "() => /!1d[\\d.]+!2d[\\d.]+/.test(location.href)", 9_000):
        return "", None
    page.wait_for_timeout(700)
    lng, lat = re.search(r"!1d(-?[\d.]+)!2d(-?[\d.]+)", page.url).groups()
    found = page.evaluate("() => document.querySelector('#directions-searchbox-0 input')?.getAttribute('aria-label') ?? ''")
    found = re.sub(r"^Điểm (bắt đầu|xuất phát):?\s*", "", found)
    spot = float(lat), float(lng)
    inside = city.lat_range[0] <= spot[0] <= city.lat_range[1] and city.lng_range[0] <= spot[1] <= city.lng_range[1]
    return found, spot if inside else None
