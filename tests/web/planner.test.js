import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import city from "../../public/cities/dalat.js";
import { budgetIssue, buildPlan, checkPlan, costOf, dates, holidaysIn, mergeGoogle, parseHours, prepare, travelMinutes, detourKm, hasExactMap, mapsLink } from "../../public/planner.js";

let id = 0;
const place = (name, kind, extra = {}) => ({
  id: ++id, name, kind, address: null, opening_hours: null, indoor: null, suggest: true, source_count: 3,
  level: "multi_source", price_good: false, prices: [], sources: [], ...extra,
});
const ticket = (low, high = low) => [{ item: "vé người lớn", low, high, unit: "person", observed_on: "2026-08-01" }];
const RAW = {
  places: [
    place("Hồ Xuân Hương", "sight", { indoor: false, source_count: 9 }),
    place("Quảng trường Lâm Viên", "sight", { indoor: false, source_count: 8 }),
    place("Ga Đà Lạt", "sight", { opening_hours: "06:00 đến 18:00", source_count: 8 }),
    place("Dinh III", "sight", { indoor: true, opening_hours: "7:00 - 17:30", prices: ticket(40000, 60000) }),
    place("Bảo tàng Lâm Đồng", "sight", { indoor: true }),
    place("Crazy House", "sight", { prices: ticket(50000, 80000) }),
    place("Thác Datanla", "sight", { indoor: false, opening_hours: "07:00 - 17:00", source_count: 9, prices: ticket(50000, 80000) }),
    place("Hồ Tuyền Lâm", "sight", { indoor: false, source_count: 7 }),
    place("Thiền viện Trúc Lâm", "sight", { source_count: 7 }),
    place("Thung lũng Tình Yêu", "sight", { indoor: false, source_count: 6, prices: ticket(250000) }),
    place("Langbiang", "sight", { indoor: false, source_count: 8, prices: ticket(50000) }),
    place("Chùa Linh Phước", "sight", { source_count: 7 }),
    place("Đồi chè Cầu Đất", "sight", { indoor: false, source_count: 7 }),
    place("Chợ đêm Đà Lạt", "sight", { indoor: false, opening_hours: "từ 17:00" }),
    ...["Bánh căn Lệ", "Bánh mì xíu mại Hoàng Diệu", "Phở Hiếu", "Bún bò Công"].map((n) => place(n, "food", { address: "1 Yersin, Phường 10" })),
    ...["Lẩu gà lá é Tao Ngộ", "Nem nướng Bà Hùng", "Lẩu bò Ba Toa", "Cơm niêu Như Ngọc", "Nướng Chu", "Bánh ướt lòng gà Trang", "Lẩu bò Hạnh"].map((n) => place(n, "food", { address: "1 Yersin, Phường 10" })),
    ...["Túi Mơ To", "Cafe Tùng", "An Cafe", "Still Café"].map((n) => place(n, "cafe", { address: "1 Yersin, Phường 1" })),
    place("Chỗ mới", "sight", { suggest: false, level: "nominated", source_count: 1, address: "1 Yersin, Phường 1" }),
  ],
};
const places = prepare(RAW, city);
const byName = (n) => places.find((p) => p.name === n);
const input = (x = {}) => ({
  from: "2027-03-02", to: "2027-03-04", arrive: "07:00", leave: "18:00", people: 4, origin: "hcm", tripCost: 0, budget: 0,
  transport: "motorbike", room: "homestay", roomCost: 0, style: "balanced", likes: [], avoids: [], area: "center", ...x,
});
const items = (plan) => plan.flatMap((d) => d.items).filter((i) => i.place);

test("the Maps link opens the exact place when its ID is known, else a search", () => {
  const p = { name: "Phở Hiếu", address: "1 Yersin" };
  assert.equal(mapsLink({ ...p, google_place_id: "ChIJabc" }, city), "https://www.google.com/maps/search/?api=1&query=Ph%E1%BB%9F%20Hi%E1%BA%BFu&query_place_id=ChIJabc");
  assert.ok(!mapsLink(p, city).includes("query_place_id"));
  assert.ok(!hasExactMap(p));
  assert.equal(mapsLink({ ...p, google: { link: "https://maps.google.com/?cid=1" } }, city), "https://maps.google.com/?cid=1");
});

