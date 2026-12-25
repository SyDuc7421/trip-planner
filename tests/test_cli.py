import os
from datetime import date, timedelta

import httpx
import pytest
from psycopg.types.json import Jsonb
from typer.testing import CliRunner

from trip_data import cli, crawl
from trip_data.cities import CITIES
from trip_data.db import load_state
from trip_data.facts import FACT_FIELDS
from trip_data.trust import Level, level

runner = CliRunner()
TODAY = date.today()


@pytest.fixture
def db(conn, monkeypatch):
    schema = conn.execute("SELECT current_schema()").fetchone()[0]
    conn.commit()
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", f"{url}{'&' if '?' in url else '?'}options=-csearch_path%3D{schema}")
    monkeypatch.setenv("CONTACT_EMAIL", "test@example.com")
    monkeypatch.setenv("EXTRACT_MODEL", "giả")
    return conn


def run(*args, input=None):
    return runner.invoke(cli.app, list(args), input=input)


def one(conn, sql, *args):
    row = conn.execute(sql, args).fetchone()
    conn.commit()
    return row


_n = iter(range(10**6))


def add_source(conn, domain=None, days_old=10, sponsored=False):
    n = next(_n)
    return conn.execute(
        "INSERT INTO source (city, url, domain, title, published_on, sponsored) VALUES ('dalat', %s, %s, 't', %s, %s) RETURNING id",
        (f"https://x/{n}", domain or f"s{n}.vn", TODAY - timedelta(days=days_old), sponsored),
    ).fetchone()[0]


def add_place(conn, kind="food", sources=(), called=True, **cols):
    n = next(_n)
    cols = {"city": "dalat", "name": f"Nơi {n}", "norm_name": f"noi {n}", "kind": kind, "verdict": "normal"} | cols
    pid = conn.execute(
        f"INSERT INTO place ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))}) RETURNING id",
        list(cols.values()),
    ).fetchone()[0]
    for field in FACT_FIELDS:  # like a value copied from an old database
        if cols.get(field) is not None:
            conn.execute("INSERT INTO fact (place_id, field, value) VALUES (%s, %s, %s)", (pid, field, Jsonb(cols[field])))
    for s in sources:
        conn.execute("INSERT INTO mention (place_id, source_id, quote) VALUES (%s, %s, 'q')", (pid, s))
    if called:
        conn.execute(
            "INSERT INTO phone_check (place_id, called_on, reached, still_open) VALUES (%s, %s, true, true)",
            (pid, TODAY),
        )
    conn.commit()
    return pid


def add_enough(conn):
    """Enough data to launch. Each place has its own sources, so none count as copied lists."""
    def three():
        return [add_source(conn) for _ in range(3)]

    foods = [add_place(conn, "food", three()) for _ in range(50)]
    sights = [add_place(conn, "sight", three(), indoor=i < 10) for i in range(30)]
    hidden = [add_place(conn, "cafe", three()[:1], verdict="normal", access_ok=True) for _ in range(10)]
    return foods, sights, hidden


# --- report ---

def test_report_exit_1_when_short(db):
    r = run("report")
    assert r.exit_code == 1 and "0 / 50" in r.output and "CHƯA ĐỦ" in r.output


def test_report_exit_0_when_all_met(db):
    add_enough(db)
    r = run("report")
    assert r.exit_code == 0, r.output
    for cell in ("50 / 50", "30 / 30", "10 / 10", "90 / 90"):
        assert cell in r.output


def test_report_does_not_count_seeded_or_unlicensed_places(db):
    foods, sights, _ = add_enough(db)
    db.execute("UPDATE place SET verdict = 'seeded' WHERE id = %s", (foods[0],))
    db.execute("UPDATE place SET risky = true WHERE id = %s", (sights[-1],))
    db.commit()
    r = run("report")
    assert r.exit_code == 1 and "49 / 50" in r.output and "29 / 30" in r.output


def test_report_wants_every_place_called(db):
    add_enough(db)
    db.execute("DELETE FROM phone_check WHERE place_id = (SELECT min(id) FROM place)")
    db.commit()
    r = run("report")
    assert r.exit_code == 1 and "89 / 90" in r.output


def test_report_wants_every_place_reviewed(db):
    foods, *_ = add_enough(db)
    db.execute("UPDATE place SET verdict = 'unreviewed' WHERE id = %s", (foods[0],))
    db.commit()
    r = run("report")
    assert r.exit_code == 1 and "89 / 90" in r.output


def test_empty_report_has_no_line_marked_done(db):
    assert "ĐẠT" not in run("report").output.replace("CHƯA ĐỦ", "")


