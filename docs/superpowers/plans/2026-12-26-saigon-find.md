# Sài Gòn Find Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Sài Gòn as a third city that only offers "Tìm một chỗ" and "Gần tôi".

**Architecture:** `sheet.py` reads the food tour sheet and the Google Maps scan and writes the same JSON shape as the other cities, without a
database. The web gets a city file with `planner: false` in `cities/index.js`, which hides everything about itineraries.

**Tech Stack:** Python 3.13, Typer, Playwright, plain JS modules, `node --test`.

**Spec:** [2026-12-26-saigon-find-design.md](../specs/2026-12-26-saigon-find-design.md)

## Global Constraints

- Shown name "Sài Gòn", id `saigon`. English "Saigon".
- No ratings published. Drop places closed for good or rated under 4.0.
- `opening_hours` only when both ends are known.
- Code, tests and commits in English; text for visitors in Vietnamese with English in `en.js`.

## Review Focus

- "18h-hết" must not show as open until midnight.
- "00:01-02:00 | 16:00-23:59" is one evening, 16:00 to 02:00.
- A page with the same name at another address must not give a distance.
- An itinerary link with `?city=saigon` must not break.
- Dalat and Nha Trang pages must not change, apart from the new city link.

## Tasks

- [ ] **1. Read the sheet** (`src/trip_data/sheet.py`, `cities.py`, `seeds/saigon-sheet.csv`, `tests/test_sheet.py`):
  `parse_hours(text) -> str | None`, `parse_price(text) -> tuple[int, int] | None`, `read(path) -> list[Row]`.
- [ ] **2. Scan** (`cli.py`): `trip --city saigon sheet --scan` appends to `candidates/saigon-links.csv` and resumes; `trip scout --out` for cafes and sights.
- [ ] **3. Build** (`sheet.py`, `cli.py`): `trip --city saigon sheet` writes `saigon.json`, `saigon-google.json`; `trip geo` writes `saigon-geo.json`.
- [ ] **4. Web** (`cities/index.js`, `cities/saigon.js`, `page.js`, `app.js`, `find.js`, `planner.js`, `en.js`, `scripts/pages.js`, `tests/web/saigon.test.js`).
- [ ] **5. Checks and docs**: all tests, browser, README, regenerate pages.
