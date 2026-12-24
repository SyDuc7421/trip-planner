"""Thresholds that can be tuned by hand."""

# Candidate thresholds for `trip scout`: (minimum reviews, minimum rating).
# Sorted from most to fewest reviews; the first row a place qualifies for applies. Below the last row it is rejected.
SCOUT_TIERS: tuple[tuple[int, float], ...] = (
    (101, 4.0),  # over 100 reviews: 4 stars or more
    (20, 4.5),  # 20 to 100 reviews: 4.5 stars or more
)
