"""The `trip` command: collect, review and check data."""

import csv
import json
import os
import subprocess
import threading
import webbrowser
from collections import Counter
from collections.abc import Callable, Sequence
from datetime import date, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Annotated

import anthropic
import httpx
import psycopg
import typer
from psycopg import Connection
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from . import db, decisions, geo, golden
from . import maps_link as exact_link
from . import publish as google_publish
from . import maps_page
from . import scout as maps_scout
from . import sheet as food_sheet
from .cities import CITIES, City
from .constants import MODEL_PRICES
from .crawl import Crawler, FetchError, Known, NotAllowed
from .export import build_export
from .extract import LLM, PROMPT_VERSION, AnthropicLLM, ExtractError, verify
from .extract import ask as ask_llm
from .models import Crowd, DayType, Kind, Page, PlaceFact, Unit, Verdict
from .places_api import google_ids, maps_link, maps_search, osm_locate
from .report import build_report, format_report
from .restore import RestoreError, differences, restore
from .resolve import match
from .text import norm, norm_name, parse_vnd, street_key
from .trust import Level, is_little_known, level

if TYPE_CHECKING:
    from playwright.sync_api import BrowserContext, Playwright

app = typer.Typer(no_args_is_help=True, add_completion=False, help="Dữ liệu cho trip planner.")

VERDICTS = {"binh-thuong": Verdict.NORMAL, "nghi-ngo": Verdict.SUSPECT, "seeding": Verdict.SEEDED}
YES_NO_UNKNOWN = {"c": True, "k": False, "?": None}
DAYPARTS = {"sang": "morning", "trua": "noon", "chieu": "afternoon", "toi": "evening"}
LEVELS = {
    Level.REJECTED: "Bị loại",
    Level.NOMINATED: "Đề cử",
    Level.MULTI_SOURCE: "Nhiều nguồn",
    Level.VISITED: "Khách đã đến",
}
SEEDING_SIGNS = """\
Dấu hiệu seeding cần xem:
  1. Nhiều review 5 sao dồn vào vài ngày.
  2. Câu chữ giống nhau, chung chung, không nhắc món cụ thể.
  3. Người viết chỉ có 1–2 review.
  4. Review 1–2 sao kể cùng một vấn đề.
Chỉ ghi nhận định của bạn, không chép nội dung review."""


@app.callback()
def main(
    ctx: typer.Context,
    city: Annotated[str, typer.Option(envvar="TRIP_CITY", help=f"Thành phố: {', '.join(CITIES)}.")] = "dalat",
) -> None:
    if city not in CITIES:
        raise fail(f"Chưa có thành phố {city}. Hiện có: {', '.join(CITIES)}.")
    ctx.obj = CITIES[city]


def fail(message: str) -> typer.Exit:
    typer.echo(message, err=True)
    return typer.Exit(1)


def env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise fail(f"Thiếu biến môi trường {name}. Xem README.md.")
    return value


def open_db() -> Connection:
    conn = db.connect(env("DATABASE_URL"))
    db.migrate(conn)
    return conn


def user_agent() -> str:
    return f"TripPlannerBot/0.1 (+{env('CONTACT_EMAIL')})"


def read_list(path: Path) -> list[str]:
    """One item per line; skips blank lines, lines starting with # and duplicates."""
    if not path.exists():
        raise fail(f"Không có file {path}.")
    lines = (line.strip() for line in path.read_text("utf-8").splitlines())
    return list(dict.fromkeys(line for line in lines if line and not line.startswith("#")))


def make_client() -> httpx.Client:
    return httpx.Client(timeout=30)


def make_llm(model: str) -> LLM:
    return AnthropicLLM(model)


def choose(text: str, options: dict[str, object], default: str | None = None) -> object:
    names = ", ".join(options)
    while (answer := typer.prompt(f"{text} [{names}]", default=default).strip()) not in options:
        typer.echo(f"Chỉ nhận: {names}.")
    return options[answer]


def ask(text: str) -> str:
    """A prompt that may be left empty."""
    return typer.prompt(text, default="", show_default=False).strip()


def place_header(conn: Connection, place_id: int, city: City) -> tuple[str, str | None, str | None, str | None]:
    row = conn.execute(
        "SELECT name, address, phone, google_place_id FROM place WHERE id = %s AND city = %s", (place_id, city.id)
    ).fetchone()
    if row is None:
        raise fail(f"Không có địa điểm {place_id} ở {city.name}. Xem danh sách bằng `trip places`.")
    typer.echo(f"{row[0]} · {row[1] or 'chưa có địa chỉ'}")
    return row


@app.command("crawl")
def crawl_command(
    ctx: typer.Context,
    seeds: Annotated[Path | None, typer.Option(help="File link, mặc định seeds/<thành phố>.txt.")] = None,
    refresh: Annotated[bool, typer.Option(help="Hỏi lại cả link đã lưu; bài không đổi thì không trích lại.")] = False,
) -> None:
    """Tải bài, trích dữ kiện và lưu."""
    city: City = ctx.obj
    seeds = seeds or Path("seeds", f"{city.id}.txt")
    agent, model = user_agent(), env("EXTRACT_MODEL")
    urls = read_list(seeds)
    done = blocked = failed = skipped = unchanged = 0
    with open_db() as conn, make_client() as client:
        rows = conn.execute("SELECT url, requested_url FROM source WHERE city = %s", (city.id,)).fetchall()
        final = {asked: url for url, asked in rows if asked} | {url: url for url, _ in rows}
        raw = {page.url: (raw_id, page) for raw_id, page in db.latest_raw(conn, city).items()}
        read = {url for (url,) in conn.execute(
            """SELECT s.url FROM source s JOIN raw_page r ON r.source_id = s.id JOIN extraction e ON e.raw_page_id = r.id
               WHERE s.city = %s""", (city.id,))}
        conn.commit()
        crawler, reader = Crawler(client, agent), _Reader(conn, make_llm(model), model, city)
        for url in urls:
            raw_id, page = raw.get(final.get(url), (None, None))
            waiting = page is not None and page.url not in read  # downloaded, but the LLM failed
            if url in final and not refresh and not waiting:
                skipped += 1
                continue
            try:
                if refresh or not waiting:
                    fresh = crawler.fetch(url, page and Known(page.url, page.etag, page.last_modified))
                    if fresh is None:
                        db.mark_seen(conn, raw_id)
                    else:
                        raw_id, page = db.save_raw(conn, fresh, city, url), fresh
                    if reader.has_read(raw_id):
                        unchanged += 1
                        typer.echo(f"NHƯ CŨ   {url}")
                        continue
                reader.read(raw_id, page, url)
            except NotAllowed as e:
                blocked += 1
                typer.echo(f"BỊ CHẶN  {url}: {e}")
            except (FetchError, ExtractError, psycopg.Error) as e:
                conn.rollback()
                failed += 1
                typer.echo(f"LỖI      {url}: {e}")
            else:
                done += 1
    typer.echo(f"Thành công {done}, bị chặn {blocked}, lỗi {failed}, đã có {skipped}, không đổi {unchanged}.{reader.cost()}")
    if failed and not done:
        raise typer.Exit(1)


