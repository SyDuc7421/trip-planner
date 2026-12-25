"""What people decided, kept apart from what articles say. Crawling again never changes a decision."""

from typing import Literal

from psycopg import Connection
from psycopg.types.json import Jsonb

from .cities import CITIES
from .text import street_key

Basis = Literal["phone", "visit", "official", "research", "legacy"]
FACT_FIELDS = ("address", "opening_hours", "indoor")
# Fields with a column in place, which holds the value in force.
COLUMNS = (*FACT_FIELDS, "phone", "verdict", "access_ok", "risky", "licence_ok")


def decide(conn: Connection, place_id: int, field: str, value: object, basis: Basis, note: str | None = None) -> None:
    """Records an answer and puts it in force. None cancels the earlier answer."""
    conn.execute(
        "INSERT INTO decision (place_id, field, value, basis, note) VALUES (%s, %s, %s, %s, %s)",
        (place_id, field, None if value is None else Jsonb(value), basis, note),
    )
    if field == "verdict":
        conn.execute("UPDATE place SET verdict_note = %s WHERE id = %s", (note, place_id))
    apply(conn, place_id, field, value)


def current(conn: Connection, place_id: int) -> dict[str, object]:
    """The decision in force for each field."""
    rows = conn.execute(
        "SELECT DISTINCT ON (field) field, value FROM decision WHERE place_id = %s ORDER BY field, id DESC", (place_id,)
    )
    return {field: value for field, value in rows if value is not None}


def origin(conn: Connection, place_id: int, field: str, value: object) -> tuple[Basis, str | None]:
    """Basis and note of the latest decision with this value."""
    row = conn.execute(
        "SELECT basis, note FROM decision WHERE place_id = %s AND field = %s AND value = %s ORDER BY id DESC LIMIT 1",
        (place_id, field, Jsonb(value)),
    ).fetchone()
    return row or ("research", None)


def apply(conn: Connection, place_id: int, field: str, value: object) -> None:
    """Updates the column in place. Without a decision it goes back to what the articles say."""
    if field not in COLUMNS:
        return
    if value is None:
        value = "unreviewed" if field == "verdict" else _from_articles(conn, place_id, field)
    conn.execute(f"UPDATE place SET {field} = %s WHERE id = %s", (value, place_id))
    if field == "address":
        city = conn.execute("SELECT city FROM place WHERE id = %s", (place_id,)).fetchone()[0]
        conn.execute("UPDATE place SET street_key = %s WHERE id = %s", (street_key(value, CITIES[city]), place_id))


def _from_articles(conn: Connection, place_id: int, field: str) -> object:
    row = conn.execute(
        "SELECT value FROM fact WHERE place_id = %s AND field = %s ORDER BY source_id NULLS FIRST LIMIT 1", (place_id, field)
    ).fetchone()
    return row[0] if row else None


def copy_old_values(conn: Connection) -> None:
    """Databases made before these tables only have the columns in place. Copies them once."""
    if not conn.execute(
        "INSERT INTO data_migration (name) VALUES ('decisions') ON CONFLICT DO NOTHING RETURNING 1"
    ).fetchone():
        return
    for field in FACT_FIELDS:
        conn.execute(
            f"""INSERT INTO fact (place_id, field, value) SELECT id, '{field}', to_jsonb({field}) FROM place
                WHERE {field} IS NOT NULL"""
        )
    for field in COLUMNS[len(FACT_FIELDS) :]:
        note, skip = ("verdict_note", "AND verdict <> 'unreviewed'") if field == "verdict" else ("NULL", "")
        conn.execute(
            f"""INSERT INTO decision (place_id, field, value, basis, note)
                SELECT id, '{field}', to_jsonb({field}), 'legacy', {note} FROM place WHERE {field} IS NOT NULL {skip}"""
        )
