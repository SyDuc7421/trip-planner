import json
from pathlib import Path

import pytest

from test_cli import FakeLLM, db, one, run, web  # noqa: F401
from trip_data import golden
from trip_data.models import DayType, Kind, PageFacts, PlaceFact, PriceFact, Unit

ROOT = Path(__file__).parent.parent
URL = "https://a.vn/1"


def raw_place(name="Bánh Căn Lệ", key="le", **kw):
    return {"key": key, "name": name, "address": "27/44 Yersin", "kind": "food", "indoor": None, "opening_hours": None,
            "own_business": False, "prices": [{"item": "bánh căn", "low": 25000, "high": 25000, "unit": "item", "day_type": "unknown"}]} | kw


def write(folder, name="a", city="dalat", url=URL, **kw):
    raw = {"url": url, "split": "dev", "checked": True, "content_hash": None, "sponsored": False, "places": [raw_place()]} | kw
    path = folder / city / f"{name}.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(raw), "utf-8")
    return path


def label(tmp_path, *places, **kw):
    write(tmp_path, places=list(places), **kw)
    return golden.load(tmp_path)[0]


def fact(name="Bánh Căn Lệ", address="27/44 Yersin", hours=None, kind=Kind.FOOD, prices=((25000, "bánh căn"),)):
    amounts = tuple(PriceFact(item, n, n, Unit.ITEM, DayType.UNKNOWN, "") for n, item in prices)
    return PlaceFact(name, address, kind, None, hours, False, "q", amounts)


def compare(tmp_path, places, *facts):
    return golden.compare(label(tmp_path, *places), PageFacts(False, facts))


# --- the labels in the repo ---

def test_labels_cover_both_cities_and_hold_no_article_text():
    labels = golden.load(ROOT / "golden")
    assert len(labels) == 12 and len({x.url for x in labels}) == 12
    for city in ("dalat", "nhatrang"):
        assert sorted(x.split for x in labels if x.city.id == city) == ["dev"] * 4 + ["held_out"] * 2
    for x in labels:
        raw = json.loads(x.path.read_text("utf-8"))
        assert raw.keys() == {"url", "split", "checked", "content_hash", "sponsored", "places"}
        for p in raw["places"]:
            assert p.keys() - {"address2"} == raw_place().keys()


@pytest.mark.parametrize("bad", [{"split": "test"}, {"places": [{"name": "x"}]}, {"places": [raw_place(kind="bar")]}])
def test_broken_label_names_the_file(tmp_path, bad):
    with pytest.raises(golden.GoldenError, match="a.json"):
        write(tmp_path, **bad)
        golden.load(tmp_path)


# --- scores ---

def test_perfect_answer(tmp_path):
    r = compare(tmp_path, [raw_place(opening_hours="6h-10h")], fact(hours="06:00 – 10:00"))
    assert (r.places.precision, r.places.recall, r.prices.precision, r.fields["opening_hours"].precision) == (1, 1, 1, 1)
    assert r.mistakes == []


def test_missing_and_extra_places(tmp_path):
    r = compare(tmp_path, [raw_place(), raw_place("Phở Hiếu", "hieu")], fact(), fact("Lẩu gà Tao Ngộ"))
    assert (r.places.precision, r.places.recall) == (0.5, 0.5)
    assert r.mistakes == ["thiếu nơi: Phở Hiếu", "thừa nơi: Lẩu gà Tao Ngộ"]


def test_two_similar_places_are_not_both_matched_to_one_label(tmp_path):
    assert compare(tmp_path, [raw_place()], fact(), fact("Bánh Căn Lê")).places == golden.Score(1, 2, 1)


def test_longer_form_of_a_name_is_the_same_place_but_exact_names_go_first(tmp_path):
    labels = [raw_place("Dinh I"), raw_place("Dinh III", "dinh-3")]
    assert compare(tmp_path, labels, fact("Dinh III (Biệt điện mùa hè)"), fact("Dinh I (King Palace)")).places == golden.Score(2, 2, 2)
    assert compare(tmp_path, labels, fact("Dinh II"), fact("Dinh I")).places == golden.Score(1, 2, 2)
    assert compare(tmp_path, [raw_place("Hồ Xuân Hương")], fact("Khách sạn Hồ Tây")).places == golden.Score(0, 1, 1)


def test_wrong_sponsored_flag_is_listed(tmp_path):
    r = golden.compare(label(tmp_path, raw_place()), PageFacts(True, (fact(),)))
    assert r.sponsored == golden.Score(0, 1, 1) and "tài trợ" in r.mistakes[0]


def test_price_needs_the_right_amount(tmp_path):
    r = compare(tmp_path, [raw_place()], fact(prices=((26000, "bánh căn"),)))
    assert r.prices == golden.Score(0, 1, 1) and r.items == golden.Score() and "giá là" in r.mistakes[0]


def test_wrong_item_is_scored_apart_from_the_amount(tmp_path):
    r = compare(tmp_path, [raw_place()], fact(prices=((25000, "vé vào cửa"),)))
    assert r.prices == golden.Score(1, 1, 1) and r.items == golden.Score(0, 1, 1) and "giá là" in r.mistakes[0]
    assert "Tên món của giá đúng: 0/1" in golden.format_result(r)


