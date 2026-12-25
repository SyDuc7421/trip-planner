# Thiết kế: Nền dữ liệu và trang quản trị

Ngày 25/12/2026. Trạng thái: đã duyệt với các lựa chọn mặc định, đang làm. Bổ sung cho [thiết kế gốc](2026-12-22-dalat-trip-planner-design.md), mục 5.4 và phần 2 của mục 7.

## Mục đích

Mỗi thông tin trên web phải trả lời được: ai nói, nói khi nào, đã có người xác nhận chưa. Máy lo phần đọc bài; người quyết định phần máy không
biết được: quán còn mở không, hai quán có phải là một không, quán nào đáng gợi ý.

**Không làm lần này:** queue, chạy theo lịch, tự tìm bài mới, admin trên internet, nhiều người dùng, phiếu của khách.
**Phải tránh:**

- Lần crawl sau xóa hoặc ghi đè điều người đã xác nhận.
- Đưa nội dung bài gốc hoặc database lên repo hay web.
- Để gợi ý riêng của người làm app trông như có nhiều nguồn khen.

## Hiện trạng (đo ngày 25/12/2026)

| | Đà Lạt | Nha Trang |
|---|---|---|
| Nơi được tự xếp lịch | 88 / 407 | 65 / 269 |
| Trong đó thiếu giờ mở cửa | 9 | 17 |
| Trong đó là quán ăn, cà phê; chưa quán nào được gọi | 56 | 42 |
| Nơi có 2 nguồn, thiếu một nguồn là đủ | 51 | 45 |
| Bài đang dùng; cũ hơn 1 năm; không ghi ngày | 42; 11; 13 | 49; 23; 11 |

- `add_fact` chỉ điền chỗ trống, nên giờ mở cửa đầu tiên được giữ mãi, kể cả khi `crawl --refresh`.
- Nội dung bài không được lưu. Đổi prompt là phải tải lại mọi bài.
- `trip phone` ghi thẳng giờ mới vào `place`, không giữ giá trị cũ hay ngày xác nhận của riêng giờ mở cửa.
- `trip crawl` chưa chạy với Anthropic API trên bài thật.
- **Chưa rõ database mới nhất ở đâu.** Bản sao lưu gần nhất tìm thấy là `dalat.sql` có 273 nơi, gửi ngày 23/12; web đang có 676 nơi.
  Xem mục "Khôi phục database".

## Cách làm đã cân nhắc

### Trang quản trị

| Cách | Được | Mất |
|---|---|---|
| **Chạy trên máy: `trip admin` (đề xuất)** | Dùng ngay database và code Python hiện có; không cần đăng nhập, không tốn hosting, không lộ ra internet | Chỉ dùng được trên máy có cài app |
| Trang admin trên Vercel | Mở được trên điện thoại, ở đâu cũng dùng được | Cần Postgres trên cloud, đăng nhập, phân quyền; viết lại quy tắc bằng JavaScript |
| Giữ dòng lệnh, hoặc dùng Google Sheets | Gần như không phải làm gì | Dòng lệnh chậm khi có gần 100 quán cần gọi; Sheets không kiểm tra dữ liệu và phải đồng bộ hai chiều |

Khi giai đoạn 2 chuyển database lên cloud, `trip admin` vẫn dùng được: chỉ đổi `DATABASE_URL`. Lúc đó mới xét đưa admin lên web.

### Lưu dữ kiện

| Cách | Được | Mất |
|---|---|---|
| **Bảng `fact` theo từng bài, bảng `decision` cho người, giá trị hiển thị được tính ra (đề xuất)** | Biết nguồn từng giá trị, đổi quy tắc không cần crawl lại | Thêm bảng, phải sửa `export`, `join`, `report` |
| Giữ cột trong `place`, thêm cột ngày và nguồn | Sửa ít | Chỉ nhớ được một giá trị, không thấy mâu thuẫn |

## Dữ liệu

