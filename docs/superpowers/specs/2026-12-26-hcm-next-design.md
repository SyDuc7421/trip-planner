# Tiếp theo: Thành phố Hồ Chí Minh

Ngày 26/12/2026. Trạng thái: phần tìm quán đang làm ở [Sài Gòn](2026-12-26-saigon-find-design.md) theo yêu cầu của chủ dự án; phần lịch trình **để dành**.

Ký hiệu: **[Bạn chốt]** là điều chủ dự án đã nói. **[Đề xuất]** là điều Claude Code tự đưa ra, chưa được duyệt.

## Đã chốt

- Thành phố tiếp theo là Hồ Chí Minh **[Bạn chốt]**.
- Chỉ bắt đầu khi Đà Lạt và Nha Trang đã ổn định **[Bạn chốt]**.
- Một phần dữ liệu đã có trong [bảng tính "Food tour SG"](https://docs.google.com/spreadsheets/d/1uJk8tFBuAJDHo8XD7J69vzjufjPwGyXqxsU5kzA2R-8/edit?gid=0#gid=0), cần thu thập thêm **[Bạn chốt]**.

## Thế nào là ổn định [Đề xuất]

- "Gần tôi" đã lên `main`, dữ liệu quét Google Maps của cả hai thành phố đã xuất ra web.
- Nha Trang đạt ngưỡng dữ liệu. Theo báo cáo ngày 24/12/2026: quán ăn và cà phê 42/50, điểm tham quan 23/30, nơi trong nhà 3/10.
- Đã duyệt và gọi điện cho các nơi được tự xếp vào lịch. Nha Trang hiện là 0/65.

## Bảng tính đang có gì

Đọc ngày 26/12/2026: 445 dòng, chỉ có quán ăn uống. Bốn cặp trùng cả tên và địa chỉ.

| Cột | Có dữ liệu | Còn thiếu |
|---|---|---|
| Tên quán | 445 | 0 |
| Tên đường | 437 | 8 |
| Quận | 435 | 10 |
| Giờ mở cửa | 412 | 33 |
| Khoảng giá | 362 | 83 |

- Nhiều nhất: Quận 3 (60), Bình Thạnh (55), Quận 1 (55), Quận 10 (43). Ít: Quận 2 (3), Thủ Đức (6).
- Món nước chiếm 150 quán. "Quán nước" chỉ có 14, đồ chay 2.
- Giờ và giá ghi nhiều kiểu ("14h-3h", "18h-hết", "Sáng sớm", "20k-25k"), nên phải chuẩn hóa trước khi dùng.
- Không có tọa độ, nguồn hay ngày cập nhật cho từng quán.
- Tab "Lưu ý" ghi quán được lưu vì thấy thú vị, không chọn theo tiêu chí ngon hay rẻ.

Vì vậy bảng tính là danh sách gợi ý để tìm tiếp, **không tính là một nguồn độc lập** **[Đề xuất]**, giống cách đã làm với bảng tính Nha Trang.

## Cần thu thập thêm [Đề xuất]

- Bài viết nhắc tới quán, để đạt 3 nguồn độc lập. Quán chưa đủ nguồn vẫn ở mức "Đề cử".
- Cà phê, điểm tham quan, hoạt động và nơi trong nhà: bảng tính gần như chưa có.
- Tọa độ và place ID qua Google Maps; phần địa chỉ, giờ và giá còn thiếu.
- Giá phòng, xe, vé và số liệu mưa theo tháng.

## Phần code sẽ đụng tới

- `src/trip_data/cities.py`, `seeds/`, `public/cities/` và các trang lịch trình.
- Khu vực hiện tính theo nhánh và số km từ trung tâm. Cần kiểm tra cách này có hợp với một thành phố nhiều quận, hay kẹt xe không.

## Hỏi lại khi bắt đầu

1. Làm đủ lịch trình nhiều ngày như hai thành phố kia, hay chỉ "Tìm một chỗ" và "Gần tôi" cho food tour?
2. Phạm vi là khu nội thành cũ, hay cả Bình Dương và Bà Rịa - Vũng Tàu sau khi sáp nhập?
3. Ai lập bảng tính, và có đồng ý cho dùng dữ liệu trên web công khai không?
