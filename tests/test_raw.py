import httpx
import pytest

from test_cli import FakeLLM, db, one, run, seeds, web  # noqa: F401
from trip_data import cli, extract

URL = "https://a.vn/1"
PAGE = "<html><head><title>Quán ngon</title></head><body><article><p>Bánh Căn Lệ ở 27/44 Yersin, giá 25.000đ một phần, mở {}.</p></article></body></html>"


@pytest.fixture
def server(db, web, monkeypatch):
    """One article whose text can change. Remembers the headers of each request."""
    state = {"hours": "6h-10h", "etag": None, "seen": []}

    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        state["seen"].append(request.headers)
        if state["etag"] and request.headers.get("if-none-match") == state["etag"]:
            return httpx.Response(304)
        return httpx.Response(200, html=PAGE.format(state["hours"]), headers={"etag": state["etag"]} if state["etag"] else {})

    class LLM(FakeLLM):
        tokens = (100, 20)

        def json(self, system, user, schema):
            answer = super().json(system, user, schema)
            answer["places"][0]["opening_hours"] = state["hours"]
            return answer

    monkeypatch.setattr(cli, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    monkeypatch.setattr(cli, "make_llm", lambda model: LLM())
    return state


def crawl(tmp_path, *args):
    r = run("crawl", "--seeds", seeds(tmp_path, URL), *args)
    assert r.exception is None or isinstance(r.exception, SystemExit), r.exception
    return r


def test_text_is_saved_and_cost_is_shown(server, db, tmp_path):
    r = crawl(tmp_path)
    assert "Hỏi LLM 1 bài: 100 token vào, 20 token ra." in r.output
    assert "27/44 Yersin" in one(db, "SELECT text FROM raw_page")[0]
    assert one(db, "SELECT prompt_version, model, tokens_in, tokens_out FROM extraction") == (extract.PROMPT_VERSION, "giả", 100, 20)


def test_changed_article_updates_opening_hours(server, db, tmp_path):
    crawl(tmp_path)
    server["hours"] = "7h-11h"
    crawl(tmp_path, "--refresh")
    assert one(db, "SELECT opening_hours FROM place") == ("7h-11h",)
    assert one(db, "SELECT count(*) FROM raw_page")[0] == 2 and FakeLLM.calls == 2


def test_not_modified_is_asked_with_the_saved_etag(server, db, tmp_path):
    server["etag"] = '"v1"'
    crawl(tmp_path)
    r = crawl(tmp_path, "--refresh")
    assert server["seen"][-1]["if-none-match"] == '"v1"'
    assert "không đổi 1" in r.output and FakeLLM.calls == 1
    assert one(db, "SELECT count(*) FROM raw_page")[0] == 1


def test_llm_error_keeps_the_text_and_is_retried_without_download(server, db, tmp_path, monkeypatch):
    good = cli.make_llm

    class Broken:
        def json(self, *args):
            raise extract.ExtractError("hỏng")

    monkeypatch.setattr(cli, "make_llm", lambda model: Broken())
    assert crawl(tmp_path).exit_code == 1
    monkeypatch.setattr(cli, "make_llm", good)
    assert "Thành công 1" in crawl(tmp_path).output
    assert len(server["seen"]) == 1
    assert one(db, "SELECT count(*) FROM place")[0] == 1


def test_extract_replays_saved_answers_without_paying(server, db, tmp_path):
    crawl(tmp_path)
    db.execute("DELETE FROM mention")
    db.commit()
    assert "Thành công 1" in run("extract").output
    assert one(db, "SELECT count(*) FROM mention")[0] == 1
    assert FakeLLM.calls == 1 and len(server["seen"]) == 1


def test_new_prompt_or_model_asks_again_without_download(server, db, tmp_path, monkeypatch):
    crawl(tmp_path)
    monkeypatch.setattr(cli, "PROMPT_VERSION", "mới")
    run("extract")
    monkeypatch.setenv("EXTRACT_MODEL", "khác")
    run("extract")
    assert FakeLLM.calls == 3 and len(server["seen"]) == 1


def test_article_text_and_phone_never_reach_the_export(server, db, tmp_path):
    crawl(tmp_path)
    pid = one(db, "SELECT id FROM place")[0]
    run("review", str(pid), input="binh-thuong\nghi chú riêng\nc\nk\n")
    run("phone", str(pid), input="0263 123\nn\n\n")
    out = tmp_path / "x.json"
    assert run("export", "--out", str(out)).exit_code == 0
    text = out.read_text("utf-8")
    assert "Bánh Căn Lệ" in text
    for private in ("một phần", "0263", "ghi chú riêng"):
        assert private not in text
