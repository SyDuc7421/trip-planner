"""Rebuilds the database from the exported JSON, for when no backup is left."""

from datetime import datetime

from psycopg import Connection
from psycopg.types.json import Jsonb

from .cities import City
from .decisions import decide
from .facts import FACT_FIELDS
from .models import Kind
from .text import norm_name, street_key
from .trust import NO_LICENCE, NOT_ASSESSED


class RestoreError(Exception):
    """The file cannot be restored into this database."""


def restore(conn: Connection, data: dict, city: City) -> None:
    """Keeps place ids. Quotes, article fingerprints and duplicate answers are not in the file."""
    if data["city"] != city.id:
        raise RestoreError(f"File này là của {data['city']}, không phải {city.id}.")
    if conn.execute("SELECT 1 FROM place WHERE city = %s LIMIT 1", (city.id,)).fetchone():
        raise RestoreError(f"{city.name} đã có dữ liệu trong database nên không dựng lại.")
    with conn.transaction():
        sources = {
            s["url"]: _add_source(conn, s, data["exported_on"], city) for p in data["places"] for s in p["sources"]
        }
        for p in data["places"]:
            _add_place(conn, p, sources, data["exported_on"], city)
        conn.execute("SELECT setval(pg_get_serial_sequence('place', 'id'), (SELECT max(id) FROM place))")
    conn.commit()


def _add_source(conn: Connection, s: dict, exported_on: str, city: City) -> int:
    return conn.execute(
        """INSERT INTO source (city, url, domain, title, published_on, fetched_at) VALUES (%s, %s, %s, %s, %s, %s)
           ON CONFLICT (city, url) DO UPDATE SET url = EXCLUDED.url RETURNING id""",
        (city.id, s["url"], s["domain"], s["title"], s["published_on"], exported_on),
    ).fetchone()[0]


def _add_place(conn: Connection, p: dict, sources: dict[str, int], exported_on: str, city: City) -> None:
    conn.execute(
        """INSERT INTO place (id, city, name, norm_name, kind, address, street_key, indoor, opening_hours, lat, lng, google_place_id)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
        (p["id"], city.id, p["name"], norm_name(p["name"]), p["kind"], p["address"], street_key(p["address"], city),
         p["indoor"], p["opening_hours"], p["lat"], p["lng"], p["google_place_id"]),
    )
    confirmed = p.get("confirmed", {})
    for field, by in confirmed.items():
        decide(conn, p["id"], field, p[field], by["basis"], at=_noon(by["on"]))
    if pick := p.get("recommended"):
        decide(conn, p["id"], "recommended", pick["reason"], pick["basis"], at=_noon(pick["on"]))
    for field in FACT_FIELDS:
        if p[field] is not None and field not in confirmed:  # the file does not say what articles wrote instead
            conn.execute("INSERT INTO fact (place_id, field, value) VALUES (%s, %s, %s)", (p["id"], field, Jsonb(p[field])))
    for s in p["sources"]:
        # The file does not say why a source is not counted; own_business has the same effect for this place alone.
        conn.execute(
            "INSERT INTO mention (place_id, source_id, own_business, quote) VALUES (%s, %s, %s, '')",
            (p["id"], sources[s["url"]], not s["counted"]),
        )
    for x in p["prices"]:
        conn.execute(
            """INSERT INTO price (place_id, item, low, high, unit, day_type, origin, source_id, observed_on)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (p["id"], x["item"], x["low"], x["high"], x["unit"], x["day_type"], x["origin"],
             _price_source(x, p["sources"], sources), x["observed_on"]),
        )
    if p["called_on"]:
        conn.execute(
            "INSERT INTO phone_check (place_id, called_on, reached, note) VALUES (%s, %s, true, 'dựng lại từ JSON')",
            (p["id"], p["called_on"]),
        )
    if p["reviewed"]:
        decide(conn, p["id"], "verdict", "normal", "legacy")
    if p["why_not"] == NO_LICENCE:
        decide(conn, p["id"], "risky", True, "legacy")
    elif p["kind"] == Kind.ACTIVITY and p["why_not"] != NOT_ASSESSED:
        decide(conn, p["id"], "risky", False, "legacy")


def _noon(day: str) -> datetime:
    """The middle of the day, so another time zone still shows the same date."""
    return datetime.fromisoformat(f"{day}T12:00")


def _price_source(price: dict, listed: list[dict], sources: dict[str, int]) -> int | None:
    """The file only has the site and date of a price; two articles can share both, then the first one is used."""
    if price["origin"] != "blog":
        return None
    for s in listed:
        if (s["domain"], s["published_on"]) == (price["domain"], price["observed_on"]):
            return sources[s["url"]]
    raise RestoreError(f"Giá {price['item']} không có bài nguồn trong file.")


def differences(old: dict, new: dict) -> list[str]:
    """Every value that a new export would change. The order of sources and prices does not count."""
    before, after = ({p["id"]: p for p in d["places"]} for d in (old, new))
    lines = [f"{before[i]['name']} ({i}): không còn được xuất" for i in before.keys() - after.keys()]
    lines += [f"{after[i]['name']} ({i}): mới xuất hiện" for i in after.keys() - before.keys()]
    for i in sorted(before.keys() & after.keys()):
        for key in before[i] | after[i]:
            value, other = before[i].get(key), after[i].get(key)
            if _unordered(value) != _unordered(other):
                shown = "" if isinstance(value, list) else f" {value} → {other}"
                lines.append(f"{before[i]['name']} ({i}): {key}{shown}")
    return lines


def _unordered(value: object) -> object:
    return sorted(value, key=repr) if isinstance(value, list) else value
