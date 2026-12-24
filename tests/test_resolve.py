from datetime import date

import pytest

from trip_data.cities import CITIES
from trip_data.db import save_page
from trip_data.models import DayType, Kind, Page, PageFacts, PlaceFact, PriceFact, Unit
from trip_data.resolve import Known, Match, match

DALAT, NHA_TRANG = CITIES["dalat"], CITIES["nhatrang"]


def fact(name="Bánh Căn Lệ", address="27/44 Yersin", low=25000, kind=Kind.FOOD):
    prices = (PriceFact("bánh căn", low, low, Unit.ITEM, DayType.UNKNOWN, "q"),)
    return PlaceFact(name, address, kind, None, None, False, "trích", prices)


LE = Known(1, "banh can le", "27/44 yersin", Kind.FOOD)


@pytest.mark.parametrize(
    "f,known,want",
    [
        (fact(), [LE], Match("merge", (1,))),
        # Blogs often disagree on a street number, so ask instead of assuming another branch.
        (fact(address="44 Yersin"), [LE], Match("ask", (1,))),
        (fact(address="5 Trần Phú"), [LE, Known(2, "banh can le", None, Kind.FOOD)], Match("ask", (1, 2))),
        (fact(address=None), [LE], Match("merge", (1,))),
        (fact(), [Known(1, "banh can le", None, Kind.FOOD)], Match("merge", (1,))),
        (fact(address=None), [LE, Known(2, "banh can le", "5 tran phu", Kind.FOOD)], Match("ask", (1, 2))),
        (fact(), [LE, Known(2, "banh can le", "5 tran phu", Kind.FOOD)], Match("merge", (1,))),
        (fact(name="Bánh Căn Lê A"), [Known(1, "banh can le b", "27/44 yersin", Kind.FOOD)], Match("ask", (1,))),
        (fact(name="Bánh Căn Lê A", address=None), [Known(1, "banh can le b", "9 x", Kind.FOOD)], Match("ask", (1,))),
        (fact(name="Bánh Căn Lê A"), [Known(1, "banh can le b", "9 x", Kind.FOOD)], Match("new", ())),
        (fact(name="Phở Hiếu"), [LE], Match("new", ())),
        # One name is fully contained in the other.
        (fact(name="Bánh căn Lệ Yersin"), [LE], Match("ask", (1,))),
        (fact(name="Bánh căn Lệ Yersin", address="44 Yersin"), [LE], Match("ask", (1,))),  # same street
        (fact(name="Lệ Bánh Căn", address=None), [LE], Match("ask", (1,))),
        (fact(name="Bánh căn Lệ Yersin", address="5 Trần Phú"), [LE], Match("new", ())),
        (fact(name="Lẩu gà lá é Tao", address=None), [Known(1, "lau ga la e tao ngo", "5 3/4", Kind.FOOD)], Match("ask", (1,))),
        # One shared word, or only "Đà Lạt", is not enough to ask.
        (fact(name="Lệ", address=None), [LE], Match("new", ())),
        (fact(name="Bánh Đà Lạt", address=None), [Known(1, "banh can da lat", None, Kind.FOOD)], Match("new", ())),
        # "Quán Cô Bông" (noodles) and "Tiệm cà phê Cô Bông" are two places: ask when kinds differ.
        (fact(address=None, kind=Kind.CAFE), [LE], Match("ask", (1,))),
        (fact(kind=Kind.CAFE), [Known(1, "banh can le", None, Kind.FOOD)], Match("ask", (1,))),
        # Same name and address is one place, even if two articles give different kinds.
        (fact(kind=Kind.CAFE), [LE], Match("merge", (1,))),
        (fact(), [], Match("new", ())),
    ],
)
def test_match(f, known, want):
    assert match(f, known, DALAT) == want


def test_old_ward_and_new_ward_merge():
    known = [Known(1, "banh can le", "15a tran hung dao", Kind.FOOD)]
    f = fact(address="15A Đường Trần Hưng Đạo, Phường Xuân Hương - Đà Lạt")
    assert match(f, known, DALAT) == Match("merge", (1,))


def page(url="https://a.vn/1", text="một hai ba bốn năm sáu"):
    return Page(url, "a.vn", "t", text, date(2026, 12, 1))


def count(conn, table):
    return conn.execute(f"SELECT count(*) FROM {table}").fetchone()[0]