def test_unassessed_activity_is_not_counted(db):
    pid = add_place(db, "activity", [add_source(db) for _ in range(3)])
    assert " 0 / 30" in run("report").output
    run("review", str(pid), input="binh-thuong\n\nc\nk\n")
    assert " 1 / 30" in run("report").output


def test_unreached_call_counts_as_called(db):
    add_enough(db)
    db.execute("UPDATE phone_check SET reached = false, still_open = null WHERE place_id = (SELECT min(id) FROM place)")
    db.commit()
    assert run("report").exit_code == 0


# --- state from the database ---

def test_load_state_ignores_sponsored_and_same_site(db):
    pid = add_place(db, sources=[add_source(db, "a.vn"), add_source(db, "a.vn"), add_source(db, "b.vn", sponsored=True)])
    state = load_state(db, pid, TODAY)
    assert state.sources == 1 and state.recent_article is True
    assert level(state) is Level.NOMINATED


def test_load_state_old_article_is_not_recent(db):
    pid = add_place(db, sources=[add_source(db, days_old=200)])
    assert load_state(db, pid, TODAY).recent_article is False


# --- phone calls ---

def test_phone_saves_price_hours_and_crowd(db):
    pid = add_place(db, called=False, sources=[add_source(db) for _ in range(3)])
    # number, answered, still open, hours, item, bad price (twice), typo, price, unit, day type, no more items, weekday busy/quiet, weekend busy/quiet, note
    answers = ["", "y", "y", "6h-10h", "bánh căn", "rẻ lắm", "1 triệu 3 ngày", "2 triệu", "n", "25-40k", "y", "item", "weekend", "", "sáng", "chiều, tối", "", "", "vui vẻ"]
    r = run("phone", str(pid), input="\n".join(answers) + "\n")
    assert r.exit_code == 0, r.output
    assert one(db, "SELECT low, high, unit, day_type, origin, observed_on FROM price") == (
        25000, 40000, "item", "weekend", "phone", TODAY)
    assert one(db, "SELECT opening_hours FROM place WHERE id = %s", pid)[0] == "6h-10h"
    rows = db.execute("SELECT daypart, day_type, level FROM crowd ORDER BY 1").fetchall()
    assert rows == [("afternoon", "weekday", "quiet"), ("evening", "weekday", "quiet"), ("morning", "weekday", "busy")]
    assert one(db, "SELECT reached, still_open, note FROM phone_check") == (True, True, "vui vẻ")


def test_phone_not_open_removes_place_from_report(db):
    foods, *_ = add_enough(db)
    r = run("phone", str(foods[0]), input="\ny\nn\n\n")
    assert r.exit_code == 0, r.output
    r = run("report")
    assert r.exit_code == 1 and "49 / 50" in r.output


def test_unknown_place_id(db):
    for command in ("phone", "review"):
        r = run(command, "999")
        assert r.exit_code == 1 and "Không có địa điểm 999" in r.output


# --- review ---

def test_review_seeded_removes_place_from_report(db):
    foods, *_ = add_enough(db)
    r = run("review", str(foods[0]), input="seeding\n20 review 5 sao trong 2 ngày\nc\nk\n")
    assert r.exit_code == 0, r.output
    assert "google.com/maps" in r.output and "dồn vào vài ngày" in r.output
    assert one(db, "SELECT verdict, access_ok, risky FROM place WHERE id = %s", foods[0]) == ("seeded", True, False)
    assert "49 / 50" in run("report").output


def test_review_keeps_unknown_as_unknown(db):
    pid = add_place(db, "activity")
    r = run("review", str(pid), input="binh-thuong\n\n?\nc\n?\n")
    assert r.exit_code == 0, r.output
    assert one(db, "SELECT verdict, access_ok, risky, licence_ok FROM place") == ("normal", None, True, None)


# --- crawl ---

HTML = "<html><body><article><p>Bánh Căn Lệ ở 27/44 Yersin, giá 25.000đ một phần, mở từ sáng sớm.</p></article></body></html>"


class FakeLLM:
    calls = 0

    def json(self, system, user, schema):
        FakeLLM.calls += 1
        return {"sponsored": False, "places": [{
            "name": "Bánh Căn Lệ", "address": "27/44 Yersin", "kind": "food", "indoor": None, "opening_hours": None,
            "own_business": False, "quote": "Bánh Căn Lệ ở 27/44 Yersin",
            "prices": [{"item": "bánh căn", "low": 25000, "high": 25000, "unit": "item", "day_type": "unknown",
                        "quote": "25.000đ"}]}]}


