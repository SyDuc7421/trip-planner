"""Chuẩn hóa tên, địa chỉ và đọc giá tiếng Việt."""

import re
import unicodedata
from dataclasses import dataclass

import tldextract

from .cities import City

_PREFIXES = (
    "tiem ca phe", "quan ca phe", "nha hang", "ca phe", "quan", "tiem", "cafe", "coffee",
)  # dài trước, ngắn sau


def _fold(s: str) -> str:
    """Chữ thường, bỏ dấu, đ thành d; giữ nguyên dấu câu."""
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s.replace("đ", "d")


def norm(s: str) -> str:
    return " ".join(re.sub(r"[\W_]+", " ", _fold(s)).split())


def norm_name(s: str) -> str:
    n = norm(s)
    for prefix in _PREFIXES:
        if n.startswith(prefix + " "):
            return n[len(prefix) + 1 :]
    return n


# Từ đây trở đi không còn là số nhà và tên đường. Tên phường đã đổi nên cũng bỏ.
_REST = r"\b(phuong|p\.? ?\d+|tp\b|thanh pho|gan|doi dien|canh|{city}|(tinh )?{province})\b.*"
_LABEL = re.compile(r"^\s*(dia chi|d/c)\s*:?")
_FILLER = re.compile(r"\b(duong|so|d)\b\.?(?!\w)")
# Phải bắt đầu bằng số nhà, có thể đứng sau "hẻm". "Quốc lộ 20" hay "cách 5km" không đủ để so.
_HOUSE = re.compile(r"((hem|ngo|kiet) )?\d+[a-z]?(/\d+[a-z]?)* (?!(km|m|phut)\b)\S")


def street_key(address: str | None, city: City) -> str | None:
    """Số nhà và tên đường, hoặc None nếu địa chỉ không đủ rõ để so hai nơi."""
    if not address:
        return None
    rest = _REST.format(city=norm(city.name), province=norm(city.province))
    s = re.sub(r"\([^)]*\)", " ", _fold(address))
    s = re.sub(r"\b(\d{1,2}) thang (\d{1,2})\b", r"\1/\2", s)
    for segment in re.split(r",|\s[-–—]\s", _LABEL.sub("", s)):
        segment = _FILLER.sub(" ", re.sub(rest, "", segment))
        key = " ".join(re.sub(r"[^\w/]+", " ", segment).split())
        if _HOUSE.match(key):
            return key
    return None


_NUMBER = re.compile(r"(?<![\d.,])(?:\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+(?:[.,]\d{1,2})?(?!\d))")
_GROUPED = re.compile(r"[1-9]\d{0,2}(?:[.,]\d{3})+")
_SCALE = re.compile(r"\s*(k|nghìn|ngàn|triệu|tr)(?![^\W\d_])")
_CURRENCY = re.compile(r"\s*(?:vnđ|vnd|đồng|đ|₫)(?![^\W\d_])")
_HALF = re.compile(r"\s*rưỡi\b")
# Phần lẻ sau "triệu": "500 nghìn", "500.000", "2 trăm", hoặc số cuối câu như "1 triệu 5", "1tr250".
_EXTRA = re.compile(
    r"\s*(?P<n>\d{1,3})(?:(?P<thousand>[.,]000(?!\d)|\s*(?:k|nghìn|ngàn)\b)|(?P<hundred>\s*trăm\b)"
    r"|(?=\s*(?:$|[^\w\s.,]|[.,](?!\d)|(?:vnđ|vnd|đồng|đ)\b)))"
)
_RANGE = re.compile(r"\s*(?:-|–|—|~|đến|tới)\s*")
_LENGTH = re.compile(r"\s*(?:k?m|mét)\b")
_SCALES = {"k": 1000, "nghìn": 1000, "ngàn": 1000, "triệu": 10**6, "tr": 10**6}


@dataclass(frozen=True)
class _Amount:
    value: int
    scale: int | None  # nghìn hoặc triệu, nếu có viết ra
    grouped: bool  # viết đủ số không, như 25.000
    is_money: bool
    end: int


def _amount_at(s: str, number: re.Match) -> _Amount | None:
    """Đọc một số tiền. None nếu có phần lẻ không hiểu chắc, như "2 triệu 3 ngày"."""
    raw, end = number[0], number.end()
    grouped = _GROUPED.fullmatch(raw) is not None
    value = float(re.sub(r"[.,]", "", raw) if grouped else raw.replace(",", "."))
    scale = None
    if m := _SCALE.match(s, end):
        scale, end = _SCALES[m[1]], m.end()
        value *= scale
        if half := _HALF.match(s, end):
            value, end = value + scale / 2, half.end()
        elif scale == 10**6 and (extra := _EXTRA.match(s, end)):
            n, end = extra["n"], extra.end()
            if extra["thousand"]:
                value += int(n) * 1000
            elif extra["hundred"]:
                value += int(n) * 100_000
            else:
                value += int(n) * 10 ** (6 - len(n))
        elif re.match(r"\s*\d", s[end:]):
            return None
    currency = _CURRENCY.match(s, end)
    if currency:
        end = currency.end()
    is_length = scale is None and currency is None and _LENGTH.match(s, end)
    is_money = not is_length and (scale is not None or currency is not None or grouped)
    return _Amount(round(value), scale, grouped, is_money, end)


def parse_vnd(s: str) -> tuple[int, int] | None:
    """Khoảng giá đầu tiên trong chuỗi, hoặc None nếu không có giá hay không đọc chắc được."""
    s = unicodedata.normalize("NFC", s).lower()
    pos = 0
    while number := _NUMBER.search(s, pos):
        low = high = _amount_at(s, number)
        if low is None:
            return None
        sep = _RANGE.match(s, low.end)
        if sep and (second := _NUMBER.match(s, sep.end())):
            high = _amount_at(s, second)
            if high is None:
                return None
        pos = high.end
        if not high.is_money:
            continue
        value = low.value
        if high is not low and low.scale is None and not low.grouped and high.value >= 1000:
            # "25-40k", "2-3 triệu"; nếu quá lớn thì hiểu là nghìn ("500-1 triệu").
            value *= high.scale or 1000
            if value > high.value:
                value = low.value * 1000
        return (value, high.value) if 0 < value <= high.value else None
    return None


# Danh sách tên miền đi kèm thư viện, không tải từ mạng.
_PUBLIC = tldextract.TLDExtract(suffix_list_urls=())
_PRIVATE = tldextract.TLDExtract(suffix_list_urls=(), include_psl_private_domains=True)


def host_owner(url: str) -> str:
    """Tên miền gốc, dùng để giới hạn tốc độ: mot.blogspot.com → blogspot.com."""
    ext = _PUBLIC(url)
    return (ext.top_domain_under_public_suffix or ext.fqdn or ext.domain).lower()


def site_of(url: str) -> str:
    """Trang của một người viết: mot.blogspot.com khác hai.blogspot.com."""
    ext = _PRIVATE(url)
    return (ext.top_domain_under_public_suffix or ext.fqdn or ext.domain).lower()
