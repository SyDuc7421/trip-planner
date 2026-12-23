# Dữ liệu Đà Lạt (phần 1/5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Công cụ dòng lệnh `dalat` gom quán, điểm tham quan và giá từ blog, tính mức tin cậy, và báo đã đủ dữ liệu để làm web hay chưa.

**Architecture:** Crawler tải bài được phép. LLM trích dữ kiện, code đối chiếu lại từng dữ kiện với nguyên văn bài. Kết quả được gộp trùng rồi lưu vào Postgres. Quy tắc tin cậy là hàm thuần, không đụng database, để các phần sau dùng lại.

**Tech Stack:** Python 3.13, uv, Postgres 16, psycopg 3, httpx, trafilatura, tldextract, rapidfuzz, typer, pytest, Anthropic SDK.

**Spec:** `docs/superpowers/specs/2026-12-22-dalat-trip-planner-design.md` (mục 5, 6.2)

## Các kế hoạch tiếp theo

Phần 2 trang quản trị, 3 lập kế hoạch, 4 web app và theme, 5 nhóm và phản hồi. Mỗi phần có kế hoạch riêng, viết sau khi báo cáo ở Task 8 đạt. Trong phần 1, việc duyệt và ghi kết quả gọi điện làm qua dòng lệnh.

## Global Constraints

- Chỉ crawl trang mà robots.txt cho phép; bỏ qua trang có `Content-Signal` ghi `ai-input=no`.
- Tối đa 1 request mỗi 5 giây cho mỗi trang.
- Không crawl TikTok, Instagram, Facebook, Google Maps.
- Từ Google chỉ được lưu place ID. Không lưu tên, địa chỉ, tọa độ, rating, review.
- Không lưu nội dung bài hay ảnh vào database. Chỉ lưu dữ kiện, link, ngày đăng và câu trích tối đa 200 ký tự.
- LLM không được là nguồn của tên hay giá: dữ kiện không khớp nguyên văn thì bỏ.
- Dữ liệu "6 tháng gần nhất" nghĩa là trong 183 ngày.
- Tiền lưu bằng số nguyên VND.
- User-Agent là `DalatPlannerBot/0.1 (+<CONTACT_EMAIL>)`. `CONTACT_EMAIL` lấy từ biến môi trường, thiếu thì lệnh crawl dừng và báo lỗi. Không ghi email vào code.
- API key chỉ lấy từ biến môi trường.

## Review Focus

1. **Địa chỉ theo phường cũ và mới** ("Phường 10" và "Phường Xuân Hương"): cùng số nhà và tên đường thì vẫn là một quán. → Task 5
2. **Giá viết tắt** ("25-40k", "1,5 triệu", "25 đến 40.000 đồng"): đọc đúng cả hai đầu. → Task 2
3. **Bài ghi "2026" ở tiêu đề nhưng đăng từ lâu, hoặc không có ngày:** không được tính là giá mới. → Task 3, 6
4. **robots.txt bị lỗi máy chủ hoặc timeout:** coi như không được phép; 404 thì được phép. → Task 3
5. **Tiếng Việt gõ khác bảng mã (NFC và NFD):** cùng một tên phải khớp nhau. → Task 2

## File Structure

```
trip-planner/                gốc repo
  pyproject.toml
  seeds.txt                  link blog, mỗi dòng một link
  src/dalat_data/schema.sql
  src/dalat_data/
    text.py                  chuẩn hóa tên, địa chỉ, đọc giá
    models.py                dataclass và enum dùng chung
    crawl.py                 robots, giới hạn tốc độ, tải bài
    extract.py               gọi LLM và đối chiếu nguyên văn
    resolve.py               gộp quán trùng
    trust.py                 nguồn độc lập, điểm, mức tin cậy
    places_api.py            place ID từ Google, tọa độ từ OSM
    db.py                    đọc, ghi Postgres
    cli.py                   lệnh `dalat`
  tests/                     test_<module>.py, conftest.py
```

---

### Task 1: Khung dự án và database

**Files:** Create `pyproject.toml`, `src/dalat_data/schema.sql`, `src/dalat_data/{__init__,models,db}.py`, `tests/conftest.py`, `tests/test_db.py`, `.gitignore`

**Interfaces — Produces** (`models.py`):

