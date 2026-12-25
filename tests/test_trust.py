from datetime import date, timedelta

import pytest

from trip_data.models import Verdict
from trip_data.trust import (
    Level, PlaceState, SourceRef, Vote, independent_groups, is_little_known,
    is_private, level, price_is_good, score, shingles, suggestable,
)

TODAY = date(2026, 12, 22)


def trips(*vals):
    return tuple(Vote(i, v, False) for i, v in enumerate(vals))


def state(**kw):
    base = dict(sources=3, verdict=Verdict.UNREVIEWED, votes=(), phone_open=False, recent_article=False,
                access_ok=None, risky=False, licence_ok=None, still_quiet=False)
    return PlaceState(**(base | kw))


def hidden(**kw):
    """A place that meets every condition of the "Ít người biết" label."""
    return state(**(dict(sources=1, verdict=Verdict.NORMAL, phone_open=True, access_ok=True) | kw))


def src(id, domain, text="", places=(), excluded=False):
    return SourceRef(id, domain, shingles(text), frozenset(places), TODAY, excluded)


# --- scores ---

def test_score_all_like():
    assert score(3, trips(1, 1, 1)) == pytest.approx(0.80)


def test_score_one_like():
    assert score(3, trips(1, 0, 0)) == pytest.approx(0.533, abs=1e-3)


def test_receipt_counts_double():
    assert score(0, [Vote(1, 1, True)]) == pytest.approx(0.70)


def test_blog_weight_capped():
    assert score(4, []) == score(40, []) == pytest.approx(3.5 / 5)


def test_outsider_weight_capped():
    assert score(0, [Vote(None, 1, False)] * 5) == pytest.approx(score(0, [Vote(None, 1, False)] * 500))


def test_mixed_outsiders_keep_their_ratio():
    votes = [Vote(None, 1, False)] * 300 + [Vote(None, 0, False)] * 100
    assert score(0, votes) == pytest.approx((1.5 + 0.75) / 4)


def test_one_trip_is_one_vote_by_majority():
    assert score(0, [Vote(1, 1, False), Vote(1, 1, False), Vote(1, 0, False)]) == score(0, trips(1))
    assert score(0, [Vote(1, 1, False), Vote(1, 0, False)]) == pytest.approx(0.5)


# --- independent sources ---

def test_same_domain_is_one_group():
    assert len(independent_groups([src(1, "a.vn"), src(2, "a.vn"), src(3, "b.vn")])) == 2


ARTICLE = "Buổi sáng ở Đà Lạt nên bắt đầu bằng một phần bánh căn nóng ở quán nhỏ trên đường Yersin gần ga"


def test_copied_article_is_one_group():
    assert len(independent_groups([src(1, "a.vn", ARTICLE), src(2, "b.vn", ARTICLE + " nhé bạn")])) == 1


def test_different_articles_are_independent():
    other = "Chiều đến chúng tôi ghé chợ đêm ăn bánh tráng nướng rồi uống sữa đậu nành cạnh hồ Xuân Hương"
    assert len(independent_groups([src(1, "a.vn", ARTICLE), src(2, "b.vn", other)])) == 2


def test_same_long_place_list_is_one_group():
    assert len(independent_groups([src(1, "a.vn", places=range(10)), src(2, "b.vn", places=range(9))])) == 1


def test_same_short_place_list_is_not_copying():
    assert len(independent_groups([src(1, "a.vn", places=range(4)), src(2, "b.vn", places=range(4))])) == 2


def test_grouping_is_transitive():
    a, b, c = src(1, "a.vn", ARTICLE), src(2, "b.vn", ARTICLE), src(3, "b.vn", places=[1])
    assert independent_groups([a, c, b]) == [frozenset({1, 2, 3})]


def test_excluded_source_not_counted():
    assert independent_groups([src(1, "a.vn"), src(2, "b.vn", excluded=True)]) == [frozenset({1})]


# --- levels ---

@pytest.mark.parametrize("n,want", [(0, Level.NOMINATED), (2, Level.NOMINATED), (3, Level.MULTI_SOURCE)])
def test_level_by_sources(n, want):
    assert level(state(sources=n)) is want


def test_seeded_rejected_even_with_good_votes():
    assert level(state(verdict=Verdict.SEEDED, votes=trips(1, 1, 1, 1))) is Level.REJECTED


def test_suspect_with_5_sources_stays_nominated():
    assert level(state(sources=5, verdict=Verdict.SUSPECT, votes=trips(1, 1))) is Level.NOMINATED


