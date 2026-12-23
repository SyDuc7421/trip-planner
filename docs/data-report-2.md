# Báo cáo dữ liệu lần 2: Đà Lạt, 24/12/2026

**Kết luận: đủ số quán, quán cà phê và điểm tham quan có từ 3 nguồn. Chưa đủ nơi trong nhà, chỗ ít người biết, và chưa có nơi nào được người
duyệt hay gọi điện.** Chưa hạ ngưỡng nào. Lần trước: [báo cáo 1](data-report-1.md).

| Mục | Lần 1 | Lần 2 | Cần |
|---|---|---|---|
| Quán ăn và cà phê, nhiều nguồn | 17 | 56 | 50 |
| Điểm tham quan và hoạt động | 28 | 32 | 30 |
| Trong đó ở trong nhà | 6 | 8 | 11 |
| Chỗ ít người biết | 0 | 0 | 10 |
| Đã duyệt | 0 | 0 | 88 |
| Đã gọi điện | 0 | 0 | 88 |
| Quán có giá tốt (tham khảo) | 0 | 0 | 50 |

Số cần duyệt, cần gọi và cần có trong nhà tăng theo số nơi nhiều nguồn.

## Đã chạy gì

- Thêm 12 bài về ăn sáng, cà phê và địa điểm: Vietnam Airlines (2), MIA.vn, Vinpearl (3), Znews, VnExpress, Toplist (3), MoMo.
  Tổng 42 bài từ 29 trang. Một bài của Vietjet Air bị loại khỏi danh sách vì tải về không có nội dung.
- 407 nơi, 378 dòng giá, sau khi gộp trùng.
- Bộ kiểm chứng không bỏ dữ kiện nào. Kiểm ngẫu nhiên 20 dữ kiện ở 12 bài mới: cả 20 khớp bài gốc.

| Số nguồn độc lập | Quán ăn | Cà phê | Tham quan, hoạt động |
|---|---|---|---|
| 1 | 145 | 93 | 30 |
| 2 | 26 | 22 | 3 |
| Từ 3 | 39 | 17 | 32 |

Trong 39 quán ăn có 16 quán hợp ăn sáng (lần 1 có 2).

## Thêm link có đáng không

| Số link | Ăn, cà phê từ 3 nguồn | Tham quan từ 3 nguồn |
|---|---|---|
| 10 | 9 | 3 |
| 20 | 11 | 19 |
| 30 | 17 | 28 |
| 42 | 56 | 32 |

Thêm bài đúng chủ đề còn thiếu có ích hơn thêm bài chung chung. Từ đây việc đáng làm nhất là duyệt và gọi điện, không phải thêm link.

## Vì sao chưa có quán nào giá tốt

"Giá tốt" cần 3 nguồn trong 183 ngày, hoặc một cuộc gọi, hoặc một chuyến đi. Trong 164 dòng giá quán ăn, 59 dòng không rõ ngày và chỉ 8 dòng
nằm trong 183 ngày. Cà phê có 1 trên 63. Với 12 bài mới: 8 bài không ghi ngày, 4 bài từ 2021 đến 09/2025. Gọi điện là cách nhanh nhất.

## Cần biết khi đọc số liệu

- **Địa chỉ và giờ có thể cũ.** Nhiều bài lấy lại của nhau hoặc không cập nhật. Các nguồn ghi giờ khác nhau cho cùng một quán (Bánh căn Lệ,
  Túi Mơ To), web chỉ hiện một giờ. Nên gọi trước khi đi.
- "Độc lập" nghĩa là khác tên miền và không chép nguyên văn. Các bài tổng hợp vẫn có thể dựa vào nhau.
- Vinpearl và VinWonders cùng tập đoàn nên chỉ dùng Vinpearl.
- Claude Code đọc bài và trích dữ kiện trong phiên làm việc, rồi cho qua bộ kiểm chứng của `trip`. `trip crawl` với Anthropic API chưa được chạy
  thử với bài thật.
- Claude Code quyết định 74 trường hợp nghi trùng và gộp thêm 13 cặp, chưa có người xem lại. Các trường hợp dựa vào suy đoán:
  - Gộp dù số nhà khác: Cơm tấm Cô Thu (118 và 346 Hai Bà Trưng), Bánh canh cá lóc An (21/9 và 23/2 Trần Phú), Phở Uyên (10 và 167 Xô Viết Nghệ Tĩnh),
    Hủ tiếu gà Hồng (29 và 33 Lê Quý Đôn), Tiệm cà phê Ô Cửa Mùa Đông (86 và 88 Đồng Tâm), An Sơn Hồ.
  - Gộp dù khác đường: Bánh mì chảo iColor (Đặng Thái Thân và Pasteur).
  - Để riêng vì địa chỉ khác hẳn: Phở Hiếu, Nem nướng Bà Hùng ở Phó Đức Chính, Bánh ướt chồng, Tiệm gà Túk Túk, Bánh căn Nhà Chung ở số 13,
    Bánh mì xíu mại Hoàng Diệu ở số 26, 35 và 37.
- Chưa chạy `trip locate` nên web ước tính quãng đường theo khu vực.