```python
class Kind(StrEnum): FOOD="food"; CAFE="cafe"; SIGHT="sight"; ACTIVITY="activity"
class DayType(StrEnum): WEEKDAY="weekday"; WEEKEND="weekend"; HOLIDAY="holiday"; UNKNOWN="unknown"
class Unit(StrEnum): PERSON="person"; ITEM="item"; GROUP="group"; NIGHT="night"; DAY="day"
class Verdict(StrEnum): UNREVIEWED="unreviewed"; NORMAL="normal"; SUSPECT="suspect"; SEEDED="seeded"
class Crowd(StrEnum): QUIET="quiet"; MEDIUM="medium"; BUSY="busy"; UNKNOWN="unknown"

@dataclass(frozen=True)
class Page: url: str; domain: str; title: str; text: str; published_on: date | None
@dataclass(frozen=True)
class PriceFact: item: str; low: int; high: int; unit: Unit; day_type: DayType; quote: str
@dataclass(frozen=True)
class PlaceFact:
    name: str; address: str | None; kind: Kind; indoor: bool | None
    opening_hours: str | None; own_business: bool; quote: str; prices: tuple[PriceFact, ...]
@dataclass(frozen=True)
class PageFacts: sponsored: bool; places: tuple[PlaceFact, ...]
```

`db.py`: `connect(url: str) -> Connection`, `migrate(conn) -> None` (chạy `schema.sql`, chạy lại không lỗi).

Bảng trong `schema.sql`:

| Bảng | Cột chính |
|---|---|
| `source` | id, url (unique), domain, title, published_on, fetched_at, sponsored, shingles (bigint[]) |
| `place` | id, name, norm_name, address, street_key, kind, indoor, opening_hours, phone, lat, lng, google_place_id (unique), verdict, verdict_note, access_ok, access_note, risky, licence_ok |
| `mention` | place_id, source_id, own_business, quote; khóa chính (place_id, source_id) |
| `price` | id, place_id, item, low, high, unit, day_type, origin (`blog`/`phone`/`trip`), source_id, observed_on |
| `phone_check` | id, place_id, called_on, reached, still_open, note |
| `crowd` | place_id, daypart (`morning`/`noon`/`afternoon`/`evening`), day_type, level |
| `merge_queue` | id, source_id, fact (jsonb), candidate_ids (int[]), resolved |
| `google_candidate` | google_place_id (khóa chính), status (`new`/`added`/`ignored`) |

Ràng buộc: `low > 0 AND high >= low`; `verdict` mặc định `unreviewed`; `access_ok`, `licence_ok` để null nghĩa là chưa biết.

- [ ] **Step 1:** Trong gốc repo, tạo `pyproject.toml` với script `dalat = "dalat_data.cli:app"`. `.gitignore` gồm `.env`, `.venv`, `.cache`.
- [ ] **Step 2: Test.** `conftest.py` có fixture `conn`: nối tới `TEST_DATABASE_URL`, tạo schema tạm, `migrate`, xóa sau mỗi test.

```python
def test_migrate_twice_is_safe(conn): migrate(conn); migrate(conn)
def test_price_rejects_high_below_low(conn):
    # insert low=40000, high=25000
    with pytest.raises(psycopg.errors.CheckViolation): ...
```

- [ ] **Step 3:** `uv run pytest tests/test_db.py` → FAIL.
- [ ] **Step 4:** Viết `schema.sql`, `models.py`, `db.py`. Chạy lại → PASS.
- [ ] **Step 5:** Commit `chore: project skeleton and schema`.

### Task 2: Đọc tên, địa chỉ và giá tiếng Việt

**Files:** Create `src/dalat_data/text.py`, `tests/test_text.py`

**Interfaces — Produces:**
- `norm(s: str) -> str`: NFC, chữ thường, bỏ dấu, `đ`→`d`, bỏ ký tự đặc biệt, gộp khoảng trắng.
- `norm_name(s: str) -> str`: như `norm`, bỏ tiền tố `quan`, `tiem`, `nha hang`, `quan ca phe`, `tiem ca phe`, `cafe`, `coffee` khi sau đó vẫn còn ít nhất 1 từ.
- `street_key(address: str | None) -> str | None`: số nhà và tên đường đã chuẩn hóa, bỏ phường, thành phố, tỉnh. Không có số nhà thì trả `None`.
- `parse_vnd(s: str) -> tuple[int, int] | None`

- [ ] **Step 1: Test.**

