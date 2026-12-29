import csv
from datetime import date
from pathlib import Path

import pytest

from trip_data import sheet
from trip_data.cities import CITIES
from trip_data.maps_link import Hit
from trip_data.models import Kind
from trip_data.scout import Candidate

CITY = CITIES["saigon"]
COLUMNS = ["STT", "Tên quán", "Tên món", "Phân loại món", "Tên đường", "Quận", "Giờ mở cửa", "Khoảng giá", "Note"]


@pytest.mark.parametrize(
    ("text", "note", "expected"),
    [
        ("6h-11h30", "", "06:00–11:30"),
        ("10-22h", "", "10:00–22:00"),
        ("14h-3h", "", "14:00–03:00"),
        ("15h-12h khuya", "", "15:00–00:00"),
        ("6h30-1h30 sáng hôm sau", "", "06:30–01:30"),
        ("24/24", "", "24/7"),
        ("00:01-02:00 | 16:00-23:59", "", "16:00–02:00"),
        ("6-10h30; 14h30-18h30 (Thứ 6 nghỉ)", "", "06:00–10:30, 14:30–18:30 (nghỉ thứ 6)"),
        ("6 - 14g và 16g30 - 21g30", "", "06:00–14:00, 16:30–21:30"),
        ("6h-9h", "nghỉ Chủ nhật và ngày rằm 1, 15", "06:00–09:00 (nghỉ chủ nhật)"),
        ("18h-hết", "", None),
        ("Sáng sớm", "", None),
        ("Đóng cửa lúc 18h", "", None),
        ("170-250k", "", None),
        ("9h15h - 23h30", "", None),
        ("7h-11h (T3-CN) ; 16h-23h (t2-CN)", "", None),
        ("", "", None),
    ],
)
def test_hours_are_only_read_when_every_word_is_understood(text, note, expected):
    assert sheet.parse_hours(text, note) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("22-31k", (22_000, 31_000)), ("45k", (45_000, 45_000)), ("280k-350k-450k", (280_000, 450_000)), ("5.000đ - 15.000đ", (5_000, 15_000)),
        ("40-45", (40_000, 45_000)), ("40K - 60K/Phần", (40_000, 60_000)), ("từ 17k", None), ("200k/2 người", None), ("Sinh viên", None), ("2xx", None),
    ],
)  # fmt: skip
def test_prices(text, expected):
    assert sheet.parse_price(text) == expected


def read(tmp_path, *rows):
    path = tmp_path / "sheet.csv"
    with path.open("w", encoding="utf-8", newline="") as f:
        out = csv.DictWriter(f, COLUMNS, restval="")
        out.writeheader()
        out.writerows({"STT": i, "Tên quán": "Quán A"} | r for i, r in enumerate(rows, 1))
    return sheet.read(path, CITY)


def test_each_branch_is_a_place_in_its_own_district(tmp_path):
    rows = read(tmp_path, {"Tên đường": "45 Dương Đình Nghệ, P8, Q11\n320 Bà Hạt, P9, Q10\n12 Lái Thiêu, Thuận An", "Quận": "Quận 11"})
    assert [(r.id, r.area) for r in rows] == [(1, "q11"), (1001, "q10")]


def test_places_that_cannot_be_found_and_repeated_rows_are_left_out(tmp_path):
    a = {"Tên đường": "8 Phan Văn Hân", "Quận": "Quận Bình Thạnh"}
    rows = read(tmp_path, a, a, {"Tên quán": "Không địa chỉ"}, a | {"Tên quán": "x " * 100})
    assert [(r.id, r.address, r.area) for r in rows] == [(1, "8 Phan Văn Hân, Bình Thạnh", "binhthanh")]


def test_unreadable_hours_stay_visible_as_a_note_and_swapped_columns_are_fixed(tmp_path):
    where = {"Tên đường": "1 Cô Giang", "Quận": "Quận 1"}
    late, swapped = read(tmp_path, where | {"Giờ mở cửa": "18h-hết"}, where | {"Tên quán": "B", "Giờ mở cửa": "35k-50k", "Khoảng giá": "18h-23h"})
    assert (late.opening_hours, late.note) == (None, "Giờ ghi trong danh sách: 18h-hết")
    assert (swapped.opening_hours, swapped.price, swapped.note) == ("18:00–23:00", (35_000, 50_000), None)


def row(id=1, name="Phở Hùng", address="10 Lê Lợi, Quận 1"):
    return sheet.Row(id, name, Kind.FOOD, "Phở", address, "q1", None, None, None)


