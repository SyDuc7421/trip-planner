"""Các ngưỡng chỉnh được bằng tay."""

# Ngưỡng chọn quán ứng viên cho `trip scout`: (số lượt đánh giá tối thiểu, số sao tối thiểu).
# Xếp từ nhiều lượt xuống ít lượt; quán áp dụng dòng đầu tiên mà nó đủ số lượt. Ít lượt hơn dòng cuối thì bị loại.
SCOUT_TIERS: tuple[tuple[int, float], ...] = (
    (101, 4.0),  # trên 100 lượt: từ 4 sao
    (20, 4.5),  # từ 20 đến 100 lượt: từ 4,5 sao
)
