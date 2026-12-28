import csv
import json
import os

import httpx
import pytest
from typer.testing import CliRunner

from trip_data import cli, scout
from trip_data.cities import CITIES
from trip_data.scout import Blocked, Candidate, parse_card, parse_label, passes, save, search

DALAT = CITIES["dalat"]


def href(place_id, lat=11.94, lng=108.44):
    return f"https://www.google.com/maps/place/x/data=!4m7!3m6!1s0x1:0x2!8m2!3d{lat}!4d{lng}!16s%2Fg%2F1!19s{place_id}?hl=vi"


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("4,5 sao 1.234 bài đánh giá", (4.5, 1234)),
        ("4,5\xa0sao 98 bài đánh giá", (4.5, 98)),
        ("4.5 stars 1,234 Reviews", (4.5, 1234)),
        ("5 stars 1 Review", (5.0, 1)),
        ("4,2 sao 1,2 N đánh giá", (4.2, 1200)),
        ("4,2 sao", (4.2, None)),
        ("Có chỗ cho xe lăn", (None, None)),
    ],
)
def test_parse_label(label, expected):
    assert parse_label(label) == expected


def test_parse_card_drops_other_cities_and_links_without_id():
    card = {"name": "A", "labels": ["Có chỗ cho xe lăn", "4,5 sao 200 bài đánh giá"]}
    assert parse_card(card | {"href": href("ChIJ_a-1")}, DALAT) == Candidate("ChIJ_a-1", "A", 4.5, 200, href("ChIJ_a-1"))
    assert parse_card(card | {"href": href("ChIJ1", lat=10.77, lng=106.7)}, DALAT) is None
    assert parse_card(card | {"href": "https://www.google.com/maps/place/x"}, DALAT) is None


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Somtam ZAAP\nSomtam ZAAP\n4,6(1.639)\nNhà hàng Thái Lan · \uf54a · 136 Pasteur\nĐang mở cửa · Đóng cửa vào 22:00", ("Nhà hàng Thái Lan", "136 Pasteur")),
        ("Quán A\nĐược tài trợ\n\ue5d4\nQuán A\n4,9(41) · 1-100.000 ₫\nQuán ăn nhỏ · 5A Quốc Hương\nĐang mở cửa", ("Quán ăn nhỏ", "5A Quốc Hương")),
        ("Quán A\n4,9(41)\nNhà hàng\nĐang mở cửa", ("Nhà hàng", None)),
        ("Quán A\n4,9(41)\nĐang mở cửa · Đóng cửa vào 22:00", (None, None)),
        ("Quán A", (None, None)),
    ],
)
def test_category_and_address_come_from_the_line_below_the_rating(text, expected):
    found = parse_card({"name": "A", "labels": ["4,5 sao 200 bài đánh giá"], "href": href("x"), "text": text}, DALAT)
    assert (found.category, found.address) == expected


def test_places_closed_for_good_are_dropped():
    text = "Lẩu Gà Lá É\n4,0(106)\nNhà hàng · 2 Nguyễn Thị Minh Khai\nBị đóng vĩnh viễn"
    assert parse_card({"name": "A", "labels": [], "href": href("x"), "text": text}, DALAT) is None


@pytest.mark.parametrize(
    ("rating", "reviews", "expected"),
    [
        (4.0, 101, True),
        (3.9, 5000, False),
        (4.4, 100, False),
        (4.5, 100, True),
        (4.5, 20, True),
        (5.0, 19, False),
        (4.0, None, True),
        (3.9, None, False),
        (None, None, False),
    ],
)
def test_passes(rating, reviews, expected):
    assert passes(Candidate("i", "n", rating, reviews, "l")) is expected


def test_save_merges_by_place_id(tmp_path):
    path = tmp_path / "out" / "dalat.csv"
    assert save(path, [Candidate("a", "Quán Ă", 4.5, 200, "l")]) == 1
    assert save(path, [Candidate("a", "Quán Ă", 4.6, 210, "l"), Candidate("b", "B", 4.2, 150, "l")]) == 1
    with path.open(encoding="utf-8-sig", newline="") as f:
        assert [(r["place_id"], r["name"], r["reviews"]) for r in csv.DictReader(f)] == [
            ("a", "Quán Ă", "210"),
            ("b", "B", "150"),
        ]


@pytest.fixture
def page():
    api = pytest.importorskip("playwright.sync_api")
    with api.sync_playwright() as p:
        try:
            browser = p.chromium.launch(executable_path=os.environ.get("TEST_CHROMIUM"))
        except api.Error:
            pytest.skip("chưa cài Chromium cho Playwright")
        yield browser.new_page()
        browser.close()


