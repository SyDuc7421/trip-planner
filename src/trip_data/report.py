"""Counts whether there is enough data to launch."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from psycopg import Connection

from .cities import City
from .db import has_good_price, is_closed, load_state
from .models import Kind
from .trust import Level, is_little_known, level, suggestable

FOOD_TARGET = 50
SIGHT_TARGET = 30
LITTLE_KNOWN_TARGET = 10


@dataclass(frozen=True)
class Line:
    label: str
    have: int
    want: int
    required: bool = True

    @property
    def met(self) -> bool:
        return self.want > 0 and self.have >= self.want


def build_report(conn: Connection, today: date, city: City) -> list[Line]:
    foods = sights = indoor = little_known = reviewed = called = total = good_price = 0
    rows = conn.execute(
        """SELECT p.id, p.kind, p.indoor, p.verdict <> 'unreviewed',
                  EXISTS (SELECT 1 FROM phone_check c WHERE c.place_id = p.id)
           FROM place p WHERE p.city = %s""",
        (city.id,),
    ).fetchall()
    for place_id, kind, is_indoor, was_reviewed, was_called in rows:
        state = load_state(conn, place_id, today)
        if is_closed(conn, place_id) or not suggestable(state)[0]:
            continue
        total += 1
        reviewed += was_reviewed
        called += was_called
        if is_little_known(state):
            little_known += 1
        elif level(state) in (Level.MULTI_SOURCE, Level.VISITED):
            if kind in (Kind.FOOD, Kind.CAFE):
                foods += 1
                good_price += has_good_price(conn, place_id, today)
            else:
                sights += 1
                indoor += is_indoor is True
    return [
        Line("Quán ăn và cà phê, nhiều nguồn", foods, FOOD_TARGET),
        Line("Điểm tham quan và hoạt động", sights, SIGHT_TARGET),
        Line("  trong nhà", indoor, -(-max(sights, SIGHT_TARGET) // 3)),
        Line("Chỗ ít người biết", little_known, LITTLE_KNOWN_TARGET),
        Line("Đã duyệt", reviewed, total),
        Line("Đã gọi điện", called, total),
        Line("Quán có giá tốt", good_price, FOOD_TARGET, required=False),
    ]


def format_report(lines: Iterable[Line]) -> str:
    def status(line: Line) -> str:
        if not line.required:
            return "(tham khảo)"
        return "ĐẠT" if line.met else "CHƯA ĐỦ"

    return "\n".join(f"{x.label:<34}{x.have:>4} / {x.want:<4} {status(x)}" for x in lines)