def test_closed_low_rated_and_repeated_places_are_dropped():
    spot = (10.77, 106.7)
    scan = {
        1: sheet.Found("closed", 4.5, spot, "g1"), 2: sheet.Found("address", 3.9, spot, "g2"), 3: sheet.Found("address", 4.0, spot, "g3"),
        4: sheet.Found("address", 4.0, spot, "g3"), 5: sheet.Found("street", None, spot, "other"),
    }  # fmt: skip
    web, dropped = sheet.build([row(i) for i in range(1, 7)], scan, date(2026, 12, 26), CITY)
    assert [(p["id"], p["google_place_id"]) for p in web["places"]] == [(3, "g3"), (5, None), (6, None)]
    assert dropped == {"closed": 1, "rating": 1, "duplicate": 1}
    assert sheet.positions(web, scan) == {"g3": spot, "5": spot}
    assert "rating" not in str(web)


def test_the_same_house_number_in_another_district_gives_no_position():
    scan = {1: sheet.Found("address", 4.5, (10.77, 106.7), "g1"), 2: sheet.Found("street", None, (10.775, 106.7), "x"), 3: sheet.Found("street", None, (10.83, 106.68), "y")}
    web, _ = sheet.build([row(i) for i in (1, 2, 3)], scan, date(2026, 12, 26), CITY)
    assert sheet.positions(web, scan) == {"g1": (10.77, 106.7), "2": (10.775, 106.7)}


def find(monkeypatch, hits, place=None):
    monkeypatch.setattr(sheet, "search", lambda *_: hits)
    hit, how = sheet.find(None, place or row(), CITY)
    return hit and hit.name, how


def hit(name, address, closed=False):
    return Hit(name, name, 4.5, 50, f"{name}\nQuán ăn · {address}", 10.77, 106.7, closed)


def test_a_page_at_another_address_is_not_used(monkeypatch):
    assert find(monkeypatch, [hit("Phở Hùng", "243 Nguyễn Trãi")]) == (None, "none")


def test_the_house_number_gives_a_position_when_no_name_matches(monkeypatch):
    assert find(monkeypatch, [hit("Tiệm vàng", "10 Lê Lợi")]) == ("Tiệm vàng", "street")
    assert find(monkeypatch, [hit("Tiệm vàng", "10 Lê Lợi", closed=True)]) == ("Tiệm vàng", "street"), "another business closed there"
    assert find(monkeypatch, [hit("Phở Hùng", "10 Lê Lợi", closed=True)]) == ("Phở Hùng", "closed")


def test_the_same_house_in_an_alley_needs_a_word_of_the_name(monkeypatch):
    place = row(name="Cơm Tấm 2 Chị Em", address="682/20 Võ Văn Kiệt, Quận 5")
    assert find(monkeypatch, [hit("Cơm Tấm hai chị em", "682 Võ Văn Kiệt")], place)[1] == "address"
    assert find(monkeypatch, [hit("Cơm Tấm Mai", "682 Võ Văn Kiệt")], place)[1] == "none"


def square(south, west, size=0.1):
    corners = [(south, west), (south, west + size), (south + size, west + size), (south + size, west)]
    return [corners[:3], [*corners[2:], corners[0]]]


DISTRICTS = {"q1": square(10.7, 106.7), "q3": square(10.7, 106.6)}


def test_places_found_by_keyword_take_the_district_they_are_in():
    web = {"places": [{"id": 1, "google_place_id": None, "area": "q1", "name": "Quán A"}]}
    found = [
        (Kind.CAFE, Candidate("near", "Cà phê A", 4.5, 500, ""), (10.77, 106.701)),
        (Kind.CAFE, Candidate("border", "Cà phê E", 4.5, 500, ""), (10.77, 106.699)),
        (Kind.CAFE, Candidate("far", "Cà phê B", 4.5, 500, ""), (10.9, 106.6)),
        (Kind.CAFE, Candidate("few", "Cà phê C", 5.0, 30, ""), (10.77, 106.7)),
        (Kind.CAFE, Candidate("other", "KFC Tân Sơn Nhì", 4.5, 500, ""), (10.77, 106.7)),
        (Kind.SIGHT, Candidate("rental", "Cho thuê xe gần chợ Bến Thành", 4.5, 5000, ""), (10.77, 106.7)),
        (Kind.CAFE, Candidate("hotel", "Khách sạn D", 4.5, 500, ""), (10.77, 106.7)),
    ]
    places = sheet.build_google(found, web, {"1": (10.77, 106.701)}, DISTRICTS, date(2026, 12, 26), CITY)["places"]
    assert [(p["id"], p["area"]) for p in places] == [("border", "q3"), ("far", None), ("near", "q1")]


@pytest.mark.parametrize(
    ("spot", "expected"),
    [
        ((10.7725, 106.698), "q1"),  # chợ Bến Thành
        ((10.8017, 106.6175), "tanphu"),  # AEON Tân Phú
        ((10.7539, 106.6343), "q6"),
        ((10.8427, 106.8287), "thuduc"),
        ((10.8627, 106.6124), "q12"),
        ((10.8866, 106.5923), "q12"),  # Hóc Môn
        ((10.6950, 106.7040), "q7"),  # Nhà Bè
        ((10.9800, 106.6520), None),  # Thủ Dầu Một
    ],
)
def test_district_boundaries_of_the_city(spot, expected):
    assert sheet.district_at(spot, sheet.read_districts(Path("seeds/saigon-districts.json"))) == expected