| Bảng mới | Nội dung |
|---|---|
| `raw_page` | `source_id, fetched_at, content_hash, etag, last_modified, text`. Thêm một dòng khi nội dung đổi, giữ bản cũ |
| `extraction` | `raw_page_id, prompt_version, model, answer (jsonb), dropped, created_at`; duy nhất theo ba cột đầu |
| `fact` | `place_id, source_id, field, value`. `field`: `address`, `opening_hours`, `indoor`. Giá vẫn ở bảng `price` |
| `decision` | `place_id, field, value (jsonb), basis, note, decided_at`. Chỉ thêm, không sửa; dòng mới nhất của mỗi `field` có hiệu lực |

- `decision.field`: `address`, `opening_hours`, `indoor`, `phone`, `verdict`, `access_ok`, `risky`, `licence_ok`, `recommended`, `hidden`.
- `decision.basis`: `phone`, `visit`, `official` (trang chính thức của quán), `research` (tự đọc và đối chiếu).
- `value` là `null` nghĩa là bỏ quyết định, quay về giá trị do máy tính. Sửa nhầm thì hoàn tác được.
- `phone_check` và `crowd` giữ nguyên. Các cột trong `place` là giá trị đang có hiệu lực, được cập nhật mỗi khi thêm quyết định, nên `export` và quy tắc
  tin cậy không phải đổi. Giá trị cũ được chép một lần: nhận định thành `decision` với `basis` là `legacy`; địa chỉ, giờ, trong nhà thành `fact`
  không có nguồn, dùng làm giá trị dự phòng.
- `raw_page.text` có bản quyền: chỉ nằm trong database, không xuất ra JSON, không commit.

### Chọn giá trị để hiện

Với `address`, `opening_hours`, `indoor`:

1. Có quyết định của người thì dùng quyết định đó.
2. Không có thì xét các bài được tính là nguồn. Có bài trong 365 ngày thì chỉ xét các bài đó, không có thì xét tất cả.
3. Lấy giá trị được nhiều **nhóm nguồn độc lập** đồng ý nhất (dùng `independent_groups` đang có). Bằng nhau thì lấy bài mới hơn; bài không ghi ngày xếp cuối.
4. Không có dữ kiện nào từ bài được tính thì dùng bài tài trợ hoặc trang của chính quán, rồi mới tới giá trị dự phòng cũ.

Địa chỉ có số nhà luôn được ưu tiên hơn địa chỉ chung chung như "Phường 10". Đổi sang số nhà hoặc đường khác thì xóa tọa độ để `trip locate` tìm lại.

So sánh theo dạng chuẩn hóa: `08h00 – 22h00` và `8:00 - 22:00` là một. Giờ không đọc được thì so theo chữ. Web vẫn nhận chuỗi gốc như hiện nay.

Nơi được đánh dấu **cần xem lại** khi các nhóm nguồn mâu thuẫn, khi bài mới hơn nói khác quyết định của người, hoặc khi quyết định về giờ mở cửa quá
183 ngày. Quyết định của người vẫn có hiệu lực trong lúc chờ xem lại.

### Crawl và trích

- `trip crawl` lưu bài trước, trích sau. Hai bước là hai transaction, nên lỗi LLM không làm mất bài đã tải.
- `--refresh` gửi `ETag` và `Last-Modified`. Bài không đổi, cùng `prompt_version` và `model` thì không gọi LLM.
- `trip extract` trích lại từ bài đã lưu, không tải lại web.
- Mỗi lần trích in số token vào, ra để tính chi phí thật.

## Trang quản trị

`uv run trip admin` mở `http://127.0.0.1:8020`. Giao diện tiếng Việt, có hai màn hình.

**1. Việc cần làm**

```text
Đà Lạt ▾        Đã gọi 0/56 quán

[Nghi trùng 4] [Mâu thuẫn 12] [Cần gọi 56] [Thiếu giờ 9] [Gần đủ nguồn 51]

Bánh căn Lệ       8 nguồn   giờ: 2 nguồn ghi khác nhau   chưa gọi   [Mở]
Lẩu gà lá é ...   8 nguồn   06:00 – 22:00                chưa gọi   [Mở]
```

Danh sách "Cần gọi" xếp nơi nhiều nguồn trước. Số liệu trong hình chỉ để minh họa, trừ các số đã nêu ở phần Hiện trạng.

