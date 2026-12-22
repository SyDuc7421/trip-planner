"""Đọc và ghi Postgres."""

from importlib.resources import files

import psycopg
from psycopg import Connection


def connect(url: str) -> Connection:
    return psycopg.connect(url)


def migrate(conn: Connection) -> None:
    conn.execute(files("dalat_data").joinpath("schema.sql").read_text("utf-8"))
    conn.commit()