def test_hours_from_google_fill_gaps_only_and_closed_places_go():
    places = [
        {"id": 1, "google_place_id": "a", "opening_hours": "06:00–10:00"}, {"id": 2, "google_place_id": "b", "opening_hours": None},
        {"id": 3, "google_place_id": "c", "opening_hours": None}, {"id": 4, "google_place_id": None, "opening_hours": None}, {"id": "d", "opening_hours": None},
    ]  # fmt: skip
    hours = {"a": ("open", "24/7"), "b": ("open", "07:00–22:00"), "c": ("closed", None), "d": ("none", None)}
    out = sheet.add_hours(places, hours)
    assert [(p["id"], p["opening_hours"], p.get("hours_from")) for p in out] == [(1, "06:00–10:00", None), (2, "07:00–22:00", "google"), (4, None, None), ("d", None, None)]


def test_an_address_found_by_directions_must_also_be_in_its_district():
    scan = {1: sheet.Found("address", 4.5, (10.77, 106.7), "g1")}
    web, _ = sheet.build([row(i) for i in (1, 2, 3)], scan, date(2026, 12, 26), CITY)
    assert sheet.positions(web, scan, {2: (10.78, 106.7), 3: (10.85, 106.7)}) == {"g1": (10.77, 106.7), "2": (10.78, 106.7)}


def build_food(*candidates, places=()):
    web = {"places": [{"id": i, "google_place_id": None, "area": "q1", "name": name, "address": address} for i, (name, address) in enumerate(places, 1)]}
    found = [(Kind.FOOD, c, (10.77, 106.7)) for c in candidates]
    return sheet.build_google(found, web, {"1": (10.77, 106.7)}, DISTRICTS, date(2026, 12, 28), CITY)["places"]


def test_food_found_by_keyword_shows_its_dishes_and_no_address_or_rating():
    [place] = build_food(Candidate("a", "Somtam Lẩu ZAAP", 4.6, 1639, "", address="136 Pasteur", category="Nhà hàng Thái Lan"))
    assert (place["kind"], place["dish"], place["address"]) == ("food", "Món Thái, Lẩu", None)
    assert "4.6" not in str(place) and "1639" not in str(place)


@pytest.mark.parametrize(
    "candidate",
    [
        Candidate("few", "Phở A", 4.9, 99, "", category="Nhà hàng"),
        Candidate("low", "Phở A", 3.9, 5000, "", category="Nhà hàng"),
        Candidate("dish", "Thái Thị Nhạn", 4.9, 500, "", category="Nhà hàng"),
        Candidate("hotel", "Khách sạn Phở", 4.9, 500, "", category="Nhà hàng"),
    ],
)
def test_food_needs_reviews_stars_and_a_known_dish(candidate):
    assert build_food(candidate) == []


def test_food_at_the_address_of_a_sheet_place_is_the_same_place_when_a_name_word_matches():
    same = Candidate("a", "Phở Hùng Nguyễn Trãi", 4.5, 500, "", address="243 Đ. Nguyễn Trãi", category="Nhà hàng")
    neighbour = Candidate("b", "Pizza Bella", 4.5, 500, "", address="243 Nguyễn Trãi", category="Nhà hàng pizza")
    assert [p["id"] for p in build_food(same, neighbour, places=[("Phở Hùng", "243 Nguyễn Trãi, Quận 1")])] == ["b"]


def test_food_with_the_name_and_position_of_a_sheet_place_is_the_same_place():
    web = {"places": [{"id": 1, "google_place_id": None, "area": "q1", "name": "Cơm tấm Đề Thám", "address": None}]}
    found = [
        (Kind.FOOD, Candidate(id, "Cơm Tấm Đề Thám", 4.5, 500, "", category="Nhà hàng"), spot)
        for id, spot in (("same", (10.7702, 106.7)), ("branch", (10.78, 106.7)))
    ]
    places = sheet.build_google(found, web, {"1": (10.77, 106.7)}, DISTRICTS, date(2026, 12, 29), CITY)["places"]
    assert [p["id"] for p in places] == ["branch"]


def test_chosen_areas_come_first_in_the_order_given():
    places = [{"id": 1, "area": "q1"}, {"id": 2, "area": "q5"}, {"id": 3, "area": None}, {"id": 4, "area": "tanbinh"}, {"id": 5, "area": "q5"}]
    assert [p["id"] for p in sheet.areas_first(places, ["tanbinh", "q5"])] == [4, 2, 5, 1, 3]
    assert sheet.areas_first(places, []) == places
