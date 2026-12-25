from datetime import timedelta

import pytest

pytest.importorskip("starlette")
from starlette.testclient import TestClient

from test_cli import TODAY, add_place, add_source, db, one, queue, run  # noqa: F401
from trip_data import decisions
from trip_data.admin import make_app

ORIGIN = "http://127.0.0.1:8020"


@pytest.fixture
def web(db):
    import os

    return TestClient(make_app(os.environ["DATABASE_URL"], 8020), base_url=ORIGIN, headers={"origin": ORIGIN})


def good_place(conn, called=False, **cols):
    return add_place(conn, sources=[add_source(conn) for _ in range(3)], called=called, **cols)


def ids(web, name, city="dalat"):
    return [x["id"] for x in web.get(f"/api/{city}/work").json()["lists"][name]]


def post(web, path, body, status=200):
    r = web.post(f"/api/{path}", json=body)
    assert r.status_code == status, r.text
    return r.json()


# --- safety ---

@pytest.mark.parametrize("headers", [{"host": "evil.example"}, {"host": "127.0.0.1:9999"}])
def test_other_hosts_are_refused_even_for_reading(web, headers):
    assert web.get("/api/dalat/work", headers=headers).status_code == 403


@pytest.mark.parametrize("origin", ["https://evil.example", "null", "http://127.0.0.1:9999"])
def test_other_sites_cannot_write(web, db, origin):
    pid = good_place(db)
    r = web.post(f"/api/places/{pid}", json={"decisions": {"verdict": "seeded"}}, headers={"origin": origin})
    assert r.status_code == 403
    del web.headers["origin"]
    assert web.post(f"/api/places/{pid}", json={}).status_code == 403
    assert one(db, "SELECT count(*) FROM decision")[0] == 0


def test_page_only_loads_its_own_files(web):
    for path in ("/", "/admin.js", "/admin.css"):
        r = web.get(path)
        assert r.status_code == 200 and "default-src 'self'" in r.headers["content-security-policy"]
    assert web.get("/../db.py").status_code == 404


# --- lists ---

def test_places_go_to_the_right_lists(web, db):
    new = good_place(db, opening_hours="6h-10h")
    no_hours = good_place(db, called=True)
    near = add_place(db, sources=[add_source(db), add_source(db)], called=False, opening_hours="6h")
    activity = good_place(db, kind="activity", opening_hours="6h")
    seeded = good_place(db, verdict="seeded")
    work = web.get("/api/dalat/work").json()
    assert ids(web, "call") == [new] and ids(web, "hours") == [no_hours]
    assert ids(web, "near") == [near] and ids(web, "risky") == [activity]
    assert (work["called"], work["to_call"]) == (1, 2)
    assert seeded not in [x["id"] for items in work["lists"].values() for x in items]
    assert ids(web, "call", "nhatrang") == []


def test_unreached_places_stay_but_move_to_the_end(web, db):
    first, second = good_place(db), good_place(db)
    post(web, f"places/{first}", {"call": {"reached": False, "still_open": None}})
    assert ids(web, "call") == [second, first]
    post(web, f"places/{second}", {"call": {"reached": True, "still_open": True}})
    assert ids(web, "call") == [first]


def add_hours(conn, pid, hours, days_old):
    src = add_source(conn, days_old=days_old)
    conn.execute("INSERT INTO mention (place_id, source_id, quote) VALUES (%s, %s, 'q')", (pid, src))
    conn.execute("INSERT INTO fact (place_id, source_id, field, value) VALUES (%s, %s, 'opening_hours', to_jsonb(%s::text))", (pid, src, hours))
    conn.commit()


def test_disagreeing_articles_need_a_look_until_someone_decides(web, db):
    pid = add_place(db, called=False)
    add_hours(db, pid, "6h-10h", 20)
    add_hours(db, pid, "06:00 – 10:00", 30)
    assert ids(web, "disputed") == []
    add_hours(db, pid, "7h-11h", 10)
    assert ids(web, "disputed") == [pid]
    options = web.get(f"/api/places/{pid}").json()["options"]["opening_hours"]
    assert [(o["value"], len(o["said_by"])) for o in options] == [("6h-10h", 2), ("7h-11h", 1)]
    post(web, f"places/{pid}", {"basis": "phone", "decisions": {"opening_hours": "7h-11h"}})
    assert ids(web, "disputed") == []