test("parses opening hours in the formats articles use", () => {
  assert.deepEqual(parseHours("07:00 - 17:00"), [[420, 1020]]);
  assert.deepEqual(parseHours("6h30 – 12h và 15h30 – 20h"), [[390, 720], [930, 1200]]);
  assert.deepEqual(parseHours("8 giờ sáng đến 16 giờ chiều"), [[480, 960]]);
  assert.deepEqual(parseHours("7h–21h30/22h"), [[420, 1290]]);
  assert.deepEqual(parseHours("6h – 0h đêm"), [[360, 1440]]);
  assert.deepEqual(parseHours("9h sáng đến nửa đêm"), [[540, 1440]]);
  assert.deepEqual(parseHours("Thứ 2 đến Thứ 5: 07:00 – 21:00"), [[420, 1260]]);
  assert.deepEqual(parseHours("từ 17:00"), [[1020, 1440]]);
  assert.deepEqual(parseHours("8h 00 am- 10h00 pm"), [[480, 1320]]);
  assert.deepEqual(parseHours("7h00 am- 20h 00pm"), [[420, 1200]]);
  assert.deepEqual(parseHours("17-23h"), [[1020, 1380]]);
  assert.deepEqual(parseHours("06.30 - 12.00 , 15.30 - 20.00"), [[390, 720], [930, 1200]]);
  assert.deepEqual(parseHours("Cả ngày"), [[0, 1440]]);
  assert.equal(parseHours("sáng sớm"), null);
  assert.equal(parseHours(null), null);
});

test("plans are valid for every style, transport, length and seed", () => {
  for (const style of ["famous", "balanced", "quiet"])
    for (const transport of ["motorbike", "taxi", "walk"])
      for (const to of ["2027-03-03", "2027-03-04", "2027-03-05"])
        for (const seed of [0, 1, 2, 3, 4]) {
          const plan = buildPlan(input({ style, transport, to }), places, city, { seed });
          assert.deepEqual(checkPlan(plan, city, transport), []);
          for (const day of plan) assert.ok(day.items.some((i) => i.slot.role === "free"), "every day has a free slot");
        }
});

test("slots that do not fit before departure are dropped, not reported as missing data", () => {
  const last = buildPlan(input({ leave: "17:00" }), places, city).at(-1);
  assert.ok(!last.items.some((i) => i.slot.id === "cafe"));
});

test("nominated places are never auto-picked, but users can add them", () => {
  const nominated = byName("Chỗ mới");
  assert.ok(!items(buildPlan(input(), places, city)).some((i) => i.place.id === nominated.id));
  const plan = buildPlan(input(), places, city, { pins: { "1.afternoon": nominated.id } });
  const it = items(plan).find((i) => i.key === "1.afternoon");
  assert.ok(it.place.id === nominated.id && it.locked);
});

test("locked stops survive a reshuffle and removed ones do not return", () => {
  const pins = { "0.lunch": byName("Nem nướng Bà Hùng").id };
  for (const seed of [0, 1, 2, 3]) {
    const plan = buildPlan(input(), places, city, { pins, removed: ["0.cafe"], seed });
    assert.equal(items(plan).filter((i) => i.place.name === "Nem nướng Bà Hùng").length, 1);
    assert.equal(items(plan).find((i) => i.key === "0.lunch").place.name, "Nem nướng Bà Hùng");
    assert.equal(plan[0].items.find((i) => i.key === "0.cafe").empty, "removed");
  }
});

test("locking a place outside its opening hours is flagged, not hidden", () => {
  const plan = buildPlan(input(), places, city, { pins: { "0.dinner": byName("Dinh III").id } });
  assert.equal(items(plan).find((i) => i.key === "0.dinner").conflict, true);
});

