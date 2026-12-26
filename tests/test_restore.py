import json
import os
import stat
import subprocess
from pathlib import Path

import pytest

from test_cli import TODAY, add_place, add_source, db, one, run  # noqa: F401
from trip_data import cli
from trip_data.cities import CITIES
from trip_data.db import add_fact
from trip_data.models import Kind, PlaceFact
from trip_data.restore import differences

DATA = Path(__file__).parent.parent / "public" / "data"


@pytest.mark.parametrize("city", [c for c in CITIES if c != "saigon"])  # Sài Gòn comes from a spreadsheet, not from the database
def test_real_export_survives_a_round_trip(db, tmp_path, city):
    r = run("--city", city, "import", "--file", str(DATA / f"{city}.json"))
    assert r.exit_code == 0 and "giống hệt" in r.output, r.output


def saved(tmp_path, **changes):
    place = {
        "id": 40, "name": "Bánh căn Lệ", "kind": "food", "address": "27/44 Yersin", "opening_hours": "6h-10h", "indoor": None,
        "lat": None, "lng": None, "google_place_id": "g1", "reviewed": False, "called_on": None, "level": "nominated",
        "source_count": 1, "suggest": False, "why_not": "chưa đủ nguồn", "price_good": False,
        "sources": [{"title": "t", "domain": "a.vn", "url": "https://a.vn/1", "published_on": "2026-01-02", "counted": True}],
        "prices": [{"item": "bánh căn", "low": 25000, "high": 40000, "unit": "item", "day_type": "unknown",
                    "observed_on": "2026-01-02", "origin": "blog", "domain": "a.vn"}],
    } | changes
    path = tmp_path / "old.json"
    path.write_text(json.dumps({"city": "dalat", "exported_on": "2026-12-24", "places": [place]}), "utf-8")
    return str(path)


def test_ids_are_kept_and_new_places_get_new_ids(db, tmp_path):
    assert run("import", "--file", saved(tmp_path)).exit_code == 0
    src = add_source(db)
    new = add_fact(db, src, None, PlaceFact("Quán mới", None, Kind.FOOD, None, None, False, "q", ()), None, CITIES["dalat"])
    assert one(db, "SELECT id, street_key, norm_name FROM place WHERE name = 'Bánh căn Lệ'") == (40, "27/44 yersin", "banh can le")
    assert new == 41


def test_import_refuses_a_city_that_has_data(db, tmp_path):
    add_place(db)
    r = run("import", "--file", saved(tmp_path))
    assert r.exit_code == 1 and "đã có dữ liệu" in r.output
    assert one(db, "SELECT count(*) FROM place")[0] == 1


def test_import_refuses_the_file_of_another_city(db, tmp_path):
    assert run("--city", "nhatrang", "import", "--file", saved(tmp_path)).exit_code == 1


def test_broken_file_leaves_nothing(db, tmp_path):
    r = run("import", "--file", saved(tmp_path, sources=[]))
    assert r.exit_code == 1 and "không có bài nguồn" in r.output
    assert one(db, "SELECT count(*) FROM place")[0] == 0


def test_differences_are_listed(db, tmp_path):
    r = run("import", "--file", saved(tmp_path, source_count=3))
    assert r.exit_code == 0 and "Bánh căn Lệ (40): source_count 3 → 1" in r.output


def test_activity_flags_are_restored_and_listed_for_review(db, tmp_path):
    r = run("import", "--file", saved(tmp_path, kind="activity"))
    assert "giống hệt" in r.output and "40 Bánh căn Lệ" in r.output
    assert one(db, "SELECT risky FROM place")[0] is False


def test_what_people_said_survives_a_round_trip(db, tmp_path):
    path = saved(tmp_path, suggest=True, why_not=None, indoor=False, recommended={"reason": "nước dùng đậm", "basis": "visit", "on": "2026-11-02"},
                 confirmed={"opening_hours": {"basis": "phone", "on": "2026-11-03"}, "indoor": {"basis": "visit", "on": "2026-11-02"}})
    r = run("import", "--file", path)
    assert r.exit_code == 0 and "giống hệt" in r.output, r.output
    out = tmp_path / "new.json"
    assert run("export", "--out", str(out)).exit_code == 0
    [old], [new] = (json.loads(Path(p).read_text("utf-8"))["places"] for p in (path, out))
    assert new == old
    assert one(db, "SELECT count(*) FROM fact WHERE field IN ('opening_hours', 'indoor')")[0] == 0


def test_a_key_that_only_the_new_export_has_is_a_difference():
    old, new = ({"places": [{"id": 1, "name": "A"} | extra]} for extra in ({}, {"recommended": {"reason": "x"}}))
    assert len(differences(old, new)) == 1


def test_backup_can_be_restored(db, monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", os.environ["TEST_DATABASE_URL"])  # pg_dump reads every schema
    add_place(db, name="Quán A")
    r = run("backup", "--folder", str(tmp_path / "b"))
    assert r.exit_code == 0, r.output
    [dump] = (tmp_path / "b").iterdir()
    assert dump.suffix == ".dump" and stat.S_IMODE(dump.stat().st_mode) == 0o600
    sql = subprocess.run(["pg_restore", "-f", "-", dump], capture_output=True, text=True, check=True).stdout
    assert "Quán A" in sql


def test_failed_backup_leaves_no_file_and_hides_the_password(db, monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:secret@localhost:1/x")
    seen = []
    real = subprocess.run
    monkeypatch.setattr(cli.subprocess, "run", lambda args, **kw: seen.append((args, kw["env"])) or real(args, **kw))
    r = run("backup", "--folder", str(tmp_path / "b"))
    assert r.exit_code == 1 and "secret" not in r.output
    assert list((tmp_path / "b").iterdir()) == []
    [(args, env)] = seen
    assert "secret" not in " ".join(args) and env["PGPASSWORD"] == "secret"
