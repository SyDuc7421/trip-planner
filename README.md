# trip-planner

Web app lập kế hoạch đi Đà Lạt và Nha Trang, tìm quán ăn, cà phê, chỗ chơi gần mình ở cả Sài Gòn. Khác biệt chính: nói rõ từng quán và từng mức giá đáng tin đến đâu.

- [Thiết kế](docs/superpowers/specs/2026-12-22-dalat-trip-planner-design.md)
- [Kế hoạch phần 1: dữ liệu](docs/superpowers/plans/2026-12-22-dalat-data-pipeline.md)
- Báo cáo dữ liệu: [Đà Lạt](docs/data-report-2.md), [Nha Trang](docs/data-report-nhatrang.md)

Gồm hai phần:

- `src/trip_data/`: công cụ dòng lệnh `trip` để gom, duyệt và xuất dữ liệu.
- `public/weather.js`: khả năng mưa. Dự báo 16 ngày của Open-Meteo, không cần key; xa hơn thì dùng tỉ lệ theo tháng ghi trong `public/cities/<thành phố>.js`.
  Gói miễn phí chỉ cho mục đích phi thương mại, dưới 10.000 lượt gọi mỗi ngày.
- `public/fields.js`: ô chọn, ô giờ, ô ngày theo giao diện của trang, thay cho ô mặc định của trình duyệt.
- `public/i18n.js`, `public/en.js`: giao diện tiếng Việt và tiếng Anh. Chữ tiếng Việt trong code là khóa, `en.js` ghi bản tiếng Anh. Mở thẳng bản tiếng Anh bằng `/?lang=en`.
  Tên quán, địa chỉ, tiêu đề bài giữ tiếng Việt. Thêm chữ mới hoặc `export` ra món, kiểu giờ mới mà chưa có bản dịch thì `tests/web/i18n.test.js` báo thiếu.
- `public/find.html`, `public/find.js`, `public/finder.js`: trang "Tìm một chỗ", lọc quán hoặc chỗ đi chơi còn mở lúc T. `public/page.js` là phần dùng chung với trang xếp lịch.
  `public/data/<thành phố>-extra.json` ghi tay giờ mở cửa, trong nhà hay ngoài trời, máy lạnh lấy từ bài viết, mỗi mục có câu trích và link.
  `trip export` không ghi đè file này; phần xếp lịch không dùng nó. Bộ lọc máy lạnh bật bằng `airCon: true` trong `public/cities/<thành phố>.js`.
  Nút "Gần tôi" tính khoảng cách ngay trên trình duyệt từ `public/data/<thành phố>-geo.json`; vị trí người dùng không được lưu, không gửi đi, không vào link.
  Không có file này thì nút tự ẩn.
- `public/`: web tĩnh, đọc `public/data/<thành phố>.json`. Không build, không database, không thư viện ngoài.
- `api/feedback.js`: Vercel Function nhận góp ý, lưu vào Vercel Blob. Đây là phần duy nhất dùng `package.json`.

## Cài đặt

