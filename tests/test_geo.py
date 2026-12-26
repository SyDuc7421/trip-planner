import csv
import json

import pytest
from typer.testing import CliRunner

from trip_data import cli, geo
from trip_data.cities import CITIES

DALAT = CITIES["dalat"]
LINK = "https://www.google.com/maps/place/x/data=!4m7!3m6!1s0x1:0x2!8m2!3d{}!4d{}!16s?hl=vi"


def write(path, rows, encoding="utf-8"):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding=encoding, newline="") as f:
        csv.writer(f).writerows(rows)
    return path


def test_candidates_give_the_position_in_their_link(tmp_path):
    rows = [["place_id", "name", "link"], ["g1", "A", LINK.format(11.94, 108.44)], ["g2", "B", "https://maps.google.com/?cid=1"]]
    assert geo.read_candidates(write(tmp_path / "c.csv", rows, "utf-8-sig")) == {"g1": (11.94, 108.44)}


def test_link_report_rows_without_a_position_are_skipped(tmp_path):
    rows = [
        ["1", "A", "", "name", "A", "4.5", "100", "11.94", "108.44", "g1"],
        ["2", "B", "", "none", "", "", "", "", "", ""],
        ["3", "C"],
        ["4", "D", "", "name", "D", "4.5", "100", "oops", "108.44", "g4"],
    ]
    assert geo.read_links(write(tmp_path / "l.csv", rows)) == {"g1": (11.94, 108.44)}


def test_only_places_on_the_web_and_inside_the_city_are_kept():
    spots = {"b": (11.9407361, 108.4415404), "a": (11.95, 108.45), "hidden": (11.94, 108.44), "far": (10.77, 106.7)}
    assert list(geo.build(spots, {"a", "b", "far", "unscanned"}, DALAT).items()) == [("a", [11.95, 108.45]), ("b", [11.94074, 108.44154])]


@pytest.fixture
def folder(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    data = tmp_path / "public" / "data"
    data.mkdir(parents=True)
    (data / "dalat.json").write_text(json.dumps({"places": [{"id": 1, "google_place_id": "g1"}, {"id": 2, "google_place_id": None}]}))
    (data / "dalat-google.json").write_text(json.dumps({"places": [{"id": "g2"}]}))
    return tmp_path


def test_geo_command_joins_both_files(folder):
    write(folder / "candidates/dalat.csv", [["place_id", "name", "link"], ["g2", "B", LINK.format(11.95, 108.45)]], "utf-8-sig")
    write(folder / "candidates/dalat-links.csv", [["1", "A", "", "name", "A", "", "0", "11.94", "108.44", "g1"]])
    result = CliRunner().invoke(cli.app, ["geo"])
    assert result.exit_code == 0, result.output
    saved = json.loads((folder / "public/data/dalat-geo.json").read_text())
    assert saved["city"] == "dalat"
    assert saved["spots"] == {"g1": [11.94, 108.44], "g2": [11.95, 108.45]}
    assert "2 / 3" in result.output


def test_geo_command_keeps_the_old_file_when_nothing_was_scanned(folder):
    old = folder / "public/data/dalat-geo.json"
    old.write_text("old")
    assert CliRunner().invoke(cli.app, ["geo"]).exit_code == 1
    assert old.read_text() == "old"
