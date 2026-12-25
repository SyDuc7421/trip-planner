"""The admin page. Runs on this machine only: no login, so it refuses requests that other sites could cause."""

import json
import re
from collections.abc import Callable
from datetime import date
from importlib.resources import files

from psycopg import Connection
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import db, decisions, work
from .cities import CITIES, City
from .models import DayType, Unit, Verdict
from .text import parse_vnd

FILES = {"/": ("index.html", "text/html"), "/admin.js": ("admin.js", "text/javascript"), "/admin.css": ("admin.css", "text/css")}
TEXT_FIELDS = ("address", "opening_hours", "phone")
FLAG_FIELDS = ("indoor", "access_ok", "risky", "licence_ok")
BASES = ("phone", "visit", "official", "research")
PICK_BASES = ("visit", "phone", "research")
PHONE_NUMBER = re.compile(r"(?<![\d.,])(?:\+?84|0)(?:[\s.-]?\d){8,10}(?!\d)")
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}


class Invalid(Exception):
    """The person can fix this input. The text is shown on the page."""


class LocalOnly:
    """Blocks DNS rebinding (wrong Host) and writes started by another site (wrong Origin)."""

    def __init__(self, app, port: int):
        self.app = app
        self.hosts = {f"{name}:{port}" for name in ("127.0.0.1", "localhost")}

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            request = Request(scope)
            host = request.headers.get("host")
            reads = request.method in ("GET", "HEAD")
            if host not in self.hosts or not (reads or request.headers.get("origin") == f"http://{host}"):
                await Response("Chỉ dùng được từ trang quản trị trên máy này.", 403)(scope, receive, send)
                return
        await self.app(scope, receive, send)


def make_app(database_url: str, port: int, today: Callable[[], date] = date.today) -> LocalOnly:
    def reading(handler: Callable[[Connection, Request], object]) -> Callable:
        def endpoint(request: Request) -> Response:
            with db.connect(database_url) as conn:
                return _json(handler(conn, request))

        return endpoint

    def writing(handler: Callable[[Connection, Request, dict], object]) -> Callable:
        def save(request: Request, body: dict) -> Response:
            with db.connect(database_url) as conn:  # commits at the end, or rolls everything back
                return _json(handler(conn, request, body))

        async def endpoint(request: Request) -> Response:
            try:
                body = json.loads(await request.body() or "{}")
            except ValueError:
                body = None
            try:
                if not isinstance(body, dict):
                    raise Invalid("Yêu cầu không đọc được.")
                return await run_in_threadpool(save, request, body)
            except Invalid as e:
                return _json({"error": str(e)}, 400)

        return endpoint

    def place(conn: Connection, request: Request) -> dict:
        found = work.place_detail(conn, request.path_params["id"], today())
        if found is None:
            raise HTTPException(404)
        return found

    def save_place(conn: Connection, request: Request, body: dict) -> dict:
        place_id = place(conn, request)["id"]
        _save(conn, place_id, body, today())
        return work.place_detail(conn, place_id, today())

    def undo(conn: Connection, request: Request, body: dict) -> dict:
        place_id = place(conn, request)["id"]
        if not work.undo(conn, place_id, str(body.get("field"))):
            raise Invalid("Không có gì để hoàn tác.")
        return work.place_detail(conn, place_id, today())

    def delete_entry(conn: Connection, request: Request, body: dict) -> dict:
        """Removes a call or a price entered by mistake. Prices from articles stay."""
        place_id = place(conn, request)["id"]
        sql = {
            "call": "DELETE FROM phone_check WHERE id = %s AND place_id = %s",
            "price": "DELETE FROM price WHERE id = %s AND place_id = %s AND origin = 'phone'",
        }.get(str(body.get("type")))
        if sql is None or type(body.get("id")) is not int or not conn.execute(sql, (body["id"], place_id)).rowcount:
            raise Invalid("Không tìm thấy dòng cần xóa.")
        return work.place_detail(conn, place_id, today())

    def answer_merge(conn: Connection, request: Request, body: dict) -> dict:
        city, target = _city(request), body.get("place_id")
        for queue_id, source_id, fact, saved, _, day in db.waiting_merges(conn, city):
            if queue_id == request.path_params["id"]:
                break
        else:
            raise Invalid("Mục này đã được trả lời.")
        known = target is None or (type(target) is int and target in db.merge_candidates(conn, fact, saved, city))
        if "place_id" not in body or not known:
            raise Invalid("Chọn một nơi trong danh sách, hoặc tạo nơi mới.")
        db.resolve_queued(conn, queue_id, source_id, day, fact, target, city)
        return {"waiting": work.waiting_merges(conn, city)}

    def static(request: Request) -> Response:
        name, kind = FILES[request.url.path]
        return Response(files("trip_data").joinpath("admin_ui", name).read_text("utf-8"), media_type=kind, headers=HEADERS)

    routes = [Route(path, static) for path in FILES] + [
        Route("/api/cities", lambda _: _json([{"id": c.id, "name": c.name} for c in CITIES.values()])),
        Route("/api/{city}/work", reading(lambda conn, r: work.overview(conn, _city(r), today()))),
        Route("/api/{city}/search", reading(lambda conn, r: work.search(conn, _city(r), r.query_params.get("q", "")))),
        Route("/api/{city}/merges", reading(lambda conn, r: work.waiting_merges(conn, _city(r)))),
        Route("/api/{city}/merges/{id:int}", writing(answer_merge), methods=["POST"]),
        Route("/api/places/{id:int}/undo", writing(undo), methods=["POST"]),
        Route("/api/places/{id:int}/delete", writing(delete_entry), methods=["POST"]),
        Route("/api/places/{id:int}", reading(place)),
        Route("/api/places/{id:int}", writing(save_place), methods=["POST"]),
    ]
    return LocalOnly(Starlette(routes=routes), port)