@app.command("extract")
def extract_command(ctx: typer.Context) -> None:
    """Trích lại từ bài đã lưu, không tải lại web. Dùng sau khi đổi prompt, model hoặc bộ kiểm chứng."""
    city: City = ctx.obj
    model = env("EXTRACT_MODEL")
    done = failed = 0
    with open_db() as conn:
        pages = db.latest_raw(conn, city)
        conn.commit()
        reader = _Reader(conn, make_llm(model), model, city)
        for raw_id, page in pages.items():
            try:
                reader.read(raw_id, page, page.url)
                done += 1
            except (ExtractError, psycopg.Error) as e:
                conn.rollback()
                failed += 1
                typer.echo(f"LỖI      {page.url}: {e}")
    typer.echo(f"Thành công {done}, lỗi {failed}.{reader.cost()}")
    if failed and not done:
        raise typer.Exit(1)


@app.command("golden")
def golden_command(folder: Annotated[Path, typer.Option(help="Thư mục nhãn.")] = golden.FOLDER) -> None:
    """Tải các bài trong bộ bài chuẩn vào database để ghi nhãn và chạy `trip eval`. Không gọi LLM."""
    labels, agent = _labels(folder), user_agent()
    failed = 0
    with open_db() as conn, make_client() as client:
        crawler = Crawler(client, agent)
        for label in labels:
            try:
                page = crawler.fetch(label.url)
            except (NotAllowed, FetchError) as e:
                failed += 1
                typer.echo(f"LỖI      {label.url}: {e}")
                continue
            digest = db.raw_hash(conn, db.save_raw(conn, page, label.city, label.url))
            if label.content_hash is None:
                golden.set_hash(label, digest)
            state = "XONG    " if label.content_hash in (None, digest) else "ĐÃ ĐỔI  "
            typer.echo(f"{state} {label.url}: {len(page.text)} ký tự")
    if failed:
        raise typer.Exit(1)


@app.command("eval")
def eval_command(
    split: Annotated[str, typer.Option(help="dev: để chỉnh prompt. held_out: chỉ để kiểm tra cuối.")] = "dev",
    limit: Annotated[int | None, typer.Option(min=1, help="Chỉ đo số bài đầu tiên này.")] = None,
    draft: Annotated[bool, typer.Option(help="Dùng cả nhãn chưa có người kiểm. Kết quả không nói lên chất lượng.")] = False,
    yes: Annotated[bool, typer.Option("--yes", help="Không hỏi lại trước khi gọi API.")] = False,
    folder: Annotated[Path, typer.Option(help="Thư mục nhãn.")] = golden.FOLDER,
) -> None:
    """Đo chất lượng trích và gộp trên bộ bài chuẩn. Không đổi địa điểm nào trong database."""
    if split not in golden.SPLITS:
        raise fail(f"--split chỉ nhận: {', '.join(golden.SPLITS)}.")
    labels = [x for x in _labels(folder) if x.split == split]
    unchecked = [x for x in labels if not x.checked]
    if unchecked and not draft:
        typer.echo(f"Bỏ qua {len(unchecked)} bài có nhãn chưa được người kiểm (checked: false).")
        labels = [x for x in labels if x.checked]
    labels = labels[:limit]
    if not labels:
        raise fail("Không có bài nào để đo.")
    model = env("EXTRACT_MODEL")
    if draft and unchecked:
        typer.echo("CẢNH BÁO: có nhãn nháp, số đo bên dưới không dùng để kết luận được.")
    with open_db() as conn:
        pages = {}
        for label in labels:
            pages[label.url] = found = db.raw_by_hash(conn, label.url, label.city, label.content_hash)
            if found is None:
                raise fail(f"Chưa có nội dung đúng với nhãn của {label.url}. Chạy `trip golden`; nếu bài đã đổi thì sửa lại nhãn.")
        waiting = [x for x in labels if db.load_answer(conn, pages[x.url][0], PROMPT_VERSION, model) is None]
        conn.commit()
        if waiting:
            tokens = [_guess_tokens(x, pages[x.url][1]) for x in waiting]
            total = (sum(a for a, _ in tokens), sum(b for _, b in tokens))
            typer.echo(f"Cần hỏi {model} {len(waiting)} bài. Ước tính thô: {total[0]} token vào, {total[1]} token ra{_usd(model, total)}.")
            if not yes and not typer.confirm("Gọi API và trả tiền?"):
                raise typer.Exit(1)
        llm, result, spent = make_llm(model) if waiting else None, golden.Result(), []
        for label in labels:
            raw_id, page = pages[label.url]
            answer = db.load_answer(conn, raw_id, PROMPT_VERSION, model)
            conn.commit()
            try:
                if new := answer is None:
                    answer = ask_llm(page, llm, label.city)
                facts, dropped = verify(page, answer)
            except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as e:
                raise fail(f"Claude API từ chối key: {e}") from e
            except ExtractError as e:
                raise fail(f"{label.url}: {e}. Các bài đã hỏi xong được giữ lại, chạy lại lệnh để đo tiếp.") from e
            if new:
                db.save_answer(conn, raw_id, PROMPT_VERSION, model, answer, dropped, getattr(llm, "tokens", None))
            one = golden.compare(label, facts)
            result += one
            used = db.answer_tokens(conn, raw_id, PROMPT_VERSION, model)
            spent.append(used)
            typer.echo(f"\n{label.path.stem}: {used[0]} token vào, {used[1]} token ra{_usd(model, used)}, bỏ {len(dropped)} dữ kiện")
            for line in [*one.mistakes, *(f"bỏ khi đối chiếu: {x}" for x in dropped)]:
                typer.echo(f"  {line}")
    total = (sum(a for a, _ in spent), sum(b for _, b in spent))
    typer.echo(f"\n{len(labels)} bài, model {model}, prompt {PROMPT_VERSION}.")
    typer.echo(golden.format_result(result))
    typer.echo(golden.format_merges(golden.check_merges(labels)))
    typer.echo(f"Trung bình mỗi bài: {total[0] // len(labels)} token vào, {total[1] // len(labels)} token ra{_usd(model, total, len(labels))}.")


