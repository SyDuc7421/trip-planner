"""Thresholds that can be tuned by hand."""

# Candidate thresholds for `trip scout`: (minimum reviews, minimum rating).
# Sorted from most to fewest reviews; the first row a place qualifies for applies. Below the last row it is rejected.
SCOUT_TIERS: tuple[tuple[int, float], ...] = (
    (101, 4.0),  # over 100 reviews: 4 stars or more
    (20, 4.5),  # 20 to 100 reviews: 4.5 stars or more
)

# USD per million tokens (input, output), read on 2026-12-25 from https://platform.claude.com/docs/en/about-claude/pricing
# Only used to show what a run costs. Prompts over 100,000 tokens cost more on Haiku 5.5; articles are far shorter.
MODEL_PRICES: dict[str, tuple[float, float]] = {
    "claude-opus-5-6": (4, 20),
    "claude-sonnet-5-6": (2, 10),
    "claude-haiku-5-5": (0.10, 0.50),
}