@pytest.fixture
def web(monkeypatch):
    def handler(request):
        if request.url.host == "cam.vn" and request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /")
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(500) if request.url.host == "hong.vn" else httpx.Response(200, html=HTML)

    FakeLLM.calls = 0
    monkeypatch.setattr(crawl, "MIN_GAP_SECONDS", 0)
    monkeypatch.setattr(cli, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    monkeypatch.setattr(cli, "make_llm", lambda model: FakeLLM())


def seeds(tmp_path, *urls):
    f = tmp_path / "seeds.txt"
    f.write_text("# ghi chú\n\n" + "\n".join(urls), "utf-8")
    return str(f)


def test_crawl_without_contact_email_exits_with_message(db, web, monkeypatch, tmp_path):
    monkeypatch.delenv("CONTACT_EMAIL")
    r = run("crawl", "--seeds", seeds(tmp_path, "https://a.vn/1"))
    assert r.exit_code == 1 and "CONTACT_EMAIL" in r.output
    assert FakeLLM.calls == 0


def test_crawl_continues_after_one_bad_link(db, web, tmp_path):
    r = run("crawl", "--seeds", seeds(tmp_path, "https://hong.vn/1", "https://cam.vn/1", "https://a.vn/1"))
    assert r.exit_code == 0, r.output
    assert "Thành công 1, bị chặn 1, lỗi 1" in r.output
    assert one(db, "SELECT name FROM place") == ("Bánh Căn Lệ",)


def test_crawl_skips_saved_links_unless_refresh(db, web, tmp_path):
    f = seeds(tmp_path, "https://a.vn/1")
    run("crawl", "--seeds", f)
    assert "đã có 1" in run("crawl", "--seeds", f).output
    assert FakeLLM.calls == 1
    assert "không đổi 1" in run("crawl", "--seeds", f, "--refresh").output
    assert FakeLLM.calls == 1  # the text is the same, so nothing is paid again


def test_crawl_does_not_pay_twice_for_redirected_link(db, monkeypatch, web, tmp_path):
    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        if request.url.path == "/cu":
            return httpx.Response(301, headers={"location": "/moi"})
        return httpx.Response(200, html=HTML)

    monkeypatch.setattr(cli, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    f = seeds(tmp_path, "https://a.vn/cu")
    run("crawl", "--seeds", f)
    assert "đã có 1" in run("crawl", "--seeds", f).output
    assert FakeLLM.calls == 1


def test_crawl_continues_after_malformed_link(db, web, tmp_path):
    r = run("crawl", "--seeds", seeds(tmp_path, "http://[bad", "https://a.vn/1"))
    assert "Thành công 1" in r.output


# --- merging, manual entry, listing, Google ---

def queue(conn):
    from trip_data.db import save_page
    from trip_data.models import Kind, Page, PageFacts, PlaceFact

    for n, name in enumerate(["Bánh Căn Lê A", "Bánh Căn Lê B"]):
        fact = PlaceFact(name, None, Kind.FOOD, None, None, False, "q", ())
        save_page(conn, Page(f"https://m{n}.vn/", f"m{n}.vn", "t", "x", TODAY), PageFacts(False, (fact,)), CITIES["dalat"])
    return one(conn, "SELECT id FROM place")[0]


def test_merge_into_existing(db):
    pid = queue(db)
    r = run("merge", input=f"{pid}\n")
    assert r.exit_code == 0, r.output
    assert one(db, "SELECT count(*) FROM place")[0] == 1
    assert one(db, "SELECT count(*) FROM mention WHERE place_id = %s", pid)[0] == 2
    assert "Không còn mục nào" in run("merge").output


def test_refresh_keeps_merge_decision(db):
    pid = queue(db)
    run("merge", input=f"{pid}\n")
    queue(db)  # crawl the same two articles again
    assert one(db, "SELECT count(*) FROM mention WHERE place_id = %s", pid)[0] == 2
    assert "Không còn mục nào" in run("merge").output


def test_merge_as_new_place(db):
    queue(db)
    assert run("merge", input="moi\n").exit_code == 0
    assert one(db, "SELECT count(*) FROM place")[0] == 2


def test_merge_skip_leaves_it_waiting(db):
    queue(db)
    assert run("merge", input="99\nbo-qua\n").exit_code == 0
    assert one(db, "SELECT count(*) FROM merge_queue WHERE NOT resolved")[0] == 1


def test_discover_then_add(db, monkeypatch):
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "k")
    transport = httpx.MockTransport(lambda r: httpx.Response(200, json={"places": [{"id": "G1"}]}))
    monkeypatch.setattr(cli, "make_client", lambda: httpx.Client(transport=transport))
    r = run("discover", "bánh căn Đà Lạt")
    assert r.exit_code == 0 and "query_place_id=G1" in r.output
    assert "Không có nơi mới" in run("discover", "bánh căn Đà Lạt").output
    r = run("add", "Quán Mới", "--kind", "food", "--address", "1 Trần Phú", "--google-id", "G1")
    assert r.exit_code == 0, r.output
    assert one(db, "SELECT norm_name, street_key, google_place_id FROM place") == ("moi", "1 tran phu", "G1")
    assert one(db, "SELECT status FROM google_candidate")[0] == "added"


def test_add_offers_to_attach_to_existing_place(db):
    pid = add_place(db, name="Bánh Căn Lệ", norm_name="banh can le", address="27 Yersin", street_key="27 yersin")
    args = ("add", "Bánh Căn Lệ", "--kind", "food", "--address", "27 Yersin", "--google-id")
    r = run(*args, "G1", input=f"{pid}\n")
    assert r.exit_code == 0, r.output
    assert db.execute("SELECT id, google_place_id FROM place").fetchall() == [(pid, "G1")]
    db.commit()
    r = run(*args, "G2", input=f"{pid}\n")
    assert r.exit_code == 1 and "G1" in r.output
    assert run(*args, "G2", input="moi\n").exit_code == 0
    assert one(db, "SELECT count(*) FROM place")[0] == 2


def test_places_lists_ids(db):
    pid = add_place(db, sources=[add_source(db)], called=False)
    r = run("places")
    assert r.exit_code == 0 and str(pid) in r.output and "Ít người biết" not in r.output and "Đề cử" in r.output and "chưa gọi" in r.output


def test_locate_fills_missing_coordinates(db, monkeypatch):
    add_place(db, address="27/44 Yersin")
    transport = httpx.MockTransport(lambda r: httpx.Response(200, json=[{"lat": "11.94", "lon": "108.44"}]))
    monkeypatch.setattr(cli, "make_client", lambda: httpx.Client(transport=transport))
    assert run("locate").exit_code == 0
    assert one(db, "SELECT lat, lng FROM place") == (11.94, 108.44)


def test_missing_database_url(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    r = run("report")
    assert r.exit_code == 1 and "DATABASE_URL" in r.output


# --- multiple cities, joining stored places ---

def test_unknown_city(db):
    r = run("--city", "hue", "places")
    assert r.exit_code == 1 and "nhatrang" in r.output


def test_commands_only_see_their_city(db):
    pid = add_place(db, city="nhatrang", name="Bún Cá")
    assert "Bún Cá" not in run("places").output
    assert "Bún Cá" in run("--city", "nhatrang", "places").output
    assert run("review", str(pid)).exit_code == 1


def test_crawl_saves_city_and_crawls_shared_link_for_each(db, web, tmp_path):
    f = seeds(tmp_path, "https://a.vn/1")
    run("crawl", "--seeds", f)
    r = run("--city", "nhatrang", "crawl", "--seeds", f)
    assert "Thành công 1" in r.output, r.output
    assert db.execute("SELECT city FROM place ORDER BY id").fetchall() == [("dalat",), ("nhatrang",)]


def test_join_moves_everything_and_fills_gaps(db):
    a, b = add_source(db), add_source(db)
    keep = add_place(db, sources=[a], called=False, indoor=False)
    drop = add_place(db, sources=[a, b], address="1 Trần Phú", street_key="1 tran phu", indoor=True)
    db.execute(
        """INSERT INTO price (place_id, item, low, high, unit, day_type, origin, source_id)
           VALUES (%s, 'x', 1, 2, 'item', 'unknown', 'blog', %s)""", (drop, b))
    db.commit()
    assert run("join", str(keep), str(drop)).exit_code == 0
    assert db.execute("SELECT id, street_key, indoor FROM place").fetchall() == [(keep, "1 tran phu", False)]
    assert one(db, "SELECT count(*) FROM mention WHERE place_id = %s", keep)[0] == 2
    assert one(db, "SELECT count(*) FROM price WHERE place_id = %s", keep)[0] == 1
    assert one(db, "SELECT count(*) FROM phone_check WHERE place_id = %s", keep)[0] == 1


def test_join_survives_refresh(db):
    pid = queue(db)
    run("merge", input="moi\n")
    drop = one(db, "SELECT id FROM place WHERE id <> %s", pid)[0]
    assert run("join", str(pid), str(drop)).exit_code == 0
    queue(db)  # crawl the same two articles again
    assert db.execute("SELECT id FROM place").fetchall() == [(pid,)]
    db.commit()
    assert "Không còn mục nào" in run("merge").output


def test_join_refuses_same_id_other_city_and_two_google_ids(db):
    a, b = add_place(db, google_place_id="G1"), add_place(db, google_place_id="G2")
    other = add_place(db, city="nhatrang")
    for keep, drop in ((a, a), (a, b), (a, other)):
        assert run("join", str(keep), str(drop)).exit_code == 1
    assert one(db, "SELECT count(*) FROM place")[0] == 3
