from datetime import date, timedelta

import pytest

from trip_data.cities import CITIES
from trip_data.db import save_page
from trip_data.decisions import decide, refresh
from trip_data.facts import Said, pick
from trip_data.hours import hours_key
from trip_data.models import Kind, Page, PageFacts, PlaceFact
from trip_data.trust import SourceRef

TODAY = date.today()
DALAT = CITIES["dalat"]


@pytest.mark.parametrize("texts", [
    ("08h00 – 22h00", "8:00 - 22:00", "8h-22h", "08:00 đến 22:00", "từ 8h sáng đến 10h tối", "8-22h", "8h 00 am- 10h00 pm",
     "Giờ mở cửa: 08:00–22:00", "8 giờ - 22 giờ", "08.00 - 22.00", "8h00 am- 22h 00pm", "08h00 - 22h"),
    ("9h sáng đến nửa đêm", "09:00 – 24:00", "9h – 0h đêm"),
    ("6h30 – 12h và 15h30 – 20h", "06:30-12:00, 15:30-20:00", "Sáng: 6h30 - 12h; chiều: 15h30 - 20h"),
    ("12h00 trưa tới 11h30 tối", "12:00 - 23:30"),
    ("07:00 - 17:00", "07:00 - 17:00 hàng ngày", "Mở cửa hằng ngày: 7h - 17h", "7h-17h mỗi ngày", "7h - 17h tất cả các ngày trong tuần"),
])
def test_same_hours_written_differently(texts):
    assert len({hours_key(t) for t in texts}) == 1, [hours_key(t) for t in texts]


@pytest.mark.parametrize(("a", "b"), [
    ("08:00 – 22:00", "08:00 – 21:00"),
    ("từ 17:00", "đến 17:00"),
    ("6h – 10h", "6h – 10h, nghỉ thứ Tư"),
    ("Thứ 2 đến Thứ 5: 07:00 – 21:00", "07:00 – 21:00"),
    ("16h00 – Khuya", "16h00 – tối"),
    ("Cả ngày", "Chưa rõ"),
    ("7h - 17h hàng ngày trừ thứ Hai", "7h - 17h"),
    ("Hàng ngày", "Chưa rõ"),
    ("Hàng ngày", ""),
])
def test_different_hours_stay_different(a, b):
    assert hours_key(a) != hours_key(b)


def source(id, domain=None, days=10, excluded=False, words=()):
    day = None if days is None else TODAY - timedelta(days=days)
    return SourceRef(id, domain or f"s{id}.vn", frozenset(words), frozenset({1}), day, excluded)


def said(*pairs):
    return [Said(value, value, id) for id, value in pairs]


def test_most_independent_groups_win_over_the_newest():
    sources = [source(1, days=30), source(2, days=20), source(3, days=1)]
    assert pick(said((1, "a"), (2, "a"), (3, "b")), sources, TODAY) == "a"


def test_copied_articles_count_once():
    text = range(10)
    sources = [source(1, words=text, days=30), source(2, words=text, days=30), source(3, days=5)]
    assert pick(said((1, "a"), (2, "a"), (3, "b")), sources, TODAY) == "b"


def test_recent_articles_beat_many_old_ones():
    sources = [source(1, days=500), source(2, days=600), source(3, days=100)]
    assert pick(said((1, "a"), (2, "a"), (3, "b")), sources, TODAY) == "b"


def test_old_articles_are_used_when_nothing_is_recent():
    sources = [source(1, days=500), source(2, days=600), source(3, days=None)]
    assert pick(said((3, "b"), (1, "a"), (2, "a")), sources, TODAY) == "a"


def test_undated_article_loses_a_tie():
    assert pick(said((1, "a"), (2, "b")), [source(1, days=None), source(2, days=900)], TODAY) == "b"


def test_sponsored_article_only_counts_when_it_is_the_only_one():
    sources = [source(1, excluded=True), source(2, days=500)]
    assert pick(said((1, "a"), (2, "b")), sources, TODAY) == "b"
    assert pick(said((1, "a")), sources, TODAY) == "a"


def test_value_without_source_is_the_last_resort():
    assert pick([Said("cũ", "cũ", None), *said((1, "mới"))], [source(1, days=900)], TODAY) == "mới"
    assert pick([Said(False, False, None)], [], TODAY) is False
    assert pick([], [], TODAY) is None


def crawl(conn, n, days=10, **fact):
    f = {"name": "Bánh căn Lệ", "address": "27/44 Yersin", "kind": Kind.FOOD, "indoor": None, "opening_hours": None,
         "own_business": False, "quote": "q", "prices": ()} | fact
    page = Page(f"https://s{n}.vn/1", f"s{n}.vn", "t", f"bài số {n}", TODAY - timedelta(days=days))
    save_page(conn, page, PageFacts(False, (PlaceFact(**f),)), DALAT)
    return conn.execute("SELECT id FROM place ORDER BY id LIMIT 1").fetchone()[0]


def place(conn, columns="opening_hours"):
    return conn.execute(f"SELECT {columns} FROM place ORDER BY id LIMIT 1").fetchone()


def test_changed_article_changes_the_place(conn):
    crawl(conn, 1, opening_hours="6h-10h")
    crawl(conn, 1, opening_hours="7h-11h")
    assert place(conn) == ("7h-11h",)


def test_place_dropped_from_an_article_loses_its_value(conn):
    crawl(conn, 1, opening_hours="6h-10h")
    crawl(conn, 1, name="Phở Hiếu", address="9 Phù Đổng", opening_hours="1h-2h")
    assert place(conn) == (None,)


def test_vague_address_never_replaces_a_street_number(conn):
    crawl(conn, 1, days=300)
    crawl(conn, 2, address="Phường 10")
    crawl(conn, 3, address="Phường 10")
    assert place(conn, "address, street_key") == ("27/44 Yersin", "27/44 yersin")


def test_coordinates_are_dropped_when_the_street_changes(conn):
    pid = crawl(conn, 1)
    conn.execute("UPDATE place SET lat = 11.9, lng = 108.4")
    decide(conn, pid, "address", "27/44 Yersin, Phường 10", "phone")
    assert place(conn, "lat") == (11.9,)
    decide(conn, pid, "address", "10 Hai Bà Trưng", "phone")
    assert place(conn, "lat, lng") == (None, None)


def test_values_change_as_articles_age(conn):
    pid = crawl(conn, 1, days=300, opening_hours="6h-10h")
    crawl(conn, 2, days=290, opening_hours="6h-10h")
    crawl(conn, 3, days=10, opening_hours="7h-11h")
    assert place(conn) == ("6h-10h",)
    assert refresh(conn, [pid], TODAY + timedelta(days=100)) == 1
    assert place(conn) == ("7h-11h",)
