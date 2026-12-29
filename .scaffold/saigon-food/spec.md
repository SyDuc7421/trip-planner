# Sài Gòn: more places to eat and more dish filters

2026-12-28. Status: approved by the user.

## Intent

The food list only holds the 370 places of the sheet, and dishes such as Thai, Italian or lẩu gà lá é have next to none. Find more places and let visitors filter by those dishes.

**Not in scope:** the itinerary planner, articles as sources, paid APIs, publishing ratings.
**Must not happen:** a place shown under a dish it does not serve; a sheet place listed twice.

## Approaches

| Approach | Trade-off |
|---|---|
| **Scan Google Maps with Chrome, like cafes and sights (chosen)** | Free, reuses the pipeline; slow, may hit a CAPTCHA |
| Places API | Faster, but paid |
| Only add filters | No new places; the sheet has one lẩu gà lá é place |

A probe of 5 keywords took 99 s and found 156 new places with at least 4.0 stars and 100 reviews.

## Design

- `seeds/saigon-food-keywords.txt`: common dishes per district, rare ones citywide.
- `trip scout` also reads the category and street address of each result, and drops places closed for good.
- `food.py` names the dishes from the Google category or the place name, never from the keyword: "nhà hàng Thái" also returns "Bún Quậy Thái Thị Nhạn". No known dish: left out.
- Same thresholds as cafes (4.0 stars, 100 reviews). A place at the address of a sheet place with a shared name word is a duplicate.
- Addresses stay in `candidates/`, they are not published. Hours are read by `trip sheet --details` as before.
- New filters: Thai, Italian, Korean, Japanese, Chinese, Indian, Western; hotpot by type (beef, gà lá é, Thai, seafood); cơm tấm, bún đậu, fried chicken and burgers.
- The district comes from the position and the boundaries of before July 2025 (OpenStreetMap, ODbL), not from the nearest sheet places. Quận 12 and Hóc Môn share a new filter.
- A place with the name of a sheet place less than 100 m away is a duplicate.