test("outdoor stops have an indoor rain option", () => {
  for (const it of items(buildPlan(input(), places, city)).filter((i) => i.place.indoor === false && i.slot.role === "sight"))
    assert.equal(it.rain?.indoor, true, it.place.name);
});

test("walking stays in the center; avoided tags never appear", () => {
  assert.ok(items(buildPlan(input({ transport: "walk" }), places, city)).every((i) => i.place.area === "center"));
  assert.ok(items(buildPlan(input({ avoids: ["spiritual"] }), places, city)).every((i) => !i.place.tags.includes("spiritual")));
});

test("arriving and leaving at noon drops the slots outside those hours", () => {
  const plan = buildPlan(input({ arrive: "13:00", leave: "12:30" }), places, city);
  assert.ok(plan[0].items.every((i) => i.slot.at >= 720));
  assert.ok(plan.at(-1).items.every((i) => i.empty || i.end <= 750));
});

test("rooms and motorbikes are split per person and rounded up", () => {
  const plan = buildPlan(input({ people: 3 }), places, city);
  const cost = costOf(input({ people: 3 }), plan, city);
  const line = (x) => cost.lines.find((l) => l.id === x);
  assert.equal(line("room").low, (350000 * 2 * 2) / 3);
  assert.equal(line("local").high, (180000 * 2 * 3) / 3);
  assert.equal(line("trip").low, 398000);
  assert.ok(Math.abs(cost.total.low - cost.low * 1.1) < 1);
});

test("unknown prices are listed, not silently counted as 0", () => {
  const i = input({ origin: "other", room: "booked" });
  const cost = costOf(i, buildPlan(i, places, city), city);
  assert.ok(cost.missing.some((m) => m.includes("đi và về")) && cost.missing.some((m) => m.includes("phòng")));
  assert.ok(!cost.missing.some((m) => m.includes("Hồ Xuân Hương")), "free places are not reported as missing a price");
});

test("a budget that is too low reports the shortfall", () => {
  const i = input({ budget: 500000 });
  const cost = costOf(i, buildPlan(i, places, city), city);
  assert.ok(budgetIssue(i, cost).over && budgetIssue(i, cost).short > 0);
  assert.equal(budgetIssue(input({ budget: 50000000 }), cost), null);
  assert.equal(budgetIssue(input(), cost), null);
});

test("holidays, trip length and areas", () => {
  assert.deepEqual(holidaysIn(["2027-02-06"]), ["Tết Nguyên đán"]);
  assert.deepEqual(holidaysIn(["2027-03-02"]), []);
  assert.equal(dates(input()).length, 3);
  assert.equal(byName("Đồi chè Cầu Đất").area, "eastFar");
  assert.equal(byName("Hồ Tuyền Lâm").area, "south");
  assert.ok(travelMinutes("center", "eastFar", city, "motorbike") > travelMinutes("center", "east", city, "motorbike"));
});

test("exported data produces valid plans", () => {
  const real = prepare(JSON.parse(readFileSync(new URL("../../public/data/dalat.json", import.meta.url), "utf-8")), city);
  assert.deepEqual(real.filter((p) => p.suggest && !p.area).map((p) => p.name), [], "auto-picked places must have an area");
  for (const style of ["famous", "balanced", "quiet"])
    for (const transport of ["motorbike", "taxi", "walk"])
      for (const to of ["2027-03-03", "2027-03-04", "2027-03-05"])
        for (const seed of [0, 1, 2]) assert.deepEqual(checkPlan(buildPlan(input({ style, transport, to }), real, city, { seed }), city, transport), []);
});

test("new ticket prices replace old ones; a good price needs 3 recent sites", () => {
  const at = (domain, low, observed_on) => ({ item: "vé vào cổng", low, high: low, unit: "person", origin: "blog", domain, observed_on });
  const prices = [at("a.vn", 80000, "2026-08-01"), at("b.vn", 80000, "2026-09-01"), at("c.vn", 30000, "2021-11-09")];
  const one = (list) => prepare({ exported_on: "2026-12-24", places: [place("Thác X", "sight", { price_good: true, prices: list })] }, city)[0].ticket;
  assert.deepEqual(one(prices), { low: 80000, high: 80000, oldest: "2026-08-01", good: false });
  assert.equal(one([...prices, at("d.vn", 90000, "2026-10-01")]).good, true);
});

