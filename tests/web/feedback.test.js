import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { receive } from "../../api/_receive.js";

const NOW = new Date("2026-12-25T03:04:05Z");
const good = { kind: "bug", text: " Nút bị lệch ", city: "dalat", lang: "vi" };
async function send(body, headers = {}, fail = false) {
  const saved = [];
  const request = new Request("https://trip.example/api/feedback", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { host: "trip.example", origin: "https://trip.example", ...headers } });
  const res = await receive(request, async (path, text) => { if (fail) throw new Error("store down"); saved.push([path, JSON.parse(text)]); }, NOW);
  return { status: res.status, saved };
}

test("a message is saved with its kind, city and language, and nothing else", async () => {
  const { status, saved } = await send({ ...good, email: "x", ip: "1.2.3.4" });
  assert.equal(status, 200);
  assert.deepEqual(saved, [["feedback/2026-12-25/030405-bug.json", { at: "2026-12-25T03:04:05.000Z", kind: "bug", city: "dalat", lang: "vi", text: "Nút bị lệch" }]]);
});

test("odd city or language values are dropped, the message is kept", async () => {
  const { saved } = await send({ ...good, city: "../x", lang: 5 });
  assert.deepEqual([saved[0][1].city, saved[0][1].lang], [null, null]);
});

test("bad messages are refused and not saved", async () => {
  for (const [body, status] of [["{", 400], ["null", 400], [{ ...good, text: "  " }, 400], [{ ...good, text: "a".repeat(2001) }, 400], [{ ...good, text: {} }, 400], [{ ...good, kind: "../x" }, 400], [{ ...good, more: "a".repeat(20000) }, 413]]) {
    const got = await send(body);
    assert.deepEqual([got.status, got.saved], [status, []], JSON.stringify(body).slice(0, 40));
  }
});

test("other sites and requests without an origin are refused", async () => {
  assert.equal((await send(good, { origin: "https://evil.example" })).status, 403);
  assert.equal((await send(good, { origin: "null" })).status, 403);
});

test("a filled hidden field looks successful but saves nothing", async () => {
  assert.deepEqual(await send({ ...good, website: "http://spam" }), { status: 200, saved: [] });
});

test("a failing store is reported, so the visitor keeps the text", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal((await send(good, {}, true)).status, 503);
});

test("the form and the function agree on kinds and length", () => {
  const form = readFileSync(new URL("../../public/feedback.js", import.meta.url), "utf8"), server = readFileSync(new URL("../../api/_receive.js", import.meta.url), "utf8");
  assert.deepEqual([...form.match(/KINDS = \{(.*)\}/)[1].matchAll(/(\w+):/g)].map((m) => m[1]), JSON.parse(server.match(/KINDS = (\[.*?\])/)[1]));
  assert.equal(form.match(/MAX = (\d+)/)[1], server.match(/MAX_TEXT = (\d+)/)[1]);
});
