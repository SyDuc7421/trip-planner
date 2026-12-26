"""What differs between cities. To add a city, add an entry here and a seeds/<id>.txt file."""

from dataclasses import dataclass


@dataclass(frozen=True)
class City:
    id: str
    name: str
    province: str
    lat_range: tuple[float, float]  # coordinates outside this box are treated as a wrong match
    lng_range: tuple[float, float]


CITIES = {
    c.id: c
    for c in (
        City("dalat", "Đà Lạt", "Lâm Đồng", (11.65, 12.15), (108.25, 108.65)),
        City("nhatrang", "Nha Trang", "Khánh Hòa", (12.0, 12.65), (108.85, 109.45)),
        City("saigon", "Sài Gòn", "Hồ Chí Minh", (10.65, 10.92), (106.55, 106.88)),
    )
}
