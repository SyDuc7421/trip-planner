from trip_data.cities import CITIES
from trip_data.maps_link import Hit, id_from_link, parse_hit, pick

CITY = CITIES["nhatrang"]


def hit(name, rating, reviews, text="", id=None):
    return Hit(id or name, name, rating, reviews, text, 12.24, 109.19)


def test_place_id_from_link():
    link = "https://www.google.com/maps/place/x/data=!4m7!3m6!1s0x3171139d48ef6c43:0x5932c55d628b3743!8m2!3d11.9!4d108.4"
    assert id_from_link(link) == "ChIJQ2zvSJ0TcTERQzeLYl3FMlk"
    assert id_from_link("https://www.google.com/maps/search/x") is None


def test_parse_hit_reads_list_and_place_page():
    href = "https://www.google.com/maps/place/x/data=!1s0x1:0x2!8m2!3d12.24!4d109.19"
    card = parse_hit({"name": "Nhà thờ Núi", "href": href, "text": "Nhà thờ Núi\n4,1(3.346)\n01 Thái Nguyên"}, CITY)
    assert (card.rating, card.reviews) == (4.1, 3346)
    page = parse_hit({"name": "Quán Mịn", "href": href, "text": "Quán Mịn\n4,3\n(719)\n170 Bạch Đằng"}, CITY)
    assert (page.rating, page.reviews) == (4.3, 719)


def test_parse_hit_marks_closed_places_and_drops_far_ones():
    near, far = "x!1s0x1:0x2!3d12.24!4d109.19", "x!1s0x1:0x2!3d10.77!4d106.69"
    assert parse_hit({"name": "A", "href": near, "text": "Bị đóng vĩnh viễn"}, CITY).closed
    assert not parse_hit({"name": "A", "href": near, "text": "Đã đóng cửa · Mở cửa lúc 6:00"}, CITY).closed
    assert parse_hit({"name": "A", "href": far, "text": ""}, CITY) is None


def test_address_match_beats_higher_rating_elsewhere():
    hits = [hit("Bún cá Mịn 2", 4.9, 900, "12 Lê Lợi"), hit("Quán Mịn", 4.3, 719, "170 Bạch Đằng, Nha Trang")]
    assert pick("Bún cá Mịn", "170 Bạch Đằng, Phường Nha Trang", hits, CITY) == (hits[1], "address")


def test_highest_rating_wins_among_same_address_but_not_a_tiny_copy():
    text = "15 Trần Phú"
    hits = [hit("Hải sản Thanh Sương", 4.1, 3000, text), hit("Thanh Sương", 4.4, 2500, text), hit("Thanh Sương quán", 5.0, 3, text)]
    assert pick("Hải sản Thanh Sương", "15 Trần Phú", hits, CITY)[0] == hits[1]


def test_house_number_must_match_exactly():
    hits = [hit("Phở Hạnh", 4.5, 100, "119 Ngô Gia Tự"), hit("Cơm Hạnh", 4.5, 100, "19 Ngô Gia Tự")]
    assert pick("Phở Hạnh", "19 Ngô Gia Tự", hits[:1], CITY)[1] == "moved"
    assert pick("Phở Hạnh", "19 Ngô Gia Tự", hits, CITY) == (hits[1], "address")


def test_other_business_at_the_same_address_is_not_a_match():
    assert pick("Bánh canh Bà Thừa", "55 Yersin", [hit("Spa Hoa Mai", 5.0, 500, "55 Yersin")], CITY) == (None, "none")


def test_exact_name_beats_a_shop_inside():
    hits = [hit("Cửa hàng quà VinWonders", 5.0, 9000), hit("VinWonders Nha Trang", 4.7, 30000)]
    assert pick("VinWonders Nha Trang", None, hits, CITY) == (hits[1], "name")


def test_restaurant_inside_does_not_stand_for_the_whole_place():
    hits = [hit("Nhà hàng I-Resort", 4.3, 395), hit("Khu suối khoáng I-Resort", 4.4, 9000)]
    assert pick("I-Resort", "Tổ 19, thôn Xuân Ngọc", hits, CITY) == (hits[1], "name")


def test_page_with_almost_no_reviews_needs_a_matching_address():
    stray = hit("Xôi Hiền", 5.0, 1, "Đường khác")
    assert pick("Xôi Hiền", "12 Tô Hiến Thành", [stray], CITY) == (None, "none")
    assert pick("Xôi Hiền", "12 Tô Hiến Thành", [hit("Xôi Hiền", 5.0, 1, "12 Tô Hiến Thành")], CITY)[1] == "address"


def test_hotel_with_the_same_name_is_not_a_cafe():
    assert pick("Hòn Chồng Cafe", "6 Phạm Văn Đồng", [hit("Hòn Chồng Hotel", 4.7, 309)], CITY) == (None, "none")


def test_closed_page_is_reported_only_when_nothing_open_matches():
    gone = Hit("1", "Cà phê Hòn Chồng View", 4.1, 436, "6 Phạm Văn Đồng", 12.27, 109.2, closed=True)
    assert pick("Hòn Chồng Cafe", "6 Phạm Văn Đồng", [gone], CITY) == (gone, "closed")
    other = hit("Coffee Baka - Hòn Chồng", 4.0, 1566, "Khu danh thắng")
    assert pick("Hòn Chồng Cafe", "6 Phạm Văn Đồng", [other, gone], CITY) == (gone, "closed")
    still_open = hit("Hòn Chồng Cafe", 4.0, 50, "6 Phạm Văn Đồng")
    assert pick("Hòn Chồng Cafe", "6 Phạm Văn Đồng", [gone, still_open], CITY) == (still_open, "address")


def test_dish_name_alone_does_not_match_another_place():
    assert pick("Bún cá", None, [hit("Bún cá Cô Ba", 4.5, 900)], CITY) == (None, "none")
