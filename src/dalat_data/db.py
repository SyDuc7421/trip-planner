"""Đọc và ghi Postgres."""

from dataclasses import asdict
from datetime import date
from importlib.resources import files

import psycopg
from psycopg import Connection
from psycopg.types.json import Jsonb

from .models import DayType, Kind, Page, PageFacts, PlaceFact, PriceFact, Unit
from .resolve import Known, match
from .text import norm_name, street_key
from .trust import shingles


def connect(url: str) -> Connection:
    return psycopg.connect(url)


def migrate(conn: Connection) -> None:
    conn.execute(files("dalat_data").joinpath("schema.sql").read_text("utf-8"))
    conn.commit()


def save_page(conn: Connection, page: Page, facts: PageFacts) -> None:
    """Lưu dữ kiện của một bài. Crawl lại cùng link thì thay dữ kiện cũ của link đó."""
    with conn.transaction():
        source_id = conn.execute(
            """INSERT INTO source (url, domain, title, published_on, sponsored, shingles)
               VALUES (%s, %s, %s, %s, %s, %s)
               ON CONFLICT (url) DO UPDATE SET
                   domain = EXCLUDED.domain, title = EXCLUDED.title,
                   published_on = EXCLUDED.published_on, sponsored = EXCLUDED.sponsored,
                   shingles = EXCLUDED.shingles, fetched_at = now()
               RETURNING id""",
            (page.url, page.domain, page.title, page.published_on, facts.sponsored,
             sorted(shingles(page.text))),
        ).fetchone()[0]
        for table in ("mention", "price", "merge_queue"):
            conn.execute(f"DELETE FROM {table} WHERE source_id = %s", (source_id,))
        for fact in facts.places:
            found = match(fact, known_places(conn))
            if found.action == "ask":
                conn.execute(
                    "INSERT INTO merge_queue (source_id, fact, candidate_ids) VALUES (%s, %s, %s)",
                    (source_id, Jsonb(asdict(fact)), list(found.ids)),
                )
            else:
                place_id = found.ids[0] if found.ids else None
                add_fact(conn, source_id, page.published_on, fact, place_id)
    conn.commit()


def known_places(conn: Connection) -> list[Known]:
    return [Known(*row) for row in conn.execute("SELECT id, norm_name, street_key FROM place ORDER BY id")]


def add_fact(
    conn: Connection, source_id: int, published_on: date | None, fact: PlaceFact, place_id: int | None
) -> int:
    """Gắn dữ kiện vào place_id, hoặc tạo địa điểm mới nếu place_id là None."""
    details = (fact.address, street_key(fact.address), fact.indoor, fact.opening_hours)
    if place_id is None:
        place_id = conn.execute(
            """INSERT INTO place (name, norm_name, kind, address, street_key, indoor, opening_hours)
               VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            (fact.name, norm_name(fact.name), fact.kind, *details),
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


def fact_from_json(raw: dict) -> PlaceFact:
    prices = tuple(
        PriceFact(**(p | {"unit": Unit(p["unit"]), "day_type": DayType(p["day_type"])}))
        for p in raw["prices"]
    )
    return PlaceFact(**(raw | {"kind": Kind(raw["kind"]), "prices": prices}))