def _labels(folder: Path) -> list[golden.Label]:
    try:
        return golden.load(folder)
    except golden.GoldenError as e:
        raise fail(str(e)) from e


def _guess_tokens(label: golden.Label, page: Page) -> tuple[int, int]:
    """Rough and on the high side: about 2 characters per token, and as much thinking as answer."""
    facts = [p for _, p in label.places]
    return 2000 + len(page.text) // 2, 2 * (100 + 250 * len(facts) + 120 * sum(len(p.prices) for p in facts))


def _usd(model: str, tokens: tuple[int, int], share: int = 1) -> str:
    if (price := MODEL_PRICES.get(model)) is None:
        return ""
    return f", khoảng ${(tokens[0] * price[0] + tokens[1] * price[1]) / 1e6 / share:.4f}"


class _Reader:
    """Turns saved articles into facts, asking the LLM only once per text, prompt and model."""

    def __init__(self, conn: Connection, llm: LLM, model: str, city: City):
        self._conn, self._llm, self._model, self._city = conn, llm, model, city
        self._tokens = [0, 0]
        self._asked = 0

    def has_read(self, raw_id: int) -> bool:
        found = db.load_answer(self._conn, raw_id, PROMPT_VERSION, self._model) is not None
        self._conn.commit()
        return found

    def read(self, raw_id: int, page: Page, url: str) -> None:
        answer = db.load_answer(self._conn, raw_id, PROMPT_VERSION, self._model)
        self._conn.commit()  # no transaction stays open while the LLM works
        if new := answer is None:
            try:
                answer = ask_llm(page, self._llm, self._city)
            except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as e:
                raise fail(f"Claude API từ chối key: {e}") from e
        facts, dropped = verify(page, answer)
        if new:
            tokens = getattr(self._llm, "tokens", None)
            self._asked += 1
            self._tokens = [a + b for a, b in zip(self._tokens, tokens or (0, 0), strict=True)]
            db.save_answer(self._conn, raw_id, PROMPT_VERSION, self._model, answer, dropped, tokens)
        db.save_page(self._conn, page, facts, self._city, requested_url=None if url == page.url else url)
        typer.echo(f"XONG     {url}: {len(facts.places)} nơi, bỏ {len(dropped)} dữ kiện")
        for reason in dropped:
            typer.echo(f"           bỏ {reason}")

    def cost(self) -> str:
        return f" Hỏi LLM {self._asked} bài: {self._tokens[0]} token vào, {self._tokens[1]} token ra." if self._asked else ""


@app.command()
def discover(query: str) -> None:
    """Tìm nơi mới trên Google. Chỉ lưu place ID."""
    key = env("GOOGLE_MAPS_API_KEY")
    with open_db() as conn, make_client() as client:
        try:
            ids = google_ids(client, query, key)
        except httpx.HTTPError as e:
            raise fail(f"Google từ chối hoặc không trả lời: {e}") from e
        known = {r[0] for r in conn.execute("SELECT google_place_id FROM place WHERE google_place_id IS NOT NULL")}
        new = 0
        for place_id in ids:
            if place_id in known:
                continue
            added = conn.execute(
                "INSERT INTO google_candidate (google_place_id) VALUES (%s) ON CONFLICT DO NOTHING", (place_id,)
            ).rowcount
            if added:
                new += 1
                typer.echo(f"{place_id}  {maps_link(place_id)}")
    typer.echo(f"{new} nơi mới. Mở link để xem, rồi dùng `trip add`." if new else "Không có nơi mới.")


@app.command()
def scout(
    ctx: typer.Context,
    queries: Annotated[
        list[str] | None,
        typer.Argument(help='Từ khóa, ví dụ "bánh căn Đà Lạt". Bỏ trống thì chạy hết seeds/<thành phố>-keywords.txt.'),
    ] = None,
    out: Annotated[Path | None, typer.Option(help="File CSV kết quả. Mặc định candidates/<thành phố>.csv.")] = None,
    api: Annotated[bool, typer.Option("--api", help="Dùng Places API (cần GOOGLE_MAPS_API_KEY) thay cho trình duyệt.")] = False,
    login: Annotated[bool, typer.Option("--login", help="Mở cửa sổ để tự đăng nhập Google, đóng cửa sổ là xong. Không tìm quán.")] = False,
) -> None:
    """Tìm quán ứng viên trên Google Maps, lọc theo ngưỡng trong constants.py, ghi ra file CSV."""
    city: City = ctx.obj
    if login:
        _scout_login()
        return
    queries = queries or read_list(Path("seeds", f"{city.id}-keywords.txt"))
    path = out or Path("candidates") / f"{city.id}.csv"

    def keep(query: str, found: list[maps_scout.Candidate]) -> None:
        """Save after each query so nothing is lost if a block happens midway."""
        good = [c for c in found if maps_scout.passes(c)]
        new = maps_scout.save(path, good)
        typer.echo(f"{query}: {len(found)} quán, {len(good)} đạt, {new} mới.")
        if unknown := sum(c.reviews is None for c in good):
            typer.echo(f"  {unknown} quán đủ sao nhưng Google không hiện số lượt; cột reviews để trống, cần tự xem.")
        if unrated := sum(c.rating is None for c in found):
            typer.echo(f"  {unrated} quán không có số sao, đã bỏ qua.")

    if api:
        key = env("GOOGLE_MAPS_API_KEY")
        with make_client() as client:
            for query in queries:
                try:
                    keep(query, maps_scout.search_api(client, query, key, city))
                except httpx.HTTPError as e:
                    raise fail(f"Google từ chối hoặc không trả lời: {e}") from e
    else:
        _scout_browser(queries, city, keep)
    typer.echo(f"Kết quả: {path}")


