# Plan: Sài Gòn food

Constraints: tests first; no new dependency; no paid API; no push.

- [x] `scout.py`: category, address, closed places, stop at the end of the list. Check: `tests/test_scout.py`
- [x] `seeds/saigon-food-keywords.txt`, run `trip scout` in the background
- [x] `food.py`: dishes from category and name. Check: `tests/test_food.py`
- [x] `sheet.py`, `cli.py`: publish food, skip sheet duplicates. Check: `tests/test_sheet.py`
- [x] `saigon.js`, `en.js`: filters. Check: `tests/web/saigon.test.js`
- [x] Review the scan by hand, `trip sheet`, `npm run pages`
- [ ] `trip sheet --details`: 79 of about 2,400 new places read on 2026-12-28, then Google asked for a CAPTCHA. One tab at a time only: three tabs led to the block
- [x] README, both suites, browser check in both languages
