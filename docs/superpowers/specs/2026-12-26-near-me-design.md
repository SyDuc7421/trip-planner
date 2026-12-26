# Thiết kế: Gần tôi

Ngày 26/12/2026. Trạng thái: chờ duyệt.

## Mục đích

Đang đói ở Đà Lạt hoặc Nha Trang, mở điện thoại, tìm một quán gần mà vẫn ngon. Dùng được cho quán ăn, cà phê và chỗ đi chơi.

**Không làm lần này:** chỉ đường trong app, bản đồ, thời gian đi thật, theo dõi vị trí liên tục, dùng tọa độ cho phần xếp lịch.
**Phải tránh:**
- Hiện số km khi không có tọa độ, hoặc ghi "còn mở" khi không có nguồn.
- Gửi, lưu hoặc đưa vị trí người dùng vào link.

## Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **1. Lưu sẵn tọa độ, tính trên điện thoại (người dùng đã chọn)** | Miễn phí, nhanh, vị trí không rời khỏi máy, dùng lại dữ liệu đã quét | Tọa độ lấy từ Google nằm công khai, trái điều khoản của Google; phải quét thêm |
| 2. Hỏi Google Places mỗi lần tìm | Dữ liệu mới, đủ quán | Tốn tiền, cần server giữ key, gửi vị trí cho Google |
| 3. GPS chỉ để đoán khu vực | Không cần tọa độ từng quán | Khu trung tâm quá rộng, không biết quán nào gần |

Đã thử tìm tọa độ từ địa chỉ bằng OpenStreetMap trên mẫu 70 địa chỉ: tìm được 34; trong 13 nơi so được với Google, 6 nơi lệch trên 500 m. Vì vậy không dùng `trip locate`.

## Dữ liệu

Người dùng đã quyết định: lấy tọa độ từ kết quả quét Google Maps; nơi chưa có tọa độ thì gợi ý khi cùng khu vực với người dùng.

- Lệnh mới `trip geo` đọc `candidates/<thành phố>.csv` và `candidates/<thành phố>-links.csv`, ghi `public/data/<thành phố>-geo.json`: place ID và `[lat, lng]`.
  Không cần database. Chỉ ghi nơi đang có trên web; bỏ tọa độ ngoài khung `lat_range`, `lng_range` của thành phố.
- File tách riêng nên muốn gỡ tọa độ Google thì xóa file; web quay về lọc theo khu vực.
- Quét phần còn thiếu: `trip link --all` cho từng thành phố (cần database), rồi `trip export`, `trip geo`.

| Quán ăn, cà phê hiện nay | Số nơi | Có tọa độ | Có giờ mở cửa |
|---|---|---|---|
| Từ bài viết | 566 | 82 | 402 |
| Chỉ có trên Google | 256 | 256 | 0 |

Trước khi quét thêm, phần lớn quán có số km lại chưa rõ giờ mở cửa. Vì vậy hai nhóm này đều phải hiện, và việc quét là một phần của tính năng.

## Giao diện

Trên trang "Tìm một chỗ", thêm nút "Gần tôi" cạnh ô khu vực. Có tiếng Việt và tiếng Anh.

- Chỉ xin GPS khi bấm nút. Bấm xong thì đặt ngày giờ thành bây giờ và tìm luôn; sau đó vẫn sửa được ngày, giờ, loại và bộ lọc.
- Đang bật thì ô khu vực bị bỏ qua. Chọn khu vực hoặc bấm nút lần nữa thì tắt.
- Mỗi kết quả có tọa độ ghi "cách khoảng 350 m" hoặc "cách khoảng 1,2 km". Ghi rõ đây là đường chim bay.
- Sai số GPS trên 500 m thì báo vị trí chưa chính xác, khoảng cách chỉ để tham khảo.
- Người dùng từ chối GPS, hết 10 giây hoặc máy không có GPS: báo lý do, mời chọn khu vực bằng tay.
- Cách nơi có tọa độ gần nhất trên 10 km: báo đang ở ngoài thành phố này, mời đổi thành phố hoặc chọn khu vực.
- Link chia sẻ giữ các điều kiện khác, không có vị trí và không có dấu hiệu đang bật "Gần tôi".

## Quy tắc kết quả

Bộ lọc loại, món, máy lạnh, không gian và giờ mở cửa giữ như hiện nay. Nơi chắc chắn đóng cửa thì không hiện.

1. **Trong bán kính, còn mở.** Bắt đầu 1 km; dưới 5 nơi thì nới ra 2 km, rồi 5 km. Tiêu đề ghi bán kính đang dùng.
2. **Cùng bán kính, còn mở nhưng chưa rõ máy lạnh hoặc trong nhà hay ngoài trời.** Chỉ có khi bật bộ lọc đó.
3. **Cùng bán kính, chưa rõ giờ mở cửa.**
4. **Cùng khu vực, chưa rõ khoảng cách.** Còn mở xếp trước, chưa rõ giờ xếp sau.

- Bán kính chỉ đếm nơi ở nhóm 1.
- Trong mỗi nhóm: nơi người làm app gợi ý, rồi nhiều nguồn độc lập hơn, rồi gần hơn. Nhóm 4 không có bước cuối.
- Nơi chỉ có trên Google vẫn ghi "chỉ có trên Google". Không đăng rating.
- Không tách nhóm "Nên thử check-in" khi đang bật "Gần tôi".
- Khu vực của người dùng là khu có nhiều nhất trong 5 nơi có tọa độ gần nhất; bằng nhau thì lấy khu của nơi gần nhất.
- Nơi có tọa độ nhưng ngoài 5 km thì không hiện.

## Phần để người làm tự quyết

Tên hàm, chia file, kiểu dáng nút theo giao diện sẵn có. Phần tính toán đặt trong `public/finder.js` dạng hàm thuần để test được.

## Kiểm tra

- `tests/web/finder.test.js`: khoảng cách, nới bán kính, thứ tự trong nhóm, đoán khu vực, ngoài thành phố, thiếu file tọa độ, link không chứa vị trí.
- `tests/`: `trip geo` đọc đúng hai loại CSV, bỏ tọa độ ngoài khung và nơi không có trên web.
- `tests/web/i18n.test.js`: đủ bản tiếng Anh.
- Chạy thử trên trình duyệt với vị trí giả ở trung tâm Đà Lạt, Nha Trang và ở ngoài thành phố; cả trường hợp từ chối GPS.