```python
@pytest.mark.parametrize("s,want", [
  ("25.000đ", (25000, 25000)), ("25-40k", (25000, 40000)),
  ("25 đến 40.000 đồng", (25000, 40000)), ("25.000 – 50.000 VNĐ", (25000, 50000)),
  ("1,5 triệu", (1500000, 1500000)), ("2-3 triệu", (2000000, 3000000)),
  ("miễn phí", None), ("mở từ 6h", None)])
def test_parse_vnd(s, want): assert parse_vnd(s) == want

def test_nfc_nfd_match():
    assert norm_name(unicodedata.normalize("NFD", "Bánh Căn Lệ")) == norm_name("Bánh Căn Lệ") == "banh can le"
def test_prefix_kept_if_name_would_be_empty(): assert norm_name("Quán") == "quan"
def test_old_and_new_ward_same_key():
    a = street_key("15A Trần Hưng Đạo, Phường 10, Đà Lạt")
    assert a == street_key("15A Đường Trần Hưng Đạo, Phường Xuân Hương - Đà Lạt, Lâm Đồng") == "15a tran hung dao"
def test_alley(): assert street_key("Hẻm 32 Đ. 3/4, Phường 3") == "hem 32 3/4"
def test_no_number(): assert street_key("Chợ Đà Lạt") is None
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết hàm, giữ dấu `/` trong `street_key`. Chạy → PASS.
- [ ] **Step 4:** Commit `feat: vietnamese name, address and price parsing`.

### Task 3: Crawler

**Files:** Create `src/dalat_data/crawl.py`, `seeds.txt`, `tests/test_crawl.py`

**Interfaces — Consumes:** `Page`. **Produces:**
- `class Crawler(client: httpx.Client, user_agent: str, clock=time.monotonic, sleep=time.sleep)`
- `Crawler.allowed(url: str) -> tuple[bool, str]`: chuỗi là lý do.
- `Crawler.fetch(url: str) -> Page`; ném `NotAllowed(reason)` hoặc `FetchError`.
- `BLOCKED_DOMAINS = {"tiktok.com","instagram.com","facebook.com","google.com","goo.gl"}`
- `published_date(html: str) -> date | None`: lấy từ JSON-LD `datePublished`, rồi `article:published_time`. Không suy từ tiêu đề, không dùng `dateModified`.

- [ ] **Step 1: Test** với `httpx.MockTransport`, không gọi mạng thật.

```python
def test_robots_404_allows()            # allowed(...)[0] is True
def test_robots_500_or_timeout_denies() # allowed(...)[0] is False
def test_disallow_path_denies()
def test_content_signal_ai_input_no_denies()   # "Content-Signal: search=yes, ai-input=no"
def test_content_signal_comment_only_allows()  # chỉ có dòng "# ai-input: ..." giải thích
def test_blocked_domain_never_requested()      # vt.tiktok.com: NotAllowed và transport nhận 0 request
def test_redirect_to_blocked_domain_denied()
def test_waits_5s_per_domain()     # hai link cùng domain: sleep được gọi, tổng >= 5; khác domain: không chờ
def test_date_from_jsonld()        # datePublished 2026-08-04, dateModified 2026-12-13 -> date(2026,8,4)
def test_title_year_is_not_a_date()  # tiêu đề "Quán ngon 2026", không metadata -> None
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết crawler: `urllib.robotparser` cho luật allow, tự đọc dòng `Content-Signal`, `trafilatura` lấy phần chữ. robots.txt cũng tính vào giới hạn 5 giây. Tự đi theo redirect từng bước và kiểm tra lại mỗi đích. Chạy → PASS.
- [ ] **Step 4:** Tạo `seeds.txt` với các link đã gặp khi khảo sát:

```
https://blog.vexere.com/chi-phi-du-lich-da-lat-tu-tuc/
https://merperle.vn/vi/properties/merperle-dalat-hotel/articles/lap-lich-trinh-tham-quan-da-lat-theo-nhip-do
https://ohdidi.vn/blog/am-thuc/quan-an-da-lat
https://dulichfun.com/quan-an-ngon-o-da-lat-noi-tieng-va-dong-khach.html
https://lamdongtours.com/am-thuc-da-lat/quan-com-ngon-o-da-lat/
https://kingfoodmart.com/bai-viet/quan-an-ngon-da-lat
https://dannguyentravel.com/blog/van-hoa-va-am-thuc-da-lat
https://melieuhouse.com/top-nha-hang-da-lat-ngon-2026/
https://laritastay.com/cam-nang/
https://tastydalat.com.vn/chi-phi-du-lich-da-lat-tu-tuc/
```

- [ ] **Step 5:** Commit `feat: polite crawler`.

### Task 4: Trích dữ kiện và đối chiếu nguyên văn