def test_decision_is_checked_again_when_old_or_contradicted(web, db):
    pid = add_place(db, called=False)
    decisions.decide(db, pid, "opening_hours", "6h-10h", "phone")
    db.execute("UPDATE decision SET decided_at = now() - interval '100 days'")
    db.commit()
    assert ids(web, "disputed") == []
    add_hours(db, pid, "7h-11h", 5)
    [reason] = web.get(f"/api/places/{pid}").json()["recheck"]
    assert "bài mới" in reason
    assert one(db, "SELECT opening_hours FROM place WHERE id = %s", pid)[0] == "6h-10h"
    db.execute("DELETE FROM fact")
    db.execute("UPDATE decision SET decided_at = now() - interval '200 days'")
    db.commit()
    assert "quá 6 tháng" in web.get(f"/api/places/{pid}").json()["recheck"][0]


# --- saving ---

def test_one_call_saves_everything(web, db):
    pid = good_place(db)
    got = post(web, f"places/{pid}", {
        "basis": "phone", "decisions": {"opening_hours": " 6h -  10h ", "phone": "0263 123", "access_ok": True},
        "call": {"reached": True, "still_open": True, "note": "vui vẻ"},
        "prices": [{"item": "bánh căn", "price": "25-40k", "unit": "item", "day_type": "unknown"}],
    })
    assert got["opening_hours"] == "6h - 10h" and got["phone"] == "0263 123"
    assert (got["prices"][0]["low"], got["prices"][0]["high"], got["prices"][0]["origin"]) == (25000, 40000, "phone")
    assert got["calls"][0]["called_on"] == TODAY.isoformat()
    assert {h["field"]: h["basis"] for h in got["history"]} == {"opening_hours": "phone", "phone": "phone", "access_ok": "research"}


@pytest.mark.parametrize("bad", [
    {"decisions": {"opening_hours": "7h"}},  # no basis
    {"basis": "legacy", "decisions": {"opening_hours": "7h"}},
    {"basis": "phone", "decisions": {"opening_hours": 7}},
    {"basis": "phone", "decisions": {"opening_hours": "x" * 301}},
    {"decisions": {"verdict": "great"}},
    {"decisions": {"verdict": []}},
    {"decisions": {"access_ok": "true"}},
    {"decisions": {"name": "x"}},
    {"call": {"reached": True}},
    {"call": {"reached": False, "still_open": True}},
    {"prices": [{"item": "", "price": "25k", "unit": "item", "day_type": "unknown"}]},
    {"prices": [{"item": "phở", "price": "rẻ", "unit": "item", "day_type": "unknown"}]},
    {"prices": [{"item": "phở", "price": "25k", "unit": "bowl", "day_type": "unknown"}]},
    {"decisions": []}, [], None,
])
def test_bad_input_is_explained_and_nothing_is_saved(web, db, bad):
    pid = good_place(db)
    if isinstance(bad, dict) and "decisions" not in bad:
        bad = {"decisions": {"access_ok": True}} | bad  # valid part must be rolled back too
    assert post(web, f"places/{pid}", bad, 400)["error"]
    assert one(db, "SELECT count(*) FROM decision")[0] == one(db, "SELECT count(*) FROM phone_check")[0] == 0


def test_undo_goes_back_one_answer_then_to_the_articles(web, db):
    pid = good_place(db, opening_hours="6h-10h")
    for hours in ("7h", "8h"):
        post(web, f"places/{pid}", {"basis": "visit", "decisions": {"opening_hours": hours}})
    assert post(web, f"places/{pid}/undo", {"field": "opening_hours"})["opening_hours"] == "7h"
    post(web, f"places/{pid}", {"basis": "visit", "decisions": {"opening_hours": None}})
    assert web.get(f"/api/places/{pid}").json()["opening_hours"] == "6h-10h"
    assert "error" in post(web, f"places/{pid}/undo", {"field": "address"}, 400)


def test_undo_keeps_the_day_of_the_earlier_answer(web, db):
    pid = good_place(db)
    db.execute("INSERT INTO decision (place_id, field, value, basis, decided_at) VALUES (%s, 'opening_hours', '\"7h\"', 'visit', '2026-01-02 12:00')", (pid,))
    db.commit()
    post(web, f"places/{pid}", {"basis": "phone", "decisions": {"opening_hours": "8h"}})
    got = post(web, f"places/{pid}/undo", {"field": "opening_hours"})
    assert (got["opening_hours"], got["decided"]["opening_hours"]["on"]) == ("7h", "2026-01-02")


# --- recommended places ---

def recommend(web, pid, reason, basis="visit", status=200):
    return post(web, f"places/{pid}", {"decisions": {"recommended": reason}, "recommended_basis": basis}, status)