@app.command()
def publish(
    ctx: typer.Context,
    source: Annotated[Path | None, typer.Option("--from", help="File CSV của `trip scout --api`.")] = None,
    out: Annotated[Path | None, typer.Option(help="Mặc định public/data/<thành phố>-google.json.")] = None,
) -> None:
    """Đưa quán ứng viên lên web. Chạy lại sau mỗi lần `scout --api` hoặc `export`."""
    city: City = ctx.obj
    source = source or Path("candidates", f"{city.id}.csv")
    out = out or Path("public", "data", f"{city.id}-google.json")
    known_file = Path("public", "data", f"{city.id}.json")
    decisions_file = Path("seeds", f"{city.id}-google.txt")
    for path in (source, known_file):
        if not path.exists():
            raise fail(f"Không có file {path}.")
    known = json.loads(known_file.read_text("utf-8"))["places"]
    try:
        decisions = google_publish.read_decisions(read_list(decisions_file) if decisions_file.exists() else [])
        result = google_publish.build(maps_scout.load(source), known, decisions, city)
    except ValueError as e:
        raise fail(f"{decisions_file}: {e}") from e
    if not result.places and not result.ratings:
        raise fail("Không có quán nào đủ điều kiện, giữ nguyên file cũ. Kết quả lấy bằng trình duyệt thiếu số lượt; cần `scout --api`.")
    data = google_publish.to_json(result, city, date.today())
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    typer.echo(f"Đã ghi {out}: {len(result.places)} quán mới, {len(result.ratings)} nơi đã có được thêm rating.")
    if result.incomplete:
        typer.echo(f"Bỏ {result.incomplete} quán thiếu số lượt hoặc loại hình.")
    if result.other_type:
        typer.echo(f"Bỏ {len(result.other_type)} nơi không phải quán ăn, cà phê hay điểm tham quan:")
        for c in result.other_type:
            typer.echo(f"  {c.place_id}  {c.name} ({c.types[0]})")
    if result.unclear:
        typer.echo(f"Chưa đưa lên {len(result.unclear)} quán có thể trùng nơi đã có:")
        names = {p["id"]: p for p in known}
        for c, ids in result.unclear:
            typer.echo(f"  {c.place_id}  {c.name} · {c.address}")
            for i in ids:
                typer.echo(f"      {i}: {names[i]['name']} · {names[i]['address'] or 'không có địa chỉ'}")
    if result.other_type or result.unclear:
        typer.echo(f'Muốn đổi thì ghi vào {decisions_file}, mỗi dòng "PLACE_ID id", "PLACE_ID moi" hoặc "PLACE_ID bo".')


SCOUT_PROFILE = Path(".cache", "scout-profile")  # holds a Google session, never commit it


def _open_scout_browser(p: "Playwright") -> "BrowserContext":
    """The installed Chrome with its own profile, separate from the user's own Chrome."""
    SCOUT_PROFILE.mkdir(parents=True, exist_ok=True, mode=0o700)
    return p.chromium.launch_persistent_context(SCOUT_PROFILE, channel="chrome", headless=False, locale="vi-VN")


def _scout_login() -> None:
    try:
        from playwright.sync_api import Error as PlaywrightError
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        raise fail("Chưa cài Playwright. Xem mục Tìm ứng viên trong README.md.") from e
    try:
        with sync_playwright() as p:
            browser = _open_scout_browser(p)
            page = browser.pages[0]
            page.goto("https://accounts.google.com/ServiceLogin?continue=https://www.google.com/maps?hl=vi")
            typer.echo("Đăng nhập trong cửa sổ vừa mở, rồi đóng cửa sổ.")
            page.wait_for_event("close", timeout=0)
            browser.close()
    except PlaywrightError as e:
        raise fail(f"Lỗi trình duyệt: {e.message}") from e


def _scout_browser(queries: list[str], city: City, keep: Callable[[str, list[maps_scout.Candidate]], None]) -> None:
    try:
        from playwright.sync_api import Error as PlaywrightError
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        raise fail("Chưa cài Playwright. Xem mục Tìm ứng viên trong README.md.") from e
    failed = []
    try:
        with sync_playwright() as p:
            browser = _open_scout_browser(p)
            page = browser.pages[0]
            for i, query in enumerate(queries):
                if i:
                    page.wait_for_timeout(5_000)
                try:
                    keep(query, maps_scout.search(page, query, city))
                except maps_scout.NoList as e:
                    failed.append(query)
                    typer.echo(f"{query}: {e}", err=True)
            browser.close()
    except maps_scout.Blocked as e:
        raise fail(f"{e}. Dừng lại; kết quả các từ khóa trước đã lưu. Thử lại sau.") from e
    except PlaywrightError as e:
        raise fail(f"Lỗi trình duyệt: {e.message}") from e
    if failed:
        raise fail(f"Không lấy được: {', '.join(failed)}.")


@app.command(name="link")
def link_places(
    ctx: typer.Context,
    everything: Annotated[bool, typer.Option("--all", help="Cả nơi chưa đủ nguồn. Mặc định chỉ nơi được tự xếp vào lịch.")] = False,
    again: Annotated[bool, typer.Option("--again", help="Tìm lại cả nơi đã có place ID.")] = False,
    limit: Annotated[int | None, typer.Option(help="Số nơi tối đa mỗi lần chạy.")] = None,
) -> None:
    """Gắn đúng địa điểm trên Google Maps cho từng nơi, để web mở thẳng địa điểm đó. Kết quả ghi thêm ra CSV để xem lại."""
    city: City = ctx.obj
    try:
        from playwright.sync_api import Error as PlaywrightError
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        raise fail("Chưa cài Playwright. Xem mục Tìm ứng viên trong README.md.") from e
    report = Path("candidates") / f"{city.id}-links.csv"
    report.parent.mkdir(exist_ok=True)
    counts: Counter[str] = Counter()
    with open_db() as conn:
        rows = [
            (place["id"], place["name"], place["address"])
            for place in sorted(build_export(conn, date.today(), city)[0]["places"], key=lambda p: (not p["suggest"], -p["source_count"]))
            if (everything or place["suggest"]) and (again or not place["google_place_id"])
        ][:limit]
        conn.commit()
        try:
            with sync_playwright() as p, report.open("a", encoding="utf-8", newline="") as file:
                browser, out = _open_scout_browser(p), csv.writer(file)
                page = browser.pages[0]
                for i, (place_id, name, address) in enumerate(rows):
                    if i:
                        page.wait_for_timeout(2_500)
                    hit, how = exact_link.find(page, name, address, city)
                    if hit and how == "closed":
                        typer.echo(f"  {place_id} {name}: Google ghi đã đóng cửa vĩnh viễn ({hit.name}).")
                    elif hit:
                        owner = conn.execute(
                            "SELECT id, name FROM place WHERE google_place_id = %s AND id <> %s", (hit.place_id, place_id)
                        ).fetchone()
                        if owner:
                            how = "duplicate"
                            typer.echo(f"  {place_id} {name}: cùng địa điểm với {owner[0]} {owner[1]}, có thể cần `trip join`.")
                        else:
                            conn.execute("UPDATE place SET google_place_id = %s WHERE id = %s", (hit.place_id, place_id))
                            conn.commit()
                    counts[how] += 1
                    found = (hit.name, hit.rating, hit.reviews, hit.lat, hit.lng, hit.place_id) if hit else ("", "", "", "", "", "")
                    out.writerow((place_id, name, address, how, *found))
                    file.flush()
                browser.close()
        except maps_scout.Blocked as e:
            raise fail(f"{e}. Dừng lại; các nơi trước đã lưu. Chạy lại sau để làm tiếp.") from e
        except PlaywrightError as e:
            raise fail(f"Lỗi trình duyệt: {e.message}") from e
    typer.echo(f"{len(rows)} nơi: {dict(counts)}. Xem lại ở {report}.")


