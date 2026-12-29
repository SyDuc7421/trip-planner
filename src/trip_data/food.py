"""Names the dishes of a place found on Google Maps, from its category and name. The keyword that found it proves nothing:
"nhà hàng Thái" also returns "Bún Quậy Thái Thị Nhạn"."""

import re
import unicodedata

from .text import _fold

EATERY = re.compile(r"^(nhà hàng|quán|tiệm|khu ăn uống|khu ẩm thực|cửa hàng (bánh|kem|pizza|sandwich|ăn nhanh|bán đồ ăn nấu sẵn|bán đồ tráng miệng)|gian hàng rong|trung tâm bán hàng rong|giao đồ ăn|món nướng|bistro)")
ENGLISH = re.compile(r"\b(my|chao)\b")  # not "mỳ" or "cháo" in a name without marks, such as "My Sushi House"
NOT_EATERY = re.compile(r"cà phê|\bbar\b|internet|quán trà|trà sữa|tiệm (làm|cắt|giặt|vàng|sửa)")

# (shown on the web, pattern for the category, pattern for the name). The filters in public/cities/saigon.js match the shown text.
DISHES = [
    ("Món Thái", r"thái", r"món thái|đồ thái|ẩm thực thái|lẩu thái|thái lan|\bthai (food|house|kitchen|cuisine|street|express|market)|tom ?yum|som ?tam|som tum|pad ?thai"),
    ("Món Ý", r"\bý\b|pizza", r"món ý\b|italian?\b|\bitaly\b|pizza|pasta|spaghetti|\bm[ìỳ] ý\b|trattoria|osteria"),
    ("Món Hàn", r"hàn quốc|champon", r"hàn quốc|món hàn|\bm[ìỳ] cay\b|hanuri|\bk-pub\b|yupdduk|korean?\b|tok?bokk?i|kimbap|gimbap|kimchi|\bgogi\b"),
    ("Món Nhật", r"nhật|sushi|ramen|udon|izakaya|yakiniku|shabu|yakitori|sukiyaki|okonomiyaki|gyudon", r"nhật bản|món nhật|đồ nhật|lẩu nhật|japan|sushi|sashimi|ramen|udon|izakaya|yakiniku|teppanyaki|shabu"),
    ("Món Hoa", r"trung quốc|quảng đông|tứ xuyên|đài loan|hồng kông|dim ?sum", r"trung hoa|món hoa|tứ xuyên|trùng khánh|đài loan|hồng kông|dim ?sum|há cảo|sủi cảo|chinese|taiwan|haidilao|manwah"),
    ("Món Ấn", r"ấn độ", r"ấn độ|món ấn|\bindian?\b|tandoori"),
    ("Món Âu, bít tết", r"\b(pháp|âu|tây ban nha|đức|hy lạp|địa trung hải|mexico|mỹ|phương tây|bít tết)\b", r"món âu|\bbeefsteak|\bsteak|bít tết|bò né|french|mexican|taco"),
    ("Gà rán, burger", r"gà rán|hamburger|burger", r"gà rán|burger|fried chicken|\bkfc\b|lotteria|jollibee|texas chicken|mcdonald|popeyes"),
    ("Lẩu bò", None, r"lẩu (đuôi |nạm |bắp )?bò\b|bò nhúng"),
    ("Lẩu gà lá é", None, r"\blá é\b"),
    ("Lẩu Thái", None, r"lẩu thái|lẩu tom ?yum"),
    ("Lẩu cá, hải sản", None, r"lẩu (cá|hải sản|tôm|cua|ghẹ|mực)\b"),
    ("Lẩu dê", None, r"lẩu dê|quán dê|dê tươi"),
    ("Lẩu", r"lẩu", r"\blẩu\b|hot ?pot|kichi[ -]kichi|cloud pot|\bashima\b"),
    ("Buffet", r"tiệc đứng", r"\bbuffet\b"),
    ("Cơm tấm", r"cơm tấm", r"cơm tấm"),
    ("Cơm gà", None, r"cơm gà"),
    ("Cơm", r"\bcơm\b", r"\bcơm\b"),
    ("Bún đậu", None, r"bún đậu"),
    ("Bún thịt nướng", None, r"bún thịt nướng"),
    ("Bún chả", None, r"bún chả"),
    ("Bún bò", None, r"bún bò"),
    ("Bún riêu", None, r"bún riêu"),
    ("Bún mắm", None, r"bún mắm"),
    ("Bún", None, r"\bbún\b"),
    ("Phở", r"phở", r"\bphở\b"),
    ("Hủ tiếu", None, r"hủ t(iếu|íu)"),
    ("Bánh canh", None, r"bánh canh"),
    ("Mì Quảng", None, r"\bm[iìỳ] quảng"),
    ("Mì", None, r"(?<!bánh )\bm[ìỳ]\b(?! (ý|cay)\b)"),
    ("Bánh xèo", None, r"bánh xèo"),
    ("Bánh cuốn", None, r"bánh (cuốn|ướt)"),
    ("Bánh khọt, bánh căn", None, r"bánh (khọt|căn)"),
    ("Bánh mì", r"bánh mì", r"bánh m[iì]\b"),
    ("Ốc", None, r"\bốc\b"),
    ("Hải sản", r"hải sản|món (cua|cá)\b", r"hải sản|seafood"),
    ("Món nướng", r"nướng", r"(?<!thịt )nướng\b|\bbbq\b"),
    ("Món chay", r"\bchay\b", r"\bchay\b|vegan|vegetarian"),
    ("Phá lấu", None, r"phá lấu"),
    ("Ăn vặt", None, r"ăn vặt|bánh tráng"),
    ("Xôi", None, r"\bxôi\b"),
    ("Cháo", r"cháo", r"\bcháo\b"),
    ("Chè", None, r"\bchè\b"),
    ("Kem, tráng miệng", None, r"\bkem\b|bingsu\b|dessert"),
]  # fmt: skip


def dishes(name: str, category: str | None) -> list[str]:
    """Empty for a place that is not somewhere to eat, or when neither text names a dish."""
    kind = unicodedata.normalize("NFC", category or "").lower()
    if kind and (not EATERY.search(kind) or NOT_EATERY.search(kind)):
        return []
    name = unicodedata.normalize("NFKC", name).lower()

    def named(pattern: str) -> bool:
        # Without its marks "lẩu" is also "lâu", so marks only count as optional when the whole name has none.
        return bool(re.search(pattern, name)) or (name.isascii() and bool(re.search(_fold(pattern), ENGLISH.sub(" ", name))))

    found = [label for label, in_category, in_name in DISHES if (in_category and re.search(in_category, kind)) or named(in_name)]
    return [label for label in found if not any(other.startswith(f"{label} ") for other in found)]  # "Lẩu bò" says more than "Lẩu"