**2. Một địa điểm**

```text
Bánh căn Lệ                          [Mở Google Maps]
Giờ mở cửa   đang hiện: 07:00 – 21:00
   ○ 07:00 – 21:00   vexere.com 07/10/2026, mia.vn 18/02/2026
   ○ 06:00 – 20:00   toplist.vn, không ghi ngày
   ○ Giá trị khác: [________]
Gọi điện     SĐT [________]  (•) còn mở ( ) đã đóng hẳn ( ) không gọi được
             Giá: món [____] từ [____] đến [____]   [+ thêm giá]
Nhận định    review: bình thường / nghi ngờ / seeding
Gợi ý        [ ] Nên thử   vì: [________]   căn cứ: đã đến / đã gọi / tự đối chiếu
Lịch sử      25/12 đổi giờ mở cửa, căn cứ: gọi điện   [Hoàn tác]
                                          [Lưu]  [Lưu và mở nơi tiếp theo]
```

"Nghi trùng" mở hai nơi cạnh nhau: là một nơi, hoặc là nơi khác. Không trả lời thì mục đó ở lại danh sách. Có thêm danh sách "Cần xét mạo hiểm" cho hoạt động chưa rõ cờ. Các lệnh `merge`, `join`, `review`, `phone` vẫn dùng được và gọi
chung một phần code với trang này.

**An toàn:** chỉ nghe ở `127.0.0.1`; từ chối yêu cầu có `Host` hoặc `Origin` lạ, để trang web khác mở trong trình duyệt không ghi được dữ liệu. Mọi
chữ lấy từ bài viết được hiện dưới dạng văn bản, không chèn thành HTML. Lưu xong không tự lên web: vẫn phải `export`, commit và push.

**Công nghệ (người xây chọn):** Starlette và uvicorn trong nhóm phụ thuộc tùy chọn `admin`; giao diện là một trang HTML và JavaScript thường.

## "Nên thử": gợi ý của người làm app

- Bắt buộc có lý do và căn cứ. Web hiện "Người làm app gợi ý", kèm lý do và ghi rõ *đã đến*, *đã gọi* hay *tự đối chiếu nguồn*.
- **Không** cộng vào số nguồn và không đổi nhãn "Nhiều nguồn".
- Căn cứ *đã đến*: được tự xếp lịch dù chưa đủ 3 nguồn. Căn cứ khác: chỉ được ưu tiên trong những nơi đã đủ điều kiện.
- Không vượt qua kiểm tra an toàn: nơi không vào được hợp pháp, hoạt động mạo hiểm chưa rõ giấy phép, nơi bị ghi là seeding hoặc đã đóng vẫn bị loại.
- Quán có trả tiền, mời ăn hoặc có quan hệ với người làm app thì không được đánh dấu.
- Sau 365 ngày thì vào danh sách cần xem lại.

JSON công khai thêm hai trường: `recommended` (`reason`, `basis`, `on`) và `confirmed` (`address`, `opening_hours`, `indoor`: mỗi trường có `basis`
và `on`). Nơi không có thì không ghi trường đó. Số điện thoại,
ghi chú riêng và lịch sử quyết định không được xuất.

Quyết định thêm khi làm (25/12/2026):

- Lý do lưu trong `decision.value`, căn cứ trong `decision.basis`. Nơi được đánh dấu giữ nguyên `level`; web coi là "Nhiều nguồn" khi `level` khác `nominated`.
- Nơi bị ghi là *nghi ngờ* cũng không được mở khóa bằng căn cứ *đã đến*: muốn vậy thì sửa nhận định trước.
- Nơi "Ít người biết" vốn không nằm trong file công khai. Chỉ khi đánh dấu với căn cứ *đã đến* thì mới được xuất.
- Trang giới thiệu tĩnh ghi rõ mọi nơi có từ 3 nguồn, nên bỏ qua nơi chỉ được xếp nhờ *đã đến*.
- Lý do hiện nguyên văn tiếng Việt ở cả bản tiếng Anh. Ô nhập từ chối số điện thoại.
- Hoàn tác giữ ngày của quyết định cũ, vì ngày này hiện trên web.