def test_search_scrolls_and_reads_each_card(page, monkeypatch):
    """Fake page: 12 places, 4 more on each scroll."""
    monkeypatch.setattr(scout, "SCROLL_PAUSE_MS", 100)
    html = f"""<meta charset="utf-8"><div role="feed" style="height:300px;overflow:auto"></div><script>
    const feed = document.querySelector('[role=feed]'); let n = 0;
    function more() {{ for (let i = 0; i < 4 && n < 12; i++, n++) feed.insertAdjacentHTML('beforeend',
      `<div><div role="article" style="height:120px"><a aria-label="Quán ${{n}}" href="{href('ID')}"></a>
       <span role="img" aria-label="4,${{n % 10}} sao 1.0${{10 + n}} bài đánh giá"></span></div></div>`.replace('19sID', '19sID' + n)); }}
    more(); feed.addEventListener('scroll', more);</script>"""
    page.route("**/*", lambda r: r.fulfill(body=html, content_type="text/html"))
    found = search(page, "quán ăn Đà Lạt", DALAT)
    assert [(c.place_id, c.name, c.reviews) for c in found] == [(f"ID{i}", f"Quán {i}", 1010 + i) for i in range(12)]
    assert found[3].rating == 4.3


def test_search_stops_once_the_list_says_it_ended(page, monkeypatch):
    monkeypatch.setattr(scout, "SCROLL_PAUSE_MS", 100)
    html = f"""<meta charset="utf-8"><div role="feed"><div><a aria-label="Quán" href="{href('ID')}"></a></div><p>Bạn đã xem hết danh sách này.</p></div>
    <script>let n = 0; document.querySelector('[role=feed]').scrollTo = () => {{ document.title = ++n; }};</script>"""
    page.route("**/*", lambda r: r.fulfill(body=html, content_type="text/html"))
    assert len(search(page, "quán ăn Đà Lạt", DALAT)) == 1
    assert page.title() == "2"


def test_search_stops_at_captcha(page):
    def handle(route):
        if "/sorry" in route.request.url:
            route.fulfill(body="captcha", content_type="text/html")
        else:
            route.fulfill(
                body="<script>location.replace('/sorry/index')</script><div role=feed>x</div>", content_type="text/html"
            )

    page.route("**/*", handle)
    with pytest.raises(Blocked):
        search(page, "x", DALAT)


def test_api_follows_pages_and_writes_filtered_csv(tmp_path, monkeypatch):
    requests = []

    def place(i, rating, reviews):
        return {"id": f"G{i}", "displayName": {"text": f"Quán {i}"}, "rating": rating, "userRatingCount": reviews}

    def handle(request):
        requests.append(request)
        if "pageToken" in json.loads(request.content):
            return httpx.Response(200, json={"places": [place(3, 4.6, 300), {"id": "G4"}]})
        return httpx.Response(200, json={"places": [place(1, 4.2, 101), place(2, 4.2, 50)], "nextPageToken": "t"})

    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "k")
    monkeypatch.setattr(cli, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(handle)))
    out = tmp_path / "c.csv"
    r = CliRunner().invoke(cli.app, ["scout", "bánh căn", "--api", "--out", str(out)])
    assert r.exit_code == 0, r.output
    with out.open(encoding="utf-8-sig", newline="") as f:
        assert [row["place_id"] for row in csv.DictReader(f)] == ["G1", "G3"]
    assert len(requests) == 2
    assert json.loads(requests[0].content)["minRating"] == 4.0
    assert "places.userRatingCount" in requests[0].headers["X-Goog-FieldMask"]


def test_scout_reads_keyword_file_when_no_query_given(tmp_path, monkeypatch):
    asked = []

    def handle(request):
        asked.append(json.loads(request.content)["textQuery"])
        return httpx.Response(200, json={})

    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "k")
    monkeypatch.setattr(cli, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(handle)))
    monkeypatch.chdir(tmp_path)
    r = CliRunner().invoke(cli.app, ["scout", "--api"])
    assert r.exit_code == 1 and "dalat-keywords.txt" in r.output
    (tmp_path / "seeds").mkdir()
    (tmp_path / "seeds/dalat-keywords.txt").write_text("# Món\nphở\n\n bún bò \nphở\n", "utf-8")
    assert CliRunner().invoke(cli.app, ["scout", "--api"]).exit_code == 0
    assert asked == ["phở", "bún bò"]
    CliRunner().invoke(cli.app, ["scout", "--api", "ốc"])
    assert asked[2:] == ["ốc"]