test("long sights do not push out lunch", () => {
  for (const seed of [0, 1, 2, 3, 4]) for (const day of buildPlan(input({ to: "2027-03-03" }), places, city, { seed })) assert.ok(day.items.find((i) => i.slot.id === "lunch").place);
});

test("Google-only places are not auto-picked but can be added by hand", () => {
  const google = { rating: 4.9, reviews: 5000, link: "https://maps.google.com/?cid=1", checked_on: "2026-12-24" };
  const known = RAW.places[0];
  const merged = mergeGoogle(RAW, {
    ratings: { [known.id]: google },
    places: [{ id: "ChIJx", name: "Lẩu gà Google", kind: "food", address: "1 Yersin, Đà Lạt", opening_hours: "10:00-22:00", indoor: null, google }],
  });
  const all = prepare(merged, city);
  assert.equal(all.find((p) => p.id === known.id).google.reviews, 5000);
  assert.ok(!items(buildPlan(input(), all, city)).some((i) => i.place.id === "ChIJx"));
  const plan = buildPlan(input(), all, city, { pins: { "0.lunch": "ChIJx" } });
  assert.equal(items(plan).find((i) => i.key === "0.lunch").place.name, "Lẩu gà Google");
  assert.equal(mergeGoogle(RAW, null), RAW);
});

test("Google entries with only a name and a Maps link can be added by hand", () => {
  const google = JSON.parse(readFileSync(new URL("../../public/data/dalat-google.json", import.meta.url)));
  assert.ok(google.places.length > 0);
  for (const p of google.places) {
    assert.ok(["food", "cafe", "sight", "activity"].includes(p.kind), p.name);
    assert.ok(p.google.link.startsWith("https://www.google.com/maps/"), p.name);
    assert.ok(!("rating" in p.google) && !("reviews" in p.google), p.name);
  }
  const all = prepare(mergeGoogle(RAW, google), city);
  assert.equal(new Set(all.map((p) => p.id)).size, RAW.places.length + google.places.length);
  assert.ok(all.filter((p) => p.google).every((p) => !p.suggest));
});

const rarePlaces = () => prepare(mergeGoogle(RAW, {
  ratings: {},
  places: Array.from({ length: 24 }, (_, i) => ({
    id: `ChIJ${i}`, name: `${i % 2 ? "Cơm niêu" : "Cà phê"} hiếm ${i}`, kind: i % 2 ? "food" : "cafe", address: null, opening_hours: null,
    indoor: null, area: ["south", "center", "east", "northNear"][(i >> 1) % 4], rare: true, google: { link: "https://www.google.com/maps/" },
  })),
}), city);
const rareOf = (day) => day.items.filter((i) => i.place?.rare);

test("an area set in the data overrides the guess from the name", () => {
  assert.equal(rarePlaces().find((p) => p.id === "ChIJ0").area, "south");
});

test("rare places: at most 1 a day when balanced, 2 when quiet, none when famous", () => {
  const all = rarePlaces();
  for (const [style, max] of [["famous", 0], ["balanced", 1], ["quiet", 2]]) {
    const plan = buildPlan({ ...input({ style }) }, all, city);
    assert.deepEqual(checkPlan(plan, city, "motorbike"), []);
    for (const day of plan) {
      assert.ok(rareOf(day).length <= max, style);
      assert.ok(rareOf(day).every((i) => i.travel.minutes <= 20 && ["lunch", "cafe"].includes(i.slot.id)));
      assert.ok(day.items.some((i) => i.place?.suggest), "every day still has a well-sourced place");
    }
    if (max) assert.ok(plan.some((day) => rareOf(day).length === max), style);
  }
});

