"""Labelled articles that measure how well facts are extracted and places are matched. The labels hold no article text."""

import json
import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from itertools import combinations
from pathlib import Path

from rapidfuzz import fuzz

from .cities import CITIES, City
from .facts import same_key
from .models import DayType, Kind, PageFacts, PlaceFact, PriceFact, Unit
from .resolve import Known, match
from .text import norm, norm_name, street_key

FOLDER = Path("golden")
SPLITS = ("dev", "held_out")
SAME_NAME = 85
SAME_ITEM = 80
FIELDS = ("address", "opening_hours", "kind", "indoor", "own_business")

# Targets from the design; to be adjusted after the first measurement.
PLACE_PRECISION, PLACE_RECALL, PRICE_PRECISION = 0.95, 0.85, 0.98


class GoldenError(Exception):
    """A label file cannot be used."""


@dataclass(frozen=True)
class Label:
    """One article. Places are (key, fact): within a city, equal keys mean the same real place."""

    path: Path
    url: str
    city: City
    split: str
    checked: bool  # a person compared the labels with the article
    content_hash: str | None
    sponsored: bool
    places: tuple[tuple[str, PlaceFact], ...]
    second_addresses: tuple[str | None, ...]  # one per place: another branch the article lists


def load(folder: Path) -> list[Label]:
    labels = [_label(path) for path in sorted(folder.glob("*/*.json"))]
    if not labels:
        raise GoldenError(f"Không có nhãn nào trong {folder}.")
    return labels


def _label(path: Path) -> Label:
    try:
        raw = json.loads(path.read_text("utf-8"))
        if raw["split"] not in SPLITS:
            raise ValueError(f"split phải là {' hoặc '.join(SPLITS)}")
        return Label(
            path, raw["url"], CITIES[path.parent.name], raw["split"], raw["checked"] is True, raw["content_hash"],
            raw["sponsored"], tuple((p["key"], _place(p)) for p in raw["places"]),
            tuple(p.get("address2") for p in raw["places"]),
        )
    except (KeyError, TypeError, ValueError) as e:
        raise GoldenError(f"{path}: {e!r}") from e


def _place(p: dict) -> PlaceFact:
    prices = tuple(PriceFact(x["item"], x["low"], x["high"], Unit(x["unit"]), DayType(x["day_type"]), "") for x in p["prices"])
    return PlaceFact(p["name"], p["address"], Kind(p["kind"]), p["indoor"], p["opening_hours"], p["own_business"], "", prices)


def set_hash(label: Label, content_hash: str) -> None:
    """Ties a label to the text it was written for."""
    raw = json.loads(label.path.read_text("utf-8")) | {"content_hash": content_hash}
    label.path.write_text(json.dumps(raw, ensure_ascii=False, indent=1) + "\n", "utf-8")


# --- extraction ---


@dataclass
class Score:
    """right: agreed. found: what the model gave. wanted: what the label has."""

    right: int = 0
    found: int = 0
    wanted: int = 0

    def __iadd__(self, other: "Score") -> "Score":
        self.right, self.found, self.wanted = self.right + other.right, self.found + other.found, self.wanted + other.wanted
        return self

    @property
    def precision(self) -> float | None:
        return self.right / self.found if self.found else None

    @property
    def recall(self) -> float | None:
        return self.right / self.wanted if self.wanted else None


@dataclass
class Result:
    places: Score = field(default_factory=Score)
    prices: Score = field(default_factory=Score)
    items: Score = field(default_factory=Score)  # among the right prices, those that also name the right item
    sponsored: Score = field(default_factory=Score)
    fields: dict[str, Score] = field(default_factory=lambda: {f: Score() for f in FIELDS})
    mistakes: list[str] = field(default_factory=list)

    def __iadd__(self, other: "Result") -> "Result":
        self.places += other.places
        self.prices += other.prices
        self.items += other.items
        self.sponsored += other.sponsored
        for name, score in other.fields.items():
            self.fields[name] += score
        self.mistakes += other.mistakes
        return self


def compare(label: Label, facts: PageFacts) -> Result:
    """Fields are compared for places found on both sides. Prices count for every place, so a wrong place costs precision."""
    wanted, found = [p for _, p in label.places], facts.places
    pairs = _pair(wanted, found)
    result = Result(Score(len(pairs), len(found), len(wanted)), sponsored=Score(int(facts.sponsored == label.sponsored), 1, 1))
    result.prices = Score(0, sum(len(p.prices) for p in found), sum(len(p.prices) for p in wanted))
    if facts.sponsored != label.sponsored:
        result.mistakes.append(f"tài trợ là {label.sponsored}, máy ghi {facts.sponsored}")
    result.mistakes += [f"thiếu nơi: {p.name}" for i, p in enumerate(wanted) if i not in {i for i, _ in pairs}]
    result.mistakes += [f"thừa nơi: {p.name}" for j, p in enumerate(found) if j not in {j for _, j in pairs}]
    for i, j in pairs:
        want, got = wanted[i], found[j]
        for name in FIELDS:
            x, y = getattr(want, name), getattr(got, name)
            right = [x, label.second_addresses[i]] if name == "address" else [x]
            same = y is not None and _key(name, y, label.city) in [_key(name, v, label.city) for v in right if v is not None]
            result.fields[name] += Score(int(same), int(y is not None), int(x is not None))
            if not same and (x is not None or y is not None):
                result.mistakes.append(f"{want.name}: {name} là {x!r}, máy ghi {y!r}")
        amounts, items = _same_amounts(want.prices, got.prices), _same_prices(want.prices, got.prices)
        result.prices += Score(amounts)
        result.items += Score(items, amounts, amounts)
        if items < max(len(want.prices), len(got.prices)):
            result.mistakes.append(f"{want.name}: giá là {_show(want.prices)}; máy ghi {_show(got.prices)}")
    return result


