"""What people decided, kept apart from what articles say. Crawling again never changes a decision."""

from collections.abc import Iterable
from datetime import date, datetime
from typing import Literal

from psycopg import Connection
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .facts import FACT_FIELDS, from_articles, put

Basis = Literal["phone", "visit", "official", "research", "legacy"]
# Fields with a column in place, which holds the value in force.
COLUMNS = (*FACT_FIELDS, "phone", "verdict", "access_ok", "risky", "licence_ok")


def decide(
    conn: Connection, place_id: int, field: str, value: object, basis: Basis, note: str | None = None, at: datetime | None = None
) -> None:
    """Records an answer and puts it in force. None cancels the earlier answer. at: when it was given, if not now."""
    conn.execute(
        """INSERT INTO decision (place_id, field, value, basis, note, decided_at)
           VALUES (%s, %s, %s, %s, %s, COALESCE(%s::timestamptz, now()))""",
        (place_id, field, None if value is None else Jsonb(value), basis, note, at),
    )
    if field == "verdict":
        conn.execute("UPDATE place SET verdict_note = %s WHERE id = %s", (note, place_id))
    apply(conn, place_id, field, value)


def current(conn: Connection, place_id: int) -> dict[str, object]:
    """The decision in force for each field."""
    return {field: row["value"] for field, row in in_force(conn, place_id).items()}


def in_force(conn: Connection, place_id: int) -> dict[str, dict]:
    """Like current(), with the basis, note and day of each decision."""
    rows = conn.cursor(row_factory=dict_row).execute(
        """SELECT DISTINCT ON (field) field, value, basis, note, decided_at::date AS day
           FROM decision WHERE place_id = %s ORDER BY field, id DESC""",
        (place_id,),
    )
    return {row["field"]: row for row in rows if row["value"] is not None}


def origin(conn: Connection, place_id: int, field: str, value: object) -> tuple[Basis, str | None, datetime | None]:
    """Basis, note and time of the latest decision with this value."""
    row = conn.execute(
        "SELECT basis, note, decided_at FROM decision WHERE place_id = %s AND field = %s AND value = %s ORDER BY id DESC LIMIT 1",
        (place_id, field, Jsonb(value)),
    ).fetchone()
    return row or ("research", None, None)


def apply(conn: Connection, place_id: int, field: str, value: object) -> None:
    """Updates the column in place. Without a decision it goes back to what the articles say."""
    if field not in COLUMNS:
        return
    if value is None and field == "verdict":
        value = "unreviewed"
    elif value is None and field in FACT_FIELDS:
        value = from_articles(conn, place_id, date.today(), (field,))[field]
    put(conn, place_id, field, value)


def refresh(conn: Connection, place_ids: Iterable[int], today: date) -> int:
    """Recalculates the values nobody decided. Returns how many places changed."""
    changed = 0
    for place_id in place_ids:
        decided = current(conn, place_id)
        fields = [f for f in FACT_FIELDS if f not in decided]
        if not fields:
            continue
        old = conn.execute(f"SELECT {', '.join(fields)} FROM place WHERE id = %s", (place_id,)).fetchone()
        new = from_articles(conn, place_id, today, fields)
        different = [f for f, value in zip(fields, old, strict=True) if new[f] != value]
        for field in different:
            put(conn, place_id, field, new[field])
        changed += bool(different)
    return changed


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