def test_price_written_twice_costs_precision(tmp_path):
    r = compare(tmp_path, [raw_place()], fact(prices=((25000, "bánh căn"), (25000, "bánh căn"))))
    assert r.prices == golden.Score(1, 2, 1)


def test_price_of_an_extra_place_costs_precision(tmp_path):
    assert compare(tmp_path, [raw_place()], fact(), fact("Phở Hiếu")).prices == golden.Score(1, 2, 1)


def test_price_without_an_item_in_the_label_accepts_any_item(tmp_path):
    place = raw_place()
    place["prices"][0]["item"] = ""
    assert compare(tmp_path, [place], fact(prices=((25000, "đồ uống"),))).prices == golden.Score(1, 1, 1)
    assert compare(tmp_path, [place], fact(prices=((26000, "đồ uống"),))).prices == golden.Score(0, 1, 1)


def test_invented_value_costs_precision_and_missing_value_costs_recall(tmp_path):
    r = compare(tmp_path, [raw_place(address=None, opening_hours="6h")], fact(address="1 Yersin"))
    assert r.fields["address"] == golden.Score(0, 1, 0) and r.fields["opening_hours"] == golden.Score(0, 0, 1)


@pytest.mark.parametrize(("address", "right"), [("27/44 Yersin", 1), ("9 Trần Phú", 1), ("5 Trần Phú", 0), (None, 0)])
def test_either_address_of_a_place_with_two_is_right(tmp_path, address, right):
    r = compare(tmp_path, [raw_place(address2="9 Trần Phú")], fact(address=address))
    assert r.fields["address"] == golden.Score(right, int(address is not None), 1)


def test_nothing_to_compare_is_not_a_perfect_score(tmp_path):
    r = compare(tmp_path, [])
    assert r.places.precision is None and "ĐẠT" not in golden.format_result(r).splitlines()[0]


# --- matching ---

def merges(tmp_path, a, b, city="dalat"):
    write(tmp_path, "a", places=[a])
    write(tmp_path, "b", city, "https://b.vn/1", places=[b])
    return golden.check_merges(golden.load(tmp_path))


def test_wrong_and_missed_merges_are_found(tmp_path):
    m = merges(tmp_path, raw_place(), raw_place(key="another"))
    assert len(m.wrong) == 1 and m.same == 0
    m = merges(tmp_path, raw_place(), raw_place("Quán cô Lan"))
    assert len(m.missed) == 1 and m.same == 1
    assert merges(tmp_path, raw_place(), raw_place()) == golden.Merges((), (), 0, 1)


def test_places_in_different_cities_are_never_compared(tmp_path):
    assert merges(tmp_path, raw_place(), raw_place(key="x"), "nhatrang") == golden.Merges((), (), 0, 0)


# --- commands ---

def evaluate(folder, *args, input=None):
    return run("eval", "--folder", str(folder), *args, input=input)


@pytest.fixture
def ready(db, web, tmp_path):
    write(tmp_path)
    r = run("golden", "--folder", str(tmp_path))
    assert r.exit_code == 0, r.output
    return tmp_path


def test_golden_saves_the_text_and_ties_the_label_to_it(db, ready):
    assert golden.load(ready)[0].content_hash == one(db, "SELECT content_hash FROM raw_page")[0]
    assert FakeLLM.calls == 0


def test_eval_asks_first_then_reuses_the_answer_and_changes_no_place(db, ready):
    r = evaluate(ready, input="n\n")
    assert r.exit_code == 1 and "Ước tính" in r.output and FakeLLM.calls == 0
    r = evaluate(ready, input="y\n")
    assert r.exit_code == 0 and "precision 100%" in r.output, r.output
    r = evaluate(ready)
    assert r.exit_code == 0 and "Ước tính" not in r.output and FakeLLM.calls == 1
    assert one(db, "SELECT (SELECT count(*) FROM place) + (SELECT count(*) FROM mention)")[0] == 0


def test_labels_nobody_checked_are_not_used(db, ready):
    write(ready, checked=False, content_hash=golden.load(ready)[0].content_hash)
    r = evaluate(ready, "--yes")
    assert r.exit_code == 1 and "chưa được người kiểm" in r.output and FakeLLM.calls == 0
    r = evaluate(ready, "--yes", "--draft")
    assert r.exit_code == 0 and "CẢNH BÁO" in r.output


def test_eval_refuses_a_text_the_label_was_not_written_for(db, ready):
    write(ready, content_hash="other")
    r = evaluate(ready, "--yes")
    assert r.exit_code == 1 and "trip golden" in r.output and FakeLLM.calls == 0


def test_held_out_articles_need_their_own_split(db, ready):
    write(ready, split="held_out", content_hash=golden.load(ready)[0].content_hash)
    assert evaluate(ready, "--yes").exit_code == 1
    assert evaluate(ready, "--yes", "--split", "held_out").exit_code == 0
    assert evaluate(ready, "--split", "x").exit_code == 1


def test_cost_is_shown_for_known_models(db, ready, monkeypatch):
    monkeypatch.setenv("EXTRACT_MODEL", "claude-sonnet-5-6")
    assert "khoảng $" in evaluate(ready, input="n\n").output