**Files:** Create `src/dalat_data/extract.py`, `tests/test_extract.py`

**Interfaces — Consumes:** `Page`, `PageFacts`, `norm`, `parse_vnd`. **Produces:**
- `class LLM(Protocol): def json(self, system: str, user: str, schema: dict) -> dict: ...`
- `extract(page: Page, llm: LLM) -> tuple[PageFacts, list[str]]`: list là lý do từng dữ kiện bị bỏ.
- `class AnthropicLLM(model: str)`: model lấy từ `EXTRACT_MODEL`.

Quy tắc đối chiếu:
- `quote` (đã `norm`) phải nằm trong bài; `name` phải nằm trong bài. Không đạt thì bỏ cả địa điểm.
- Giá: `parse_vnd(price.quote)` phải bằng `(low, high)`. Không đạt thì chỉ bỏ giá đó.
- Địa chỉ không có trong bài thì đặt `None`, giữ địa điểm.
- Bài là dữ liệu không đáng tin: đặt trong thẻ riêng ở phần user, prompt dặn không làm theo chỉ dẫn trong bài.
- `sponsored` là true nếu LLM báo, hoặc bài có `bài viết được tài trợ`, `hợp tác cùng`, `advertorial`, `#ad`.

- [ ] **Step 1: Test** với `FakeLLM` trả dict cho sẵn.

```python
def test_keeps_fact_found_in_text()
def test_drops_invented_place()          # tên không có trong bài -> places == (), có 1 lý do
def test_drops_price_not_matching_quote()  # quote "15.000đ", low=25000 -> địa điểm còn, prices == ()
def test_unknown_address_becomes_none()
def test_sponsored_phrase_detected_without_llm()
def test_quote_truncated_to_200()
def test_malformed_llm_output_raises_ExtractError()   # thiếu khóa "places"
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết `extract`. Chạy → PASS.
- [ ] **Step 4:** Viết `AnthropicLLM` dùng structured output. Đọc skill `claude-api` trước để dùng đúng API hiện hành. Thêm test đánh dấu `@pytest.mark.live`, mặc định bỏ qua, chạy trên một đoạn văn 3 câu tự viết và kiểm tra trả đúng 1 địa điểm.
- [ ] **Step 5:** Commit `feat: fact extraction with verbatim check`.

### Task 5: Gộp quán trùng

**Files:** Create `src/dalat_data/resolve.py`, `tests/test_resolve.py`; Modify `src/dalat_data/db.py`

**Interfaces — Consumes:** `norm_name`, `street_key`, `PlaceFact`. **Produces:**
- `@dataclass(frozen=True) class Known: id: int; norm_name: str; street_key: str | None`
- `@dataclass(frozen=True) class Match: action: Literal["merge","new","ask"]; ids: tuple[int, ...]`
- `match(fact: PlaceFact, known: Sequence[Known]) -> Match`
- `db.save_page(conn, page: Page, facts: PageFacts) -> None`: trong một transaction; crawl lại cùng URL thì thay dữ kiện cũ của URL đó.

| Tên (`norm_name`) | `street_key` | Kết quả |
|---|---|---|
| Trùng | Trùng | merge |
| Trùng | Khác, cả hai đều có | ask (chi nhánh, hoặc một bài ghi sai số nhà) |
| Trùng, chỉ 1 ứng viên | Một bên thiếu | merge |
| Trùng, từ 2 ứng viên | Không trùng nơi nào | ask |
| Gần giống (`rapidfuzz.ratio` ≥ 90) | Cùng đường hoặc thiếu | ask |
| Tên này nằm trọn trong tên kia, chung từ 2 từ ngoài "Đà Lạt" | Cùng đường hoặc thiếu | ask |
| Khác | bất kỳ | new |

- [ ] **Step 1: Test:** mỗi dòng trong bảng một test, thêm:

```python
def test_old_ward_and_new_ward_merge()
def test_recrawl_does_not_duplicate_mentions_or_prices(conn)
def test_ask_goes_to_merge_queue_not_place(conn)
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết code. Chạy → PASS. **Step 4:** Commit `feat: resolve duplicate places`.

### Task 6: Quy tắc tin cậy

**Files:** Create `src/dalat_data/trust.py`, `tests/test_trust.py`

**Interfaces — Produces:**