@app.command()
def add(
    ctx: typer.Context,
    name: str,
    kind: Annotated[Kind, typer.Option()],
    address: Annotated[str | None, typer.Option()] = None,
    google_id: Annotated[str | None, typer.Option(help="Place ID lấy từ `trip discover`.")] = None,
) -> None:
    """Thêm một nơi bằng tay, hoặc gắn place ID vào nơi đã có."""
    city: City = ctx.obj
    fact = PlaceFact(name, address, kind, None, None, False, "", ())
    with open_db() as conn:
        existing = _ask_if_known(conn, fact, city)
        try:
            if existing is None:
                place_id = conn.execute(
                    """INSERT INTO place (city, name, norm_name, kind, google_place_id)
                       VALUES (%s, %s, %s, %s, %s) RETURNING id""",
                    (city.id, name, norm_name(name), kind, google_id),
                ).fetchone()[0]
            else:
                place_id = existing
                _attach(conn, place_id, google_id)
        except psycopg.errors.UniqueViolation as e:
            raise fail("Place ID này đã gắn với một nơi khác.") from e
        known = conn.execute("SELECT address FROM place WHERE id = %s", (place_id,)).fetchone()[0]
        if address and not known:
            decisions.decide(conn, place_id, "address", address, "research")
        conn.execute("UPDATE google_candidate SET status = 'added' WHERE google_place_id = %s", (google_id,))
    typer.echo(f"Đã {'thêm' if existing is None else 'cập nhật'} {name}, id {place_id}.")


def _ask_if_known(conn: Connection, fact: PlaceFact, city: City) -> int | None:
    ids = match(fact, db.known_places(conn, city), city).ids
    if not ids:
        return None
    typer.echo("Có thể đã có nơi này:")
    _show_places(conn, ids)
    return choose("Dùng id nào, hay tạo mới", {str(i): i for i in ids} | {"moi": None})


def _attach(conn: Connection, place_id: int, google_id: str | None) -> None:
    current = conn.execute("SELECT google_place_id FROM place WHERE id = %s", (place_id,)).fetchone()[0]
    if current and google_id and current != google_id:
        raise fail(f"Địa điểm {place_id} đã gắn place ID {current}.")
    conn.execute(
        "UPDATE place SET google_place_id = COALESCE(google_place_id, %s) WHERE id = %s", (google_id, place_id)
    )


def _show_places(conn: Connection, ids: Sequence[int]) -> None:
    for place_id, name, address in conn.execute(
        "SELECT id, name, address FROM place WHERE id = ANY(%s) ORDER BY id", (list(ids),)
    ):
        typer.echo(f"  {place_id}: {name} · {address or 'không có địa chỉ'}")


@app.command()
def places(ctx: typer.Context) -> None:
    """Danh sách địa điểm: id, mức, số nguồn, đã duyệt và gọi chưa."""
    with open_db() as conn:
        rows = conn.execute(
            """SELECT id, name, kind, verdict, EXISTS (SELECT 1 FROM phone_check c WHERE c.place_id = p.id)
               FROM place p WHERE city = %s ORDER BY id""",
            (ctx.obj.id,),
        ).fetchall()
        for place_id, name, kind, verdict, called in rows:
            state = db.load_state(conn, place_id, date.today())
            label = "Ít người biết" if is_little_known(state) else LEVELS[level(state)]
            if db.is_closed(conn, place_id):
                label = "Đã đóng cửa"
            reviewed = "chưa duyệt" if verdict == Verdict.UNREVIEWED else "đã duyệt"
            typer.echo(
                f"{place_id:>4}  {label:<14} {state.sources} nguồn  {reviewed:<10}  "
                f"{'đã gọi' if called else 'chưa gọi':<8}  {kind:<8}  {name}"
            )


@app.command()
def merge(ctx: typer.Context) -> None:
    """Hỏi từng nơi nghi là trùng."""
    city: City = ctx.obj
    with open_db() as conn:
        rows = db.waiting_merges(conn, city)
        if not rows:
            typer.echo("Không còn mục nào cần gộp.")
        for queue_id, source_id, fact, candidate_ids, url, published_on in rows:
            ids = db.merge_candidates(conn, fact, candidate_ids, city)
            typer.echo(f"\n{fact.name} · {fact.address or 'không có địa chỉ'} · {url}")
            _show_places(conn, ids)
            options: dict[str, object] = {str(i): i for i in ids} | {"moi": None, "bo-qua": "skip"}
            target = choose("Gộp vào id nào, hay tạo mới", options)
            if target == "skip":
                continue
            db.resolve_queued(conn, queue_id, source_id, published_on, fact, target, city)
            conn.commit()


@app.command()
def join(ctx: typer.Context, keep: int, drop: int) -> None:
    """Gộp nơi DROP vào nơi KEEP khi hai nơi đã lưu thật ra là một."""
    if keep == drop:
        raise fail("Hai id phải khác nhau.")
    with open_db() as conn:
        kept = place_header(conn, keep, ctx.obj)
        dropped = place_header(conn, drop, ctx.obj)
        if kept[3] and dropped[3]:
            raise fail("Hai nơi có place ID Google khác nhau nên không gộp.")
        ours, theirs = decisions.current(conn, keep), decisions.current(conn, drop)
        use_drop = [
            field
            for field in ours.keys() & theirs.keys()
            if ours[field] != theirs[field]
            and choose(
                f"Hai nơi có {field} khác nhau. {keep}: {ours[field]}. {drop}: {theirs[field]}. Giữ của id nào",
                {str(keep): False, str(drop): True},
            )
        ]
        db.join_places(conn, keep, drop, use_drop)
    typer.echo(f"Đã gộp {dropped[0]} vào {kept[0]}, id {keep}.")


