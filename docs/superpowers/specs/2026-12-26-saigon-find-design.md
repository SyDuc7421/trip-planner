# Thiết kế: Sài Gòn, chỉ tìm quán

Ngày 26/12/2026. Trạng thái: đã duyệt (người dùng chọn cách 1 sau khi xem ba cách và các quy tắc bên dưới).
Thay cho ghi chú "để dành" ở [2026-12-26-hcm-next-design.md](2026-12-26-hcm-next-design.md) trong phần tìm quán; phần lịch trình vẫn để sau.

## Mục đích

Tìm quán ăn, cà phê, chỗ đi chơi gần mình ở Thành phố Hồ Chí Minh. Tên hiện trên web là **Sài Gòn**.

**Không làm lần này:** xếp lịch cả chuyến, trang lịch trình mẫu, thu thập bài viết, Bình Dương và Bà Rịa - Vũng Tàu.
**Phải tránh:** ghi một quán "còn mở" khi giờ trong bảng tính không đọc chắc được; làm như bảng tính là nguồn đã kiểm chứng.

## Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **1. Bảng tính + quét Google Maps (đã chọn)** | Có giờ cho phần lớn quán ăn, có khoảng cách | Chưa có bài viết xác nhận |
| 2. Chỉ quét Google Maps | Nhiều nơi, đủ ba loại | Không có giờ mở cửa |
| 3. Thu thập từ bài viết | Đáng tin nhất | Lâu nhất |

## Dữ liệu

- Quán ăn: bảng tính [Food tour SG](https://docs.google.com/spreadsheets/d/1uJk8tFBuAJDHo8XD7J69vzjufjPwGyXqxsU5kzA2R-8/edit?gid=0#gid=0), 445 dòng.
  Người dùng quyết định: ghi nguồn bảng tính trên web.
- Cà phê, chỗ đi chơi: quét Google Maps theo từ khóa. Giờ mở cửa đọc từ trang của từng nơi, chỉ nhận khi đủ 7 ngày.
- Tọa độ: tìm từng quán trong bảng tính trên Google Maps. Chỉ nhận khi trùng số nhà và tên. Trang cùng tên nhưng khác địa chỉ có thể là chi
  nhánh khác, nên không nhận.
  Không có trang trùng tên thì lấy tọa độ của nơi khác cùng số nhà, miễn là nằm trong cùng quận.
- Bỏ quán Google ghi đóng cửa vĩnh viễn và quán dưới 4,0 sao. Không đăng số sao.
- Giờ: chỉ ghi vào `opening_hours` khi đọc được cả giờ mở và giờ đóng. "18h-hết", "sáng sớm" thì giữ nguyên chữ ở phần ghi chú, quán nằm ở
  nhóm "chưa rõ giờ mở cửa".
- Không dùng database: bảng tính đã đọc vào `seeds/saigon-sheet.csv`, lệnh `trip sheet` ghi thẳng `public/data/saigon*.json`.

## Giao diện

- Thêm "Sài Gòn" (tiếng Anh: "Saigon") vào danh sách thành phố. Chọn ở trang nào cũng tới trang "Tìm một chỗ"; tab "Xếp lịch cả chuyến" ẩn.
- Khu vực là quận cũ. Nơi chỉ có trên Google lấy quận của các quán gần nhất trong bảng tính.
- Mỗi quán từ bảng tính ghi "từ danh sách food tour". Chi tiết và chân trang có link bảng tính, và nói rõ chưa có bài viết xác nhận.
- Lọc món theo cả tên quán và cột "Tên món".

## Kiểm tra

- `tests/test_sheet.py`: giờ, giá, địa chỉ, quán trùng, quán đóng cửa, dưới 4 sao, chi nhánh khác.
- `tests/web/saigon.test.js`: dữ liệu nạp được, mọi giờ mở cửa đọc được, có quận, có bản tiếng Anh, không có trang lịch trình.
- Trình duyệt: vị trí giả ở Quận 1, chuyển thành phố, mở trang lịch trình với `?city=saigon`, cả hai ngôn ngữ, điện thoại và máy tính.
