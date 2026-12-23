"""Đọc và ghi Postgres."""

from dataclasses import asdict
from datetime import date
from importlib.resources import files

import psycopg
from psycopg import Connection
from psycopg.types.json import Jsonb

from .cities import City
from .models import Crowd, DayType, Kind, Page, PageFacts, PlaceFact, PriceFact, Unit, Verdict
from .resolve import Known, match
from .text import norm_name, street_key
from .trust import PlaceState, SourceRef, independent_groups, is_recent, price_is_good, shingles


def connect(url: str) -> Connection:
    return psycopg.connect(url)


def migrate(conn: Connection) -> None:
    conn.execute(files("trip_data").joinpath("schema.sql").read_text("utf-8"))
    conn.commit()


def save_page(
    conn: Connection, page: Page, facts: PageFacts, city: City, requested_url: str | None = None
) -> None:
    """Lưu dữ kiện của một bài. Crawl lại cùng link thì thay dữ kiện cũ của link đó.

    requested_url là link ban đầu, nếu trang đã chuyển hướng sang page.url.
    """
    with conn.transaction():
        source_id = conn.execute(
            """INSERT INTO source (city, url, requested_url, domain, title, published_on, sponsored, shingles)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
               ON CONFLICT (city, url) DO UPDATE SET
                   requested_url = EXCLUDED.requested_url,
                   domain = EXCLUDED.domain, title = EXCLUDED.title,
                   published_on = EXCLUDED.published_on, sponsored = EXCLUDED.sponsored,
                   shingles = EXCLUDED.shingles, fetched_at = now()
               RETURNING id""",
            (city.id, page.url, requested_url, page.domain, page.title, page.published_on, facts.sponsored,
             sorted(shingles(page.text))),
        ).fetchone()[0]
        for table in ("mention", "price", "merge_queue"):
            conn.execute(f"DELETE FROM {table} WHERE source_id = %s", (source_id,))
        for fact in facts.places:
            decided = _decided_place(conn, source_id, fact, city)
            if decided is not None:
                add_fact(conn, source_id, page.published_on, fact, decided, city)
                continue
            found = match(fact, known_places(conn, city), city)
            if found.action == "ask":
                conn.execute(
                    "INSERT INTO merge_queue (source_id, fact, candidate_ids) VALUES (%s, %s, %s)",
                    (source_id, Jsonb(asdict(fact)), list(found.ids)),
                )
            else:
                place_id = found.ids[0] if found.ids else None
                add_fact(conn, source_id, page.published_on, fact, place_id, city)
    conn.commit()


def _decided_place(conn: Connection, source_id: int, fact: PlaceFact, city: City) -> int | None:
    row = conn.execute(
        "SELECT place_id FROM merge_decision WHERE source_id = %s AND norm_name = %s AND street_key = %s",
        (source_id, norm_name(fact.name), street_key(fact.address, city) or ""),
    ).fetchone()
    return row[0] if row else None


def resolve_queued(
    conn: Connection,
    queue_id: int,
    source_id: int,
    published_on: date | None,
    fact: PlaceFact,
    place_id: int | None,
    city: City,
) -> None:
    """Ghi câu trả lời cho một mục nghi trùng. place_id None là tạo nơi mới."""
    place_id = add_fact(conn, source_id, published_on, fact, place_id, city)
    conn.execute(
        """INSERT INTO merge_decision (source_id, norm_name, street_key, place_id) VALUES (%s, %s, %s, %s)
           ON CONFLICT (source_id, norm_name, street_key) DO UPDATE SET place_id = EXCLUDED.place_id""",
        (source_id, norm_name(fact.name), street_key(fact.address, city) or "", place_id),
    )
    conn.execute("UPDATE merge_queue SET resolved = true WHERE id = %s", (queue_id,))


def known_places(conn: Connection, city: City) -> list[Known]:
    rows = conn.execute("SELECT id, norm_name, street_key, kind FROM place WHERE city = %s ORDER BY id", (city.id,))
    return [Known(*row) for row in rows]


