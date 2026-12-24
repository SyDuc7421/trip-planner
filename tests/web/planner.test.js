import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import city from "../../public/cities/dalat.js";
import { budgetIssue, buildPlan, checkPlan, costOf, dates, holidaysIn, mergeGoogle, parseHours, prepare, travelMinutes } from "../../public/planner.js";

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

test("đọc giờ mở cửa ở các kiểu viết trong bài", () => {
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

test("kế hoạch hợp lệ với mọi kiểu đi, phương tiện, số ngày và phương án", () => {
  for (const style of ["famous", "balanced", "quiet"])
    for (const transport of ["motorbike", "taxi", "walk"])
      for (const to of ["2027-03-03", "2027-03-04", "2027-03-05"])
        for (const seed of [0, 1, 2, 3, 4]) {
          const plan = buildPlan(input({ style, transport, to }), places, city, { seed });
          assert.deepEqual(checkPlan(plan, city, transport), []);
          for (const day of plan) assert.ok(day.items.some((i) => i.slot.role === "free"), "mỗi ngày có khoảng trống");
        }
});

test("khung không kịp trước giờ về thì bỏ, không báo là thiếu dữ liệu", () => {
  const last = buildPlan(input({ leave: "17:00" }), places, city).at(-1);
  assert.ok(!last.items.some((i) => i.slot.id === "cafe"));
});

test("không tự đưa nơi đề cử vào, nhưng người dùng thêm được", () => {
  const nominated = byName("Chỗ mới");
  assert.ok(!items(buildPlan(input(), places, city)).some((i) => i.place.id === nominated.id));
  const plan = buildPlan(input(), places, city, { pins: { "1.afternoon": nominated.id } });
  const it = items(plan).find((i) => i.key === "1.afternoon");
  assert.ok(it.place.id === nominated.id && it.locked);
});

test("điểm khóa giữ nguyên khi xếp lại, điểm đã bỏ không quay lại", () => {
  const pins = { "0.lunch": byName("Nem nướng Bà Hùng").id };
  for (const seed of [0, 1, 2, 3]) {
    const plan = buildPlan(input(), places, city, { pins, removed: ["0.cafe"], seed });
    assert.equal(items(plan).filter((i) => i.place.name === "Nem nướng Bà Hùng").length, 1);
    assert.equal(items(plan).find((i) => i.key === "0.lunch").place.name, "Nem nướng Bà Hùng");
    assert.equal(plan[0].items.find((i) => i.key === "0.cafe").empty, "removed");
  }
});

test("khóa vào giờ đóng cửa thì báo, không giấu", () => {
  const plan = buildPlan(input(), places, city, { pins: { "0.dinner": byName("Dinh III").id } });
  assert.equal(items(plan).find((i) => i.key === "0.dinner").conflict, true);
});

test("ngoài trời có phương án mưa ở trong nhà", () => {
  for (const it of items(buildPlan(input(), places, city)).filter((i) => i.place.indoor === false && i.slot.role === "sight"))
    assert.equal(it.rain?.indoor, true, it.place.name);
});

test("đi bộ thì chỉ ở trung tâm; điều muốn tránh không xuất hiện", () => {
  assert.ok(items(buildPlan(input({ transport: "walk" }), places, city)).every((i) => i.place.area === "center"));
  assert.ok(items(buildPlan(input({ avoids: ["spiritual"] }), places, city)).every((i) => !i.place.tags.includes("spiritual")));
});

test("đến trưa và về trưa thì bỏ các khung ngoài giờ đó", () => {
  const plan = buildPlan(input({ arrive: "13:00", leave: "12:30" }), places, city);
  assert.ok(plan[0].items.every((i) => i.slot.at >= 720));
  assert.ok(plan.at(-1).items.every((i) => i.empty || i.end <= 750));
});

test("chia phòng và xe theo đầu người, làm tròn lên", () => {
  const plan = buildPlan(input({ people: 3 }), places, city);
  const cost = costOf(input({ people: 3 }), plan, city);
  const line = (x) => cost.lines.find((l) => l.id === x);
  assert.equal(line("room").low, (350000 * 2 * 2) / 3);
  assert.equal(line("local").high, (180000 * 2 * 3) / 3);
  assert.equal(line("trip").low, 398000);
  assert.ok(Math.abs(cost.total.low - cost.low * 1.1) < 1);
});

test("khoản chưa biết giá được liệt kê, không tính lặng lẽ là 0", () => {
  const i = input({ origin: "other", room: "booked" });
  const cost = costOf(i, buildPlan(i, places, city), city);
  assert.ok(cost.missing.some((m) => m.includes("đi và về")) && cost.missing.some((m) => m.includes("phòng")));
  assert.ok(!cost.missing.some((m) => m.includes("Hồ Xuân Hương")), "nơi miễn phí không bị báo thiếu giá");
});

test("budget thiếu thì nói thiếu bao nhiêu", () => {
  const i = input({ budget: 500000 });
  const cost = costOf(i, buildPlan(i, places, city), city);
  assert.ok(budgetIssue(i, cost).over && budgetIssue(i, cost).short > 0);
  assert.equal(budgetIssue(input({ budget: 50000000 }), cost), null);
  assert.equal(budgetIssue(input(), cost), null);
});

test("ngày lễ, số ngày và khu vực", () => {
  assert.deepEqual(holidaysIn(["2027-02-06"]), ["Tết Nguyên đán"]);
  assert.deepEqual(holidaysIn(["2027-03-02"]), []);
  assert.equal(dates(input()).length, 3);
  assert.equal(byName("Đồi chè Cầu Đất").area, "eastFar");
  assert.equal(byName("Hồ Tuyền Lâm").area, "south");
  assert.ok(travelMinutes("center", "eastFar", city, "motorbike") > travelMinutes("center", "east", city, "motorbike"));
});

test("dữ liệu đã xuất cho ra kế hoạch hợp lệ", () => {
  const real = prepare(JSON.parse(readFileSync(new URL("../../public/data/dalat.json", import.meta.url), "utf-8")), city);
  assert.deepEqual(real.filter((p) => p.suggest && !p.area).map((p) => p.name), [], "nơi tự xếp phải biết khu vực");
  for (const style of ["famous", "balanced", "quiet"])
    for (const transport of ["motorbike", "taxi", "walk"])
      for (const to of ["2027-03-03", "2027-03-04", "2027-03-05"])
        for (const seed of [0, 1, 2]) assert.deepEqual(checkPlan(buildPlan(input({ style, transport, to }), real, city, { seed }), city, transport), []);
});

test("vé bỏ giá cũ khi có giá mới; giá tốt cần 3 trang gần đây", () => {
  const at = (domain, low, observed_on) => ({ item: "vé vào cổng", low, high: low, unit: "person", origin: "blog", domain, observed_on });
  const prices = [at("a.vn", 80000, "2026-08-01"), at("b.vn", 80000, "2026-09-01"), at("c.vn", 30000, "2021-11-09")];
  const one = (list) => prepare({ exported_on: "2026-12-24", places: [place("Thác X", "sight", { price_good: true, prices: list })] }, city)[0].ticket;
  assert.deepEqual(one(prices), { low: 80000, high: 80000, oldest: "2026-08-01", good: false });
  assert.equal(one([...prices, at("d.vn", 90000, "2026-10-01")]).good, true);
});

test("điểm tham quan dài không làm mất bữa trưa", () => {
  for (const seed of [0, 1, 2, 3, 4]) for (const day of buildPlan(input({ to: "2027-03-03" }), places, city, { seed })) assert.ok(day.items.find((i) => i.slot.id === "lunch").place);
});

test("nơi chỉ có trên Google không tự vào lịch nhưng chọn tay được", () => {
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

test("file quán từ Google chỉ có tên và link Maps, chọn tay được", () => {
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
