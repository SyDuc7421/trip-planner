import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { CITIES } from "../../public/cities/index.js";
import city from "../../public/cities/nhatrang.js";
import { buildPlan, checkPlan, costOf, mergeGoogle, prepare } from "../../public/planner.js";
import { ICONS } from "../../public/icons.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../../public/${path}`, import.meta.url), "utf-8"));
const hasGoogle = existsSync(new URL("../../public/data/nhatrang-google.json", import.meta.url));
const places = prepare(mergeGoogle(read("data/nhatrang.json"), hasGoogle ? read("data/nhatrang-google.json") : null), city);
const input = (x = {}) => ({
  from: "2027-03-02", to: "2027-03-04", arrive: "07:00", leave: "18:00", people: 2, origin: "hcm", tripCost: 0, budget: 0,
  transport: "motorbike", room: "homestay", roomCost: 0, style: "balanced", likes: [], avoids: [], area: "center", ...x,
});
const stops = (day) => day.items.filter((i) => i.place);
const trips = (plan) => plan.flatMap((d, i) => stops(d).filter((s) => s.place.dayTrip).map((s) => [i, s]));
const dayTrip = places.find((p) => p.name === "VinWonders Nha Trang");

test("every listed city loads and matches its id", async () => {
  for (const [id, { name, load }] of Object.entries(CITIES)) {
    const c = (await load()).default;
    assert.equal(c.id, id);
    assert.equal(c.name, name);
  }
});

test("every suggested place has an area", () => {
  assert.deepEqual(places.filter((p) => p.suggest && !p.area).map((p) => p.name), []);
});

test("a day trip fills one middle day and leaves the first and last day alone", () => {
  const plan = buildPlan(input(), places, city);
  const found = trips(plan);
  assert.equal(found.length, 1);
  const [d, trip] = found[0];
  assert.equal(d, 1);
  const later = plan[1].items.filter((i) => i.start !== undefined && i.start > trip.start);
  assert.ok(later.every((i) => i.start >= trip.end), "nothing overlaps the day trip");
  assert.ok(!plan[1].items.some((i) => i.empty && ["morning2", "lunch", "afternoon"].includes(i.slot.id)), "no empty slots during the trip");
  assert.ok(plan[1].items.some((i) => i.slot.id === "dinner" && i.place));
  assert.deepEqual(checkPlan(plan, city, "motorbike"), []);
});

test("a 3-day trip visits a different direction after the day trip", () => {
  for (const seed of [0, 1, 2, 3]) {
    const plan = buildPlan(input(), places, city, { seed });
    assert.notEqual(plan[2].branch, plan[1].branch);
  }
});

test("no day trip on a 2-day trip, on foot, in the quiet style or when avoided", () => {
  assert.equal(trips(buildPlan(input({ to: "2027-03-03" }), places, city)).length, 0);
  assert.equal(trips(buildPlan(input({ transport: "walk" }), places, city)).length, 0);
  assert.equal(trips(buildPlan(input({ style: "quiet" }), places, city)).length, 0);
  assert.ok(!trips(buildPlan(input({ avoids: ["play"] }), places, city)).some(([, s]) => s.place.id === dayTrip.id));
});

test("a day trip can be removed, and never overrides a stop the user locked", () => {
  assert.equal(trips(buildPlan(input(), places, city, { removed: ["1.morning1"] })).length, 0);
  const sight = places.find((p) => p.name === "Tháp Bà Ponagar");
  const plan = buildPlan(input(), places, city, { pins: { "1.afternoon": sight.id } });
  assert.equal(trips(plan).length, 0);
  assert.ok(plan[1].items.some((i) => i.key === "1.afternoon" && i.place.id === sight.id));
});

test("a day trip chosen by hand covers the rest of that day", () => {
  const plan = buildPlan(input({ to: "2027-03-03", style: "quiet" }), places, city, { pins: { "0.morning1": dayTrip.id } });
  const trip = stops(plan[0]).find((s) => s.place.id === dayTrip.id);
  assert.ok(trip.locked);
  assert.ok(!plan[0].items.some((i) => i.empty && i.slot.id === "lunch"));
});

test("real data gives valid plans across styles, lengths and transport", () => {
  for (const style of ["famous", "balanced", "quiet"]) for (const to of ["2027-03-03", "2027-03-04", "2027-03-05"]) for (const transport of ["motorbike", "taxi", "walk"]) for (const seed of [0, 1, 2]) {
    const x = input({ style, to, transport }), plan = buildPlan(x, places, city, { seed });
    assert.deepEqual(checkPlan(plan, city, transport), [], `${style} ${to} ${transport} ${seed}`);
    assert.ok(costOf(x, plan, city).total.low > 0);
  }
});

test("never schedules Hòn Mun or an evening show by itself", () => {
  for (const seed of [0, 1, 2, 3, 4, 5]) {
    const names = buildPlan(input({ to: "2027-03-05" }), places, city, { seed }).flatMap(stops).map((i) => i.place.name);
    assert.ok(!names.some((n) => /hòn mun|nhà hát đó/i.test(n)), names.join(", "));
  }
});

test("VinWonders and mud baths carry a ticket price", () => {
  for (const name of ["VinWonders Nha Trang", "I-Resort", "Tắm bùn khoáng Tháp Bà"]) assert.ok(places.find((p) => p.name === name).ticket?.low > 0, name);
});

test("every city has its own icon", async () => {
  const icons = await Promise.all(Object.values(CITIES).map(async ({ load }) => (await load()).default.theme.icon));
  assert.ok(icons.every((name) => ICONS[name]));
  assert.equal(new Set(icons).size, icons.length);
});