def test_suspect_with_3_good_trips_becomes_visited():
    assert level(state(verdict=Verdict.SUSPECT, votes=trips(1, 1, 1))) is Level.VISITED


def test_bad_votes_reject():
    assert level(state(sources=1, votes=trips(0, 0, 0))) is Level.REJECTED


def test_middling_votes_keep_source_level():
    assert level(state(votes=trips(1, 0, 0))) is Level.MULTI_SOURCE  # 0,53


def test_three_votes_from_one_trip_is_not_three_trips():
    assert level(state(sources=1, votes=(Vote(7, 1, False),) * 3)) is Level.NOMINATED


def test_outsiders_are_not_trips():
    assert level(state(sources=1, votes=(Vote(None, 1, False),) * 9)) is Level.NOMINATED


# --- little known ---

def test_little_known_when_all_conditions_met():
    assert is_little_known(hidden())
    assert is_little_known(hidden(phone_open=False, recent_article=True, sources=2))


@pytest.mark.parametrize("kw", [
    {"sources": 0}, {"sources": 3}, {"verdict": Verdict.UNREVIEWED}, {"verdict": Verdict.SUSPECT},
    {"access_ok": None}, {"access_ok": False}, {"phone_open": False}, {"votes": trips(1, 1, 1)},
])
def test_little_known_needs_every_condition(kw):
    assert not is_little_known(hidden(**kw))


def test_little_known_keeps_label_while_quiet():
    assert is_little_known(hidden(votes=trips(1, 1, 1), still_quiet=True))


# --- suggestible ---

def test_suggestable_levels():
    assert suggestable(state()) == (True, None)
    assert suggestable(hidden())[0] is True
    for p in (state(sources=2), state(verdict=Verdict.SEEDED), state(access_ok=False)):
        ok, reason = suggestable(p)
        assert ok is False and reason


@pytest.mark.parametrize("licence", [None, False])
def test_risky_without_licence_blocked_even_if_visited(licence):
    assert suggestable(state(votes=trips(1, 1, 1), risky=True, licence_ok=licence))[0] is False


def test_unassessed_risk_is_blocked():
    assert suggestable(state(risky=None))[0] is False


def test_risky_with_licence_allowed():
    assert suggestable(state(risky=True, licence_ok=True))[0] is True


# --- recommended after a visit ---

def test_visited_pick_needs_no_three_sources_but_keeps_its_level():
    p = state(sources=1, visited_pick=True)
    assert suggestable(p) == (True, None)
    assert level(p) is Level.NOMINATED


@pytest.mark.parametrize("kw", [
    {"access_ok": False}, {"risky": None}, {"risky": True}, {"risky": True, "licence_ok": False},
    {"verdict": Verdict.SEEDED}, {"verdict": Verdict.SUSPECT}, {"votes": trips(0, 0, 0)},
])
def test_visited_pick_never_skips_a_safety_check(kw):
    assert suggestable(state(**({"sources": 1, "visited_pick": True} | kw)))[0] is False


def test_little_known_place_is_public_only_after_a_visit():
    assert is_private(hidden())
    assert not is_private(hidden(visited_pick=True))


# --- prices ---

def ago(days):
    return TODAY - timedelta(days=days)


def test_price_good_with_3_recent_groups():
    assert price_is_good([("blog", ago(1), 0), ("blog", ago(100), 1), ("blog", ago(183), 2)], TODAY)


def test_three_prices_from_two_groups_not_good():
    assert not price_is_good([("blog", ago(1), 0), ("blog", ago(1), 0), ("blog", ago(1), 1)], TODAY)


def test_undated_articles_do_not_make_price_good():
    assert not price_is_good([("blog", None, 0), ("blog", ago(1), 1), ("blog", ago(1), 2)], TODAY)


def test_excluded_sources_do_not_make_price_good():
    assert not price_is_good([("blog", ago(1), None)] * 3, TODAY)


@pytest.mark.parametrize("origin", ["phone", "trip"])
def test_recent_direct_price_is_good_alone(origin):
    assert price_is_good([(origin, TODAY, None)], TODAY)


def test_price_older_than_183_days_not_good():
    assert not price_is_good([("phone", ago(184), None)], TODAY)


def test_future_date_is_not_recent():
    assert not price_is_good([("blog", ago(-30), i) for i in range(3)], TODAY)
