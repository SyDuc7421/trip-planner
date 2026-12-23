import json

from test_cli import TODAY, add_place, add_source, db, run  # noqa: F401


def exported(tmp_path, *args):
    out = tmp_path / "data.json"
    r = run(*args, "export", "--out", str(out))
    assert r.exit_code == 0, r.output
    return json.loads(out.read_text("utf-8")), r.output


def names(data):
    return {p["name"] for p in data["places"]}


def test_place_carries_trust_sources_and_prices(db, tmp_path):
    ids = [add_source(db, f"{x}.vn") for x in "abc"]
    pid = add_place(db, sources=ids, name="Quán A", address="1 Yersin", opening_hours="6h-10h")
    db.execute(
        """INSERT INTO price (place_id, item, low, high, unit, day_type, origin, source_id, observed_on)
           VALUES (%s, 'bánh căn', 25000, 40000, 'item', 'unknown', 'blog', %s, %s)""",
        (pid, ids[0], TODAY),
    )
    db.commit()
    data, _ = exported(tmp_path)
    assert data["city"] == "dalat" and data["exported_on"] == TODAY.isoformat()
    [p] = data["places"]
    assert (p["level"], p["source_count"], p["suggest"], p["reviewed"]) == ("multi_source", 3, True, True)
    assert p["called_on"] == TODAY.isoformat()
    assert {s["domain"] for s in p["sources"]} == {"a.vn", "b.vn", "c.vn"}
    assert p["prices"] == [
        {"item": "bánh căn", "low": 25000, "high": 40000, "unit": "item", "day_type": "unknown",
         "observed_on": TODAY.isoformat(), "origin": "blog", "domain": "a.vn"}
    ]
    assert p["price_good"] is False


def test_nominated_place_is_kept_with_reason(db, tmp_path):
    add_place(db, sources=[add_source(db)], verdict="unreviewed", called=False)
    db.commit()
    [p] = exported(tmp_path)[0]["places"]
    assert (p["level"], p["suggest"], p["why_not"]) == ("nominated", False, "chưa đủ nguồn")
    assert p["reviewed"] is False and p["called_on"] is None


def test_seeded_closed_and_forbidden_places_are_left_out(db, tmp_path):
    src = [add_source(db) for _ in range(3)]
    add_place(db, sources=src, name="seeding", verdict="seeded")
    closed = add_place(db, sources=src, name="đóng")
    db.execute("UPDATE phone_check SET still_open = false WHERE place_id = %s", (closed,))
    add_place(db, sources=src, name="cấm", access_ok=False)
    add_place(db, sources=src, name="mở")
    db.commit()
    assert names(exported(tmp_path)[0]) == {"mở"}


def test_little_known_places_stay_private(db, tmp_path):
    add_place(db, sources=[add_source(db)], name="vắng", access_ok=True)
    db.commit()
    data, output = exported(tmp_path)
    assert data["places"] == [] and "1 chỗ ít người biết" in output


def test_sponsored_source_is_marked_not_counted(db, tmp_path):
    add_place(db, sources=[add_source(db), add_source(db, sponsored=True)])
    db.commit()
    [p] = exported(tmp_path)[0]["places"]
    assert p["source_count"] == 1 and sorted(s["counted"] for s in p["sources"]) == [False, True]


def test_only_the_chosen_city_is_exported(db, tmp_path):
    add_place(db, sources=[add_source(db)], name="biển", city="nhatrang")
    db.commit()
    assert exported(tmp_path)[0]["places"] == []
    assert names(exported(tmp_path, "--city", "nhatrang")[0]) == {"biển"}
