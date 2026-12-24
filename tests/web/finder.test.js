import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findPlaces, minutesLeft, parseWeek, readSearch, withFacts, writeSearch } from "../../public/finder.js";
import { mergeGoogle, prepare } from "../../public/planner.js";

const data = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), "utf8"));
const load = async (id) => (await import(`../../public/cities/${id}.js`)).default;
const [MON, , WED, THU, FRI, SAT, SUN] = [0, 1, 2, 3, 4, 5, 6];
const place = (props) => ({ id: 1, name: "A", kind: "food", area: "center", tags: [], source_count: 1, suggest: false, indoor: null, opening_hours: "08:00 – 22:00", ...props });
const search = (props) => ({ date: "2027-01-04", at: "18:30", kind: "food", area: "", space: "", airCon: false, tags: [], ...props }); // a Monday
const names = (list) => list.map((x) => x.place.name);

test("plain hours apply to every weekday", () => {
  assert.deepEqual(parseWeek("6h30 – 12h và 15h30 – 20h")[SUN], [[390, 720], [930, 1200]]);
  assert.deepEqual(parseWeek(null), Array(7).fill(null));
});

test("closing days and days with other hours are read", () => {
  const thursday = parseWeek("07h30 - 22h00 (đóng cửa thứ 5 hàng tuần)");
  assert.deepEqual([thursday[WED], thursday[THU]], [[[450, 1320]], []]);
  const wednesday = parseWeek("09:00–12:00, 14:00–21:00 (Đóng cửa vào Thứ Tư)");
  assert.deepEqual([wednesday[MON], wednesday[WED]], [[[540, 720], [840, 1260]], []]);
  const friday = parseWeek("06h00 - 22h00 các ngày trong tuần, trừ thứ 6 mở cửa từ 06h00 - 21h30");
  assert.deepEqual([friday[MON], friday[FRI]], [[[360, 1320]], [[360, 1290]]]);
  const split = parseWeek("T2 - T5: 08h00 - 22h00, T6 - T7: 08h00 - 23h00, CN: 08h00 - 22h30");
  assert.deepEqual([split[THU], split[SAT], split[SUN]], [[[480, 1320]], [[480, 1380]], [[480, 1350]]]);
  const museum = parseWeek("T2 - T6: 08:00 – 11:00, 14:00 – 17:00; T7, CN: đóng cửa");
  assert.deepEqual([museum[FRI], museum[SAT], museum[SUN]], [[[480, 660], [840, 1020]], [], []]);
});

test("days that the text does not mention stay unknown", () => {
  const weekdays = parseWeek("Thứ 2 đến Thứ 5: 07:00 – 21:00");
  assert.deepEqual([weekdays[THU], weekdays[FRI]], [[[420, 1260]], null]);
  const show = parseWeek("18:00 – 19:00 (thứ Tư, Sáu, Bảy, Chủ nhật)");
  assert.deepEqual([show[MON], show[WED], show[SUN]], [null, [[1080, 1140]], [[1080, 1140]]]);
  assert.deepEqual(parseWeek("8h – 20h, thứ 7 tùy hôm"), Array(7).fill(null));
});

test("hours past midnight count for the next day", () => {
  const week = parseWeek("T7: 18:00 – 02:00; CN: đóng cửa");
  assert.equal(minutesLeft(week, SAT, 1410), 150);
  assert.equal(minutesLeft(week, SUN, 60), 60);
  assert.equal(minutesLeft(week, SUN, 120), 0);
  assert.equal(minutesLeft(week, MON, 600), null);
  assert.equal(minutesLeft(parseWeek("Cả ngày"), MON, 1439), Infinity);
});

test("closing time itself counts as closed", () => {
  const week = parseWeek("08:00 – 22:00");
  assert.deepEqual([479, 480, 1319, 1320].map((at) => minutesLeft(week, MON, at)), [0, 840, 1, 0]);
});

test("closed places are hidden, unknown hours are kept apart, more sources come first", () => {
  const places = withFacts([
    place({ id: 1, name: "one source" }), place({ id: 2, name: "five sources", source_count: 5 }),
    place({ id: 3, name: "closed", opening_hours: "06:00 – 11:00" }), place({ id: 4, name: "unknown", opening_hours: null }),
    place({ id: 5, name: "cafe", kind: "cafe" }), place({ id: 6, name: "elsewhere", area: "north" }),
  ], null);
  const found = findPlaces(places, search({ area: "center" }));
  assert.deepEqual([names(found.open), names(found.noHours), names(found.unsure), names(found.top)], [["five sources", "one source"], ["unknown"], [], []]);
});

