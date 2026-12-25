import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import en from "../../public/en.js";
import { formatDate, formatNumber, formatShortDate, monthName, pickLang, setLang, tr } from "../../public/i18n.js";
import { buildPlan, costOf, isPlainHours, parseHours, prepare } from "../../public/planner.js";

const read = (path) => readFileSync(new URL(`../../public/${path}`, import.meta.url), "utf8");
const data = (id) => JSON.parse(read(`data/${id}.json`));
const CITIES = ["dalat", "nhatrang"];
const VIETNAMESE = /[à-ỹđĐ]/i;
const missing = (texts) => [...new Set(texts)].filter((t) => !Object.hasOwn(en, t));

afterEach(() => setLang("vi"));

test("every Vietnamese text in the code has an English version", () => {
  for (const file of ["app.js", "feedback.js", "find.js", "finder.js", "page.js", "planner.js", "fields.js", "weather.js", "drag.js", "edits.js", "music.js"]) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
    const texts = [...code.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]);
    assert.deepEqual(missing(texts.filter((s) => VIETNAMESE.test(s) && s !== "Tiếng Việt")), [], file);
    assert.deepEqual(missing([...code.matchAll(/\btr\("([^"]*)"/g)].map((m) => m[1])), [], file);
  }
});

test("every text in the pages has an English version", () => {
  for (const file of ["index.html", "find.html"]) {
    const body = read(file).split("<body>")[1];
    const texts = [...body.matchAll(/>([^<>]+)</g), ...body.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)].map((m) => m[1].trim()).filter(Boolean);
    assert.deepEqual(missing(texts), [], file);
  }
});

test("city labels have an English version, or are names that stay as they are", async () => {
  const names = ["Trại Mát", "Cầu Đất", "Lang Biang", "Suối Vàng, Lạc Dương", "Vạn Thành", "Tà Nung", "Tháp Bà, Hòn Chồng", "Bãi Tiên, Vĩnh Lương", "Ninh Hòa, Dốc Lết", "Khánh Vĩnh, Yang Bay", "Phước Long, Phước Đồng", "Bãi Dài, Cam Lâm"];
  for (const id of CITIES) {
    const city = (await import(`../../public/cities/${id}.js`)).default;
    const texts = [city.name, city.theme.title, city.theme.intro, city.theme.photo.licence?.name, ...Object.values(city.areas).map((a) => a.name), ...Object.values(city.tags).map(([label]) => label), ...Object.values(city.rates.rooms).map((r) => r.label)];
    assert.deepEqual(missing(texts.filter((t) => t && VIETNAMESE.test(t) && !names.includes(t))), [], id);
  }
});

test("price items, reasons and opening hours in the data have an English version", () => {
  for (const id of CITIES) {
    const { places } = data(id);
    assert.deepEqual(missing(places.flatMap((p) => p.prices.map((x) => x.item))), [], id);
    assert.deepEqual(missing(places.map((p) => p.why_not).filter(Boolean)), [], id);
    const extra = Object.values(data(`${id}-extra`).places);
    const hours = [...places.map((p) => p.opening_hours), ...extra.map((p) => p.hours?.value)].filter((h) => h && !(isPlainHours(h) && parseHours(h)));
    assert.deepEqual(missing(hours), [], id);
  }
});

test("English texts use the same placeholders as the Vietnamese ones", () => {
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [key, value] of Object.entries(en)) {
    if (typeof value === "string") { assert.deepEqual(holes(value), holes(key), key); continue; }
    const used = new Set();
    value(new Proxy({}, { get: (_, k) => { used.add(k); return 1; } }));
    assert.deepEqual([...used].sort(), holes(key), key);
  }
});

test("hours with a note are not treated as plain times", () => {
  assert.ok(isPlainHours("6h30 – 12h và 15h30 – 20h") && isPlainHours("07:00 đến 17:00"));
  assert.ok(!isPlainHours("07h30 - 22h00 (đóng cửa thứ 5 hàng tuần)") && !isPlainHours("Cả ngày"));
});

test("the language in the link wins over the stored one, and unknown values are ignored", () => {
  assert.equal(pickLang("en", "vi"), "en");
  assert.equal(pickLang(null, "en"), "en");
  assert.equal(pickLang("fr", null), "vi");
});

test("numbers, dates and plurals follow the language", async () => {
  assert.equal(tr("{n} nguồn", { n: 1 }), "1 nguồn");
  assert.equal(formatDate("2027-01-05"), "05/01/2027");
  assert.equal(formatNumber(150000), "150.000");
  assert.equal(monthName("2027-01-05"), "tháng 1");
  await setLang("en");
  assert.equal(tr("{n} nguồn", { n: 1 }), "1 source");
  assert.equal(tr("{n} nguồn", { n: 3 }), "3 sources");
  assert.equal(formatDate("2027-01-05"), "5 Jan 2027");
  assert.equal(formatShortDate("2027-01-05"), "5 Jan");
  assert.equal(formatNumber(150000), "150,000");
  assert.equal(monthName("2027-01-05"), "January");
  assert.equal(tr("Bánh căn Nhà Chung"), "Bánh căn Nhà Chung");
});

test("switching language changes cost labels but not the schedule or the amounts", async () => {
  const input = { from: "2027-01-08", to: "2027-01-10", arrive: "07:00", leave: "17:00", people: 2, budget: 0, tripCost: 0, roomCost: 0, style: "balanced", origin: "hcm", transport: "motorbike", room: "homestay", area: "center", diet: "any", pace: "normal", rare: "auto", friend: false, likes: [], avoids: [] };
  for (const id of CITIES) {
    const city = (await import(`../../public/cities/${id}.js`)).default;
    const run = () => {
      const plan = buildPlan(input, prepare(data(id), city), city, { pins: {}, removed: [], seed: 0 });
      return { stops: plan.flatMap((d) => d.items.map((i) => [i.key, i.place?.id])), cost: costOf(input, plan, city) };
    };
    await setLang("vi");
    const vi = run();
    await setLang("en");
    const english = run();
    assert.deepEqual(english.stops, vi.stops);
    assert.deepEqual(english.cost.total, vi.cost.total);
    assert.equal(english.cost.lines[0].label, "Return bus");
  }
});
