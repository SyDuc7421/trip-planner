# Trip planner Đà Lạt: thiết kế bản đầu

Ngày: 2026-12-22 · Trạng thái: đã duyệt

Ký hiệu: **[Bạn chốt]** là điều bạn đã nói. **[Đề xuất]** là điều tôi tự chọn, bạn có thể sửa.

## 1. Mục đích

Web app lập kế hoạch đi Đà Lạt cho người đi một mình hoặc theo nhóm. Khác biệt chính: **nói rõ từng quán và từng mức giá đáng tin đến đâu**, thay vì đưa ra một kế hoạch trông chắc chắn nhưng sai.

Pain point cần giải quyết **[Bạn chốt]**:
1. Lên kế hoạch: đi đâu, lúc nào, timeline hợp lý.
2. Tìm quán ngon mà không bị seeding đánh lừa.
3. Ước tính chi phí.
4. Cả nhóm cùng nắm kế hoạch và được báo khi có thay đổi.

**Giả định về mục tiêu [Đề xuất]:** bản đầu dùng để kiểm chứng nhu cầu, chưa nhằm tạo doanh thu.

## 2. Phạm vi

**Có trong bản đầu**
- Chỉ Đà Lạt **[Bạn chốt]**, chuyến 2–4 ngày, 1–10 người.
- Web app mở bằng link, không cần cài **[Bạn chốt: web app]**.
- Giao diện tiếng Việt.

**Không làm:** đặt phòng, đặt vé, chia tiền, ghép người lạ, app mobile, thành phố khác.

**Coi là thất bại, dù app chạy tốt, nếu:**
- Hiển thị quán seeding như thể đã được kiểm chứng.
- Đưa ra một con số chi phí chính xác giả tạo.
- Dùng chữ "local recommend" hoặc "đã kiểm chứng tại chỗ" khi không có ai xác nhận.

## 3. Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| A. Soạn kế hoạch thủ công cho từng khách | Gần như không cần code, biết sớm nhu cầu | Tốn công, chưa thành sản phẩm |
| **B. Web app (đã chọn)** | Có sản phẩm thật, dễ chia sẻ | Tốn công hơn trước khi biết nhu cầu |
| C. Chatbot trong Zalo | Đúng nơi nhóm trò chuyện | Phụ thuộc quyền Zalo cấp, chưa kiểm chứng |

Chọn B **[Bạn chốt]**.

## 4. Trải nghiệm người dùng

### 4.1 Nhập yêu cầu
Ngày đi và về, số người, nơi xuất phát, budget mỗi người, phương tiện tại Đà Lạt (xe máy, taxi, đi bộ), sở thích và điều cần tránh (ghi tự do), khu vực ở nếu đã đặt phòng.

**Kiểu chuyến đi [Bạn chốt: có lựa chọn yên tĩnh]**, chọn một; cách chia là **[Đề xuất]**:

| Kiểu | Kế hoạch gồm |
|---|---|
| Nổi tiếng | Ưu tiên điểm được nhắc nhiều; chấp nhận đông |
| Cân bằng (mặc định) | Điểm nổi tiếng vào giờ vắng, thêm tối đa 1 quán hiếm mỗi ngày |
| Yên tĩnh | Ít nhất 70% điểm ở mức vắng hoặc vừa vào giờ đến; ưu tiên chỗ ít người biết |

**Nhận, trả phòng [Bạn chốt 24/12/2026]:** mặc định trưa ngày đầu nhận phòng, cất đồ và trưa ngày cuối trả phòng. Có hai tùy chọn, mặc định tắt: trả phòng ngay từ sáng ngày cuối; ở nhà người quen (không có nhận, trả phòng và không tính tiền phòng).

**Mưa:** trong 16 ngày tới dùng dự báo theo giờ; điểm ngoài trời có khả năng mưa từ 60% thì mở sẵn phương án trong nhà. Xa hơn thì chỉ hiện tỉ lệ ngày có mưa của tháng đó, không gọi là dự báo.