test("air conditioning is only claimed with a source; other places are listed as unsure", () => {
  const fact = { value: true, quote: "có máy lạnh", url: "https://example.com/", domain: "example.com" };
  const places = withFacts([place({ id: 1, name: "cool" }), place({ id: 2, name: "silent" })], { places: { 1: { name: "cool", airCon: fact }, 2: { name: "renamed", airCon: fact } } });
  const found = findPlaces(places, search({ airCon: true }));
  assert.deepEqual([names(found.open), names(found.unsure)], [["cool"], ["silent"]]);
});

test("a place with indoor and outdoor areas matches both; the opposite space is left out", () => {
  const both = { places: { 3: { name: "both", space: { value: "both" } } } };
  const places = withFacts([place({ id: 1, name: "in", indoor: true }), place({ id: 2, name: "out", indoor: false }), place({ id: 3, name: "both" }), place({ id: 4, name: "unknown" })].map((p) => ({ ...p, kind: "sight" })), both);
  for (const space of ["in", "out"]) {
    const found = findPlaces(places, search({ kind: "sight", space }));
    assert.deepEqual([names(found.open), names(found.unsure)], [[space, "both"], ["unknown"]]);
  }
});

test("at most six well-sourced sights are listed first", () => {
  const places = withFacts(Array.from({ length: 9 }, (_, i) => place({ id: i, name: `s${i}`, kind: "sight", suggest: i !== 0, source_count: 20 - i })), null);
  const found = findPlaces(places, search({ kind: "sight" }));
  assert.deepEqual([names(found.top), names(found.open)], [["s1", "s2", "s3", "s4", "s5", "s6"], ["s0", "s7", "s8"]]);
});

test("a search survives the link, and bad values are dropped", async () => {
  const city = await load("nhatrang"), today = "2027-01-01";
  const full = search({ kind: "cafe", area: "north", airCon: true, tags: ["seaCafe"] });
  assert.deepEqual(readSearch(`#${writeSearch(full)}`, city, today), full);
  assert.equal(readSearch("#date=2020-01-01&at=09:00&kind=food", city, today).date, today);
  assert.deepEqual(readSearch("#date=2027-01-04&at=18:30&kind=food&area=moon&space=in&tags=seaCafe,x", city, today), search());
  assert.equal(readSearch("#date=2027-01-04&at=18:30&kind=cafe&ac=1", await load("dalat"), today).airCon, false);
  for (const bad of ["", "#eyJpbnB1dCI6e319", "#date=2027-01-04&at=25:00&kind=food", "#date=2027-01-04&at=18:30&kind=toString"]) assert.equal(readSearch(bad, city, today), null, bad);
});

test("every added fact has a quote and a source, belongs to a known place and can be read", () => {
  for (const id of ["dalat", "nhatrang"]) {
    const places = new Map(data(id).places.map((p) => [String(p.id), p]));
    for (const [key, { name, ...facts }] of Object.entries(data(`${id}-extra`).places)) {
      assert.equal(places.get(key)?.name, name, key);
      for (const [kind, f] of Object.entries(facts)) {
        assert.ok(["hours", "space", "airCon", "closed"].includes(kind), `${name}: ${kind}`);
        assert.ok(f.quote.length > 5 && new URL(f.url).hostname.replace(/^www\./, "") === f.domain, `${name}: ${kind}`);
      }
      if (facts.hours) assert.ok(!places.get(key).opening_hours && parseWeek(facts.hours.value).some(Boolean), name);
      if (facts.space) assert.ok(["in", "out", "both"].includes(facts.space.value), name);
    }
  }
});

test("both cities have places to offer on an ordinary evening and afternoon", async () => {
  for (const id of ["dalat", "nhatrang"]) {
    const places = withFacts(prepare(mergeGoogle(data(id), data(`${id}-google`)), await load(id)), data(`${id}-extra`));
    assert.ok(findPlaces(places, search()).open.length > 50, id);
    const sights = findPlaces(places, search({ kind: "sight", at: "15:00" }));
    assert.equal(sights.top.length, 6, id);
    assert.ok(!places.some((p) => p.name === "Trường Cao đẳng Đà Lạt"));
  }
});
