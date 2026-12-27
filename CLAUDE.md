# CLAUDE.md

Trip planning web app for Đà Lạt and Nha Trang, plus place search for Sài Gòn. `README.md` (Vietnamese) is the full reference; read the section you need.

## Layout

- `src/trip_data/`: the `trip` CLI that collects, reviews and exports data to Postgres and JSON.
- `public/`: static site, plain JS modules, no build step and no third-party libraries. City settings are in `public/cities/`.
- `public/data/`: published JSON. `trip export` writes `<city>.json`; `<city>-extra.json` is edited by hand.
- `api/feedback.js`: Vercel Function, the only code that uses `package.json` dependencies.
- `tests/`: Python tests. `tests/web/`: site tests.

## Commands

```bash
uv sync --extra admin
TEST_DATABASE_URL=postgresql:///dalat_test uv run --extra admin pytest   # without the variable, database tests are skipped
npm test                                                                 # site tests, Node 22+
npm run pages                                                            # regenerate pages
```

Run both test suites before reporting work as done, and say so if database tests were skipped.

## Rules

- Code, tests and commits are in English. Visitor text is in Vietnamese, with its English version in `public/en.js`.
- After an export or a planner change, run `npm run pages` and commit the result.
- When adding a file to `public/` or a city, add it to `SHELL` in `public/sw.js`.
- Do not run `pytest -m live`, `trip crawl` or `trip discover` without asking: they call paid APIs.
- Never commit `.env`, `backups/` or `candidates/`.
- New specs and plans go in `.scaffold/<slug>/spec.md` and `plan.md`. Older ones are in `docs/superpowers/`.