Cần Python 3.13, [uv](https://docs.astral.sh/uv/) và Postgres 16.

```bash
uv sync
createdb dalat
```

| Biến môi trường | Dùng cho |
|---|---|
| `DATABASE_URL` | Mọi lệnh. Ví dụ `postgresql:///dalat` |
| `CONTACT_EMAIL` | `crawl`, `locate`. Email này hiện công khai trong User-Agent, để trang web liên hệ khi muốn gỡ |
| `EXTRACT_MODEL` | `crawl`. ID model, xem [danh sách](https://platform.claude.com/docs/en/about-claude/models/overview) |
| `ANTHROPIC_API_KEY` | `crawl` |
| `GOOGLE_MAPS_API_KEY` | `discover`, `scout --api` (không bắt buộc) |

Bảng trong database tự được tạo ở lần chạy đầu.

### Trang quản trị

```bash
uv sync --extra admin
uv run --extra admin trip admin
```

Lệnh mở `http://127.0.0.1:8020`, chỉ dùng được trên máy này. Trang liệt kê việc cần người làm (nghi trùng, cần xem lại, cần gọi, thiếu giờ,
còn thiếu một nguồn, cần xét mạo hiểm) và thay cho `merge`, `review`, `phone`; riêng giờ đông khách vẫn ghi bằng `trip phone`. Mọi quyết định
hoàn tác được. Lưu ở đây chưa đổi web: vẫn phải `export`, commit và push. Nên `trip backup` sau mỗi buổi làm.

**Nên thử:** đánh dấu một nơi cần lý do và căn cứ (đã đến, đã gọi, tự đối chiếu). Lý do hiện công khai trên web dưới tên "Người làm app gợi ý",
nên không ghi số điện thoại hay chuyện riêng. Gợi ý không tính là nguồn. "Đã đến" cho phép tự xếp lịch dù chưa đủ 3 nguồn, và đưa cả nơi ít người
biết lên web; căn cứ khác chỉ được ưu tiên trong những nơi đã đủ điều kiện. Nơi không vào được hợp pháp, hoạt động mạo hiểm chưa rõ giấy phép, nơi
nghi ngờ hoặc rõ là seeding và nơi đã đóng vẫn không được tự xếp.

### Database

Database không nằm trong repo. Mất database, hoặc cài trên máy mới mà không có bản sao lưu, thì dựng lại từ file JSON của web:

```bash
uv run trip import
uv run trip --city nhatrang import
```

Id được giữ nguyên. Không có trong JSON nên mất: câu trích, các lần trả lời nghi trùng, dấu vân tay của bài. Lệnh in ra chỗ khác so với file gốc.

`uv run trip backup` ghi `backups/<ngày giờ>.dump`, không commit. Nạp lại vào một database trống:
`pg_restore --no-owner --dbname=dalat backups/<file>.dump`.

Postgres chạy trong Docker và máy không cài `pg_dump` thì sao lưu bằng công cụ trong container (thay `dalat-pg` bằng tên container):

```bash
mkdir -p backups && docker exec dalat-pg pg_dump -U postgres -Fc --no-owner dalat > "backups/$(date +%Y%m%d-%H%M).dump"
```

Bảng `fact` ghi từng bài nói gì, bảng `decision` ghi điều người quyết định (gọi điện, đọc review). Crawl lại không đổi quyết định của người.
Chưa có quyết định thì địa chỉ, giờ mở cửa, trong nhà lấy theo nhiều nguồn độc lập đồng ý nhất, ưu tiên bài trong 365 ngày (`src/trip_data/facts.py`).
Bảng `raw_page` lưu nội dung bài để trích lại. Nội dung này có bản quyền: không xuất ra JSON, không commit.

## Thứ tự làm

1. `uv run trip crawl`: tải các link trong `seeds/dalat.txt`, trích quán và giá. Chạy lại thì chỉ tải link mới; thêm `--refresh` để hỏi lại mọi link,
   bài không đổi thì không gọi LLM. Cuối lệnh in số token đã dùng. Đổi prompt hoặc model thì chạy `uv run trip extract`, không phải tải lại bài.
2. `uv run trip merge`: trả lời các trường hợp nghi trùng quán.
3. `uv run trip places`: xem danh sách và id. Thấy hai dòng là cùng một nơi thì gộp bằng `uv run trip join`.
4. `uv run trip review ID`: đọc review trên Google Maps rồi ghi nhận định.
5. `uv run trip phone ID`: ghi kết quả gọi điện.
6. `uv run trip locate`: tìm tọa độ từ địa chỉ.
7. `uv run trip report`: xem đã đủ dữ liệu để làm web chưa.
8. `uv run trip export`: ghi `public/data/dalat.json` cho web. File này công khai; chỗ ít người biết không được xuất.

### Đo chất lượng trích dữ liệu

`golden/<thành phố>/*.json` là 12 bài có nhãn: 8 bài `dev` để chỉnh prompt, 4 bài `held_out` chỉ để kiểm tra cuối. File chỉ có link, `content_hash`
và nhãn, không có nội dung bài. Nhãn có `"checked": false` là bản nháp, chưa có người so với bài nên `trip eval` bỏ qua.
Nơi có hai chi nhánh thì ghi thêm `address2`; máy ghi địa chỉ nào trong hai cũng tính là đúng.

1. `uv run trip golden`: tải 12 bài vào database, không gọi LLM. Nên trỏ `DATABASE_URL` vào một database riêng.
2. `uv run trip eval`: in precision, recall của địa điểm và giá (đúng nơi, đúng số tiền), các trường khác, số cặp gộp nhầm hoặc bỏ sót, chi phí mỗi bài. Lệnh in ước tính
   và hỏi trước khi gọi API; bài đã hỏi với cùng prompt và model thì dùng lại. Thêm `--limit 5` để đo 5 bài, `--split held_out` cho lần kiểm tra cuối.

`uv run trip link` tìm đúng địa điểm trên Google Maps cho từng nơi được tự xếp vào lịch (thêm `--all` cho mọi nơi) và lưu place ID, để nút
"Mở trên Google Maps" mở thẳng địa điểm thay vì trang tìm kiếm. Lệnh so tên và số nhà trước, sau đó mới lấy nơi có rating cao nhất; nơi không
chắc thì để trống và web ghi rõ là link tìm kiếm. Cần Playwright như `trip scout`. Xem lại ở `candidates/<thành phố>-links.csv`, rồi `export`.

`uv run trip geo` ghi `public/data/<thành phố>-geo.json`: tọa độ các nơi trên web, lấy từ kết quả `scout` và `link` trong `candidates/`. Chạy lại
sau mỗi lần `link` rồi `export`. Nơi chưa có tọa độ vẫn được gợi ý theo khu vực. Tọa độ lấy từ Google, đăng lại là trái điều khoản; muốn gỡ thì xóa file.

Thêm nơi mới bằng tay: `uv run trip discover "bánh căn Đà Lạt"` để lấy place ID, rồi
`uv run trip add "Tên quán" --kind food --address "..." --google-id ID`.

### Tìm ứng viên trên Google Maps

`trip scout` mở Google Maps trên máy bạn, cuộn hết danh sách và lọc quán theo số sao và số lượt đánh giá. Không cần API key hay database.

```bash
uv sync --extra scout
uv run --extra scout trip scout
```

Cần có Google Chrome. Lệnh mở Chrome với profile riêng ở `.cache/scout-profile` (không commit), không đụng tới Chrome bạn đang dùng.

Lệnh trên chạy hết từ khóa trong `seeds/dalat-keywords.txt`. Chỉ chạy vài từ khóa thì ghi thẳng: `trip scout "bánh căn Đà Lạt" "phở Đà Lạt"`.

- Ngưỡng nằm ở `SCOUT_TIERS` trong `src/trip_data/constants.py`: trên 100 lượt thì từ 4 sao, từ 20 đến 100 lượt thì từ 4,5 sao.
- Kết quả ở `candidates/dalat.csv`, không commit và không tự lên web. Muốn thêm từng quán vào database thì dùng `trip add ... --google-id ID`.
- Có lúc Google ẩn số lượt đánh giá với khách chưa đăng nhập. Khi đó chỉ lọc được từ 4 sao và cột `reviews` để trống. `trip scout --login`
  mở cửa sổ để tự đăng nhập vào profile riêng; nên dùng tài khoản phụ.
- Có `GOOGLE_MAPS_API_KEY` thì thêm `--api`: lọc được cả số lượt, không cần Playwright. Tối đa 60 quán và 3 lượt gọi tính phí mỗi từ khóa.
- Nếu Google hiện trang xin đồng ý cookie, tự bấm trong 2 phút. Gặp CAPTCHA thì lệnh dừng, không tìm cách vượt qua.
- Trái điều khoản của Google và có thể làm IP bị chặn. Google đổi giao diện thì lệnh có thể hỏng.

### Đưa ứng viên lên web

Cần `GOOGLE_MAPS_API_KEY`: bật "Places API (New)" và billing trong Google Cloud, nên đặt quota để không vượt mức miễn phí.

1. Thử một từ khóa: `uv run trip scout --api "bánh căn Đà Lạt"`. Ổn thì chạy hết: `uv run trip scout --api`.
2. `uv run trip publish`: ghi `public/data/dalat-google.json`. Lệnh liệt kê các quán chưa đưa lên vì có thể trùng nơi đã có hoặc không đúng loại;
   muốn đổi thì ghi vào `seeds/dalat-google.txt` rồi chạy lại.
3. Xem thử web ở máy, commit file JSON rồi push.

- File này tách khỏi `dalat.json` và không cần database. Muốn gỡ thì xóa file. Chạy lại `publish` sau mỗi lần `export`, vì id có thể đổi.
- Quán chỉ có trên Google thì người dùng tự chọn được. Riêng quán có `"rare": true` (quán hiếm) thì web tự xếp: kiểu Cân bằng tối đa 1 quán mỗi ngày,
  Yên tĩnh 2, Nổi tiếng 0; người dùng đổi được trong form. Quán hiếm luôn có nhãn riêng, không tính là "Nhiều nguồn",
  và chỉ được xếp khi cách chỗ đang đứng tối đa 20 phút, đi vòng thêm không quá 4 km.
- Bữa ăn, cà phê ưu tiên nơi tiện đường tới chỗ kế tiếp (đi vòng thêm không quá 4 km), không có mới tìm rộng hơn.
- Máy tránh xếp một loại món hai lần trong ngày. Chọn "Chỉ ăn chay" thì bữa nào chưa có quán chay đủ nguồn sẽ để trống và gợi ý quán chay để tự chọn;
  quán chay nhận ra qua tên quán.
- File hiện tại không do `publish` tạo: 142 quán chọn từ kết quả quét bằng trình duyệt, chỉ có tên, loại, khu vực ước chừng, place ID và link Maps. Chạy `publish` sẽ
  ghi đè danh sách này.
- File do `publish` tạo chứa tên, địa chỉ và rating từ Google, trái điều khoản về lưu và đăng lại nội dung.

### Sài Gòn: từ bảng tính

Sài Gòn chỉ có "Tìm một chỗ", chưa xếp lịch (`planner: false` trong `public/cities/index.js`). Quán ăn lấy từ Google Maps và bảng tính
[Food tour SG](https://docs.google.com/spreadsheets/d/1uJk8tFBuAJDHo8XD7J69vzjufjPwGyXqxsU5kzA2R-8/edit?gid=0#gid=0), bản tải ngày 26/12/2026 ở
`seeds/saigon-sheet.csv`. Không cần database.

```bash
grep -v '^#' seeds/saigon-food-keywords.txt | tr '\n' '\0' | xargs -0 uv run trip --city saigon scout --out candidates/saigon-food.csv # thêm quán ăn
uv run trip --city saigon sheet --scan   # tìm từng quán trên Google Maps, khoảng một giờ; dừng giữa chừng thì chạy lại để làm tiếp
uv run trip --city saigon sheet --details # giờ mở cửa và các địa chỉ còn thiếu tọa độ, vài giờ nếu nhiều quán mới; Google đòi CAPTCHA thì dừng, để sau chạy tiếp
                                         # thêm --first tanbinh --first q5 để đọc giờ các khu vực đó trước
uv run trip --city saigon sheet          # ghi public/data/saigon.json, saigon-google.json, saigon-geo.json
```

- Quán ăn chỉ có trên Google: từ 4 sao và 100 đánh giá. Loại món (`src/trip_data/food.py`) đọc từ loại hình trên Google và tên quán, không đọc từ từ khóa đã tìm;
  không rõ món thì bỏ. Quán cùng địa chỉ và trùng một từ trong tên với quán của bảng tính cũng bỏ. Thêm món mới thì sửa `DISHES` và bộ lọc `tags` trong
  `public/cities/saigon.js`.
- Cà phê, chỗ chơi: `trip --city saigon scout --out candidates/saigon-cafe.csv` (và `saigon-sight.csv`) với từ khóa trong `seeds/saigon-*-keywords.txt`.
  Chỉ lấy nơi đủ điểm, tên đúng loại, có ít nhất 100 đánh giá (cà phê) hoặc 150 (chỗ chơi; nhà thờ 500).
- Quận của nơi chỉ có trên Google lấy theo tọa độ và ranh giới trước 7/2025 trong `seeds/saigon-districts.json`, tải từ OpenStreetMap (ODbL, phải ghi nguồn)
  qua Overpass API, `date:"2025-06-01"`, `admin_level=6`. Bình Chánh, Củ Chi, Cần Giờ không có trong bộ lọc nên để trống.
- Nơi trùng tên và cách quán của bảng tính dưới 100 m là cùng một quán.
- Bỏ quán Google ghi đóng cửa vĩnh viễn và quán dưới 4 sao. Điểm sao không đưa lên web.
- Chỉ dùng trang Google Maps trùng cả địa chỉ. Không có trang trùng tên thì lấy tọa độ của nơi khác cùng số nhà; không có nữa thì hỏi phần chỉ đường của Google (`--details`), chỉ nhận khi
  địa chỉ Google hiểu trùng đường và số nhà (lệch tối đa 10 số) hoặc trùng tên chợ, chung cư. Còn lại không có khoảng cách.
- Giờ ghi mơ hồ ("18h-hết") không đoán: quán vào nhóm chưa rõ giờ, chữ gốc nằm ở phần ghi chú.
- Nơi chưa có giờ thì lấy giờ trên trang Google Maps, có đánh dấu "Theo Google Maps" (`hours_from`). Lưu và đăng lại giờ của Google trái điều khoản của họ.
  Muốn bỏ: xóa `candidates/saigon-hours.csv` rồi chạy lại `trip --city saigon sheet`.

## Web

Chạy ở máy sau khi đã `export`: `python3 -m http.server -d public`, rồi mở http://localhost:8000.

Đưa lên Vercel: import repo, để Framework Preset là "Other". Vercel phục vụ thẳng thư mục `public/`, không cần `vercel.json`.
Mục góp ý cần thêm một Blob store, xem phần Góp ý bên dưới. Đổi dữ liệu thì `export`, commit file JSON rồi push.

Sửa lịch bằng tay:

- Kéo thả (hoặc phím mũi tên trên nút kéo) để đổi thứ tự hay chuyển ngày, thêm mục tự ghi, sửa giờ. Ngày đã sửa tay được giữ nguyên thứ tự,
  app chỉ tính lại giờ; bấm "Để app xếp lại" để trả ngày đó về cho app. Logic ở `public/edits.js`, kéo thả ở `public/drag.js`.
- Đổi địa điểm không tự khóa: "Xếp lại phần chưa khóa" có thể thay nó, trừ khi đã bấm khóa.
- Lịch đang làm lưu trong `localStorage`, mỗi thành phố một bản. Mở link của người khác không ghi đè bản này cho tới khi sửa.

Nhạc nền (`public/music.js`) do trình duyệt tự tạo
bằng Web Audio nên không có bản quyền; mặc định tắt, chỉnh âm lượng ở hằng `VOLUME`.

### Cài lên điện thoại (PWA)

Android (Chrome): menu ⋮ > "Cài đặt ứng dụng" (hoặc "Thêm vào màn hình chính"). iPhone (Safari): Chia sẻ > "Thêm vào MH chính". Cần HTTPS hoặc `localhost`.

- `public/manifest.webmanifest`: tên, icon (`public/icons/`), màu của app.
- `public/sw.js`: lưu sẵn hai trang chính và dữ liệu mọi thành phố để mở khi mất mạng. Có mạng thì luôn lấy bản mới, nên deploy xong là thấy ngay.
  Trang lịch mẫu được lưu khi đã mở một lần. Dự báo mưa và gửi góp ý vẫn cần mạng.
- Thêm file vào `public/` hoặc thêm thành phố thì thêm vào `SHELL` trong `sw.js`; quên thì `tests/web/pwa.test.js` báo lỗi.

### SEO

`npm run pages` tạo sẵn trang tĩnh cho từng thành phố và lịch mẫu 2, 3, 4 ngày (tiếng Việt và tiếng Anh), cùng `sitemap.xml` và `robots.txt`.
Chạy lại sau mỗi lần `export` hoặc sửa bộ xếp lịch rồi commit; quên thì `tests/web/pages.test.js` báo lỗi. Đổi domain thì sửa hằng `SITE` trong
`scripts/pages.js` và phần `<head>` của `index.html`, `find.html`. Thành phố mới cần thêm `SLUGS`, link ở mục `#guides` của hai trang và ảnh
`public/cities/<id>-og.jpg` cỡ 1200x630.

### Góp ý

Form ở cuối trang gửi tới `/api/feedback`, mỗi góp ý là một file `feedback/<ngày>/<giờ>-<loại>.json` trong Blob store. Không lưu IP hay trình duyệt.
Cài một lần trên Vercel:

1. Project > Storage > tạo Blob store, chọn **Private** (không đổi được về sau), nối với project. Vercel tự thêm biến môi trường.
2. Redeploy. Đọc góp ý ở Storage > Blob.
3. Nên thêm một rule rate limit cho đường dẫn `/api/feedback` trong Firewall. Gói Hobby vượt 2.000 lượt ghi một tháng thì Blob bị khóa 30 ngày.

Chưa nối store, hoặc chạy bằng `python3 -m http.server`, thì form báo chưa gửi được và giữ nguyên nội dung.

## Thêm thành phố

Lấy Nha Trang, id `nhatrang`, làm ví dụ:

1. Thêm một mục vào `CITIES` trong `src/trip_data/cities.py` (nếu chưa có) và các link bài viết vào `seeds/nhatrang.txt`.
2. Muốn dùng `trip scout` thì thêm từ khóa vào `seeds/nhatrang-keywords.txt`. Chạy các lệnh như trên với `uv run trip --city nhatrang ...`.
3. Chép `public/cities/dalat.js` thành `nhatrang.js`, sửa khu vực, món ăn, mức giá, màu và icon (`theme.icon`, tên trong `public/icons.js`); thêm một dòng vào `public/cities/index.js`.
   Ảnh đầu trang khai trong `theme.photo`, chỉ dùng ảnh có giấy phép tự do và ghi tên tác giả, giấy phép. Web mở bằng `/?city=nhatrang`,
   tên thành phố tự hiện ở đầu trang. Thêm bản tiếng Anh cho các nhãn của thành phố vào `public/en.js`.
4. Điểm đi gần cả ngày (đảo, công viên lớn) khai trong `dayTrips` và `stay`. Chuyến từ 3 ngày trở lên được xếp một điểm như vậy vào ngày thứ hai.

## Giới hạn

- `trip crawl` không crawl TikTok, Instagram, Facebook, Google Maps. Database không lưu rating hay review của Google; riêng
  `trip scout` và `trip publish` ghi rating vào file riêng.
- Quy tắc nguồn độc lập giảm seeding chứ không loại bỏ được: nhiều blog khác nhau vẫn có thể cùng được trả tiền.

## Test

```bash
createdb dalat_test
TEST_DATABASE_URL=postgresql:///dalat_test uv run --extra admin pytest
```

Test phần xếp lịch của web (Node 22 trở lên): `node --test "tests/web/*.test.js"`.

Test gọi API thật (tốn tiền, cần `ANTHROPIC_API_KEY` và `EXTRACT_MODEL`): `uv run pytest -m live`.
