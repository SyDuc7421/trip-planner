from datetime import date

import httpx
import pytest

from trip_data.crawl import Crawler, FetchError, NotAllowed, page_title, published_date

UA = "TripPlannerBot/0.1 (+test@example.com)"
ARTICLE = """<html><head><title>Quán ngon 2026</title>
<meta property="article:published_time" content="2026-08-04T10:00:00+07:00"></head>
<body><article><h1>Quán ngon</h1><p>Bánh căn Lệ ở 27/44 Yersin bán từ sáng, giá 25.000đ một phần.</p>
<p>Đoạn thứ hai kể thêm về quán để bài đủ dài và có nội dung thật sự cho người đọc.</p></article></body></html>"""


class FakeTime:
    def __init__(self):
        self.now = 100.0
        self.slept = []

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


def make(handler):
    calls = []

    def wrapped(request):
        calls.append(str(request.url))
        return handler(request)

    t = FakeTime()
    client = httpx.Client(transport=httpx.MockTransport(wrapped))
    return Crawler(client, UA, clock=t.clock, sleep=t.sleep), calls, t


def site(robots, page=ARTICLE):
    def handler(request):
        if request.url.path == "/robots.txt":
            return robots if isinstance(robots, httpx.Response) else httpx.Response(200, text=robots)
        return httpx.Response(200, html=page)

    return handler


def test_robots_404_allows():
    c, _, _ = make(site(httpx.Response(404)))
    assert c.allowed("https://a.vn/x")[0] is True


def test_robots_500_denies():
    c, _, _ = make(site(httpx.Response(500)))
    assert c.allowed("https://a.vn/x")[0] is False


def test_robots_timeout_denies():
    def handler(request):
        raise httpx.ReadTimeout("chậm", request=request)

    c, _, _ = make(handler)
    assert c.allowed("https://a.vn/x")[0] is False


def test_disallow_path_denies():
    c, _, _ = make(site("User-agent: *\nDisallow: /private"))
    assert c.allowed("https://a.vn/private/1")[0] is False
    assert c.allowed("https://a.vn/public")[0] is True


def test_wildcard_and_longest_rule_respected():
    c, _, _ = make(site("User-agent: *\nAllow: /\nDisallow: /tim-kiem\nDisallow: /*?print="))
    assert c.allowed("https://a.vn/tim-kiem/x")[0] is False
    assert c.allowed("https://a.vn/bai?print=1")[0] is False
    assert c.allowed("https://a.vn/bai")[0] is True


def test_robots_403_denies():
    c, _, _ = make(site(httpx.Response(403)))
    assert c.allowed("https://a.vn/x")[0] is False


def test_rule_for_our_bot_name_denies():
    c, _, _ = make(site("User-agent: TripPlannerBot\nDisallow: /\n\nUser-agent: *\nAllow: /"))
    assert c.allowed("https://a.vn/x")[0] is False


def test_content_signal_ai_input_no_denies():
    c, _, _ = make(site("User-agent: *\nContent-Signal: search=yes, ai-input=no\nAllow: /"))
    ok, reason = c.allowed("https://a.vn/x")
    assert ok is False and "ai-input" in reason


def test_content_signal_comment_only_allows():
    c, _, _ = make(site("# ai-input: dùng nội dung cho AI\n# ai-input=no nghĩa là cấm\nUser-agent: *\nAllow: /"))
    assert c.allowed("https://a.vn/x")[0] is True


@pytest.mark.parametrize(
    "url", ["https://vt.tiktok.com/abc", "https://www.instagram.com/p/1", "https://maps.google.com/x",
            "https://maps.app.goo.gl/x", "https://www.google.com.vn/maps/x"]
)
def test_blocked_domain_never_requested(url):
    c, calls, _ = make(site(""))
    with pytest.raises(NotAllowed):
        c.fetch(url)
    assert calls == []


def test_redirect_to_blocked_domain_denied():
    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(302, headers={"location": "https://www.tiktok.com/@a"})

    c, calls, _ = make(handler)
    with pytest.raises(NotAllowed):
        c.fetch("https://a.vn/x")
    assert not any("tiktok" in u for u in calls)


