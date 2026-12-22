# trip-planner

Web app lập kế hoạch đi Đà Lạt. Khác biệt chính: nói rõ từng quán và từng mức giá đáng tin đến đâu.

- [Thiết kế](docs/superpowers/specs/2026-12-22-dalat-trip-planner-design.md)
- [Kế hoạch phần 1: dữ liệu](docs/superpowers/plans/2026-12-22-dalat-data-pipeline.md)

Hiện có phần 1: công cụ dòng lệnh `dalat` để gom và duyệt dữ liệu. Chưa có web.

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
| `GOOGLE_MAPS_API_KEY` | `discover` (không bắt buộc) |

Bảng trong database tự được tạo ở lần chạy đầu.

## Thứ tự làm

1. `uv run dalat crawl`: tải các link trong `seeds.txt`, trích quán và giá. Chạy lại thì chỉ tải link mới; thêm `--refresh` để tải lại hết.
2. `uv run dalat merge`: trả lời các trường hợp nghi trùng quán.
3. `uv run dalat places`: xem danh sách và id.
4. `uv run dalat review ID`: đọc review trên Google Maps rồi ghi nhận định.
5. `uv run dalat phone ID`: ghi kết quả gọi điện.
6. `uv run dalat locate`: tìm tọa độ từ địa chỉ.
7. `uv run dalat report`: xem đã đủ dữ liệu để làm web chưa.

Thêm nơi mới bằng tay: `uv run dalat discover "bánh căn Đà Lạt"` để lấy place ID, rồi
`uv run dalat add "Tên quán" --kind food --address "..." --google-id ID`.

## Giới hạn

- Không crawl TikTok, Instagram, Facebook, Google Maps. Không lưu rating hay review của Google.
- Quy tắc nguồn độc lập giảm seeding chứ không loại bỏ được: nhiều blog khác nhau vẫn có thể cùng được trả tiền.

## Test

```bash
createdb dalat_test
TEST_DATABASE_URL=postgresql:///dalat_test uv run pytest
```

Test gọi API thật (tốn tiền, cần `ANTHROPIC_API_KEY` và `EXTRACT_MODEL`): `uv run pytest -m live`.