## Bộ bài chuẩn để đo chất lượng (golden set)

- 12 bài, mỗi thành phố 6: đủ quán ăn, cà phê, tham quan, bài dài, bài không ghi ngày. 8 bài để chỉnh prompt, 4 bài chỉ dùng để kiểm tra cuối.
- Claude Code ghi nhãn nháp, **bạn kiểm lại từng bài** trước khi dùng. Không kiểm thì phép đo chỉ cho biết hai model giống nhau đến đâu.
- Repo chỉ chứa link, `content_hash` và nhãn. Nội dung bài lấy từ database.
- `trip eval` in precision và recall của địa điểm, độ đúng của giờ, địa chỉ, giá, và số cặp gộp sai hoặc bỏ sót.

Ngưỡng đề xuất, chỉnh lại sau lần đo đầu:

| | Ngưỡng |
|---|---|
| Địa điểm | precision 0,95; recall 0,85 |
| Giá đúng nơi và đúng số tiền | precision 0,98 |
| Gộp nhầm hai nơi khác nhau | 0 trên bộ bài chuẩn |

### Lần đo đầu, 2026-12-25

5 bài `dev` có người kiểm nhãn, trả lời bằng sub-agent Haiku thay cho API:

| | Prompt cũ | Prompt mới |
|---|---|---|
| Địa điểm: precision / recall | 100% / 97,7% | 96,6% / 97,7% |
| Giá đúng nơi và số tiền: precision / recall | 100% / 84,4% | 98,9% / 95,6% |
| Tên món của giá đúng | 76/76 | 83/86 |
| Địa chỉ: precision / recall | 100% / 88,1% | 100% / 100% |
| Giờ mở cửa: precision / recall | 89,3% / 96,2% | 100% / 100% |
| Gộp nhầm | 0 | 0 |

- **Tiêu chí giá đã nới sau khi thấy điểm.** Ban đầu giá phải đúng cả tên món; theo cách đó prompt mới chỉ đạt 95,4%. Số tiền đúng nhưng tên món
  khác chữ với nhãn cũng bị tính sai, nên tên món giờ là một dòng điểm riêng. Đổi lại, nhầm vé người lớn với vé trẻ em không còn làm rớt tiêu chí.
- Prompt được chỉnh trên chính 5 bài này nên điểm có thể cao hơn thực tế. Cùng một bài, Haiku trả lời khác nhau giữa các lần chạy.

### Kiểm tra cuối trên bài chưa dùng để chỉnh prompt, 2026-12-25

Cùng prompt, vẫn là sub-agent Haiku, cả 12 nhãn đã có người kiểm. **Precision của địa điểm trên `held_out` chưa đạt.**

| | 3 bài `dev` mới | 4 bài `held_out` | Ngưỡng |
|---|---|---|---|
| Địa điểm: precision / recall | 100% / 93,8% | **85,4%** / 95,3% | 95% / 85% |
| Giá đúng nơi và số tiền: precision / recall | 100% / 89,1% | 100% / 100% | 98% / không đặt |
| Tên món của giá đúng | 47/49 | 17/18 | |
| Địa chỉ: precision / recall | 96,7% / 96,7% | 100% / 100% | |
| Giờ mở cửa: precision / recall | 100% / 100% | 64,7% / 73,3% | |

Gộp nơi trên cả 12 nhãn: gộp nhầm 0, bỏ sót 2/30.

- 7 nơi bị tính thừa đều có thật nhưng bài chỉ nhắc tên thoáng qua. 4 nơi trong số đó có thể là nhãn ghi sót; tính cả thì precision là 93,8%, vẫn chưa đạt.
- Giờ mở cửa sai vì máy chép cả "từ sáng sớm", "tới tối" và chữ "khoảng" trước giờ; đa số ở một bài.
- Mẫu nhỏ (43 nơi) nên vài lỗi làm điểm đổi nhiều. Lỗi của 4 bài này đã được xem chi tiết, nên nếu chỉnh prompt tiếp thì cần bài mới để kiểm tra.
- Nhãn "Con Tù Lì" giữ nguyên: quán ở Đà Lạt, theo địa chỉ trong bài và người kiểm nhãn đã tra Google. Đoạn mô tả trong bài ghi nhầm tỉnh Điện Biên, có thể vì vậy máy bỏ sót.
- Còn thiếu: chi phí API thật mỗi bài.

