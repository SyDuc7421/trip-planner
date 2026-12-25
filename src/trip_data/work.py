"""What a person should look at next, and everything known about one place. Used by the admin page."""

from datetime import date, timedelta

from psycopg import Connection
from psycopg.rows import dict_row

from . import db, decisions
from .cities import CITIES, City
from .facts import FACT_FIELDS, load_said, load_sources, rank, same_key
from .models import Kind
from .places_api import maps_link, maps_search
from .text import norm
from .trust import MIN_SOURCES, RECENT_DAYS, Level, level, suggestable

CHECKED_FIELDS = {"opening_hours": "giờ mở cửa", "address": "địa chỉ"}


def overview(conn: Connection, city: City, today: date) -> dict:
    """The work lists of a city. Places that are closed or rejected are left out."""
    lists: dict[str, list[dict]] = {"disputed": [], "call": [], "hours": [], "near": [], "risky": []}
    called = to_call = 0
    rows = conn.cursor(row_factory=dict_row).execute(
        """SELECT p.id, p.name, p.kind, p.opening_hours, p.risky,
                  (SELECT d.basis FROM decision d WHERE d.place_id = p.id AND d.field = 'risky' ORDER BY d.id DESC LIMIT 1)
                      AS risky_basis,
                  c.called_on, c.reached
           FROM place p
           LEFT JOIN LATERAL (SELECT called_on, reached FROM phone_check WHERE place_id = p.id
                              ORDER BY called_on DESC, id DESC LIMIT 1) c ON true
           WHERE p.city = %s ORDER BY p.id""",
        (city.id,),
    ).fetchall()
    for row in rows:
        state = db.load_state(conn, row["id"], today)
        if db.is_closed(conn, row["id"]) or level(state) is Level.REJECTED or state.access_ok is False:
            continue
        suggested = suggestable(state)[0]
        item = {"id": row["id"], "name": row["name"], "sources": state.sources, "note": row["opening_hours"] or "chưa có giờ"}
        if suggested and row["kind"] in (Kind.FOOD, Kind.CAFE):
            to_call += 1
            called += row["reached"] is True
            if not row["reached"]:
                tried = row["called_on"]
                lists["call"].append(item | ({"note": f"không gọi được ngày {_day(tried)}", "tried": True} if tried else {}))
        if suggested and not row["opening_hours"]:
            lists["hours"].append(item)
        if state.sources == MIN_SOURCES - 1:
            lists["near"].append(item)
        if row["kind"] == Kind.ACTIVITY and (row["risky"] is None or row["risky_basis"] == "legacy"):
            lists["risky"].append(item | {"note": "chưa xét" if row["risky"] is None else "cờ mạo hiểm là suy ra"})
        if reasons := to_recheck(conn, row["id"], today):
            lists["disputed"].append(item | {"note": "; ".join(reasons)})
    for items in lists.values():
        items.sort(key=lambda x: (x.get("tried", False), -x["sources"], x["id"]))
    return {
        "city": city.id,
        "called": called,
        "to_call": to_call,
        "merges": len(db.waiting_merges(conn, city)),
        "lists": lists,
    }


def to_recheck(conn: Connection, place_id: int, today: date) -> list[str]:
    """Why a person should look again: articles disagree, or a decision may be out of date."""
    city = CITIES[conn.execute("SELECT city FROM place WHERE id = %s", (place_id,)).fetchone()[0]]
    decided = {row["field"]: row for row in _in_force(conn, place_id)}
    sources = load_sources(conn, place_id)
    published = {s.id: s.published_on for s in sources if not s.excluded}
    reasons = []
    for field, said in load_said(conn, place_id, tuple(CHECKED_FIELDS)).items():
        label = CHECKED_FIELDS[field]
        if (row := decided.get(field)) is None:
            if len([g for g in rank(said, sources, today) if g[0].source_id is not None]) > 1:
                reasons.append(f"các bài ghi {label} khác nhau")
            continue
        key = same_key(field, row["value"], city)
        if any(s.key != key and (day := published.get(s.source_id)) and day > row["day"] for s in said):
            reasons.append(f"bài mới ghi {label} khác điều đã xác nhận")
        elif field == "opening_hours" and today - row["day"] > timedelta(days=RECENT_DAYS):
            reasons.append(f"{label} xác nhận đã quá 6 tháng")
    return reasons


def _in_force(conn: Connection, place_id: int) -> list[dict]:
    rows = conn.cursor(row_factory=dict_row).execute(
        """SELECT DISTINCT ON (field) field, value, basis, note, decided_at::date AS day
           FROM decision WHERE place_id = %s ORDER BY field, id DESC""",
        (place_id,),
    )
    return [row for row in rows if row["value"] is not None]