### 4.2 Nhận kế hoạch

```
Đà Lạt · 3 ngày 2 đêm · 4 người
Chi phí: 2,3–2,9 triệu/người
Gồm: xe khách, phòng, ăn, xe máy, vé. Chưa gồm: mua sắm.
Độ tin cậy: 8/11 khoản có giá tốt · giá cũ nhất: 3 tháng

NGÀY 1 · Khu trung tâm
08:00  Quán A · bánh căn             35–45k
       ● Nhiều nguồn (4) · gọi quán 12/01
       12 phút xe máy
09:30  Điểm B                         50k
       Trời mưa → đổi sang C
13:10  [Để trống] Nghỉ ngơi hoặc tự thêm địa điểm
14:40  Điểm C
```

(Số liệu chỉ để minh họa.)

- Mỗi ngày gom điểm theo khu vực. Sau bữa trưa có khung để trống tới khoảng 14:30: khách nghỉ ngơi hoặc tự thêm địa điểm, máy không tự điền [Bạn chốt 24/12/2026]. Khi để trống thì giờ đi lại tính như về chỗ ở nghỉ. Nếu chỗ ở xa hơn 30 phút hoặc đã trả phòng thì nghỉ gần quán ăn trưa.
- Mỗi hoạt động ngoài trời có một phương án khi mưa.
- Bấm vào quán thấy nguồn, ngày, giá và lý do được chọn.
- Người dùng có thể đổi, xóa, khóa một điểm. Phần còn lại được tính lại, điểm đã khóa giữ nguyên.
- Nếu yêu cầu không khả thi (ví dụ budget quá thấp), app nói rõ vướng khoản nào và gợi ý bớt gì. Không tự lặng lẽ vượt budget.

### 4.3 Đi theo nhóm
- **Link quản lý** cho người tạo và **link nhóm** cho thành viên. Không cần tài khoản, thành viên chỉ nhập tên.
- Thành viên xem, bình chọn điểm muốn đi, góp ý và đề nghị đổi điểm. Người tạo quyết định áp dụng.
- Khi kế hoạch đổi: ai để lại email thì nhận email. App cũng tạo sẵn tin nhắn tóm tắt thay đổi để người tạo gửi vào nhóm Zalo.
- Người đi một mình dùng cùng luồng này, chỉ là không gửi link nhóm.

### 4.4 Sau chuyến đi
Một ngày sau khi về, app hỏi hai câu cho mỗi điểm: *có đáng đi không?* và *bạn đã trả bao nhiêu?* Kèm một nút chọn nhanh: *lúc đó vắng, vừa hay đông?* Hỏi thêm một câu chung: *tổng chi phí mỗi người?* Gửi qua email nếu có, và hiện khi mở lại link.

### 4.5 Đề cử quán
Người dùng dán link TikTok, Reels hoặc blog kèm tên quán. Quán vào mức "Đề cử" và chờ người quản trị duyệt.

### 4.6 Phong cách theo thành phố
Giao diện mang không khí của thành phố đang lên kế hoạch **[Bạn chốt]**. Với bản đầu là Đà Lạt.

Cách làm **[Đề xuất]**:
- Mỗi thành phố là một *theme*: màu, font tiêu đề, hình nền hoặc minh họa, chuyển động nhẹ, giọng văn. Bố cục và cách dùng giữ nguyên, để thêm thành phố sau này chỉ cần thêm theme.
- Phong cách thể hiện mạnh ở trang đầu và phần đầu kế hoạch. Phần lịch trình, giá và cảnh báo ưu tiên dễ đọc, kể cả ngoài nắng trên điện thoại.
- Ảnh, biểu tượng và font lấy từ nguồn có giấy phép tự do, ghi tên tác giả ảnh ở cuối trang. Không tự vẽ minh họa (đã thử, không đạt).
- Trang vẫn mở nhanh khi mạng yếu; tắt chuyển động nếu máy người dùng yêu cầu.

