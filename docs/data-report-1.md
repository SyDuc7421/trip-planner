# Báo cáo dữ liệu lần 1: Đà Lạt, 24/12/2026

**Kết luận: chưa đủ dữ liệu theo ngưỡng đã đặt.** Chưa hạ ngưỡng nào.

| Mục | Có | Cần |
|---|---|---|
| Quán ăn và cà phê, nhiều nguồn | 17 | 50 |
| Điểm tham quan và hoạt động | 28 | 30 |
| Trong đó ở trong nhà | 6 | 10 |
| Chỗ ít người biết | 0 | 10 |
| Đã duyệt | 0 | 45 |
| Đã gọi điện | 0 | 45 |

## Đã chạy gì

- 30 bài từ 23 trang, tải được cả 30, không link nào bị robots.txt chặn. Không bài nào được đánh dấu tài trợ.
- 282 nơi, 215 dòng giá, sau khi gộp trùng.
- Bộ kiểm chứng không bỏ dữ kiện nào. Một giờ mở cửa (chợ đêm, "từ 17:00") bị báo nằm xa tên trong bài.
- Kiểm ngẫu nhiên 40 dữ kiện (20 ở bài 1–10, 20 ở bài 11–30): cả 40 khớp bài gốc.

| Số nguồn độc lập | Quán ăn | Cà phê | Tham quan, hoạt động |
|---|---|---|---|
| 1 | 112 | 66 | 25 |
| 2 | 18 | 11 | 5 |
| Từ 3 | 12 | 5 | 28 |

## Thêm link có đáng không

Đếm theo số tên miền khác nhau, sau khi gộp trùng:

| Số link | Ăn, cà phê từ 3 nguồn | Tham quan từ 3 nguồn |
|---|---|---|
| 10 | 9 | 3 |
| 20 | 11 | 19 |
| 30 | 17 | 28 |

10 link cuối thêm 6 quán, vượt mức dừng (dưới 2), nên thêm link vẫn có ích. Nên chọn bài về đồ ăn sáng và quán cà phê:
hiện chỉ có 2 quán ăn sáng đủ nguồn, nên lịch từ 3 ngày sẽ có khung ăn sáng trống.

## Cần biết khi đọc số liệu

- Claude Code đọc bài và trích dữ kiện trong phiên làm việc, rồi cho qua bộ kiểm chứng của `trip`. `trip crawl` với Anthropic API
  chưa được chạy thử với bài thật.
- Claude Code quyết định 58 cặp nghi trùng và gộp thêm 13 cặp, chưa có người xem lại. Khác địa chỉ hẳn thì để riêng
  (ví dụ Phở Bằng, Bánh mì xíu mại Hoàng Diệu). Cùng tên, cùng đường mà khác số nhà thì gộp: Nem nướng Bà Hùng (254 và 328 Phan Đình Phùng),
  Bún bò Huế Công, Nem nướng Út Huệ. Cafe Mê Linh, Dinh Bảo Đại và Nướng Chu cũng được gộp theo suy đoán.
- Chưa nơi nào được người duyệt hay gọi điện, và chưa chạy `trip locate` nên web ước tính quãng đường theo khu vực.
