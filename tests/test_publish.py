import json

import pytest
from typer.testing import CliRunner

from trip_data import cli
from trip_data.cities import CITIES
from trip_data.publish import build, kind_of, read_decisions
from trip_data.scout import Candidate, hours_text, load, save

DALAT = CITIES["dalat"]


def candidate(place_id, name, address=None, rating=4.5, reviews=200, types=("vietnamese_restaurant", "food"), **more):
    return Candidate(place_id, name, rating, reviews, "https://maps.google.com/?cid=1", address, types, **more)


def known(id, name, address=None, kind="food"):
    return {"id": id, "name": name, "address": address, "kind": kind}


def test_matching_place_gets_rating_and_others_are_new():
    places = [known(1, "Bánh căn Lệ", "27/44 Yersin, Phường 10"), known(2, "Cà phê Tùng", kind="cafe")]
    found = [
        candidate("A", "Bánh Căn Lệ", "27/44 Yersin, Xuân Hương - Đà Lạt, Lâm Đồng 66000, Việt Nam"),
        candidate("B", "Cafe Tùng", "6 Hòa Bình, Đà Lạt", types=("cafe",)),
        candidate("C", "Cơm Gà Hải Nam", "1 Trần Phú, Đà Lạt"),
        candidate("D", "Bánh Căn Lệ", "9 Hùng Vương, Đà Lạt"),
    ]
    r = build(found, places, {}, DALAT)
    assert set(r.ratings) == {"1", "2"} and r.ratings["1"]["reviews"] == 200
    assert {p["id"] for p in r.places} == {"C", "D"} and not r.unclear


def test_unsure_match_waits_for_a_decision():
    places = [known(1, "Bánh căn Lệ", "44 Yersin")]
    found = [candidate("A", "Bánh Căn Lệ", "27/44 Yersin, Đà Lạt")]
    r = build(found, places, {}, DALAT)
    assert [(c.place_id, ids) for c, ids in r.unclear] == [("A", (1,))] and not r.places and not r.ratings
    assert set(build(found, places, {"A": "1"}, DALAT).ratings) == {"1"}
    assert len(build(found, places, {"A": "moi"}, DALAT).places) == 1
    skipped = build(found, places, {"A": "bo"}, DALAT)
    assert not (skipped.places or skipped.ratings or skipped.unclear)
    with pytest.raises(ValueError, match="99"):
        build(found, places, {"A": "99"}, DALAT)


def test_two_candidates_never_overwrite_one_place():
    found = [candidate("A", "Phở Hiếu", reviews=150), candidate("B", "Phở Hiếu", reviews=900)]
    r = build(found, [known(1, "Phở Hiếu")], {}, DALAT)
    assert r.ratings["1"]["reviews"] == 900 and [c.place_id for c, _ in r.unclear] == ["A"]


def test_shops_browser_rows_and_low_ratings_are_left_out():
    found = [
        candidate("A", "Tiệm len", types=("gift_shop", "store")),
        candidate("B", "Từ trình duyệt", reviews=None, types=()),
        candidate("C", "Ít sao", rating=4.2, reviews=50),
    ]
    r = build(found, [], {}, DALAT)
    assert not r.places and [c.place_id for c in r.other_type] == ["A"] and r.incomplete == 1


def test_kind_uses_main_type():
    assert kind_of(("coffee_shop", "restaurant")) == ("cafe", None)
    assert kind_of(("museum",)) == ("sight", True)
    assert kind_of(("hotel", "restaurant")) is None and kind_of(()) is None


def test_hours_only_when_every_day_is_the_same():
    def week(*spans, days=range(7)):
        return [{"open": {"day": d, "hour": a}, "close": {"day": d, "hour": b, "minute": 30}} for d in days for a, b in spans]

    assert hours_text(week((15, 20), (6, 10))) == "06:00-10:30, 15:00-20:30"
    assert hours_text([{"open": {"day": 0, "hour": 0, "minute": 0}}]) == "Cả ngày"
    assert hours_text(week((6, 10), days=range(6))) is None and hours_text([]) is None
    assert hours_text(week((6, 10), days=range(6)) + week((7, 10), days=[6])) is None


def test_csv_round_trip_and_browser_run_keeps_api_details(tmp_path):
    path = tmp_path / "c.csv"
    full = candidate("A", "Quán Ă", "1 Yersin", opening_hours="06:00-10:00", checked_on="2026-12-24")
    save(path, [full])
    assert load(path) == [full]
    save(path, [Candidate("A", "Quán Ă", 4.6, None, full.link)])
    [again] = load(path)
    assert (again.rating, again.reviews, again.types) == (4.6, 200, full.types)


def test_read_decisions():
    assert read_decisions(["A 12 # Bánh căn Lệ", "B moi", "C bo"]) == {"A": "12", "B": "moi", "C": "bo"}
    with pytest.raises(ValueError):
        read_decisions(["A có"])


def test_publish_command(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "public/data").mkdir(parents=True)
    (tmp_path / "public/data/dalat.json").write_text(json.dumps({"places": [known(1, "Phở Hiếu")]}), "utf-8")
    run = CliRunner().invoke
    out = tmp_path / "public/data/dalat-google.json"
    save(tmp_path / "candidates/dalat.csv", [Candidate("B", "Từ trình duyệt", 4.9, None, "l")])
    r = run(cli.app, ["publish"])
    assert r.exit_code == 1 and not out.exists()
    save(tmp_path / "candidates/dalat.csv", [candidate("A", "Phở Hiếu"), candidate("C", "Lẩu Mới", "2 Yersin")])
    r = run(cli.app, ["publish"])
    assert r.exit_code == 0, r.output
    data = json.loads(out.read_text("utf-8"))
    assert list(data["ratings"]) == ["1"] and [p["name"] for p in data["places"]] == ["Lẩu Mới"]
