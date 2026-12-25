# Data Foundation, PR 1: Restore, Backup and Decisions

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Rebuild the database from the public JSON and store human decisions and per-article facts apart from each other.

**Architecture:** `fact` (what an article says) and `decision` (what a person says, append-only) are the record. The columns in `place` stay as the
current value, so `export`, `report` and the trust rules need no change. Every human answer goes through `decisions.decide()`.

**Tech Stack:** Python 3.13, psycopg 3, Typer, Postgres 16.

**Spec:** `docs/superpowers/specs/2026-12-25-data-foundation-admin-design.md`

## Global Constraints

- Code, comments and test names in English; text shown to the user in Vietnamese.
- Place ids never change: shared links, `*-extra.json` and `*-google.json` use them.
- Phone numbers, private notes and article text never reach the public JSON or the repo.
- `raw_page` and `extraction` move to PR 2, together with the code that fills them.

## Review Focus

- Importing into a database that already has the city: refuse, change nothing.
- A place created after an import gets a new id, not a used one.
- `join` when both places have different human answers: ask, never pick silently.
- Opening an old database twice: its values are copied once.
- A failed `pg_dump` leaves no half-written file, and the password is not in the process list.

## Tasks

- [x] **1. Tables and `decide()`** (`schema.sql`, `decisions.py`, `db.py`, `tests/test_decisions.py`)
  - `decide(conn, place_id, field, value, basis, note=None)`: adds a row and updates the column in `place`; `None` returns to the article value.
  - `current(conn, place_id) -> dict[str, object]`: the decision in force for each field, without cancelled ones.
  - `add_fact` also writes `fact`; `save_page` replaces the facts of that article only.
  - `migrate` copies the values of an old database once, as facts without a source and decisions with basis `legacy`.
- [x] **2. Commands use decisions** (`cli.py`, `db.py`)
  - `review` and `phone` call `decide()`. `join` moves facts and decisions, and asks about each field where the two places disagree.
- [x] **3. `trip import`** (`restore.py`, `tests/test_restore.py`)
  - `restore(conn, data, city)` in one transaction; `differences(old, new) -> list[str]` compares a fresh export with the file.
  - Activities get `risky` from `why_not`; the command lists them for a person to check.
- [x] **4. `trip backup`** (`cli.py`, `.gitignore`, `README.md`)
- [x] **5. Check with real data:** import both cities, export, compare with `public/data/*.json`.