def test_second_source_adds_mention_not_place(conn):
    save_page(conn, page(), PageFacts(False, (fact(),)), DALAT)
    save_page(conn, page("https://b.vn/1"), PageFacts(False, (fact(),)), DALAT)
    assert (count(conn, "place"), count(conn, "mention"), count(conn, "price")) == (1, 2, 2)


def test_recrawl_replaces_old_facts(conn):
    save_page(conn, page(), PageFacts(False, (fact(low=25000),)), DALAT)
    pid = conn.execute("SELECT id FROM place").fetchone()[0]
    save_page(conn, page(), PageFacts(True, (fact(low=30000),)), DALAT)
    assert (count(conn, "source"), count(conn, "place"), count(conn, "mention")) == (1, 1, 1)
    assert conn.execute("SELECT low, observed_on, origin FROM price").fetchall() == [(30000, date(2026, 12, 1), "blog")]
    assert conn.execute("SELECT id FROM place").fetchone()[0] == pid
    assert conn.execute("SELECT sponsored FROM source").fetchone()[0] is True


def test_place_named_twice_in_one_page(conn):
    save_page(conn, page(), PageFacts(False, (fact(low=25000), fact(low=40000))), DALAT)
    assert (count(conn, "place"), count(conn, "mention"), count(conn, "price")) == (1, 1, 2)


def test_later_source_fills_missing_address(conn):
    save_page(conn, page(), PageFacts(False, (fact(address=None),)), DALAT)
    save_page(conn, page("https://b.vn/1"), PageFacts(False, (fact(),)), DALAT)
    assert conn.execute("SELECT address, street_key FROM place").fetchone() == ("27/44 Yersin", "27/44 yersin")


def test_ask_goes_to_merge_queue_not_place(conn):
    save_page(conn, page(), PageFacts(False, (fact(name="Bánh Căn Lê A"),)), DALAT)
    save_page(conn, page("https://b.vn/1"), PageFacts(False, (fact(name="Bánh Căn Lê B"),)), DALAT)
    assert count(conn, "place") == 1
    name, ids = conn.execute("SELECT fact->>'name', candidate_ids FROM merge_queue").fetchone()
    assert name == "Bánh Căn Lê B" and len(ids) == 1


def test_failed_save_leaves_nothing(conn):
    bad = fact(low=0)
    with pytest.raises(Exception):
        save_page(conn, page(), PageFacts(False, (fact(), bad)), DALAT)
    assert count(conn, "source") == count(conn, "place") == 0


def test_article_text_is_not_stored(conn):
    save_page(conn, page(text="câu bí mật trong bài viết gốc"), PageFacts(False, ()), DALAT)
    row = conn.execute("SELECT source::text FROM source").fetchone()[0]
    assert "bí mật" not in row
    assert conn.execute("SELECT cardinality(shingles) FROM source").fetchone()[0] == 3


def test_attraction_with_vague_addresses_is_one_place(conn):
    for n, address in enumerate(["cách trung tâm khoảng 5km", "Quốc lộ 20, Phường 3", None]):
        save_page(conn, page(f"https://b{n}.vn/"), PageFacts(False, (fact(name="Thác Datanla", address=address),)), DALAT)
    assert (count(conn, "place"), count(conn, "mention")) == (1, 3)


def test_same_name_of_another_kind_is_queued(conn):
    save_page(conn, page(), PageFacts(False, (fact("Quán Cô Bông", None),)), DALAT)
    save_page(conn, page("https://b.vn/1"), PageFacts(False, (fact("Tiệm cà phê Cô Bông", "238 Yersin", kind=Kind.CAFE),)), DALAT)
    assert (count(conn, "place"), count(conn, "merge_queue")) == (1, 1)


def test_same_name_in_two_cities_is_two_places(conn):
    save_page(conn, page(), PageFacts(False, (fact(),)), DALAT)
    save_page(conn, page(), PageFacts(False, (fact(),)), NHA_TRANG)  # one article covering two cities
    assert conn.execute("SELECT city FROM place ORDER BY id").fetchall() == [("dalat",), ("nhatrang",)]
    assert conn.execute("SELECT count(*) FROM merge_queue").fetchone()[0] == 0


def test_shared_city_name_is_not_enough_to_ask():
    known = [Known(1, "banh can nha trang", None, Kind.FOOD)]
    assert match(fact(name="Bánh Nha Trang", address=None), known, NHA_TRANG) == Match("new", ())
