"""Exports one city's data to static JSON for the web. The file is public."""

from datetime import date

from psycopg import Connection
from psycopg.rows import dict_row

from .cities import City
from .db import has_good_price, is_closed, load_state
from .decisions import in_force, refresh
from .facts import FACT_FIELDS, load_sources
from .trust import Level, is_private, level, suggestable


def build_export(conn: Connection, today: date, city: City) -> tuple[dict, int]:
    """Returns the data and how many little-known places were held back, since those stay off the public list."""
    # Articles age, so the best value can change without a new crawl.
    ids = [id for (id,) in conn.execute("SELECT id FROM place WHERE city = %s", (city.id,))]
    refresh(conn, ids, today)
    places, hidden = [], 0
    rows = conn.cursor(row_factory=dict_row).execute(
        """SELECT id, name, kind, address, opening_hours, indoor, lat, lng, google_place_id, access_ok,
                  verdict <> 'unreviewed' AS reviewed,
                  (SELECT max(called_on) FROM phone_check c WHERE c.place_id = p.id AND c.reached) AS called_on
           FROM place p WHERE city = %s ORDER BY id""",
        (city.id,),
    ).fetchall()
    for row in rows:
        place_id = row["id"]
        state = load_state(conn, place_id, today)
        if is_closed(conn, place_id) or level(state) is Level.REJECTED or row.pop("access_ok") is False:
            continue
        if is_private(state):
            hidden += 1
            continue
        suggest, why_not = suggestable(state)
        places.append(
            row
            | {
                "called_on": _iso(row["called_on"]),
                "level": level(state),
                "source_count": state.sources,
                "suggest": suggest,
                "why_not": why_not,
                "price_good": has_good_price(conn, place_id, today),
                "sources": _sources(conn, place_id),
                "prices": _prices(conn, place_id),
            }
            | _said_by_people(conn, place_id)
        )
    return {"city": city.id, "exported_on": today.isoformat(), "places": places}, hidden


def _said_by_people(conn: Connection, place_id: int) -> dict:
    """The recommendation, and which values a person confirmed. Left out when there are none. Notes stay private."""
    decided = in_force(conn, place_id)
    result = {}
    if pick := decided.get("recommended"):
        result["recommended"] = {"reason": pick["value"], "basis": pick["basis"], "on": _iso(pick["day"])}
    confirmed = {
        field: {"basis": decided[field]["basis"], "on": _iso(decided[field]["day"])}
        for field in FACT_FIELDS
        if field in decided and decided[field]["basis"] != "legacy"
    }
    return result | ({"confirmed": confirmed} if confirmed else {})


def _iso(day: date | None) -> str | None:
    return day and day.isoformat()


def _sources(conn: Connection, place_id: int) -> list[dict]:
    excluded = {s.id: s.excluded for s in load_sources(conn, place_id)}
    rows = conn.execute(
        """SELECT s.id, s.title, s.domain, s.url, s.published_on FROM mention m JOIN source s ON s.id = m.source_id
           WHERE m.place_id = %s ORDER BY s.published_on DESC NULLS LAST, s.id""",
        (place_id,),
    )
    return [
        {"title": title, "domain": domain, "url": url, "published_on": _iso(day), "counted": not excluded[id]}
        for id, title, domain, url, day in rows
    ]


def _prices(conn: Connection, place_id: int) -> list[dict]:
    rows = conn.cursor(row_factory=dict_row).execute(
        """SELECT item, low, high, unit, day_type, observed_on, origin, s.domain
           FROM price LEFT JOIN source s ON s.id = price.source_id
           WHERE place_id = %s ORDER BY observed_on DESC NULLS LAST, price.id""",
        (place_id,),
    )
    return [row | {"observed_on": _iso(row["observed_on"])} for row in rows]
