# Thiết kế: Tìm một chỗ

Ngày 25/12/2026. Trạng thái: đã duyệt, đã làm.

## Mục đích

Ngồi nhà chọn trước một quán ăn, quán cà phê hoặc chỗ đi chơi cho một giờ cụ thể, không cần xếp lịch cả chuyến.
Ưu tiên nhiều lựa chọn và nói rõ điều gì chắc, điều gì chưa rõ.

**Không làm lần này:** tìm theo vị trí đang đứng, khoảng cách từng quán, thêm kết quả vào lịch, dữ liệu đông hay vắng.
**Phải tránh:** hiện "còn mở" hoặc "có máy lạnh" khi không có nguồn.

## Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **Trang riêng `find.html`, phần chung tách ra dùng lại (đề xuất)** | Không ảnh hưởng phần xếp lịch, link ngắn, dễ test | Phải tách phần đầu trang, ngôn ngữ, link khỏi `app.js` |
| Thêm chế độ vào `app.js` | Không thêm trang | `app.js` đã dài, hai chức năng dính nhau |
| Hỏi Google Places API lúc tìm | Giờ mở cửa mới | Tốn tiền, lộ key hoặc phải có server, vẫn không có thông tin máy lạnh |

Người dùng đã chọn hướng "ngồi nhà chọn trước" và duyệt giao diện nháp. Cách xây ở bảng trên là đề xuất, làm theo sau khi giao diện được duyệt.

## Giao diện (đã duyệt bản nháp)

- Hai tab trong khung form: "Xếp lịch cả chuyến", "Tìm một chỗ". Có tiếng Việt và tiếng Anh.
- Chọn ngày, giờ, khu vực, loại. Lọc thêm:
  - Quán ăn, cà phê: máy lạnh (chỉ thành phố có khai báo, hiện là Nha Trang), món hoặc kiểu quán.
  - Chỗ đi chơi: trong nhà hoặc ngoài trời, kiểu chỗ.
- Mỗi kết quả ghi "mở tới 22:00"; còn từ 60 phút trở xuống thì ghi "sắp đóng".
- Bảng chi tiết: nút Google Maps là nút chính, màu vàng, rộng hết khung, có icon ghim. Áp dụng cho cả bảng chi tiết của phần xếp lịch.
- Lựa chọn nằm trong link để chia sẻ được.

## Quy tắc kết quả

1. Chỗ đi chơi: tối đa 6 nơi đủ nguồn, nhiều nguồn nhất, vào nhóm "Nên thử check-in".
2. Còn mở và khớp mọi bộ lọc.
3. Còn mở nhưng chưa rõ máy lạnh, hoặc chưa rõ trong nhà hay ngoài trời.
4. Chưa rõ giờ mở cửa.

- Trong mỗi nhóm xếp theo số nguồn độc lập. Nơi chắc chắn đóng cửa lúc đó thì không hiện.
- Quán mở qua nửa đêm vẫn tính đúng. Giờ có ghi chú theo ngày (ví dụ nghỉ thứ Tư) thì kiểm tra theo ngày đã chọn; không đọc được thì vào nhóm 4.
- Ngày lễ: nhắc giờ mở cửa có thể khác ngày thường.
- Nơi vừa trong nhà vừa ngoài trời khớp cả hai bộ lọc.

## Dữ liệu cần thêm

| Dữ liệu | Hiện có | Cách bổ sung |
|---|---|---|
| Giờ mở cửa chỗ đi chơi | Đà Lạt 32/65, Nha Trang 9/45 | Tìm bài viết và trang chính thức của từng nơi |
| Trong nhà, ngoài trời | 94/110 nơi | Xem tay 16 nơi còn lại; thêm giá trị "cả hai" |
| Máy lạnh, Nha Trang | 5 nơi chắc chắn trong 91 bài đang dùng | Tìm bài viết mới; nơi còn thiếu thì gọi điện |

- Mỗi thông tin bổ sung kèm câu trích và link nguồn, lưu trong một file riêng để không bị ghi đè khi `export`.
- Không lấy từ review Google: điều khoản không cho lưu. Vẫn tôn trọng `robots.txt`.
- Không tìm được thì ghi "chưa rõ". Không đặt chỉ tiêu số lượng để tránh đoán.

Kết quả ngày 25/12/2026:

- Giờ mở cửa: thêm 28 chỗ đi chơi (mỗi thành phố 14). Các bài ghi khác nhau thì lấy khung giờ hẹp hơn nếu chọn được.
- Trong nhà, ngoài trời: thêm 4 nơi. 12 nơi còn lại chưa thấy bài nào nói rõ, để "chưa rõ".
- Máy lạnh, Nha Trang: 7 quán. Foody chặn đọc tự động nên không lấy.
- Dinh I Đà Lạt để "chưa rõ giờ": có bài ghi giờ, nhưng có tin dinh vướng việc cho thuê, chưa kiểm được đã mở lại chưa.
- Trường Cao đẳng Đà Lạt không hiện: bài viết ghi trường đã ngừng nhận khách.

## Thứ tự làm

1. Trang tìm kiếm với dữ liệu hiện có, nút Google Maps mới, bản tiếng Anh, test.
2. Bổ sung giờ mở cửa và trong nhà, ngoài trời cho chỗ đi chơi.
3. Bổ sung máy lạnh cho Nha Trang.

Gộp cả ba bước vào một PR.

## Kiểm tra

- Test: còn mở lúc T, qua nửa đêm, nghỉ theo ngày, từng nhóm kết quả, link chia sẻ, đủ bản tiếng Anh.
- Mở thật trên Chrome, cả hai thành phố, bề ngang máy tính và điện thoại.
- Lịch cả chuyến phải giữ nguyên kết quả như trước.