def _json(data: object, status: int = 200) -> Response:
    return Response(json.dumps(data, ensure_ascii=False, default=_plain), status, HEADERS, "application/json")


def _plain(value: object) -> str:
    if isinstance(value, date):
        return value.isoformat()
    raise TypeError(type(value))


def _city(request: Request) -> City:
    if (city := CITIES.get(request.path_params["city"])) is None:
        raise HTTPException(404)
    return city


def _save(conn: Connection, place_id: int, body: dict, today: date) -> None:
    """body: {basis, decisions: {field: value}, recommended_basis, verdict_note, call: {reached, still_open, note}, prices: [...]}"""
    answers, call, prices = body.get("decisions", {}), body.get("call"), body.get("prices", [])
    if not (isinstance(answers, dict) and isinstance(prices, list) and (call is None or isinstance(call, dict))):
        raise Invalid("Yêu cầu không đọc được.")
    if not answers and call is None and not prices:
        raise Invalid("Chưa có gì để lưu.")
    basis = body.get("basis")
    for field, value in answers.items():
        if field == "recommended":
            decisions.decide(conn, place_id, field, *_checked_pick(value, body.get("recommended_basis")))
            continue
        value = _checked(field, value)
        reviewed = field in ("verdict", "access_ok", "risky", "licence_ok")
        if not reviewed and basis not in BASES:
            raise Invalid("Chọn căn cứ cho thông tin vừa sửa.")
        note = _text(body.get("verdict_note"), "Ghi chú", 500) if field == "verdict" else None
        decisions.decide(conn, place_id, field, value, "research" if reviewed else basis, note)
    if call is not None:
        reached, still_open = call.get("reached"), call.get("still_open")
        if type(reached) is not bool or not (type(still_open) is bool if reached else still_open is None):
            raise Invalid("Chọn kết quả cuộc gọi.")
        db.save_call(conn, place_id, today, reached, still_open, _text(call.get("note"), "Ghi chú cuộc gọi", 500))
    for row in prices:
        if not isinstance(row, dict) or not (item := _text(row.get("item"), "Tên món", 100)):
            raise Invalid("Mỗi mức giá cần tên món hoặc vé.")
        price = parse_vnd(str(row.get("price") or ""))
        if price is None:
            raise Invalid(f"Không đọc được giá của {item}. Ví dụ: 25-40k, 30.000đ.")
        try:
            unit, day_type = Unit(row.get("unit")), DayType(row.get("day_type"))
        except ValueError as e:
            raise Invalid(f"Chọn cách tính giá của {item}.") from e
        db.save_phone_price(conn, place_id, item, price, unit, day_type, today)


def _checked_pick(reason: object, basis: object) -> tuple[str | None, str]:
    """The reason goes on the public site. None takes the recommendation back."""
    if reason is None:
        return None, "research"
    text = _text(reason, "Lý do nên thử", 200)
    if not text:
        raise Invalid("Ghi lý do nên thử.")
    if PHONE_NUMBER.search(text):
        raise Invalid("Lý do nên thử hiện công khai, nên không ghi số điện thoại.")
    if basis not in PICK_BASES:
        raise Invalid("Chọn căn cứ cho gợi ý “Nên thử”.")
    return text, basis


def _checked(field: str, value: object) -> object:
    if field in TEXT_FIELDS:
        return _text(value, "Thông tin", 300)
    if field in FLAG_FIELDS and (value is None or type(value) is bool):
        return value
    if field == "verdict" and value in (None, *(v.value for v in Verdict if v is not Verdict.UNREVIEWED)):
        return value
    raise Invalid(f"Giá trị không hợp lệ cho {field}.")


def _text(value: object, label: str, limit: int) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > limit or "\0" in value:
        raise Invalid(f"{label} không hợp lệ hoặc dài quá {limit} ký tự.")
    return " ".join(value.split()) or None