def test_recommend_then_undo(web, db):
    pid = add_place(db, sources=[add_source(db)], called=False)
    got = recommend(web, pid, "  nước dùng   đậm ")
    assert got["suggest"] and got["source_count"] == 1
    assert (got["decided"]["recommended"]["value"], got["decided"]["recommended"]["basis"]) == ("nước dùng đậm", "visit")
    assert not recommend(web, pid, "nước dùng đậm", "phone")["suggest"]
    assert post(web, f"places/{pid}/undo", {"field": "recommended"})["suggest"]
    got = recommend(web, pid, None, None)
    assert not got["suggest"] and "recommended" not in got["decided"]


@pytest.mark.parametrize(("reason", "basis"), [
    ("", "visit"), ("  ", "visit"), ("ngon", None), ("ngon", "official"), ("ngon", "legacy"), ("ngon", []), (True, "visit"), ("x" * 201, "visit"),
    ("đặt bàn 0263 382 1234", "visit"), ("gọi +84 912.345.678", "visit"),
])
def test_recommendation_needs_a_public_reason_and_a_basis(web, db, reason, basis):
    pid = good_place(db)
    assert recommend(web, pid, reason, basis, 400)["error"]
    assert one(db, "SELECT count(*) FROM decision")[0] == 0


def test_prices_in_a_reason_are_not_phone_numbers(web, db):
    recommend(web, good_place(db), "tô lớn 50.000 000đ, mở 06:00-22:00 từ 2019")


def test_old_recommendation_is_checked_again_but_stays_in_force(web, db):
    pid = add_place(db, sources=[add_source(db)], called=False)
    recommend(web, pid, "ngon")
    assert ids(web, "disputed") == []
    db.execute("UPDATE decision SET decided_at = now() - interval '367 days'")
    db.commit()
    assert ids(web, "disputed") == [pid]
    got = web.get(f"/api/places/{pid}").json()
    assert got["suggest"] and "1 năm" in got["recheck"][0]


def test_little_known_place_says_it_is_not_on_the_site(web, db):
    pid = add_place(db, sources=[add_source(db)], access_ok=True)
    assert web.get(f"/api/places/{pid}").json()["private"]
    assert not recommend(web, pid, "yên tĩnh")["private"]


def test_a_wrong_closed_call_can_be_deleted(web, db):
    pid = good_place(db, name="Bánh căn Lệ")
    got = post(web, f"places/{pid}", {"call": {"reached": True, "still_open": False}})
    assert got["closed"] and ids(web, "call") == []
    assert [x["id"] for x in web.get("/api/dalat/search", params={"q": "banh can"}).json()] == [pid]
    assert not post(web, f"places/{pid}/delete", {"type": "call", "id": got["calls"][0]["id"]})["closed"]


def test_article_prices_cannot_be_deleted(web, db):
    pid = good_place(db)
    price = db.execute(
        """INSERT INTO price (place_id, item, low, high, unit, day_type, origin, source_id)
           SELECT %s, 'x', 1, 2, 'item', 'unknown', 'blog', min(id) FROM source RETURNING id""", (pid,)).fetchone()[0]
    db.commit()
    post(web, f"places/{pid}/delete", {"type": "price", "id": price}, 400)
    assert one(db, "SELECT count(*) FROM price")[0] == 1


def test_confirming_an_inferred_flag_clears_it_from_the_list(web, db):
    pid = good_place(db, kind="activity", opening_hours="6h")
    decisions.decide(db, pid, "risky", False, "legacy")
    db.commit()
    assert ids(web, "risky") == [pid]
    post(web, f"places/{pid}", {"decisions": {"risky": False}})
    assert ids(web, "risky") == []


def test_unknown_place_and_city(web):
    assert web.get("/api/places/999").status_code == 404
    assert web.get("/api/hue/work").status_code == 404


# --- duplicates ---

def test_merge_into_a_candidate(web, db):
    pid = queue(db)
    [item] = web.get("/api/dalat/merges").json()
    assert [p["id"] for p in item["candidates"]] == [pid]
    for bad in ({}, {"place_id": 999}, {"place_id": True}):
        post(web, f"dalat/merges/{item['id']}", bad, 400)
    assert post(web, f"dalat/merges/{item['id']}", {"place_id": pid}) == {"waiting": []}
    assert one(db, "SELECT count(*) FROM mention WHERE place_id = %s", pid)[0] == 2
    post(web, f"dalat/merges/{item['id']}", {"place_id": pid}, 400)  # answered already


def test_merge_as_a_new_place(web, db):
    queue(db)
    [item] = web.get("/api/dalat/merges").json()
    post(web, f"dalat/merges/{item['id']}", {"place_id": None})
    assert one(db, "SELECT count(*) FROM place")[0] == 2