def add_fact(
    conn: Connection, source_id: int, published_on: date | None, fact: PlaceFact, place_id: int | None, city: City
) -> int:
    """Gắn dữ kiện vào place_id, hoặc tạo địa điểm mới nếu place_id là None."""
    details = (fact.address, street_key(fact.address, city), fact.indoor, fact.opening_hours)
    if place_id is None:
        place_id = conn.execute(
            """INSERT INTO place (city, name, norm_name, kind, address, street_key, indoor, opening_hours)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            (city.id, fact.name, norm_name(fact.name), fact.kind, *details),
        ).fetchone()[0]
    else:
        # Chỉ điền chỗ còn trống, không ghi đè điều đã có.
        conn.execute(
            """UPDATE place SET
                   address = CASE WHEN street_key IS NULL THEN COALESCE(%s, address) ELSE address END,
                   street_key = COALESCE(street_key, %s),
                   indoor = COALESCE(indoor, %s),
                   opening_hours = COALESCE(opening_hours, %s)
               WHERE id = %s""",
            (*details, place_id),
        )
    conn.execute(
        """INSERT INTO mention (place_id, source_id, own_business, quote) VALUES (%s, %s, %s, %s)
           ON CONFLICT (place_id, source_id) DO UPDATE
           SET own_business = mention.own_business OR EXCLUDED.own_business""",
        (place_id, source_id, fact.own_business, fact.quote),
    )
    for p in fact.prices:
        conn.execute(
            """INSERT INTO price (place_id, item, low, high, unit, day_type, origin, source_id, observed_on)
               VALUES (%s, %s, %s, %s, %s, %s, 'blog', %s, %s)""",
            (place_id, p.item, p.low, p.high, p.unit, p.day_type, source_id, published_on),
        )
    return place_id


def join_places(conn: Connection, keep: int, drop: int) -> None:
    """Dồn mọi thứ của nơi drop sang nơi keep rồi xóa drop. Điều đã có ở keep được giữ nguyên."""
    with conn.transaction():
        conn.execute(
            """INSERT INTO mention (place_id, source_id, own_business, quote)
               SELECT %s, source_id, own_business, quote FROM mention WHERE place_id = %s
               ON CONFLICT (place_id, source_id) DO UPDATE
               SET own_business = mention.own_business OR EXCLUDED.own_business""",
            (keep, drop),
        )
        conn.execute(
            """INSERT INTO crowd (place_id, daypart, day_type, level)
               SELECT %s, daypart, day_type, level FROM crowd WHERE place_id = %s ON CONFLICT DO NOTHING""",
            (keep, drop),
        )
        for table in ("price", "phone_check", "merge_decision"):
            conn.execute(f"UPDATE {table} SET place_id = %s WHERE place_id = %s", (keep, drop))
        # Tải lại bài cũ thì tên của drop vẫn phải về keep, nếu không nơi trùng lại hiện ra.
        conn.execute(
            """INSERT INTO merge_decision (source_id, norm_name, street_key, place_id)
               SELECT m.source_id, p.norm_name, k.street_key, %s
               FROM mention m JOIN place p ON p.id = m.place_id
               CROSS JOIN LATERAL (VALUES (''), (COALESCE(p.street_key, ''))) k(street_key)
               WHERE p.id = %s ON CONFLICT DO NOTHING""",
            (keep, drop),
        )
        conn.execute(
            "UPDATE merge_queue SET candidate_ids = array_replace(candidate_ids, %s, %s) WHERE NOT resolved",
            (drop, keep),
        )
        old = conn.execute(
            """DELETE FROM place WHERE id = %s
               RETURNING address, street_key, indoor, opening_hours, phone, lat, lng, google_place_id""",
            (drop,),
        ).fetchone()
        conn.execute(
            """UPDATE place SET
                   address = CASE WHEN street_key IS NULL THEN COALESCE(%s, address) ELSE address END,
                   street_key = COALESCE(street_key, %s), indoor = COALESCE(indoor, %s),
                   opening_hours = COALESCE(opening_hours, %s), phone = COALESCE(phone, %s),
                   lat = COALESCE(lat, %s), lng = COALESCE(lng, %s),
                   google_place_id = COALESCE(google_place_id, %s)
               WHERE id = %s""",
            (*old, keep),
        )


def fact_from_json(raw: dict) -> PlaceFact:
    prices = tuple(
        PriceFact(**(p | {"unit": Unit(p["unit"]), "day_type": DayType(p["day_type"])}))
        for p in raw["prices"]
    )
    return PlaceFact(**(raw | {"kind": Kind(raw["kind"]), "prices": prices}))


def load_sources(conn: Connection, place_id: int) -> list[SourceRef]:
    """Các bài nhắc tới địa điểm, kèm danh sách mọi nơi mà mỗi bài nhắc tới."""
    rows = conn.execute(
        """SELECT s.id, s.domain, s.shingles, s.published_on, s.sponsored OR m.own_business,
                  ARRAY(SELECT place_id FROM mention WHERE source_id = s.id)
           FROM mention m JOIN source s ON s.id = m.source_id
           WHERE m.place_id = %s ORDER BY s.id""",
        (place_id,),
    )
    return [
        SourceRef(id, domain, frozenset(shingle), frozenset(places), published, excluded)
        for id, domain, shingle, published, excluded, places in rows
    ]


def is_closed(conn: Connection, place_id: int) -> bool:
    """Lần gọi gần nhất có câu trả lời cho biết nơi này đã đóng cửa."""
    return _last_known_open(conn, place_id) is False


def _last_known_open(conn: Connection, place_id: int) -> bool | None:
    row = conn.execute(
        """SELECT still_open FROM phone_check WHERE place_id = %s AND still_open IS NOT NULL
           ORDER BY called_on DESC, id DESC LIMIT 1""",
        (place_id,),
    ).fetchone()
    return row[0] if row else None


def load_state(conn: Connection, place_id: int, today: date) -> PlaceState:
    kind, verdict, access_ok, risky, licence_ok = conn.execute(
        "SELECT kind, verdict, access_ok, risky, licence_ok FROM place WHERE id = %s", (place_id,)
    ).fetchone()
    sources = load_sources(conn, place_id)
    crowd = {r[0] for r in conn.execute("SELECT level FROM crowd WHERE place_id = %s", (place_id,))}
    return PlaceState(
        sources=len(independent_groups(sources)),
        verdict=Verdict(verdict),
        votes=(),  # phiếu của khách có từ phần 5
        phone_open=_last_known_open(conn, place_id) is True,
        recent_article=any(is_recent(s.published_on, today) for s in sources if not s.excluded),
        access_ok=access_ok,
        # Chỉ "hoạt động" mới bắt buộc phải xét; quán ăn chưa xét thì coi là không mạo hiểm.
        risky=False if risky is None and kind != Kind.ACTIVITY else risky,
        licence_ok=licence_ok,
        still_quiet=Crowd.QUIET in crowd and Crowd.BUSY not in crowd,
    )


def has_good_price(conn: Connection, place_id: int, today: date) -> bool:
    groups = independent_groups(load_sources(conn, place_id))
    group_of = {source_id: i for i, group in enumerate(groups) for source_id in group}
    rows = conn.execute("SELECT origin, observed_on, source_id FROM price WHERE place_id = %s", (place_id,))
    return price_is_good([(origin, day, group_of.get(source)) for origin, day, source in rows], today)
