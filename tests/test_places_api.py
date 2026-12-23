import json

import httpx
import pytest

from trip_data.cities import CITIES
from trip_data.places_api import google_ids, maps_link, osm_locate

DALAT, NHA_TRANG = CITIES["dalat"], CITIES["nhatrang"]
UA = "TripPlannerBot/0.1 (+test@example.com)"


def client(answer, seen):
    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=answer)

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_google_asks_for_ids_only():
    seen = []
    ids = google_ids(client({"places": [{"id": "A"}, {"id": "B"}]}, seen), "bánh căn Đà Lạt", "KEY")
    assert ids == ["A", "B"]
    [r] = seen
    assert r.headers["X-Goog-FieldMask"] == "places.id"
    assert r.headers["X-Goog-Api-Key"] == "KEY" and "KEY" not in str(r.url)
    assert json.loads(r.content)["textQuery"] == "bánh căn Đà Lạt"


def test_google_no_result_returns_empty():
    assert google_ids(client({}, []), "x", "KEY") == []


def test_google_error_raises():
    c = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(403)))
    with pytest.raises(httpx.HTTPStatusError):
        google_ids(c, "x", "KEY")


def test_maps_link():
    assert maps_link("A b") == "https://www.google.com/maps/search/?api=1&query=Google&query_place_id=A%20b"


def test_osm_returns_coordinates_and_sends_user_agent():
    seen = []
    c = client([{"lat": "11.9416", "lon": "108.4383"}], seen)
    assert osm_locate(c, "27/44 Yersin, Đà Lạt", UA, DALAT, sleep=lambda s: None) == (11.9416, 108.4383)
    assert seen[0].headers["User-Agent"] == UA


def test_osm_outside_city_returns_none():
    c = client([{"lat": "10.77", "lon": "106.70"}], [])
    assert osm_locate(c, "1 Trần Phú", UA, DALAT, sleep=lambda s: None) is None


def test_osm_no_result_returns_none():
    assert osm_locate(client([], []), "x", UA, DALAT, sleep=lambda s: None) is None


def test_osm_waits_one_second_between_requests():
    slept = []
    c = client([], [])
    osm_locate(c, "a", UA, DALAT, sleep=slept.append)
    osm_locate(c, "b", UA, DALAT, sleep=slept.append)
    assert 0.5 < slept[-1] <= 1.0


def test_osm_range_follows_city():
    hit = [{"lat": "12.24", "lon": "109.19"}]
    assert osm_locate(client(hit, []), "x", UA, NHA_TRANG, sleep=lambda s: None) == (12.24, 109.19)
    assert osm_locate(client(hit, []), "x", UA, DALAT, sleep=lambda s: None) is None
