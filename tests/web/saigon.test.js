import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { build } from "../../scripts/pages.js";
import { CITIES } from "../../public/cities/index.js";
import city from "../../public/cities/saigon.js";
import en from "../../public/en.js";
import { weekInEnglish } from "../../public/i18n.js";
import { findNear, findPlaces, parseWeek, whereIs, withFacts, withSpots } from "../../public/finder.js";
import { mergeGoogle, prepare } from "../../public/planner.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../../public/${path}`, import.meta.url), "utf8"));
const raw = read("data/saigon.json"), google = read("data/saigon-google.json"), geo = read("data/saigon-geo.json");
const places = withSpots(withFacts(prepare(mergeGoogle(raw, google), city), null), geo);
const search = (x = {}) => ({ date: "2027-01-05", at: "12:00", kind: "food", areas: [], space: "", airCon: false, tags: [], ...x });
const BEN_THANH = [10.7725, 106.698];

test("the sheet is named as the source and no rating is published", () => {
  assert.match(raw.list.url, /^https:\/\/docs\.google\.com\/spreadsheets\//);
  assert.ok(raw.places.every((p) => p.listed && p.source_count === 0 && !p.suggest));
  assert.ok(!/"(rating|reviews)":/.test(JSON.stringify([raw, google])));
});

test("every place of the list has a known district", () => {
  assert.deepEqual(places.filter((p) => (p.listed || p.area) && !city.areas[p.area]).map((p) => p.name), []);
});

test("nearly every place found on Google has a district, and it agrees with the name", () => {
  assert.ok(google.places.filter((p) => !p.area).length < google.places.length / 100);
  const wrong = (label, key) => google.places.filter((p) => p.name.toLowerCase().includes(label) && p.area !== key).map((p) => p.name);
  assert.deepEqual([wrong("thủ đức", "thuduc"), wrong("bình tân", "tanphu"), wrong("quận 12", "q12"), wrong("aeon mall tân phú", "tanphu")], [[], [], [], []]);
});

test("all opening hours in the data can be read", () => {
  for (const p of [...raw.places, ...google.places].filter((x) => x.opening_hours)) assert.ok(parseWeek(p.opening_hours).every((d) => d), `${p.name}: ${p.opening_hours}`);
});

test("hours by weekday are read day by day and shown in English", () => {
  const week = parseWeek("T2–T6: 07:30–11:30, 13:30–17:00, T7: 08:00–02:00, CN: đóng cửa");
  assert.deepEqual([week[0], week[4], week[5], week[6]], [[[450, 690], [810, 1020]], [[450, 690], [810, 1020]], [[480, 1560]], []]);
  assert.equal(weekInEnglish("T2–T6: 07:30–11:30, 13:30–17:00, CN: đóng cửa"), "Mon–Fri: 07:30–11:30, 13:30–17:00, Sun: closed");
  assert.equal(weekInEnglish("07:30–11:30"), null);
});

test("hours from Google are marked as such", () => {
  assert.ok(google.places.every((p) => !p.opening_hours || p.hours_from === "google"));
});

test("positions belong to places on the page", () => {
  const known = new Set(places.map((p) => String(p.google_place_id ?? p.id)));
  assert.deepEqual(Object.keys(geo.spots).filter((id) => !known.has(id)), []);
});

test("finds open food near Bến Thành at noon, nearest within the radius", () => {
  assert.equal(whereIs(places, BEN_THANH).area, "q1");
  const { radius, open } = findNear(places, search(), BEN_THANH);
  assert.ok(open.length >= 5);
  assert.ok(open.every((x) => x.km <= radius));
  assert.deepEqual(open.map((x) => x.km), open.map((x) => x.km).toSorted((a, b) => a - b));
});

test("dishes from the list count for the filters", () => {
  const { open } = findPlaces(places, search({ tags: ["noodle"] }));
  assert.ok(open.some(({ place: p }) => !/bún|phở|hủ t|mì|miến|bánh canh/i.test(p.name)));
});

const tagsOf = (name, dish) => prepare({ places: [{ name, dish, kind: "food", prices: [] }] }, city)[0].tags;

test("each cuisine and kind of hotpot has its own filter", () => {
  for (const [dish, tags] of Object.entries({
    "Món Thái": ["thai"], "Món Ý": ["italian"], "Món Hàn": ["korean"], "Món Nhật": ["japanese"], "Món Hoa": ["chinese"], "Món Ấn": ["indian"],
    "Món Âu, bít tết": ["western"], "Gà rán, burger": ["friedChicken"], "Lẩu bò": ["hotpot", "beefHotpot"], "Lẩu gà lá é": ["hotpot", "laEHotpot"],
    "Lẩu Thái": ["hotpot", "thaiHotpot"], "Lẩu cá, hải sản": ["hotpot", "seafood", "seafoodHotpot"], "Cơm tấm": ["rice", "brokenRice"], "Bún đậu": ["noodle", "bunDau"],
    "Ốc, Món nướng": ["grill", "seafood"], "Món chay, Phở": ["noodle", "veggie"], "Chè, Xôi": ["snack", "sweet"], "Bánh xèo": ["savoury"],
    "Buffet": ["buffet"], "Cơm": ["rice"], "Bún": ["noodle"], "Mì": ["noodle"], "Bánh khọt, bánh căn": ["savoury"], "Kem, tráng miệng": ["sweet"],
    "Bánh mì": ["banhmi"], "Mì, Bún bò": ["noodle"],
    "Món hàn (chủ yếu gà)": ["korean"], "Mì ramen": ["noodle", "japanese"], "Sushi, Sashimi": ["japanese"], "Bò nhúng mắm ruốc - lẩu bò": ["hotpot", "beefHotpot"],
  })) assert.deepEqual(tagsOf("Quán A", dish).toSorted(), tags.toSorted(), dish);
});

test("a person's or street's name is not a cuisine", () => {
  for (const name of ["Quán Thái Thị Nhạn", "Quán Nguyễn Thái Bình", "Quán Hàn Thuyên", "Quán Thống Nhất", "Quán Như Ý"]) assert.deepEqual(tagsOf(name, null), [], name);
});

test("every place to eat found on Google is in at least one filter", () => {
  const found = places.filter((p) => p.kind === "food" && p.google);
  assert.ok(found.length >= 500);
  assert.deepEqual(found.filter((p) => !p.tags.length).map((p) => `${p.name}: ${p.dish}`), []);
});

test("no itinerary pages, and guide pages link to the search page", async () => {
  assert.equal(CITIES.saigon.planner, false);
  const files = await build();
  assert.ok(!Object.keys(files).some((path) => /saigon|undefined/.test(path)));
  assert.match(files["da-lat/index.html"], /href="\/find\.html\?city=saigon&amp;lang=vi"/);
});

test("labels and closing days have an English version", () => {
  const same = ["Bình Thạnh", "Phú Nhuận", "Gò Vấp", "Tân Bình", "Tân Phú, Bình Tân", "Thủ Đức"]; // names
  const texts = [city.name, city.theme.photo.licence.name, ...Object.values(city.areas).map((a) => a.name), ...Object.values(city.tags).map(([label]) => label),
    ...raw.places.map((p) => p.opening_hours).filter((h) => h?.includes("nghỉ"))];
  assert.deepEqual([...new Set(texts)].filter((t) => !same.includes(t) && !Object.hasOwn(en, t)), []);
});