def test_redirect_target_checked_against_its_own_robots():
    def handler(request):
        if request.url.path == "/robots.txt":
            body = "User-agent: *\nDisallow: /" if request.url.host == "b.vn" else ""
            return httpx.Response(200, text=body)
        return httpx.Response(301, headers={"location": "https://b.vn/y"})

    c, calls, _ = make(handler)
    with pytest.raises(NotAllowed):
        c.fetch("https://a.vn/x")
    assert "https://b.vn/y" not in calls


def test_redirect_loop_is_a_fetch_error():
    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(302, headers={"location": "/x"})

    c, _, _ = make(handler)
    with pytest.raises(FetchError):
        c.fetch("https://a.vn/x")


def test_waits_5s_between_requests_to_one_site():
    c, calls, t = make(site(""))
    c.fetch("https://www.a.vn/1")
    c.fetch("https://blog.a.vn/2")
    assert len(calls) == 4  # two robots.txt, two articles
    assert t.slept == pytest.approx([5, 5, 5])


def test_other_site_does_not_wait():
    c, _, t = make(site(""))
    c.allowed("https://a.vn/1")
    c.allowed("https://b.vn/1")
    assert t.slept == []


def test_fetch_returns_page():
    c, _, _ = make(site(""))
    p = c.fetch("https://www.a.vn/x")
    assert (p.domain, p.title, p.published_on) == ("a.vn", "Quán ngon 2026", date(2026, 8, 4))
    assert "25.000đ" in p.text


def test_two_blogspot_blogs_are_two_domains():
    c, _, _ = make(site(""))
    assert c.fetch("https://mot.blogspot.com/x").domain == "mot.blogspot.com"


def test_http_error_is_a_fetch_error():
    def handler(request):
        return httpx.Response(404 if request.url.path == "/robots.txt" else 503)

    c, _, _ = make(handler)
    with pytest.raises(FetchError):
        c.fetch("https://a.vn/x")


def test_non_html_is_a_fetch_error():
    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, content=b"%PDF", headers={"content-type": "application/pdf"})

    c, _, _ = make(handler)
    with pytest.raises(FetchError):
        c.fetch("https://a.vn/x.pdf")


def test_date_from_jsonld_ignores_modified():
    html = """<script type="application/ld+json">{"@graph":[{"@type":"Article",
    "dateModified":"2026-12-13","datePublished":"2026-08-04T03:00:00Z"}]}</script>"""
    assert published_date(html) == date(2026, 8, 4)


def test_broken_jsonld_falls_back_to_meta():
    html = """<script type="application/ld+json">{oops</script>
    <meta content="2026-05-01" property="article:published_time">"""
    assert published_date(html) == date(2026, 5, 1)


def test_title_year_is_not_a_date():
    assert published_date("<title>Quán ngon 2026</title>") is None


@pytest.mark.parametrize("location", ["http://[bad", "http://a.vn:abc/x"])
def test_malformed_redirect_is_reported_not_raised(location):
    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(302, headers={"location": location})

    c, _, _ = make(handler)
    with pytest.raises((FetchError, NotAllowed)):
        c.fetch("https://a.vn/x")


@pytest.mark.parametrize("url", ["http://[bad", "không phải link", "http://a.vn:abc/x"])
def test_malformed_seed_is_not_allowed(url):
    c, calls, _ = make(site(""))
    with pytest.raises((FetchError, NotAllowed)):
        c.fetch(url)
    assert calls == []


@pytest.mark.parametrize("other", [
    '{"@type":"LocalBusiness","review":{"@type":"Review","datePublished":"2026-12-01"}}',
    '{"@type":"ItemList","itemListElement":[{"@type":"Article","datePublished":"2026-12-01"}]}',
])
def test_date_of_something_else_is_ignored(other):
    article = '{"@type":["Article","NewsArticle"],"datePublished":"2021-03-04"}'
    html = f'<script type="application/ld+json">[{other},{article}]</script>'
    assert published_date(html) == date(2021, 3, 4)
    assert published_date(f'<script type="application/ld+json">{other}</script>') is None


def test_title_ignores_svg_icons():
    html = """<html><head><title>Quán ngon 2026</title></head><body><svg><title>Loading...</title></svg>
    <article><p>Nội dung bài đủ dài để đọc.</p></article><svg><title>search</title></svg></body></html>"""
    assert page_title(html) == "Quán ngon 2026"
    assert page_title("<body><svg><title>Asset 1</title></svg><p>x</p></body>") == ""
