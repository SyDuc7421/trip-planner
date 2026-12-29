import pytest

from trip_data.food import dishes


@pytest.mark.parametrize(
    ("name", "category", "expected"),
    [
        ("Somtam ZAAP", "Nhà hàng Thái Lan", ["Món Thái"]),
        ("Lạc Thái Restaurant - 48bis Xuân Thuỷ", "Nhà hàng", []),
        ("Bún Quậy Tâm Quán - Thái Thị Nhạn", "Quán mì", ["Bún"]),
        ("Ẩm Thực Quê Nhà 52A Nguyễn Thái Bình", "Nhà hàng Việt Nam", []),
        ("Pendolasco", "Nhà hàng ý", ["Món Ý"]),
        ("Phở SOL", "Nhà hàng Việt Nam", ["Phở"]),
        ("MAPO GALBI BBQ", "Nhà hàng Hàn Quốc", ["Món Hàn", "Món nướng"]),
        ("Lẩu Gà Lá É Phú Yên - Hội Ngộ Thống Nhất", "Nhà hàng thịt gà", ["Lẩu gà lá é"]),
        ("LẨU GÀ LÁ É TAO NGỘ", "Nhà hàng Việt Nam", ["Lẩu gà lá é"]),
        ("Lẩu Bò Trì Phương", "Nhà hàng món lẩu", ["Lẩu bò"]),
        ("Lau bo Co Ut", "Nhà hàng", ["Lẩu bò"]),
        ("Hotto Thái", "Nhà hàng món lẩu", ["Lẩu"]),
        ("Lẩu Thái Tomyum 88", "Nhà hàng", ["Món Thái", "Lẩu Thái"]),
        ("Cơm Lâu Đời", "Nhà hàng", ["Cơm"]),
        ("Nhà hàng Mỹ Cảnh", "Nhà hàng", []),
        ("Ốc Đào", "Nhà hàng hải sản", ["Ốc", "Hải sản"]),
        ("Cơm Tấm Ba Ghiền", None, ["Cơm tấm"]),
        ("Bún thịt nướng Chị Tuyền", "Quán ăn nhỏ", ["Bún thịt nướng"]),
        ("La Casa de Roma", "Nhà hàng ý", ["Món Ý"]),
        ("K-Pub", "Nhà hàng món nướng Hàn Quốc", ["Món Hàn", "Món nướng"]),
        ("Mì cay Sasin Lê Lợi", "Nhà hàng", ["Món Hàn"]),
        ("Mỳ cay Omega", "Quán mì", ["Món Hàn"]),
        ("Hanuri Phan Văn Trị", "Nhà hàng", ["Món Hàn"]),
        ("Yakitori Ginza", "Nhà hàng món Yakitori", ["Món Nhật"]),
        ("Mo Mo Paradise", "Nhà hàng Sukiyaki", ["Món Nhật"]),
        ("𝐒𝐮𝐬𝐡𝐢 𝐎𝐬𝐚𝐤𝐚 𝟖𝟖", "Nhà hàng", ["Món Nhật"]),
        ("Quán Mì Ý TAISOT", "Quán mì", ["Món Ý"]),
        ("Al Fresco's", "Nhà hàng Phương Tây", ["Món Âu, bít tết"]),
        ("Kichi Kichi Nguyễn Xí", "Nhà hàng", ["Lẩu"]),
        ("D'Maris", "Nhà hàng tiệc đứng", ["Buffet"]),
        ("Buffet Poseidon Quận 11", "Nhà hàng", ["Buffet"]),
        ("Cơm Niêu Thiên Lý", "Nhà hàng", ["Cơm"]),
        ("Cơm Tấm Long Xuyên", "Nhà hàng cơm", ["Cơm tấm"]),
        ("Thiệu Ký Mì Gia", "Quán mì", ["Mì"]),
        ("Mì Quảng Cô Vân", "Quán mì", ["Mì Quảng"]),
        ("Bún Bò Sụn 53", "Quán mì", ["Bún bò"]),
        ("Bánh Mì Huynh Hoa", "Cửa hàng sandwich", ["Bánh mì"]),
        ("Bún Riêu Yến", "Gian hàng rong", ["Bún riêu"]),
        ("Bánh Ướt Ban Mê", "Quán ăn nhỏ", ["Bánh cuốn"]),
        ("Bánh khọt Cô Ba Vũng Tàu", "Nhà hàng", ["Bánh khọt, bánh căn"]),
        ("Chè Hiển Khánh", "Cửa hàng bán đồ tráng miệng", ["Chè"]),
        ("Kem Bố Già", "Cửa hàng kem", ["Kem, tráng miệng"]),
        ("Quán Cua Cà Mau", "Nhà hàng món cua", ["Hải sản"]),
        ("Chao Chicken", "Nhà hàng Hàn Quốc", ["Món Hàn"]),
        ("My SuShi House", "Nhà hàng Nhật Bản", ["Món Nhật"]),
        ("Mi Quang Thu Bon", "Nhà hàng", ["Mì Quảng"]),
    ],
)
def test_dishes_come_from_the_category_or_the_name(name, category, expected):
    assert dishes(name, category) == expected


@pytest.mark.parametrize("category", ["Bể bơi", "Tổ chức giáo dục", "Siêu thị", "Quán cà phê", "Khách sạn", "Cửa hàng thực phẩm", "Cửa hàng bán đồ điện tử"])
def test_only_places_to_eat_have_dishes(category):
    assert dishes("Phở Lẩu Bò", category) == []
