"""Những gì khác nhau giữa các thành phố. Thêm thành phố: thêm một mục ở đây và file seeds/<id>.txt."""

from dataclasses import dataclass


@dataclass(frozen=True)
class City:
    id: str
    name: str
    province: str
    lat_range: tuple[float, float]  # tọa độ ngoài khung này bị coi là tìm nhầm nơi
    lng_range: tuple[float, float]


CITIES = {
    c.id: c
    for c in (
        City("dalat", "Đà Lạt", "Lâm Đồng", (11.75, 12.15), (108.25, 108.65)),
        City("nhatrang", "Nha Trang", "Khánh Hòa", (12.05, 12.45), (109.05, 109.45)),
    )
}
