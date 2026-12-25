"""Fetches articles while respecting robots.txt and rate limits."""

import json
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from urllib.parse import urljoin, urlsplit

import httpx
import lxml.html
import trafilatura
from protego import Protego

from .models import Page
from .text import host_owner, site_of

BLOCKED_DOMAINS = {"tiktok.com", "instagram.com", "facebook.com", "google.com", "goo.gl"}
MIN_GAP_SECONDS = 5.0
MAX_REDIRECTS = 5
ARTICLE_TYPES = {"Article", "BlogPosting", "NewsArticle"}


class NotAllowed(Exception):
    """The site does not allow crawling."""


class FetchError(Exception):
    """The page could not be fetched or read."""


@dataclass(frozen=True)
class Known:
    """What the site sent with the saved copy of an article."""

    url: str
    etag: str | None
    last_modified: str | None


def _conditions(known: Known) -> dict[str, str]:
    headers = {"If-None-Match": known.etag, "If-Modified-Since": known.last_modified}
    return {name: value for name, value in headers.items() if value}


def _is_blocked(url: str) -> bool:
    owner = host_owner(url)
    return owner in BLOCKED_DOMAINS or owner.startswith("google.")


class Crawler:
    def __init__(
        self,
        client: httpx.Client,
        user_agent: str,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self._client = client
        self._user_agent = user_agent
        self._clock = clock
        self._sleep = sleep
        self._last: dict[str, float] = {}
        self._robots: dict[str, tuple[Protego | None, str]] = {}

    def allowed(self, url: str) -> tuple[bool, str]:
        try:
            parts = urlsplit(url)
            parts.port  # probe it: an invalid port also raises ValueError
        except ValueError:
            return False, "link không hợp lệ"
        if parts.scheme not in ("http", "https") or not parts.hostname:
            return False, "link không hợp lệ"
        if _is_blocked(url):
            return False, f"không crawl {host_owner(url)}"
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in self._robots:
            self._robots[origin] = self._load_robots(origin)
        rules, reason = self._robots[origin]
        if rules is None:
            return False, reason
        if not rules.can_fetch(url, self._user_agent.split("/")[0]):
            return False, "robots.txt cấm đường dẫn này"
        return True, "được phép"

    def fetch(self, url: str, known: Known | None = None) -> Page | None:
        """The article, or None if the site says it has not changed since known."""
        current = url
        for _ in range(MAX_REDIRECTS + 1):
            ok, reason = self.allowed(current)
            if not ok:
                raise NotAllowed(reason)
            response = self._get(current, _conditions(known) if known and known.url == current else {})
            if known and response.status_code == httpx.codes.NOT_MODIFIED:
                return None
            if not response.has_redirect_location:
                return _to_page(current, response)
            current = _redirect_target(current, response)
        raise FetchError("chuyển hướng quá nhiều lần")

    def _get(self, url: str, headers: dict[str, str] | None = None) -> httpx.Response:
        owner = host_owner(url)
        if owner in self._last:
            wait = MIN_GAP_SECONDS - (self._clock() - self._last[owner])
            if wait > 0:
                self._sleep(wait)
        try:
            return self._client.get(
                url, headers={"User-Agent": self._user_agent} | (headers or {}), follow_redirects=False
            )
        except (httpx.HTTPError, httpx.InvalidURL) as e:
            raise FetchError(f"{type(e).__name__}: {e}") from e
        finally:
            self._last[owner] = self._clock()

    def _load_robots(self, origin: str) -> tuple[Protego | None, str]:
        url = origin + "/robots.txt"
        try:
            for _ in range(MAX_REDIRECTS + 1):
                if _is_blocked(url):
                    return None, "robots.txt chuyển hướng sang trang bị chặn"
                response = self._get(url)
                if not response.has_redirect_location:
                    break
                url = _redirect_target(url, response)
            else:
                return None, "robots.txt chuyển hướng quá nhiều lần"
        except FetchError as e:
            return None, f"không đọc được robots.txt ({e})"
        status = response.status_code
        if status in (401, 403, 429) or status >= 500:
            return None, f"không đọc được robots.txt (HTTP {status})"
        text = response.text if response.is_success else ""
        if _forbids_ai_input(text):
            return None, "Content-Signal ghi ai-input=no"
        return Protego.parse(text), "được phép"


def _redirect_target(url: str, response: httpx.Response) -> str:
    try:
        return urljoin(url, response.headers["location"])
    except ValueError as e:
        raise FetchError("chuyển hướng tới link không hợp lệ") from e


def _forbids_ai_input(robots: str) -> bool:
    for line in robots.splitlines():
        line = line.split("#", 1)[0].lower()
        if line.strip().startswith("content-signal") and re.search(r"ai-input\s*=\s*no\b", line):
            return True
    return False


def _to_page(url: str, response: httpx.Response) -> Page:
    if not response.is_success:
        raise FetchError(f"HTTP {response.status_code}")
    if "html" not in response.headers.get("content-type", "html"):
        raise FetchError("không phải trang HTML")
    html = response.text
    text = trafilatura.extract(html, include_tables=True, favor_recall=True)
    if not text:
        raise FetchError("không tìm thấy nội dung bài")
    headers = response.headers
    return Page(
        url, site_of(url), page_title(html), text, published_date(html), headers.get("etag"), headers.get("last-modified")
    )


def page_title(html: str) -> str:
    """The page title. SVG icons have their own <title> ("Loading...", "search"); those are ignored."""
    return " ".join(" ".join(_xpath(html, "(//title[not(ancestor::svg)])[1]//text()")).split())


def _xpath(html: str, query: str) -> list[str]:
    parser = lxml.html.HTMLParser(encoding="utf-8")
    try:
        return [str(x) for x in lxml.html.fromstring(html.encode(), parser=parser).xpath(query)]
    except (lxml.etree.LxmlError, ValueError):
        return []


def published_date(html: str) -> date | None:
    """Publication date from metadata. Never guessed from the title or the modified date."""
    candidates: list[str] = []
    for block in _xpath(html, "//script[@type='application/ld+json']/text()"):
        try:
            candidates += _article_dates(json.loads(block, strict=False))
        except ValueError:
            continue
    candidates += _xpath(html, "//meta[@property='article:published_time']/@content")
    for value in candidates:
        try:
            return date.fromisoformat(value.strip()[:10])
        except ValueError:
            continue
    return None


def _article_dates(data: object) -> list[str]:
    """The article's own date, not that of nested reviews or related articles."""
    nodes = data if isinstance(data, list) else [data]
    nodes = [n for n in nodes if isinstance(n, dict)]
    for n in list(nodes):
        graph = n.get("@graph")
        nodes += [g for g in graph if isinstance(g, dict)] if isinstance(graph, list) else []
    dates = {True: [], False: []}
    for n in nodes:
        types = n.get("@type")
        types = {types} if isinstance(types, str) else set(types or ())
        if isinstance(n.get("datePublished"), str) and types & {*ARTICLE_TYPES, "WebPage"}:
            dates[bool(types & ARTICLE_TYPES)].append(n["datePublished"])
    return dates[True] + dates[False]
