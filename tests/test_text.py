import unicodedata

import pytest

from trip_data.cities import CITIES
from trip_data.text import norm, norm_name, parse_vnd, street_key

DALAT, NHA_TRANG = CITIES["dalat"], CITIES["nhatrang"]


@pytest.mark.parametrize(
    "s,want",
    [
        ("25.000đ", (25000, 25000)),
        ("25-40k", (25000, 40000)),
        ("25k - 40k", (25000, 40000)),
        ("25 đến 40.000 đồng", (25000, 40000)),
        ("25.000 – 50.000 VNĐ", (25000, 50000)),
        ("1,5 triệu", (1500000, 1500000)),
        ("2-3 triệu", (2000000, 3000000)),
        ("500-1 triệu", (500000, 1000000)),
        ("1tr5", (1500000, 1500000)),
        ("35 nghìn/phần", (35000, 35000)),
        ("1 triệu rưỡi", (1500000, 1500000)),
        ("2 triệu 500 nghìn", (2500000, 2500000)),
        ("2 triệu 500.000đ", (2500000, 2500000)),
        ("1 triệu 5", (1500000, 1500000)),
        ("1tr250", (1250000, 1250000)),
        ("1 triệu 2 trăm", (1200000, 1200000)),
        ("1 triệu rưỡi - 2 triệu", (1500000, 2000000)),
        ("tour 2 triệu 3 ngày 2 đêm", None),  # do not guess "2 triệu 3"
        ("25 nghìn đồng - 40 nghìn đồng", (25000, 40000)),
        ("mở 6h-22h, giá 30k", (30000, 30000)),
        ("miễn phí", None),
        ("mở từ 6h", None),
        ("0đ", None),
        ("độ cao 1.500 m", None),
        ("0263.382.123", None),
        ("50-40k", None),
    ],
)
def test_parse_vnd(s, want):
    assert parse_vnd(s) == want


def test_parse_vnd_accepts_nfd():
    assert parse_vnd(unicodedata.normalize("NFD", "1,5 triệu")) == (1500000, 1500000)


def test_norm_drops_punctuation_and_accents():
    assert norm("  Đường  Hai Bà Trưng!! ") == "duong hai ba trung"


def test_nfc_nfd_match():
    nfd = unicodedata.normalize("NFD", "Bánh Căn Lệ")
    assert norm_name(nfd) == norm_name("Bánh Căn Lệ") == "banh can le"


@pytest.mark.parametrize("s", ["Quán Bánh Căn Lệ", "Tiệm Bánh Căn Lệ", "Nhà hàng Bánh Căn Lệ"])
def test_prefix_removed(s):
    assert norm_name(s) == "banh can le"


def test_coffee_prefix_removed():
    assert norm_name("Tiệm cà phê Túi Mơ To") == norm_name("Cafe Túi Mơ To") == "tui mo to"


def test_prefix_kept_if_name_would_be_empty():
    assert norm_name("Quán") == "quan"


@pytest.mark.parametrize(
    "address",
    [
        "15A Trần Hưng Đạo, Phường 10, Đà Lạt",
        "15A Đường Trần Hưng Đạo, Phường Xuân Hương - Đà Lạt, Lâm Đồng",
        "Số 15A Trần Hưng Đạo P.10 TP. Đà Lạt",
        "15a đ. Trần Hưng Đạo",
        "Địa chỉ: 15A Trần Hưng Đạo",
        "15A Trần Hưng Đạo (gần hồ)",
        "15A Trần Hưng Đạo gần dinh 2",
    ],
)
def test_same_street_key_for_old_and_new_ward(address):
    assert street_key(address, DALAT) == "15a tran hung dao"


def test_alley():
    assert street_key("Hẻm 32 Đ. 3/4, Phường 3", DALAT) == "hem 32 3/4"


def test_date_street_written_in_words():
    assert street_key("12 Đường 3 Tháng 4, Đà Lạt", DALAT) == street_key("12 đường 3/4", DALAT) == "12 3/4"


@pytest.mark.parametrize("s", ["Chợ Đà Lạt", "Đường 3/4, Phường 3", "Trần Phú, Phường 3", "", None,
                               "cách trung tâm khoảng 5km", "5 km từ trung tâm", "Quốc lộ 20, Phường 3",
                               "Km 7 đèo Prenn"])
def test_no_house_number(s):
    assert street_key(s, DALAT) is None


def test_street_key_in_another_city():
    want = "78 tue tinh"
    assert street_key("78 Tuệ Tĩnh, Lộc Thọ, Nha Trang", NHA_TRANG) == want
    assert street_key("78 Tuệ Tĩnh Nha Trang Khánh Hòa", NHA_TRANG) == want
