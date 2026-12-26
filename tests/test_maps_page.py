import pytest

from trip_data.maps_page import DAYS, agrees, week_text


def labels(*hours, holiday=None):
    return [f"{day}{' (Tết Dương lịch)' if i == holiday else ''},{h}, Sao chép giờ mở cửa" for i, (day, h) in enumerate(zip(DAYS, hours, strict=True))]


OPEN, SHORT_DAY = "08:00 đến 22:30", "9:00 đến 12:00"


def test_the_same_hours_every_day():
    assert week_text(labels(*[OPEN] * 7)) == "08:00–22:30"
    assert week_text(labels(*["Mở cửa cả ngày"] * 7)) == "24/7"


def test_days_with_the_same_hours_are_joined():
    assert week_text(labels(*[OPEN] * 5, SHORT_DAY, "Đóng cửa")) == "T2–T6: 08:00–22:30, T7: 09:00–12:00, CN: đóng cửa"
    assert week_text(labels("Đóng cửa", *["07:30 đến 11:30, 13:30 đến 17:00"] * 6)) == "T2: đóng cửa, T3–CN: 07:30–11:30, 13:30–17:00"


def test_holiday_hours_are_replaced_only_when_the_other_days_agree():
    assert week_text(labels(*[OPEN] * 4, "Đóng cửa", OPEN, OPEN, holiday=4)) == "08:00–22:30"
    assert week_text(labels(SHORT_DAY, *[OPEN] * 3, "Đóng cửa", OPEN, OPEN, holiday=4)) is None


def test_missing_or_unreadable_days_give_nothing():
    assert week_text(labels(*[OPEN] * 7)[:6]) is None
    assert week_text(labels(*[OPEN] * 6, "Giờ khác")) is None
    assert week_text([]) is None


@pytest.mark.parametrize(
    ("address", "found", "expected"),
    [
        ("337/37 Nguyễn Đình Chiểu, P.5, Quận 3", "Lighthouse, 337/37 Đường Nguyễn Đình Chiểu, Bàn Cờ, Hồ Chí Minh", "house"),
        ("42CT Tam Đảo, Quận 10", "Ward Coffee, 43CT Đ. Tam Đảo, Cư xá Bắc Hải", "near"),
        ("Hẻm 241 Bến Vân Đồn, Q4", "Cơm Tấm Cô Phượng, 241/8 Bến Vân Đồn, Vĩnh Hội", "house"),
        ("100 Đường số 13, Tân Quy, Quận 7", "Mỳ Trộn Thái, 100 Đ.13, Tân Hưng", "house"),
        ("259/263 Lã Binh Thăng, Q.11", "259 Lãnh Binh Thăng, Bình Thới", "house"),
        ("1196 CMT8, P.4, Tân Bình", "1196 Đ. Cách Mạng Tháng 8, Tân Sơn Nhất", "house"),
        ("001 Lô L chung cư Ngô Gia Tự, Quận 10", "Chung Cư Lô X, Ngô Gia Tự, Lô X/014 Ngô Gia Tự, Vườn Lài", "landmark"),
        ("Chợ Nguyễn Văn Trỗi, Q3", "Chợ Nguyễn Văn Trỗi, Đ. Lê Văn Sỹ, Nhiêu Lộc", "landmark"),
        ("70 Nguyễn Duy, P.9, Quận 5", "Bảo Trân, 70, Nguyễn Duy Dương, An Đông", None),
        ("53 Trần Hưng Đạo, Phường 6, Quận 5", "M Yoga, 218F/25 Trần Hưng Đạo, Chợ Lớn", None),
        ("100 Đường số 13, Quận 7", "100 Đường số 15, Tân Hưng", None),
        ("108/22C Trần Quang DiệuPhường 14, Quận 3", "Bánh Canh, 108/22C, 108/22C Trần Quang Diệu, Nhiêu Lộc", "house"),
        ("100 Số 13, Tân Quy, Quận 7", "Mỳ Trộn Thái, 100 Đ.13, Tân Hưng", "house"),
        ("465 Trần Hưng Đạo, Quận 5", "Thương xá Đồng Khánh, 465, Trần Hưng Đạo/473 B, Chợ Lớn", "house"),
        ("546 Đ. An D. Vương, Phường 10, Quận 6", "546 Đ. An D. Vương, Phường 10, Quận 6, Hồ Chí Minh", None),
        ("499/4A CMT8, Quận 10", "Tất Ký Mì Gia, 499/4A Cách Mạng Tháng Tám, Hòa Hưng", "house"),
        ("Y12 Hồng Lĩnh, P. 15, Quận 10", "giang, Y12 Đ. Hồng Lĩnh, Cư xá Bắc Hải", "house"),
        ("1348 Trường Sa Tân Bình", "1348 Trường Sa, Tân Sơn Hòa", "house"),
        ("36 Chu Mạnh Trinh P. Bến Nghé, Quận 1", "Cupping Caffe, 36 Chu Mạnh Trinh, Sài Gòn", "house"),
        ("47/24/33 Bùi Đình Túy, P. 24", "bamboo quán, 47/24/33 Hẻm 47/52 Bùi Đình Túy, Bình Thạnh", "house"),
        ("80 Nguyễn Thái Sơn, Gò Vấp", "131/80 Đ. Nguyễn Thái Sơn, Hạnh Thông", None),
        ("Chợ Nguyễn Tri Phương, Quận 10", "Chợ Nhật Tảo, 406 Nguyễn Tri Phương, Vườn Lài", None),
        ("15 Lô B, chợ Bình Tiên, phường 4, Quận 6", "Chợ Bình Tiên, 234 Đ. Phạm Phú Thứ", "landmark"),
        ("12 Nguyễn Duy, Quận 8", "12 Nguyễn Du, Bến Nghé", None),
        ("42CT Tam Đảo, Cư Xá Bắc Hải, P. 15, Quận 10", "43CT Đ. Tam Đảo, Hòa Hưng", "near"),
        ("Bình Thạnh", "Bình Thạnh, Hồ Chí Minh", None),
    ],
)
def test_a_position_needs_an_address_that_fits(address, found, expected):
    assert agrees(address, found) == expected