test("rare places vary by trip date, so groups are not all sent to one place", () => {
  const all = rarePlaces(), seen = new Set();
  for (let d = 1; d <= 9; d++) {
    const plan = buildPlan({ ...input(), from: `2026-11-0${d}`, to: `2026-11-0${d}`, arrive: "07:00", leave: "22:00" }, all, city);
    plan.flatMap(rareOf).forEach((i) => seen.add(i.place.id));
  }
  assert.ok(seen.size >= 3, [...seen].join());
});

test("an explicit number of rare places overrides the travel style", () => {
  const all = rarePlaces();
  const most = (x) => Math.max(...buildPlan(input(x), all, city).map((day) => rareOf(day).length));
  assert.equal(most({ style: "quiet", rare: "0" }), 0);
  assert.equal(most({ style: "famous", rare: "2" }), 2);
  assert.equal(most({ style: "quiet", rare: "auto" }), 2);
});

test("liked dishes come first and avoided dishes never appear", () => {
  const all = prepare({ places: [
    ...RAW.places,
    ...["Lẩu bò A", "Lẩu gà B", "Lẩu cá C"].map((n) => place(n, "food", { address: "1 Yersin, Phường 9" })),
    ...["Cơm niêu D", "Cơm tấm E", "Nem nướng F", "Cơm lam G"].map((n) => place(n, "food", { address: "2 Yersin, Phường 9", source_count: 6 })),
  ] }, city);
  const meals = (x) => items(buildPlan(input({ rare: "0", ...x }), all, city)).filter((i) => i.slot.role === "main").map((i) => i.place);
  assert.ok(meals({ likes: ["hotpot"] }).filter((p) => p.tags.includes("hotpot")).length >= 3);
  assert.ok(meals({ avoids: ["hotpot"] }).every((p) => !p.tags.includes("hotpot")));
});

test("dish tags do not match lookalike words", () => {
  const tags = (name, kind) => prepare({ places: [place(name, kind)] }, city)[0].tags;
  assert.ok(!tags("Tiệm cà phê Dốc Thị", "cafe").includes("seafood"));
  assert.ok(!tags("Bánh mì xíu mại Hồng", "food").includes("noodle"));
  assert.ok(!tags("Bánh tráng nướng Dì Đinh", "food").includes("grill"));
  assert.ok(tags("Quán Ốc 33", "food").includes("seafood"));
  assert.ok(!tags("Đồi Mộng Mơ", "sight").includes("viewCafe"));
});

test("slow pace drops one morning sight and starts at 8:00", () => {
  const plan = buildPlan(input({ pace: "slow" }), places, city);
  assert.ok(items(plan).every((i) => i.slot.id !== "morning2" && i.start >= 480));
  assert.ok(items(plan).some((i) => i.key === "1.breakfast"));
  assert.deepEqual(checkPlan(plan, city, "motorbike"), []);
});

const isMeal = (i) => ["breakfast", "main"].includes(i.slot.role);
const withFood = (...foods) => prepare({ places: [...RAW.places.filter((p) => p.kind !== "food"),
  ...foods.map(([name, extra]) => place(name, "food", { address: "1 Yersin, Phường 9", ...extra }))] }, city);

test("each dish type appears once a day, including locked places", () => {
  const all = withFood(...["Lẩu bò A", "Lẩu gà B", "Lẩu cá C", "Lẩu nấm D"].map((n) => [n, { source_count: 9 }]),
    ...["Cơm niêu E", "Cơm tấm F", "Cơm nhà G"].map((n) => [n]), ["Phở H"], ["Bún bò I"], ["Bánh căn K"]);
  const locked = all.find((p) => p.name === "Lẩu nấm D").id;
  for (const edits of [{}, { pins: { "1.dinner": locked } }]) {
    for (const day of buildPlan(input({ rare: "0", likes: ["hotpot"] }), all, city, edits)) {
      assert.ok(day.items.filter((i) => i.place && isMeal(i) && /Lẩu/.test(i.place.name)).length <= 1);
    }
  }
});