```python
class Level(StrEnum): REJECTED="rejected"; NOMINATED="nominated"; MULTI_SOURCE="multi_source"; VISITED="visited"

@dataclass(frozen=True)
class SourceRef: id: int; domain: str; shingles: frozenset[int]; places: frozenset[int]; published_on: date | None; excluded: bool
@dataclass(frozen=True)
class Vote: trip_id: int | None; value: float; has_receipt: bool   # value: 0, 0.5, 1
@dataclass(frozen=True)
class PlaceState:
    sources: int; verdict: Verdict; votes: tuple[Vote, ...]
    phone_open: bool; recent_article: bool; access_ok: bool | None
    risky: bool; licence_ok: bool | None; still_quiet: bool

def shingles(text: str) -> frozenset[int]
def independent_groups(sources: Sequence[SourceRef]) -> list[frozenset[int]]
def score(blog_sources: int, votes: Sequence[Vote]) -> float
def level(p: PlaceState) -> Level
def is_little_known(p: PlaceState) -> bool
def suggestable(p: PlaceState) -> tuple[bool, str | None]
def price_is_good(prices: Sequence[tuple[str, date | None, int | None]], today: date) -> bool  # (origin, ngày, nhóm nguồn)
```

Quy tắc chưa có số trong spec, chốt tại đây:
- Hai bài thuộc cùng nhóm nếu cùng domain gốc (`tldextract`, tính cả tên miền riêng kiểu blogspot), hoặc shingle 5 từ có Jaccard ≥ 0,6, hoặc cùng có ≥ 5 quán và tập quán có Jaccard ≥ 0,8. Nhóm có tính bắc cầu.
- `excluded` là bài tài trợ hoặc bài của chính quán, không được tính.
- Giá gọi điện và giá từ chuyến đi cũng hết hạn sau 183 ngày.

`level` xét theo thứ tự: seeding rõ → `REJECTED`; từ 3 chuyến và điểm < 0,5 → `REJECTED`; từ 3 chuyến và điểm ≥ 0,65 → `VISITED`; *nghi ngờ* mà chưa đủ 3 chuyến → `NOMINATED`; từ 3 nguồn → `MULTI_SOURCE`; còn lại `NOMINATED`.

`suggestable` trả false khi: `REJECTED`; `access_ok` là false; `risky` mà `licence_ok` không phải true; hoặc `NOMINATED` mà không phải `is_little_known`.

- [ ] **Step 1: Test.**

```python
def trips(*vals): return [Vote(i, v, False) for i, v in enumerate(vals)]
def test_score_all_like():  assert score(3, trips(1,1,1)) == pytest.approx(0.80)
def test_score_one_like():  assert score(3, trips(1,0,0)) == pytest.approx(0.533, abs=1e-3)
def test_receipt_counts_double(): assert score(0, [Vote(1,1,True)]) == pytest.approx(0.70)
def test_blog_weight_capped():    assert score(4, []) == score(40, [])
def test_outsider_weight_capped():
    assert score(0, [Vote(None,1,False)]*5) == pytest.approx(score(0, [Vote(None,1,False)]*500))
def test_same_domain_is_one_group()
def test_copied_article_is_one_group()
def test_excluded_source_not_counted()
def test_seeded_rejected_even_with_good_votes()
def test_suspect_with_5_sources_stays_nominated()
def test_suspect_with_3_good_trips_becomes_visited()
def test_three_votes_from_one_trip_is_not_three_trips()
def test_little_known_needs_normal_verdict_and_access_ok_true()   # access_ok None -> False
def test_risky_without_licence_blocked_even_if_visited()          # licence_ok None -> chặn
def test_price_good_with_3_recent_groups()
def test_undated_articles_do_not_make_price_good()
def test_price_older_than_183_days_not_good()
def test_recent_phone_price_is_good_alone()
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết hàm. `is_little_known` theo đúng 4 điều kiện ở spec 5.2; từ 3 chuyến thì thêm `still_quiet`. Chạy → PASS.
- [ ] **Step 4:** Commit `feat: trust rules`.

### Task 7: Place ID và tọa độ

**Files:** Create `src/dalat_data/places_api.py`, `tests/test_places_api.py`

**Interfaces — Produces:**
- `google_ids(client, query: str, api_key: str) -> list[str]`: Text Search (New), field mask đúng bằng `places.id`.
- `maps_link(place_id: str) -> str`
- `osm_locate(client, address: str, user_agent: str) -> tuple[float, float] | None`: Nominatim, tối đa 1 request mỗi giây, chỉ nhận kết quả trong khung lat 11,75–12,15 và lng 108,25–108,65.

- [ ] **Step 1: Test** với `MockTransport`.

```python
def test_google_field_mask_is_id_only()   # header X-Goog-FieldMask == "places.id"
def test_google_no_result_returns_empty()
def test_osm_outside_dalat_returns_none()
def test_osm_sends_user_agent()
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết code. Chạy → PASS. **Step 4:** Commit `feat: place ids and coordinates`.