## Khôi phục database

Làm trước mọi việc khác. Có bản đầy đủ thì dùng bản đó. Không có thì `trip import` dựng lại từ `public/data/<thành phố>.json`:

- **Giữ nguyên `id`**, vì link chia sẻ, `*-extra.json` và `*-google.json` đang dùng.
- Khôi phục được: địa điểm, bài viết, liên kết giữa hai bên, giá, place ID.
- Không có trong JSON: câu trích, fingerprint của bài, các lần đã trả lời nghi trùng, cờ mạo hiểm. Ba thứ đầu có lại khi crawl lại; bài nào không tải
  được thì giữ liên kết cũ. Cờ mạo hiểm của loại `activity` phải xem lại bằng tay.
- Kiểm tra: `import` rồi `export` ra cùng danh sách nơi, cùng `suggest`, cùng số nguồn. Khác chỗ nào phải liệt kê chỗ đó.

Sau đó thêm lệnh `trip backup` ghi `backups/<ngày>.dump`, thư mục này không commit.

## Thứ tự làm

| PR | Nội dung | Xong khi |
|---|---|---|
| 1 | `import`, `backup`, bảng `fact` và `decision`, chuyển dữ liệu cũ | `import` rồi `export` không làm đổi web, ngoài khác biệt đã liệt kê |
| 2 | Lưu bài gốc (`raw_page`, `extraction`), `extract`, cách chọn giá trị, sửa lỗi giờ mở cửa | Bài mới ghi giờ khác thì web đổi theo; quyết định của người không bị đè |
| 3 | Trang quản trị | Làm được cả năm danh sách mà không cần dòng lệnh; hoàn tác được |
| 4 | "Nên thử" và nhãn "đã xác nhận" trên web, cả tiếng Anh | Nhãn đúng quy tắc ở trên, bộ xếp lịch qua mọi test cũ |
| 5 | Golden set, `trip eval`, chạy thử 5 bài với API thật | Có số đo chất lượng và chi phí thật mỗi bài |

PR vào `dev`. PR 3 có thể dùng ngay với dữ liệu cũ, nên bạn bắt đầu gọi quán được mà không phải chờ PR 5.

PR 2 chỉ cần Postgres để test bằng LLM giả. Crawl lại thật và PR 5 cần `ANTHROPIC_API_KEY`, `EXTRACT_MODEL` và `CONTACT_EMAIL`.

## Kiểm tra

- Quy tắc chọn giá trị: nhiều nhóm đồng ý, hai bài chép nhau, bài không ngày, bài cũ, quyết định của người, bỏ quyết định, giờ viết hai kiểu.
- Crawl lại bài đã đổi: dữ kiện cũ được thay, quyết định còn nguyên. Bài không đổi: không gọi LLM.
- `join` chuyển đủ `fact` và `decision`; hai nơi có quyết định trái nhau thì hỏi, không tự chọn.
- `export` không chứa số điện thoại, ghi chú riêng hay nội dung bài.
- Admin: `Host` và `Origin` lạ bị từ chối; chữ chứa thẻ HTML không chạy; thử trên trình duyệt thật.

## Đã chốt

1. **Database mới nhất ở đâu?** Trong container `dalat-pg` trên máy người làm app (tìm thấy ngày 25/12/2026), nên không cần dựng lại từ JSON.
2. **"Nên thử" có được đưa quán chưa đủ 3 nguồn vào lịch không?** Chỉ khi đã đến quán đó.
3. **Bạn sẽ gọi quán và ghi kết quả trên máy tính?** Có. Sau này nếu cần dùng trên điện thoại thì phải chọn admin trên web, và làm thêm đăng nhập cùng database cloud.