@app.command()
def review(ctx: typer.Context, place_id: int) -> None:
    """Ghi nhận định sau khi đọc review trên Google Maps."""
    with open_db() as conn:
        name, address, _, google_id = place_header(conn, place_id, ctx.obj)
        typer.echo(maps_link(google_id) if google_id else maps_search(name, address, ctx.obj))
        typer.echo(SEEDING_SIGNS)
        verdict = choose("Nhận định", VERDICTS)
        note = ask("Ghi chú (có thể bỏ trống)")
        access = choose("Vào được hợp pháp và an toàn? c = có, k = không, ? = chưa rõ", YES_NO_UNKNOWN)
        risky = choose("Có phải hoạt động mạo hiểm (vượt thác, zipline, trekking)?", YES_NO_UNKNOWN)
        licence = None
        if risky:
            licence = choose("Đơn vị tổ chức có giấy phép và bảo hiểm?", YES_NO_UNKNOWN)
        answers = {"verdict": verdict, "access_ok": access, "risky": risky, "licence_ok": licence}
        for field, value in answers.items():
            decisions.decide(conn, place_id, field, value, "research", note or None if field == "verdict" else None)
    typer.echo("Đã lưu.")


@app.command()
def phone(ctx: typer.Context, place_id: int) -> None:
    """Ghi kết quả gọi điện."""
    today = date.today()
    with open_db() as conn:
        _, _, number, _ = place_header(conn, place_id, ctx.obj)
        new_number = ask(f"Số điện thoại ({number or 'chưa có'}, bỏ trống để giữ nguyên)")
        if new_number:
            decisions.decide(conn, place_id, "phone", new_number, "research")
        reached = typer.confirm("Gọi được không?")
        still_open = typer.confirm("Còn mở cửa không?") if reached else None
        if still_open:
            hours = ask("Giờ mở cửa (bỏ trống nếu chưa hỏi)")
            if hours:
                decisions.decide(conn, place_id, "opening_hours", hours, "phone")
            _ask_prices(conn, place_id, today)
            _ask_crowd(conn, place_id)
        note = ask("Ghi chú (có thể bỏ trống)")
        db.save_call(conn, place_id, today, reached, still_open, note)
    typer.echo("Đã lưu.")


def _ask_prices(conn: Connection, place_id: int, today: date) -> None:
    while item := ask("Món hoặc vé (bỏ trống để dừng)"):
        price = _ask_price()
        if price is None:
            continue
        unit = choose("Tính theo", {u.value: u for u in Unit}, default="item")
        day_type = choose("Loại ngày", {d.value: d for d in DayType}, default="unknown")
        db.save_phone_price(conn, place_id, item, price, unit, day_type, today)


def _ask_price() -> tuple[int, int] | None:
    while text := ask("Giá, ví dụ 25-40k (bỏ trống để bỏ qua món này)"):
        price = parse_vnd(text)
        if price is None:
            typer.echo("Không đọc được giá.")
        elif typer.confirm("Ghi " + " – ".join(f"{x:,}đ".replace(",", ".") for x in dict.fromkeys(price)), default=True):
            return price
    return None


def _ask_crowd(conn: Connection, place_id: int) -> None:
    for day_type, day_label in ((DayType.WEEKDAY, "ngày thường"), (DayType.WEEKEND, "cuối tuần")):
        for crowd, crowd_label in ((Crowd.BUSY, "đông"), (Crowd.QUIET, "vắng")):
            for daypart in _ask_dayparts(f"Buổi {crowd_label} {day_label} (sáng, trưa, chiều, tối)"):
                conn.execute(
                    """INSERT INTO crowd (place_id, daypart, day_type, level) VALUES (%s, %s, %s, %s)
                       ON CONFLICT (place_id, daypart, day_type) DO UPDATE SET level = EXCLUDED.level""",
                    (place_id, daypart, day_type, crowd),
                )


def _ask_dayparts(text: str) -> list[str]:
    while True:
        words = [norm(w) for w in ask(text).split(",") if w.strip()]
        if all(w in DAYPARTS for w in words):
            return [DAYPARTS[w] for w in words]
        typer.echo("Chỉ nhận: sáng, trưa, chiều, tối, cách nhau bằng dấu phẩy.")


@app.command()
def locate(ctx: typer.Context) -> None:
    """Tìm tọa độ trên OpenStreetMap cho nơi có địa chỉ mà chưa có tọa độ."""
    city: City = ctx.obj
    agent = user_agent()
    with open_db() as conn, make_client() as client:
        rows = conn.execute(
            "SELECT id, address FROM place WHERE city = %s AND lat IS NULL AND address IS NOT NULL ORDER BY id",
            (city.id,),
        ).fetchall()
        found = 0
        for place_id, address in rows:
            query = address if norm(city.name) in norm(address) else f"{address}, {city.name}"
            try:
                position = osm_locate(client, query, agent, city)
            except httpx.HTTPError as e:
                conn.commit()
                raise fail(f"OpenStreetMap không trả lời: {e}") from e
            if position:
                found += 1
                conn.execute("UPDATE place SET lat = %s, lng = %s WHERE id = %s", (*position, place_id))
                conn.commit()
    typer.echo(f"Tìm được {found} / {len(rows)} tọa độ.")


@app.command()
def report(ctx: typer.Context) -> None:
    """Đã đủ dữ liệu để ra mắt chưa? Exit code 0 là đủ."""
    with open_db() as conn:
        lines = build_report(conn, date.today(), ctx.obj)
    typer.echo(format_report(lines))
    if not all(line.met for line in lines if line.required):
        raise typer.Exit(1)


@app.command("export")
def export_command(
    ctx: typer.Context,
    out: Annotated[Path | None, typer.Option(help="File JSON, mặc định public/data/<thành phố>.json.")] = None,
) -> None:
    """Xuất dữ liệu cho web. Chạy lại mỗi khi dữ liệu đổi."""
    city: City = ctx.obj
    out = out or Path("public", "data", f"{city.id}.json")
    with open_db() as conn:
        data, hidden = build_export(conn, date.today(), city)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    typer.echo(f"Đã ghi {len(data['places'])} nơi vào {out}. Không xuất {hidden} chỗ ít người biết.")