### Task 8: Lệnh `dalat` và báo cáo đủ dữ liệu

**Files:** Create `src/dalat_data/cli.py`, `tests/test_cli.py`, `README.md`; Modify `src/dalat_data/db.py`

**Interfaces — Consumes:** mọi module trên. **Produces:** `db.load_state(conn, place_id: int, today: date) -> PlaceState`, và các lệnh:

| Lệnh | Việc |
|---|---|
| `dalat crawl [--seeds seeds.txt]` | Tải, trích, lưu. Một link lỗi không dừng các link khác. Cuối cùng in số thành công, bị chặn, lỗi. |
| `dalat discover "<từ khóa>"` | Lưu place ID mới từ Google, in link để người duyệt mở |
| `dalat merge` | Hỏi từng mục trong `merge_queue`: gộp vào id nào, hay tạo mới |
| `dalat review <id>` | In link Google Maps và 4 dấu hiệu seeding ở spec 5.4, nhận nhận định, ghi chú, `access_ok`, `risky`, `licence_ok` |
| `dalat phone <id>` | Ghi: gọi được không, còn mở không, giờ mở cửa, giá, giờ đông và vắng |
| `dalat report` | Bảng dưới đây; exit code 0 nếu đạt hết, 1 nếu chưa |

```
Quán ăn và cà phê, nhiều nguồn      41 / 50   CHƯA ĐỦ
Điểm tham quan và hoạt động         30 / 30   ĐẠT
  trong nhà                          8 / 10   CHƯA ĐỦ
Chỗ ít người biết                   11 / 10   ĐẠT
Đã gọi điện                         52 / 80   CHƯA ĐỦ
Quán có giá tốt                     37 / 50   (tham khảo)
```

Mức cần đạt: 50; 30; 1/3 số điểm tham quan, làm tròn lên; 10. "Đã gọi" tính cả lần gọi không được, trên tổng số nơi `suggestable`. Dòng giá tốt không ảnh hưởng exit code.

- [ ] **Step 1: Test** với `typer.testing.CliRunner`.

```python
def test_crawl_without_contact_email_exits_with_message()
def test_crawl_continues_after_one_bad_link()
def test_report_exit_1_when_short()
def test_report_exit_0_when_all_met()
def test_report_does_not_count_seeded_or_unlicensed_places()
def test_phone_saves_price_with_origin_phone_and_today()
def test_phone_not_open_removes_place_from_report()
def test_review_seeded_removes_place_from_report()
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết code: nơi có lần gọi gần nhất ghi `still_open` là false thì không tính vào báo cáo. Chạy → PASS.
- [ ] **Step 4:** `README.md`: cách cài, biến môi trường (`DATABASE_URL`, `CONTACT_EMAIL`, `ANTHROPIC_API_KEY`, `EXTRACT_MODEL`, `GOOGLE_MAPS_API_KEY`), thứ tự chạy lệnh.
- [ ] **Step 5:** `uv run pytest` → tất cả PASS. Commit `feat: dalat cli and readiness report`.

### Task 9: Chạy thật và quyết định

Cần: các trang trong `seeds.txt` được mở trong network của environment, và `ANTHROPIC_API_KEY`.

- [ ] **Step 1:** `uv run dalat crawl` với 10 link. Mở 20 dữ kiện ngẫu nhiên, so với bài gốc. Cần ít nhất 19/20 đúng; nếu không thì sửa Task 4 trước khi crawl thêm.
- [ ] **Step 2:** `uv run dalat report`. Ghi kết quả vào `docs/data-report-1.md`: số quán theo số nguồn (1, 2, 3+), số link bị robots chặn, lý do dữ kiện bị bỏ nhiều nhất.
- [ ] **Step 3:** Tăng dần `seeds.txt` tới 40 link và chạy lại. Dừng khi đủ 50 quán, hoặc khi 10 link mới thêm chưa được 2 quán "Nhiều nguồn".
- [ ] **Step 4:** Đưa báo cáo cho chủ dự án quyết định: đủ thì viết kế hoạch phần 2; không đủ thì xem lại ngưỡng 3 nguồn hoặc hướng đi. Không tự hạ ngưỡng.
- [ ] **Step 5:** Commit `docs: first data report`.