test("repeats a dish rather than skipping a meal when nothing else is left", () => {
  const all = withFood(...["Lẩu A", "Lẩu B", "Lẩu C", "Lẩu D", "Lẩu E", "Lẩu F"].map((n) => [n]));
  assert.ok(buildPlan(input({ rare: "0" }), all, city)[1].items.filter((i) => i.slot.role === "main").every((i) => i.place));
});

test("vegetarian only: never auto-picks other food, empty meals suggest vegetarian places", () => {
  const veg = /chay|vegan/i;
  const all = withFood(["Lẩu bò A", { source_count: 9 }], ["Phở H"], ["Cơm tấm F"], ["Cơm chay Đủ Nguồn"],
    ["Quán Chay Một Nguồn", { suggest: false, source_count: 1 }], ["Cơm cháy kho quẹt"]);
  for (const style of ["famous", "balanced", "quiet"]) {
    const plan = buildPlan(input({ diet: "veggie", style }), all, city);
    const meals = plan.flatMap((d) => d.items).filter(isMeal);
    assert.ok(meals.filter((i) => i.place).every((i) => veg.test(i.place.name)));
    assert.ok(meals.some((i) => i.place?.name === "Cơm chay Đủ Nguồn"));
    const empty = meals.filter((i) => i.empty);
    assert.ok(empty.length && empty.every((i) => i.empty === "noveggie"));
    assert.ok(empty.some((i) => i.options.some((p) => p.name === "Quán Chay Một Nguồn")));
    assert.ok(empty.every((i) => i.options.every((p) => veg.test(p.name))));
  }
});

test("each empty meal gets different vegetarian suggestions", () => {
  const all = withFood(...["A", "B", "C", "D"].map((n) => [`Quán chay ${n}`, { suggest: false, source_count: 1 }]));
  const empty = buildPlan(input({ diet: "veggie", rare: "0" }), all, city).flatMap((d) => d.items).filter((i) => i.empty === "noveggie");
  assert.equal(new Set(empty.slice(0, 2).flatMap((i) => i.options.map((p) => p.id))).size, 4);
});

const lodging = (plan) => plan.flatMap((d, n) => d.items.filter((i) => i.lodging).map((i) => [n, i.lodging, i.start]));

test("default: check in at noon on the first day, check out by noon on the last day", () => {
  const plan = buildPlan(input(), places, city);
  const [a, b, ...more] = lodging(plan);
  assert.deepEqual([a[0], a[1], b[0], b[1], more.length], [0, "checkin", 2, "checkout", 0]);
  assert.ok(a[2] >= 780 && a[2] <= 840, `check-in ${a[2]}`);
  assert.ok(b[2] >= 630 && b[2] <= 690, `check-out ${b[2]}`);
  assert.deepEqual(checkPlan(plan, city, "motorbike"), []);
  for (const d of plan) assert.ok(d.items.find((i) => i.slot.id === "lunch").place);
});

test("early check-out, when asked for, comes before breakfast on the last day", () => {
  const early = buildPlan(input({ earlyOut: true }), places, city);
  assert.equal(early[2].items[0].lodging, "checkout");
  assert.equal(lodging(early).length, 2);
  assert.ok(early[2].items.some((i) => i.slot.id === "breakfast" && i.place));
  assert.deepEqual(checkPlan(early, city, "motorbike"), []);
});

test("staying with friends: no room, no check-in or check-out", () => {
  const x = input({ friend: true }), plan = buildPlan(x, places, city), cost = costOf(x, plan, city);
  assert.deepEqual(lodging(plan), []);
  assert.ok(!cost.lines.some((l) => l.id === "room") && !cost.missing.some((m) => /phòng/.test(m)));
});

