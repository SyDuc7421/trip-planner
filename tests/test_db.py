import psycopg
import pytest

from trip_data.db import migrate

TABLES = {"source", "place", "mention", "price", "phone_check", "crowd", "merge_queue", "merge_decision", "google_candidate",
          "fact", "decision", "raw_page", "extraction", "data_migration"}


def add_place(conn):
    return conn.execute(
        "INSERT INTO place (city, name, norm_name, kind) VALUES ('dalat', 'A', 'a', 'food') RETURNING id"
    ).fetchone()[0]


def test_all_tables_exist(conn):
    rows = conn.execute("SELECT tablename FROM pg_tables WHERE schemaname = current_schema()")
    assert {r[0] for r in rows} == TABLES


def test_migrate_twice_is_safe(conn):
    pid = add_place(conn)
    migrate(conn)
    assert conn.execute("SELECT id FROM place").fetchone()[0] == pid


def test_price_rejects_high_below_low(conn):
    pid = add_place(conn)
    with pytest.raises(psycopg.errors.CheckViolation):
        conn.execute(
            "INSERT INTO price (place_id, item, low, high, unit, day_type, origin, observed_on)"
            " VALUES (%s, 'x', 40000, 25000, 'item', 'unknown', 'phone', '2026-12-01')",
            (pid,),
        )


def test_new_place_is_unreviewed_and_unknown(conn):
    add_place(conn)
    row = conn.execute("SELECT verdict, access_ok, licence_ok, risky FROM place").fetchone()
    assert row == ("unreviewed", None, None, None)