def _pair(wanted: Sequence[PlaceFact], found: Sequence[PlaceFact]) -> list[tuple[int, int]]:
    """Closest names first; each place is used once. Longer forms of a name, "Dinh I (King Palace)" for "Dinh I", come last."""
    scored = []
    for i, a in enumerate(wanted):
        for j, b in enumerate(found):
            x, y = norm_name(a.name), norm_name(b.name)
            ratio = fuzz.ratio(x, y)
            if _numbers(x) == _numbers(y) and (ratio >= SAME_NAME or _longer_form(x, y)):
                scored.append((ratio < SAME_NAME, -ratio, i, j))
    pairs: list[tuple[int, int]] = []
    for _, _, i, j in sorted(scored):
        if all(i != a and j != b for a, b in pairs):
            pairs.append((i, j))
    return pairs


def _numbers(name: str) -> list[str]:
    """Digits and Roman numerals: "Dinh II" and "Dinh III" differ by one letter but are two places."""
    return sorted(re.findall(r"\b(?:\d+|[ivx]+)\b", name))


def _longer_form(x: str, y: str) -> bool:
    """One name holds every word of the other, which has at least two words or is the first or last word."""
    short, long = sorted((x.split(), y.split()), key=len)
    if len(short) == 1:
        return short[0] in (long[0], long[-1])
    return bool(short) and set(short) <= set(long)


def _key(name: str, value: object, city: City) -> object:
    return same_key(name, value, city) if name in ("address", "opening_hours") else value


def _same_amounts(wanted: Sequence[PriceFact], found: Sequence[PriceFact]) -> int:
    return (Counter((p.low, p.high) for p in wanted) & Counter((p.low, p.high) for p in found)).total()


def _same_prices(wanted: Sequence[PriceFact], found: Sequence[PriceFact]) -> int:
    """How many have the same amount for about the same item. A label with no item (the article names none) accepts any."""
    left, right = list(wanted), 0
    for p in found:
        for w in left:
            if (p.low, p.high) == (w.low, w.high) and (not w.item or fuzz.token_set_ratio(norm(p.item), norm(w.item)) >= SAME_ITEM):
                left.remove(w)
                right += 1
                break
    return right


def _show(prices: Sequence[PriceFact]) -> str:
    return ", ".join(f"{p.item} {p.low}–{p.high}" for p in prices) or "không có"


# --- matching ---


@dataclass(frozen=True)
class Merges:
    wrong: tuple[str, ...]  # two places that became one
    missed: tuple[str, ...]  # one place that became two
    asked: int
    same: int  # pairs that really are one place


def check_merges(labels: Sequence[Label]) -> Merges:
    """Compares every two places of one city from different articles. Uses the labels only, so it needs no LLM."""
    wrong, missed, asked, same = [], [], 0, 0
    for a, b in combinations(labels, 2):
        if a.city != b.city:
            continue
        for old_key, old in a.places:
            known = Known(1, norm_name(old.name), street_key(old.address, a.city), old.kind)
            for new_key, new in b.places:
                action = match(new, [known], a.city).action
                names = f"{old.name} ({old.address or 'không địa chỉ'}) và {new.name} ({new.address or 'không địa chỉ'})"
                same += old_key == new_key
                asked += action == "ask"
                if action == "merge" and old_key != new_key:
                    wrong.append(names)
                elif action == "new" and old_key == new_key:
                    missed.append(names)
    return Merges(tuple(wrong), tuple(missed), asked, same)


# --- text for the terminal ---


def _percent(value: float | None) -> str:
    return "không có" if value is None else f"{value:.0%}" if value in (0, 1) else f"{value:.1%}"


def _target(value: float | None, target: float) -> str:
    return "" if value is None else f" ({'ĐẠT' if value >= target else 'CHƯA ĐẠT'}, cần {target:.0%})"


def format_result(r: Result) -> str:
    lines = [
        f"Địa điểm: precision {_percent(r.places.precision)}{_target(r.places.precision, PLACE_PRECISION)}, "
        f"recall {_percent(r.places.recall)}{_target(r.places.recall, PLACE_RECALL)}. Nhãn có {r.places.wanted} nơi.",
        f"Giá: precision {_percent(r.prices.precision)}{_target(r.prices.precision, PRICE_PRECISION)}, "
        f"recall {_percent(r.prices.recall)}. Nhãn có {r.prices.wanted} giá.",
        f"Tên món của giá đúng: {r.items.right}/{r.items.found}.",
    ]
    labels = {"address": "Địa chỉ", "opening_hours": "Giờ mở cửa", "kind": "Loại", "indoor": "Trong nhà", "own_business": "Bài của chính quán"}
    lines += [f"{labels[f]}: precision {_percent(s.precision)}, recall {_percent(s.recall)}." for f, s in r.fields.items()]
    return "\n".join([*lines, f"Nhận ra tài trợ: đúng {r.sponsored.right}/{r.sponsored.wanted} bài."])


def format_merges(m: Merges) -> str:
    head = f"Gộp nơi: gộp nhầm {len(m.wrong)} ({'CHƯA ĐẠT' if m.wrong else 'ĐẠT'}, cần 0), bỏ sót {len(m.missed)}/{m.same}, phải hỏi {m.asked}."
    return "\n".join([head, *(f"  gộp nhầm: {x}" for x in m.wrong), *(f"  bỏ sót: {x}" for x in m.missed)])
