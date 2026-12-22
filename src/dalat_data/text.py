"""Chuẩn hóa tên, địa chỉ và đọc giá tiếng Việt."""

import re
import unicodedata

import tldextract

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


# Từ đây trở đi là phường, thành phố, tỉnh: bỏ, vì phường ở Đà Lạt đã đổi tên.
_ADMIN = re.compile(r"\b(phuong|p\.? ?\d+|tp\b|thanh pho|da lat|tinh|lam dong)\b.*")
_FLOOR = re.compile(r"^\s*(lau|tang|phong)\b")
_FILLER = re.compile(r"\b(duong|so|d)\b\.?(?!\w)")


def street_key(address: str | None) -> str | None:
    if not address:
        return None
    s = re.sub(r"\b(\d{1,2}) thang (\d{1,2})\b", r"\1/\2", _fold(address))
    for segment in re.split(r",|\s[-–—]\s", s):
        if _FLOOR.match(segment):
            continue
        segment = _FILLER.sub(" ", _ADMIN.sub("", segment))
        tokens = re.sub(r"[^\w/]+", " ", segment).split()
        # Cần cả số nhà lẫn tên đường: "3/4" đứng một mình chỉ là tên đường.
        if len(tokens) >= 2 and any(c.isdigit() for t in tokens for c in t):
            return " ".join(tokens)
    return None


_NUM = r"\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+(?:[.,]\d{1,2})?(?!\d)"
_UNIT = r"(?:k|nghìn|ngàn|triệu|tr|vnđ|vnd|đồng|đ|₫)(?![^\W\d_])"
_MONEY = re.compile(
    rf"(?<![\d.,])(?P<a>{_NUM})\s*(?P<ua>{_UNIT})?(?P<ta>(?<=tr)\d)?"
    rf"(?:\s*(?:-|–|—|~|đến|tới)\s*(?P<b>{_NUM})\s*(?P<ub>{_UNIT})?(?P<tb>(?<=tr)\d)?)?"
    r"(?!\s*(?:k?m|mét)\b)(?![.,]?\d)"
)
_SCALE = {"k": 1000, "nghìn": 1000, "ngàn": 1000, "triệu": 10**6, "tr": 10**6}


def _grouped(num: str) -> bool:
    return re.fullmatch(r"[1-9]\d{0,2}(?:[.,]\d{3})+", num) is not None


def _amount(num: str, unit: str | None, tail: str | None) -> int:
    if _grouped(num):
        value = float(re.sub(r"[.,]", "", num))
    else:
        value = float(num.replace(",", "."))
    if tail:
        value += int(tail) / 10
    return round(value * _SCALE.get(unit or "", 1))


def parse_vnd(s: str) -> tuple[int, int] | None:
    """Khoảng giá đầu tiên trong chuỗi, hoặc None nếu không có giá."""
    for m in _MONEY.finditer(unicodedata.normalize("NFC", s).lower()):
        a, ua, b, ub = m["a"], m["ua"], m["b"], m["ub"]
        last, last_unit = (b, ub) if b else (a, ua)
        if not last_unit and not _grouped(last):
            continue
        high = _amount(last, last_unit, m["tb"] if b else m["ta"])
        low = _amount(a, ua, m["ta"])
        if b and not ua and not _grouped(a):
            # "25-40k", "2-3 triệu"; nếu quá lớn thì hiểu là nghìn ("500-1 triệu").
            low = _amount(a, ub, None)
            if low > high or low < 1000:
                low = _amount(a, "k", None)
        if 0 < low <= high:
            return low, high
        return None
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