def search(conn: Connection, city: City, text: str) -> list[dict]:
    """Any place by name, also the closed and rejected ones."""
    words = norm(text).split()
    rows = conn.execute("SELECT id, name, address FROM place WHERE city = %s ORDER BY id", (city.id,))
    found = [{"id": id, "name": name, "note": address or ""} for id, name, address in rows if all(w in norm(name) for w in words)]
    return found[:30] if words else []


def place_detail(conn: Connection, place_id: int, today: date) -> dict | None:
    cursor = conn.cursor(row_factory=dict_row)
    place = cursor.execute(
        """SELECT id, city, name, kind, address, opening_hours, indoor, phone, verdict, access_ok, risky, licence_ok,
                  google_place_id FROM place WHERE id = %s""",
        (place_id,),
    ).fetchone()
    if place is None:
        return None
    city = CITIES[place["city"]]
    state = db.load_state(conn, place_id, today)
    suggested, why_not = suggestable(state)
    refs = load_sources(conn, place_id)
    counted = {s.id for s in refs if not s.excluded}
    sources = cursor.execute(
        """SELECT s.id, s.title, s.url, s.domain, s.published_on, m.quote FROM mention m JOIN source s ON s.id = m.source_id
           WHERE m.place_id = %s ORDER BY s.published_on DESC NULLS LAST, s.id""",
        (place_id,),
    ).fetchall()
    by_id = {s["id"]: s for s in sources}
    google_id = place.pop("google_place_id")
    return place | {
        "maps": maps_link(google_id) if google_id else maps_search(place["name"], place["address"], city),
        "source_count": state.sources,
        "closed": db.is_closed(conn, place_id),
        "suggest": suggested,
        "why_not": why_not,
        "recheck": to_recheck(conn, place_id, today),
        "decided": {
            row["field"]: {"value": row["value"], "basis": row["basis"], "note": row["note"], "on": row["day"]}
            for row in _in_force(conn, place_id)
        },
        "options": {
            field: [
                {"value": group[0].value, "said_by": [
                    {k: by_id[s.source_id][k] for k in ("domain", "url", "published_on")} for s in group if s.source_id in by_id
                ]}
                for group in rank(said, refs, today)
            ]
            for field, said in load_said(conn, place_id, FACT_FIELDS).items()
        },
        "sources": [s | {"counted": s["id"] in counted} for s in sources],
        "prices": cursor.execute(
            """SELECT p.id, p.item, p.low, p.high, p.unit, p.day_type, p.origin, p.observed_on, s.domain
               FROM price p LEFT JOIN source s ON s.id = p.source_id
               WHERE p.place_id = %s ORDER BY p.origin = 'blog', p.observed_on DESC NULLS LAST, p.id""",
            (place_id,),
        ).fetchall(),
        "calls": cursor.execute(
            "SELECT id, called_on, reached, still_open, note FROM phone_check WHERE place_id = %s ORDER BY called_on DESC, id DESC",
            (place_id,),
        ).fetchall(),
        "history": cursor.execute(
            """SELECT id, field, value, basis, note, decided_at::date AS on,
                      id = max(id) OVER (PARTITION BY field) AS latest
               FROM decision WHERE place_id = %s ORDER BY id DESC""",
            (place_id,),
        ).fetchall(),
    }


def undo(conn: Connection, place_id: int, field: str) -> bool:
    """Puts the previous answer of a field back in force."""
    rows = conn.execute(
        "SELECT value, basis, note FROM decision WHERE place_id = %s AND field = %s ORDER BY id DESC LIMIT 2", (place_id, field)
    ).fetchall()
    if not rows:
        return False
    value, basis, note = rows[1] if len(rows) == 2 else (None, rows[0][1], None)
    decisions.decide(conn, place_id, field, value, basis, note)
    return True


def waiting_merges(conn: Connection, city: City) -> list[dict]:
    """Suspected duplicates with the places they may be."""
    result = []
    for queue_id, _, fact, saved, url, day in db.waiting_merges(conn, city):
        places = conn.cursor(row_factory=dict_row).execute(
            """SELECT p.id, p.name, p.kind, p.address, p.opening_hours,
                      (SELECT count(*) FROM mention m WHERE m.place_id = p.id) AS mentions
               FROM place p WHERE p.id = ANY(%s) ORDER BY p.id""",
            (db.merge_candidates(conn, fact, saved, city),),
        ).fetchall()
        result.append({
            "id": queue_id, "name": fact.name, "kind": fact.kind, "address": fact.address, "opening_hours": fact.opening_hours,
            "quote": fact.quote, "url": url, "published_on": day, "candidates": places,
        })
    return result


def _day(day: date) -> str:
    return f"{day:%d/%m/%Y}"