@app.command("sheet")
def sheet_command(
    ctx: typer.Context,
    scan: Annotated[bool, typer.Option("--scan", help="Tìm từng quán trên Google Maps trước. Chạy lại thì làm tiếp phần còn thiếu.")] = False,
    details: Annotated[bool, typer.Option("--details", help="Đọc giờ mở cửa và định vị các địa chỉ còn thiếu tọa độ. Chạy lại thì làm tiếp.")] = False,
    first: Annotated[list[str] | None, typer.Option("--first", help="Khu vực đọc giờ trước, ví dụ tanbinh. Lặp lại được, theo thứ tự.")] = None,
) -> None:
    """Đưa quán trong seeds/<thành phố>-sheet.csv lên web, cho thành phố chỉ có phần tìm quán. Không cần database."""
    city: City = ctx.obj
    source, found = Path("seeds", f"{city.id}-sheet.csv"), Path("candidates", f"{city.id}-links.csv")
    if not source.exists():
        raise fail(f"Không có file {source}.")
    if unknown := set(first or []) - {key for _, key, _ in food_sheet.DISTRICTS}:
        raise fail(f"Không có khu vực {', '.join(sorted(unknown))}.")
    rows = food_sheet.read(source, city)
    if scan:
        _scan_sheet(rows, found, city)
    if not found.exists():
        raise fail(f"Chưa có {found}. Chạy `trip --city {city.id} sheet --scan` trước.")
    if details:
        _scan_details(*_sheet_data(rows, found, city)[:3], city, first or [])
    web, google, spots, dropped = _sheet_data(rows, found, city)
    data = Path("public", "data")
    kept = geo.build(spots, {food_sheet.position_key(p) for p in web["places"]} | {p["id"] for p in google["places"]}, city)
    positions = {"city": city.id, "exported_on": web["exported_on"], "spots": kept}
    for name, content in ((city.id, web), (f"{city.id}-google", google), (f"{city.id}-geo", positions)):
        (data / f"{name}.json").write_text(json.dumps(content, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    everything = web["places"] + google["places"]
    typer.echo(
        f"{len(web['places'])} nơi từ danh sách, {len(google['places'])} nơi chỉ có trên Google. Đã bỏ {dropped['closed']} nơi đóng cửa,"
        f" {dropped['rating']} nơi dưới {food_sheet.MIN_RATING} sao, {dropped['duplicate']} dòng trùng."
        f" {len(kept)} nơi có tọa độ, {sum(bool(p['opening_hours']) for p in everything)} nơi có giờ."
    )


def _sheet_data(rows: Sequence[food_sheet.Row], found: Path, city: City) -> tuple[dict, dict, dict[str, geo.Spot], dict[str, int]]:
    """Web data from the sheet and everything scanned so far: places of the sheet, places only on Google, positions, rows left out."""
    today, scan = date.today(), food_sheet.read_scan(found)
    hours = food_sheet.read_hours(found.with_name(f"{city.id}-hours.csv"))
    web, dropped = food_sheet.build(rows, scan, today, city)
    spots, extra = food_sheet.positions(web, scan, food_sheet.read_spots(found.with_name(f"{city.id}-spots.csv"))), []
    for kind, name in ((Kind.FOOD, "food"), (Kind.CAFE, "cafe"), (Kind.SIGHT, "sight")):
        path = found.with_name(f"{city.id}-{name}.csv")
        if not path.exists():
            continue
        known = geo.read_candidates(path)
        extra += [(kind, c, known[c.place_id]) for c in maps_scout.load(path) if c.place_id in known]
    google = food_sheet.build_google(extra, web, spots, food_sheet.read_districts(Path("seeds", f"{city.id}-districts.json")), today, city)
    for part in (web, google):
        before = len(part["places"])
        part["places"] = food_sheet.add_hours(part["places"], hours)
        dropped["closed"] += before - len(part["places"])
    return web, google, spots | {c.place_id: spot for _, c, spot in extra}, dropped


def _scan_details(web: dict, google: dict, spots: dict[str, geo.Spot], city: City, first: Sequence[str]) -> None:
    try:
        from playwright.sync_api import Error as PlaywrightError
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        raise fail("Chưa cài Playwright. Xem mục Tìm ứng viên trong README.md.") from e
    hours_file, spots_file = (Path("candidates", f"{city.id}-{name}.csv") for name in ("hours", "spots"))
    done, tried = food_sheet.read_hours(hours_file), {int(r[0]) for r in food_sheet._rows(spots_file)}
    lost = [p for p in web["places"] if food_sheet.position_key(p) not in spots and p["id"] not in tried and p["address"]]
    unknown = [p for p in food_sheet.areas_first(web["places"] + google["places"], first) if not p["opening_hours"] and (p.get("google_place_id") or p.get("google"))]
    counts: Counter[str] = Counter()
    try:
        with sync_playwright() as p, hours_file.open("a", encoding="utf-8", newline="") as h, spots_file.open("a", encoding="utf-8", newline="") as s:
            browser = _open_scout_browser(p)
            page = browser.pages[0]
            for place in lost:
                found, spot = maps_page.locate(page, place["address"], city)
                csv.writer(s).writerow((place["id"], place["name"], place["address"], found, *(spot or ("", ""))))
                s.flush()
                counts[f"vị trí {maps_page.agrees(place['address'], found) if spot else None}"] += 1
                page.wait_for_timeout(1_500)
            for place in unknown:
                key = place.get("google_place_id") or place["id"]
                if key in done:
                    continue
                status, text = maps_page.read_hours(page, key)
                if status != "failed":  # tried again next time
                    csv.writer(h).writerow((key, place["name"], status, text or "", date.today().isoformat()))
                    h.flush()
                counts[f"giờ {status}"] += 1
                page.wait_for_timeout(1_500)
            browser.close()
    except maps_scout.Blocked as e:
        raise fail(f"{e}. Dừng lại; các nơi trước đã lưu. Chạy lại sau để làm tiếp.") from e
    except PlaywrightError as e:
        raise fail(f"Lỗi trình duyệt: {e.message}") from e
    typer.echo(f"{dict(counts)}. Xem lại ở {hours_file} và {spots_file}.")


def _scan_sheet(rows: Sequence[food_sheet.Row], report: Path, city: City) -> None:
    try:
        from playwright.sync_api import Error as PlaywrightError
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        raise fail("Chưa cài Playwright. Xem mục Tìm ứng viên trong README.md.") from e
    done = food_sheet.read_scan(report) if report.exists() else {}
    # Only a street number can tell the right page from another branch.
    left = [r for r in rows if r.id not in done and street_key(r.address, city)]
    report.parent.mkdir(exist_ok=True)
    try:
        with sync_playwright() as p, report.open("a", encoding="utf-8", newline="") as file:
            browser, out, counts = _open_scout_browser(p), csv.writer(file), Counter()
            for row in left:
                hit, how = food_sheet.find(browser.pages[0], row, city)
                counts[how] += 1
                out.writerow((row.id, row.name, row.address, how, *((hit.name, hit.rating, hit.reviews, hit.lat, hit.lng, hit.place_id) if hit else [""] * 6)))
                file.flush()
                browser.pages[0].wait_for_timeout(2_500)
            browser.close()
            typer.echo(f"{len(left)} nơi: {dict(counts)}. Xem lại ở {report}.")
    except maps_scout.Blocked as e:
        raise fail(f"{e}. Dừng lại; các nơi trước đã lưu. Chạy lại sau để làm tiếp.") from e
    except PlaywrightError as e:
        raise fail(f"Lỗi trình duyệt: {e.message}") from e


@app.command("geo")
def geo_command(ctx: typer.Context) -> None:
    """Ghi tọa độ các nơi trên web, lấy từ kết quả `scout` và `link`, để tìm quán gần. Chạy lại sau mỗi lần `link` rồi `export`."""
    city: City = ctx.obj
    folder, data = Path("candidates"), Path("public", "data")
    if Path("seeds", f"{city.id}-sheet.csv").exists():
        raise fail(f"{city.name} lấy dữ liệu từ danh sách riêng. Chạy `trip --city {city.id} sheet`, lệnh đó ghi luôn tọa độ.")
    files = [(folder / f"{city.id}.csv", geo.read_candidates), (folder / f"{city.id}-links.csv", geo.read_links)]
    if not any(path.exists() for path, _ in files):
        raise fail(f"Chưa có kết quả quét trong {folder}/. Chạy `trip scout` hoặc `trip link` trước.")
    if not (data / f"{city.id}.json").exists():
        raise fail(f"Không có file {data / f'{city.id}.json'}. Chạy `trip export` trước.")
    spots = {place_id: spot for path, read in files if path.exists() for place_id, spot in read(path).items()}
    places = json.loads((data / f"{city.id}.json").read_text("utf-8"))["places"]
    google = data / f"{city.id}-google.json"
    linked = [p["google_place_id"] for p in places]
    only_google = {p["id"] for p in json.loads(google.read_text("utf-8"))["places"]} - set(linked) if google.exists() else set()
    kept = geo.build(spots, {i for i in linked if i} | only_google, city)
    out = data / f"{city.id}-geo.json"
    content = {"city": city.id, "exported_on": date.today().isoformat(), "spots": kept}
    out.write_text(json.dumps(content, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    typer.echo(f"Đã ghi {out}: {len(kept)} / {len(linked) + len(only_google)} nơi có tọa độ.")


@app.command("import")
def import_command(
    ctx: typer.Context,
    source: Annotated[Path | None, typer.Option("--file", help="File JSON, mặc định public/data/<thành phố>.json.")] = None,
) -> None:
    """Dựng lại database từ file JSON của web, giữ nguyên id. Chỉ dùng khi thành phố chưa có dữ liệu."""
    city: City = ctx.obj
    source = source or Path("public", "data", f"{city.id}.json")
    if not source.exists():
        raise fail(f"Không có file {source}.")
    data = json.loads(source.read_text("utf-8"))
    with open_db() as conn:
        try:
            restore(conn, data, city)
        except RestoreError as e:
            raise fail(str(e)) from e
        again, _ = build_export(conn, date.fromisoformat(data["exported_on"]), city)
    typer.echo(f"Đã dựng lại {len(data['places'])} nơi ở {city.name}.")
    changes = differences(data, again)
    typer.echo(f"Xuất lại khác file gốc {len(changes)} chỗ." if changes else "Xuất lại giống hệt file gốc.")
    for line in changes:
        typer.echo(f"  {line}")
    if activities := [p for p in data["places"] if p["kind"] == Kind.ACTIVITY]:
        typer.echo("Cờ mạo hiểm của các hoạt động này là suy ra, nên xem lại bằng `trip review`:")
        for p in activities:
            typer.echo(f"  {p['id']} {p['name']}")


@app.command()
def backup(
    folder: Annotated[Path, typer.Option(help="Thư mục lưu, không commit.")] = Path("backups"),
) -> None:
    """Sao lưu toàn bộ database, mọi thành phố. Nạp lại bằng pg_restore."""
    params = conninfo_to_dict(env("DATABASE_URL"))
    password = params.pop("password", None)  # passed in the environment, since arguments show in the process list
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"{datetime.now():%Y-%m-%d-%H%M%S}.dump"
    partial = target.with_suffix(".partial")
    try:
        partial.touch(mode=0o600)
        done = subprocess.run(
            ["pg_dump", "--format=custom", "--no-owner", f"--file={partial}", f"--dbname={make_conninfo(**params)}"],
            env=os.environ | ({"PGPASSWORD": str(password)} if password else {}),
            capture_output=True,
            text=True,
        )
        if done.returncode:
            raise fail(f"pg_dump lỗi: {done.stderr.strip()}")
        partial.rename(target)
    except FileNotFoundError as e:
        raise fail("Chưa cài pg_dump. Cài bộ công cụ của Postgres 16.") from e
    finally:
        partial.unlink(missing_ok=True)
    typer.echo(f"Đã sao lưu vào {target}.")


@app.command()
def admin(
    port: Annotated[int, typer.Option(help="Cổng trên máy này.")] = 8020,
    browser: Annotated[bool, typer.Option(help="Tự mở trình duyệt.")] = True,
) -> None:
    """Mở trang quản trị trên máy này để duyệt quán, ghi kết quả gọi điện và sửa thông tin."""
    try:
        import uvicorn

        from .admin import make_app
    except ImportError as e:
        raise fail("Thiếu thư viện. Chạy `uv sync --extra admin`.") from e
    open_db().close()  # creates missing tables, and stops here if the database is not reachable
    url = f"http://127.0.0.1:{port}"
    typer.echo(f"Trang quản trị: {url} (bấm Ctrl+C để dừng)")
    if browser:
        threading.Timer(1, webbrowser.open, [url]).start()
    uvicorn.run(make_app(env("DATABASE_URL"), port), host="127.0.0.1", port=port, log_level="warning")