#### Mô tả Đà Lạt
Đô thị trên cao nguyên khoảng 1.500 m, "phố trong rừng, rừng trong phố". Se lạnh, ẩm, chậm rãi. Đặc điểm có nguồn:

| Đặc điểm | Nguồn |
|---|---|
| Rừng thông được xem là "phần hồn" của thành phố | [Dân trí](https://dantri.com.vn/du-lich/bao-ve-rung-thong-da-lat-giu-gin-ban-sac-va-ky-uc-xu-so-suong-mu-20260920101853357.htm) |
| Khoảng 80–85 ngày có sương mù mỗi năm, dày nhất tháng 9–10 | [Địa chí Đà Lạt](https://lamdong.gov.vn/sites/book/diachidalat/Phan2/C1-6.htm) |
| Biệt thự Pháp, cửa sổ hai lớp, lá sách nghiêng chống mưa tạt | [VietNamNet](https://vietnamnet.vn/kien-truc-phap-dac-biet-gia-tri-tai-da-lat-2199542.html) |
| Nhà thờ Con Gà: tường hồng nhạt, 70 tấm kính màu | [VOV](https://vovworld.vn/vi-VN/viet-nam-dat-nuoc-con-nguoi/ve-dep-kien-truc-nha-tho-con-ga-va-nha-tho-duc-ba-o-da-lat-1368904.vov5), [Wikipedia](https://vi.wikipedia.org/wiki/Nh%C3%A0_th%E1%BB%9D_ch%C3%ADnh_t%C3%B2a_%C4%90%C3%A0_L%E1%BA%A1t) |
| Ga Đà Lạt: ba khối mái nhọn, gợi núi Langbiang và nhà rông | [WOWWEEKEND](https://wowweekend.vn/chiem-nguong-5-cong-trinh-mang-hoi-tho-paris-hoa-le-giua-da-lat.html) |
| Thành phố sáng tạo về âm nhạc của UNESCO từ 31/10/2023 | [QĐND](https://www.qdnd.vn/van-hoa/doi-song/da-lat-phat-huy-danh-hieu-thanh-pho-sang-tao-am-nhac-cua-unesco-1064462) |

#### Chuyển thành phong cách web
Tất cả là **[Đề xuất]**, bạn điều chỉnh sau.

- **Cảm giác chung:** một buổi sáng nhiều sương, yên và ấm. Không làm kiểu "tiểu Paris" sang trọng.
- **Màu nền tảng:** xanh thông `#1F3A34` cho chữ và khối đậm, trắng sương `#E9EEEC` cho nền, hồng tường nhà thờ `#D9A19A` cho mảng phụ.
- **Hình nhận diện:** ảnh phong cảnh Đà Lạt ở đầu trang (Pete Walls, Unsplash). Biểu tượng Phosphor (MIT), font Signika (OFL).
- **Lịch trình:** các ngày nằm cạnh nhau, mỗi điểm một dòng. Nguồn, giá và nơi thay thế nằm trong bảng chi tiết khi bấm vào điểm. Chi phí tóm
  tắt bằng một thanh chia phần; mỗi ngày có nút đổi sang phương án ngày mưa.
- **Sương:** một lớp sương tan dần khi kế hoạch được tạo xong. Chỉ dùng ở khoảnh khắc này.
- **Âm nhạc:** không tự phát tiếng. Có thể gợi ý điểm nghe nhạc trong kế hoạch.
- **Giọng văn:** nhẹ, gần gũi, ngắn gọn. Cảnh báo và chi phí thì nói thẳng, không làm thơ.
- **Màu nhấn đổi theo mùa hoa của ngày đi:**

| Ngày đi | Hoa | Màu nhấn |
|---|---|---|
| Tháng 1–2 | Mai anh đào | Hồng `#C2557A` |
| Tháng 3–4 | Phượng tím | Tím `#6F5FA3` |
| Tháng 5–9 | Cẩm tú cầu | Xanh lam `#4A6FA5` |
| Tháng 10–12 | Dã quỳ | Vàng `#E0A21B` |

Màu nhấn chỉ dùng cho mảng màu, viền và hình minh họa. Chữ luôn là xanh thông trên nền sương (tương phản 10,5:1), vì vàng dã quỳ và hồng nhạt trên nền sương chỉ đạt 1,9:1, không đọc được.

Mùa hoa xê dịch vài tuần theo năm ([lịch tham khảo](https://merperle.vn/vi/properties/merperle-dalat-hotel/articles/canh-dong-hoa-da-lat)), nên màu chỉ tạo không khí. App không hứa hoa đang nở. Riêng tháng 12 dã quỳ thường đã cuối mùa.

## 5. Dữ liệu

### 5.1 Nguồn

| Nguồn | Được làm | Không làm |
|---|---|---|
| Blog, web địa điểm | Crawl nếu robots.txt cho phép; lấy tên, địa chỉ, giá, giờ mở cửa, ngày đăng, link | Chép bài viết, ảnh |
| TikTok, Instagram | Nhận link người dùng dán | Crawl: điều khoản cấm thu thập tự động khi chưa được phép |
| Google Maps **[Bạn chốt: dùng để lập danh sách quán]** | Tìm quán, lưu place ID; hiện rating và tối đa 5 review trực tiếp từ Google, có ghi nguồn; mở link chỉ đường | Scrape; lưu rating, review; cho máy chấm điểm từ review |
| OpenStreetMap | Lấy tọa độ, tính đường đi | |
| Gọi điện cho quán | Hỏi còn mở không, giờ mở cửa, giá món chính | Coi đó là bằng chứng quán ngon |

Tên và địa chỉ quán lưu trong app lấy từ blog, OpenStreetMap hoặc do quản trị viên nhập, không chép từ Google. Quán tìm thấy trên Google mà chưa có nguồn khác thì bắt đầu ở mức "Đề cử".

Quy tắc crawl: đọc cả `Content-Signal` trong robots.txt nếu có; bỏ qua trang không cho đưa nội dung vào AI; tối đa 1 request mỗi 5 giây cho mỗi trang; có email liên hệ để yêu cầu gỡ.

### 5.2 Mức tin cậy

Hai câu hỏi được tách riêng, vì gọi điện chỉ trả lời được câu thứ nhất.

**Thông tin có đúng không?**
- *Giá tốt*: có từ 3 nguồn độc lập trong 6 tháng gần nhất, hoặc đã gọi quán, hoặc có người dùng báo giá sau chuyến đi.
- *Giá tham khảo*: ít hơn mức trên. Luôn ghi rõ trên kế hoạch.

**Nơi này có đáng đến không?** Áp dụng chung cho quán ăn, điểm tham quan và hoạt động vui chơi **[Bạn chốt]**.
1. **Đề cử:** 1–2 nguồn. App không tự đưa vào kế hoạch, nhưng người dùng có thể tự thêm và thấy cảnh báo. Nhờ vậy quán mới vẫn có đường nhận phiếu.
2. **Nhiều nguồn:** từ 3 nguồn độc lập và không bị đánh dấu nghi seeding. Được đưa vào kế hoạch.
3. **Khách đã đến:** có phiếu từ ít nhất 3 chuyến khác nhau và điểm từ 0,65 trở lên. Được ưu tiên.

Nơi có phiếu từ ít nhất 3 chuyến mà điểm dưới 0,5 thì bị loại khỏi gợi ý và chờ quản trị viên xem lại.

**Riêng cho chỗ ít người biết:** quy tắc 3 nguồn sẽ loại mất những nơi này, nên có thêm nhãn **"Ít người biết"**. Điều kiện:
- có 1–2 nguồn độc lập;
- quản trị viên đọc review và đánh giá là *bình thường*;
- đã gọi điện, hoặc có bài dưới 6 tháng cho thấy nơi đó còn hoạt động;
- vào được hợp pháp và an toàn (xem bên dưới).

**Ăn uống phải tiện đường [Bạn chốt 24/12/2026]:** ưu tiên quán làm đường đi dài thêm không quá 4 km so với đi thẳng tới chỗ kế tiếp; không có mới tìm rộng hơn. Quán hiếm bắt buộc theo mức này và cách chỗ đang đứng tối đa 20 phút, không có thì thay bằng quán nhiều nguồn.

**Quán hiếm [Bạn chốt 24/12/2026: tăng tỉ lệ]:** quán ăn, cà phê tìm thấy trên Google Maps, chưa có bài viết nào nhắc và chưa ai duyệt. Khác với "Ít người biết" ở trên, app được tự xếp những quán này, tối đa 1 quán mỗi ngày (Yên tĩnh 2, Nổi tiếng 0, người dùng đổi được), cách điểm trước không quá 20 phút, và luôn ghi rõ là quán hiếm. Danh sách này nằm trong file công khai; thứ tự chọn đổi theo ngày đi để các nhóm không dồn vào một quán.

Nhãn này luôn đi kèm lời nhắc "ít thông tin, có thể không như mong đợi". Từ 3 chuyến có phiếu trở lên thì xét điểm như mọi nơi khác, và giữ nhãn nếu vẫn vắng.

**Riêng cho điểm tham quan và hoạt động:**
- Hoạt động mạo hiểm (vượt thác, zipline, trekking) chỉ được gợi ý khi đơn vị tổ chức cho biết giấy phép và bảo hiểm. Điểm cao không thay được điều kiện này.
- Không gợi ý nơi cấm vào, đất tư chưa cho phép, hoặc đường nguy hiểm khi mưa. Nơi vắng và xa trung tâm có ghi chú về đường đi và sóng điện thoại, và không xếp sau 16:00.
- Mỗi điểm ghi rõ: trong nhà hay ngoài trời, thời gian nên ở lại, giá vé.

### 5.3 Mức đông
Mức đông được lưu **tách khỏi điểm chất lượng**: nhiều phiếu không làm tăng điểm, chỉ làm điểm chắc chắn hơn. Mỗi nơi có mức *vắng / vừa / đông / chưa rõ* theo buổi và loại ngày (thường, cuối tuần, lễ).
- Ban đầu lấy từ câu hỏi khi gọi điện ("giờ nào đông, giờ nào vắng?") và từ blog. Sau đó cập nhật theo phản hồi của khách.
- Không chép biểu đồ giờ cao điểm của Google.
- *Chưa rõ* thì hiển thị là chưa rõ, không tính là vắng.
- Ngày lễ mà không đủ chỗ vắng thì app nói thẳng, không cố lấp cho đủ 70%.

**Tránh làm chỗ vắng thành chỗ đông:** mỗi nơi "Ít người biết" được gợi ý cho tối đa 3 nhóm mỗi ngày, sau đó app chọn nơi khác. Nơi đó cũng không nằm trong danh sách công khai.


### 5.4 Hạn chế seeding

**Thế nào là nguồn độc lập:**
- Nhiều bài trên cùng một trang tính là một nguồn.
- Bài gần giống nhau về câu chữ hoặc danh sách quán tính là một nguồn.
- Trang có lợi ích trực tiếp với quán (chính quán, khách sạn cùng chủ, bài ghi tài trợ) không được tính.

**Đọc review [Bạn chốt]; người đọc thay vì máy đọc [Đề xuất]:** khi duyệt quán, quản trị viên mở Google Maps, đọc review và ghi lại nhận định của mình: *bình thường*, *nghi ngờ* hoặc *rõ là seeding*. Dấu hiệu cần xem:
- nhiều review 5 sao dồn vào vài ngày;
- câu chữ giống nhau, chung chung, không nhắc món cụ thể;
- người viết chỉ có 1–2 review;
- review 1–2 sao kể cùng một vấn đề.

*Nghi ngờ* thì quán ở lại mức "Đề cử" tới khi có phiếu từ 3 chuyến. *Rõ là seeding* thì loại. App chỉ lưu nhận định, không lưu nội dung review. Lý do không để máy làm: chính sách Google cấm lưu review và tạo nội dung từ dữ liệu Maps, và API chỉ trả tối đa 5 review.

**Vote có trọng số [Bạn chốt]:** mỗi phiếu là "đáng đi" (1) hoặc "không" (0). Trọng số **[Đề xuất]**:

| Phiếu | Trọng số |
|---|---|
| Từ chuyến đã kết thúc, có ảnh hóa đơn hoặc vé | 2 |
| Từ chuyến đã kết thúc | 1 |
| Mỗi nguồn blog độc lập (tính là phiếu 1) | 0,5, tổng tối đa 2 |
| Người ngoài, không gắn với chuyến đi | 0,2, tổng tối đa 1 |

`điểm = (1,5 + tổng trọng số × phiếu) / (3 + tổng trọng số)`

Hai số 1,5 và 3 kéo quán ít phiếu về mức trung bình, để quán mới có 1–2 phiếu tốt không nhảy lên đầu. Ví dụ quán có 3 nguồn blog và 3 chuyến đi: cả 3 chuyến khen thì được 0,80; chỉ 1 chuyến khen thì còn 0,53.

Mỗi chuyến một phiếu cho mỗi quán. Nhiều người trong một nhóm trả lời thì lấy ý kiến đa số, hòa thì tính 0,5. Khi phiếu cho một quán tăng đột biến, app tạm giữ các phiếu đó để quản trị viên xem. Ảnh hóa đơn hoặc vé là tùy chọn, xóa sau khi duyệt. Nơi miễn phí không có vé thì phiếu vẫn tính trọng số 1.

Việc nhóm bình chọn điểm muốn đi khi lên kế hoạch là chuyện sở thích, **không** tính vào điểm chất lượng.

**Giới hạn cần nói thẳng:** cách này giảm chứ không loại bỏ seeding. Nhiều blog khác nhau vẫn có thể cùng được trả tiền. App ghi "được nhiều nguồn nhắc đến", không ghi "ngon" hay "người local khuyên".

### 5.5 Lượng dữ liệu trước khi ra mắt
- Khoảng 50 quán ăn và cà phê mức "Nhiều nguồn", 30 điểm tham quan và hoạt động, 10–15 chỗ "Ít người biết", và bảng giá phòng, xe, vé.
- **Gọi điện hết 50 quán và các điểm có người quản lý trước khi mở cho người dùng.** Nơi không gọi được vẫn dùng được, nhưng ghi "chưa gọi được".
- Khoảng 1/3 điểm tham quan là trong nhà, để có phương án khi mưa.

## 6. Cách tính

### 6.1 Kế hoạch
- LLM đọc sở thích ghi tự do và chọn từ danh sách địa điểm có sẵn, trả về ID. **LLM không được tự thêm địa điểm hay giá.** ID lạ bị loại.
- Code xếp lịch: kiểu chuyến đi, mức đông theo giờ, giờ mở cửa, thời gian di chuyển, thời gian ở mỗi điểm, giờ ăn, khoảng trống.
- Trước khi hiển thị, code kiểm tra lại: không trùng giờ, không đến lúc đóng cửa, có đủ thời gian di chuyển. Kế hoạch lỗi thì xếp lại, không hiển thị.

### 6.2 Chi phí
- Code cộng tiền, LLM không tính.
- Mỗi giá có mức thấp, mức cao, ngày cập nhật, nguồn, và loại ngày: thường, cuối tuần, lễ.
- Tổng hiển thị dạng khoảng, bằng tổng mức thấp đến tổng mức cao. Khoản dự phòng 10% ghi thành dòng riêng.
- Khoản tính theo nhóm (phòng, lẩu, thuê xe) chia theo số người thật, làm tròn lên số phòng và số xe.
- Phòng tính theo loại (dorm, homestay, khách sạn), không gợi ý khách sạn cụ thể. Người dùng đã đặt phòng thì nhập giá thật.
- Bản đầu có sẵn giá xe khách từ TP.HCM. Nơi xuất phát khác thì người dùng tự nhập chi phí đi lại.
- Chưa có giá ngày lễ thì cảnh báo rõ, không dùng giá ngày thường thay thế.

### 6.3 Thời tiết và đường đi
- Trong 7 ngày trước chuyến đi, app xem dự báo và *đề nghị* đổi sang phương án khi mưa. Người tạo quyết định.
- Đèo bị cấm hoặc sạt lở: quản trị viên đăng cảnh báo thủ công kèm nguồn.

## 7. Các phần cần xây

1. **Thu thập dữ liệu:** crawl, trích dữ kiện, gộp trùng, đếm nguồn độc lập.
2. **Trang quản trị:** duyệt quán, ghi nhận định review và kết quả gọi điện, sửa giá, đăng cảnh báo.
3. **Lập kế hoạch:** chọn điểm, xếp lịch, tính chi phí.
4. **Web app:** nhập yêu cầu, xem và sửa kế hoạch.
5. **Nhóm và phản hồi:** link nhóm, góp ý, thông báo, câu hỏi sau chuyến đi.

Thứ tự: 1 → 2 → 3 → 4 → 5. Phần 1 làm trước, vì nếu không gom đủ 50 quán "Nhiều nguồn" thì phải xem lại cả hướng đi.

**Công nghệ [Đề xuất]:** Next.js cho web, Postgres cho dữ liệu, Python cho phần thu thập. Nhà cung cấp LLM, email và dự báo thời tiết do người xây chọn.

## 8. Đo kết quả

Thử với **10 chuyến thật**. Các ngưỡng dưới đây là **[Đề xuất]**:

| Câu hỏi | Ngưỡng đạt |
|---|---|
| Chi phí thật có nằm trong khoảng dự toán? | 7/10 chuyến |
| Bao nhiêu điểm trong kế hoạch được đi thật? | 60% |
| Người chọn "Yên tĩnh" có thấy yên tĩnh? | 70% điểm được báo là vắng hoặc vừa |
| Có dùng lại cho chuyến sau? | 7/10 người tạo |
| Có điểm nào đóng cửa hoặc không tồn tại? | Tối đa 1 điểm trong cả 10 chuyến |

Không đạt chi phí thì sửa dữ liệu giá. Không đạt "dùng lại" thì xem lại ý tưởng trước khi thêm tính năng.

## 9. Rủi ro

| Rủi ro | Cách xử lý |
|---|---|
| Không có người xác minh tại chỗ **[Bạn cho biết]** | Gọi điện để kiểm tra thông tin; để khách đã đi xác nhận chất lượng; không hứa quá mức |
| Google Maps có sẵn tính năng lập lịch trình | Tập trung vào chi phí và độ tin cậy cho riêng Đà Lạt |
| Ít phiếu trong thời gian đầu | Dựa vào nguồn blog và đọc review thủ công; mức "Khách đã đến" sẽ còn hiếm và app không che điều đó |
| Hiểu sai chính sách Google | Đọc lại điều khoản gốc trước khi mở cho công chúng |
| Ít phản hồi sau chuyến đi | Chỉ hỏi 2 câu mỗi điểm; 10 chuyến đầu hỏi trực tiếp |
| Chỗ ít người biết không như mong đợi | Có nhãn và lời nhắc; mỗi ngày luôn có ít nhất 1 điểm từ mức "Nhiều nguồn" trở lên |
| Giá cũ | Giá quá 6 tháng tự chuyển thành "tham khảo" |
| Dữ liệu cá nhân | Chỉ lưu tên và email tự nguyện; xóa được theo yêu cầu; cần kiểm tra quy định Việt Nam trước khi mở rộng |

## 10. Phần để người xây tự quyết
Chi tiết bố trí màn hình (theo phong cách ở mục 4.6), thuật toán xếp lịch, ngưỡng nhận diện bài giống nhau, ngưỡng phản hồi đột biến, thời gian ở mặc định cho từng loại điểm.
