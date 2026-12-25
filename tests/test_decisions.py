import pytest

from test_cli import add_place, add_source, db, one, run  # noqa: F401
from trip_data import decisions
from trip_data.cities import CITIES
from trip_data.db import migrate, save_page
from trip_data.models import Kind, Page, PageFacts, PlaceFact

DALAT = CITIES["dalat"]


def crawl(conn, hours, url="https://a.vn/1", name="Bánh căn Lệ", address="27/44 Yersin"):
    fact = PlaceFact(name, address, Kind.FOOD, None, hours, False, name, ())
    save_page(conn, Page(url, "a.vn", "t", f"{name} {hours}", None), PageFacts(False, (fact,)), DALAT)
    return conn.execute("SELECT id FROM place WHERE name = %s", (name,)).fetchone()[0]


def column(conn, pid, name):
    return one(conn, f"SELECT {name} FROM place WHERE id = %s", pid)[0]


def test_article_facts_are_kept_per_source_and_replaced_on_recrawl(conn):
    pid = crawl(conn, "6h-10h")
    crawl(conn, "7h-11h", url="https://b.vn/1")
    crawl(conn, "8h-12h")
    rows = conn.execute("SELECT value FROM fact WHERE place_id = %s AND field = 'opening_hours' ORDER BY id", (pid,))
    assert [r[0] for r in rows] == ["7h-11h", "8h-12h"]


def test_decision_wins_over_articles_and_survives_recrawl(conn):
    pid = crawl(conn, "6h-10h")
    decisions.decide(conn, pid, "opening_hours", "7h-11h", "phone")
    crawl(conn, "5h-9h")
    assert column(conn, pid, "opening_hours") == "7h-11h"


def test_cancelled_decision_goes_back_to_the_article(conn):
    pid = crawl(conn, "6h-10h")
    decisions.decide(conn, pid, "opening_hours", "7h-11h", "phone")
    decisions.decide(conn, pid, "opening_hours", None, "phone")
    assert column(conn, pid, "opening_hours") == "6h-10h"
    assert decisions.current(conn, pid) == {}


def test_cancelled_verdict_is_unreviewed_again(conn):
    pid = crawl(conn, None)
    decisions.decide(conn, pid, "verdict", "seeded", "research", "nhiều review giống nhau")
    assert column(conn, pid, "verdict_note") == "nhiều review giống nhau"
    decisions.decide(conn, pid, "verdict", None, "research")
    assert (column(conn, pid, "verdict"), column(conn, pid, "verdict_note")) == ("unreviewed", None)


def test_false_is_a_decision_not_a_missing_one(conn):
    pid = crawl(conn, None)
    decisions.decide(conn, pid, "access_ok", False, "visit")
    assert decisions.current(conn, pid) == {"access_ok": False}
    assert column(conn, pid, "access_ok") is False


def test_new_address_also_updates_the_key_used_to_find_duplicates(conn):
    pid = crawl(conn, None)
    decisions.decide(conn, pid, "address", "10 Hai Bà Trưng", "phone")
    assert column(conn, pid, "street_key") == "10 hai ba trung"


def test_old_values_are_copied_once(conn):
    pid = add_place(conn, called=False, verdict="suspect", verdict_note="lạ", phone="0123", risky=False, opening_hours="6h-10h")
    conn.execute("DELETE FROM data_migration")
    conn.execute("DELETE FROM fact")
    for _ in range(2):
        migrate(conn)
    rows = conn.execute("SELECT field, value, basis, note FROM decision WHERE place_id = %s ORDER BY field", (pid,)).fetchall()
    assert rows == [("phone", "0123", "legacy", None), ("risky", False, "legacy", None), ("verdict", "suspect", "legacy", "lạ")]
    assert conn.execute("SELECT field, value, source_id FROM fact").fetchall() == [("opening_hours", "6h-10h", None)]


def test_review_and_phone_are_recorded_as_decisions(db):
    pid = add_place(db, called=False, verdict="unreviewed")
    db.execute("DELETE FROM decision")
    db.commit()
    assert run("review", str(pid), input="binh-thuong\nổn\nc\nk\n").exit_code == 0
    r = run("phone", str(pid), input="0263 123\ny\ny\n6h-10h\n\n\n\n\n\n\n")
    assert r.exit_code == 0, r.output
    got = {row[0]: row[1:] for row in db.execute("SELECT field, value, basis FROM decision WHERE value IS NOT NULL")}
    assert got == {
        "verdict": ("normal", "research"), "access_ok": (True, "research"), "risky": (False, "research"),
        "phone": ("0263 123", "research"), "opening_hours": ("6h-10h", "phone"),
    }


@pytest.mark.parametrize(("answer", "want"), [("keep", "6h-10h"), ("drop", "7h-11h")])
def test_join_asks_when_two_decisions_disagree(db, answer, want):
    ids = {"keep": add_place(db), "drop": add_place(db)}
    decisions.decide(db, ids["keep"], "opening_hours", "6h-10h", "phone")
    decisions.decide(db, ids["drop"], "opening_hours", "7h-11h", "visit", "ghé quán")
    decisions.decide(db, ids["drop"], "phone", "0123", "phone")
    db.commit()
    r = run("join", str(ids["keep"]), str(ids["drop"]), input=f"{ids[answer]}\n")
    assert r.exit_code == 0 and "opening_hours khác nhau" in r.output, r.output
    assert column(db, ids["keep"], "opening_hours") == want
    assert column(db, ids["keep"], "phone") == "0123"
    assert decisions.current(db, ids["keep"]) == {"opening_hours": want, "phone": "0123"}


def test_join_keeps_facts_of_both_places(db):
    a, b = add_source(db), add_source(db)
    keep, drop = add_place(db, sources=[a]), add_place(db, sources=[b])
    for pid, src, hours in ((keep, a, "6h"), (drop, b, "7h")):
        db.execute("INSERT INTO fact (place_id, source_id, field, value) VALUES (%s, %s, 'opening_hours', to_jsonb(%s::text))", (pid, src, hours))
    db.commit()
    assert run("join", str(keep), str(drop)).exit_code == 0
    assert one(db, "SELECT count(*) FROM fact WHERE place_id = %s", keep)[0] == 2