test("late arrivals and early departures still get valid check-in and check-out times", () => {
  for (const [arrive, leave] of [["15:00", "09:00"], ["21:00", "07:30"], ["11:30", "12:30"], ["07:00", "22:00"]]) {
    for (const area of ["center", "south", "east"]) {
      const plan = buildPlan(input({ arrive, leave, area }), places, city), [a, b] = lodging(plan);
      const at = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
      assert.ok(a[2] >= at(arrive), `${arrive} ${area}`);
      assert.ok(b[2] + 30 <= at(leave), `${leave} ${area} ${b[2]}`);
      assert.deepEqual(checkPlan(plan, city, "motorbike"), [], `${arrive} ${leave} ${area}`);
    }
  }
});

test("a midday break comes between lunch and the afternoon sight", () => {
  for (const extra of [{}, { friend: true }, { earlyOut: true }, { area: "south" }, { pace: "slow" }]) {
    const plan = buildPlan(input(extra), places, city), last = plan.length - 1;
    assert.deepEqual(checkPlan(plan, city, "motorbike"), []);
    plan.forEach((day, d) => {
      const ids = day.items.map((i) => i.slot.id), rest = day.items.find((i) => i.slot.id === "free");
      assert.ok(ids.indexOf("lunch") < ids.indexOf("free"), ids.join());
      if (ids.includes("checkin")) assert.equal(ids.indexOf("free"), ids.indexOf("checkin") + 1);
      if (ids.includes("afternoon")) assert.ok(ids.indexOf("free") < ids.indexOf("afternoon"), ids.join());
      assert.ok(rest.end - rest.start >= 45 && rest.end >= 870);
      if (d === last && !extra.friend) assert.equal(rest.home, false, "no going back to the room after check-out");
    });
    assert.equal(plan[0].items.find((i) => i.slot.id === "free").home, true);
  }
});

test("the free slot after lunch accepts a place added by the user", () => {
  const before = buildPlan(input(), places, city), usedIds = new Set(before.flatMap((d) => d.items).map((i) => i.place?.id));
  const pick = (kind) => places.find((p) => p.kind === kind && p.area === "center" && !p.open && !usedIds.has(p.id) && p.stay <= 90);
  for (const p of [pick("cafe"), pick("sight")]) {
    const plan = buildPlan(input(), places, city, { pins: { "1.free": p.id } });
    const it = plan[1].items.find((i) => i.key === "1.free");
    assert.equal(it.place.id, p.id);
    assert.equal(it.locked, true);
    assert.ok(it.start >= 780 && it.end - it.start === p.stay);
    assert.deepEqual(checkPlan(plan, city, "motorbike"), []);
  }
  // An old link to a place no longer in the data leaves the slot free; it is never auto-filled.
  const gone = buildPlan(input(), places, city, { pins: { "1.free": -1 } });
  assert.equal(gone[1].items.find((i) => i.key === "1.free").place, undefined);
});

test("rare places are only picked when they are on the way", () => {
  const places = rarePlaces();
  const rare = places.filter((p) => p.rare).map((p) => p.id);
  assert.equal(detourKm("center", "south", "center", city), 12);
  assert.equal(detourKm("center", "east", "eastFar", city), 0);
  for (const area of ["center", "south", "east", "north"]) for (const style of ["balanced", "quiet"]) for (const day of ["03", "10", "17"]) {
    const plan = buildPlan(input({ area, style, from: `2027-01-${day}`, to: `2027-01-${Number(day) + 2 < 10 ? "0" : ""}${Number(day) + 2}` }), places, city);
    plan.forEach((d, n) => {
      let here = area;
      d.items.forEach((it, i) => {
        if (it.place && rare.includes(it.place.id)) {
          const next = d.items.slice(i + 1).find((x) => x.place || x.home || x.lodging);
          const to = next ? next.place?.area ?? next.area : area;
          const extra = Math.min(detourKm(here, it.place.area, to, city), detourKm(here, it.place.area, area, city));
          assert.ok(extra <= 4, `${it.key} ${it.place.name} from ${here} to ${to}: ${extra} km detour`);
        }
        here = it.place?.area ?? (it.home || it.lodging ? it.area : here);
      });
    });
  }
});
