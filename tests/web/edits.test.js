import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import city from "../../public/cities/dalat.js";
import { MAX_ENTRIES, MAX_TEXT, choosePlace, cleanEdits, lockStop, moveStop, noEdits, putEntry, releaseDay, removeEntry, removeStop, reshuffle, stopsOf, unlockStop } from "../../public/edits.js";
import { CHECKOUT_BY, buildPlan, checkPlan, costOf, prepare } from "../../public/planner.js";

const places = prepare(JSON.parse(readFileSync(new URL("../../public/data/dalat.json", import.meta.url))), city);
const known = new Set(places.map((p) => p.id));
const input = (x = {}) => ({
  from: "2027-03-02", to: "2027-03-04", arrive: "07:00", leave: "18:00", people: 2, origin: "hcm", tripCost: 0, budget: 0,
  transport: "motorbike", room: "homestay", roomCost: 0, style: "balanced", likes: [], avoids: [], area: "center", ...x,
});
const build = (edits, x) => buildPlan(input(x), places, city, edits);
const valid = (plan) => assert.deepEqual(checkPlan(plan, city, "motorbike"), []);
const name = (it) => it.place?.name ?? it.lodging ?? `note:${it.text ?? ""}`;
const names = (day) => stopsOf(day).map(name);
const find = (plan, d, id) => plan[d].items.find((i) => i.slot.id === id);

test("arranging a day by hand without changing it keeps every time", () => {
  for (const x of [{}, { earlyOut: true }, { area: "south" }, { pace: "slow" }, { transport: "taxi" }, { friend: true }]) {
    const plan = build(noEdits(), x);
    plan.forEach((day, d) => {
      const last = stopsOf(day).at(-1), { edits } = putEntry(noEdits(), plan, d, last.key, { stay: last.end - last.start });
      const after = build(edits, x);
      valid(after);
      assert.ok(after[d].manual);
      assert.deepEqual(stopsOf(after[d]).map((i) => [name(i), i.start, i.end]), stopsOf(day).map((i) => [i.place || i.lodging ? name(i) : "note:", i.start, i.end]), `day ${d}`);
    });
  }
});

test("moving a stop down pulls the next sight up and leaves lunch in place", () => {
  const plan = build(noEdits()), a = find(plan, 1, "morning1"), b = find(plan, 1, "morning2"), lunch = find(plan, 1, "lunch");
  const { edits, key } = moveStop(noEdits(), plan, a.key, 1, lunch.key), after = build(edits);
  valid(after);
  const order = names(after[1]);
  assert.ok(order.indexOf(b.place.name) < order.indexOf(a.place.name) && order.indexOf(a.place.name) < order.indexOf(lunch.place.name), order.join());
  const moved = after[1].items.find((i) => i.key === key);
  assert.equal(moved.place.id, a.place.id);
  assert.equal(after[1].items.find((i) => i.place?.id === b.place.id).start, a.start);
  assert.equal(after[1].items.length, stopsOf(plan[1]).length);
});

test("moving a stop to another day changes both days and never repeats a place", () => {
  const plan = build(noEdits()), a = find(plan, 1, "morning1");
  const { edits, key } = moveStop(noEdits(), plan, a.key, 2, null), after = build(edits);
  valid(after);
  assert.equal(key, `2.m${stopsOf(plan[2]).length}`);
  assert.ok(!names(after[1]).includes(a.place.name));
  assert.equal(names(after[2]).at(-1), a.place.name);
  // Handing one of the days back must not schedule the moved place twice.
  valid(build(releaseDay(edits, 1)));
});

test("moves that change nothing, and moving check-in to another day, are refused", () => {
  const plan = build(noEdits()), stops = stopsOf(plan[0]);
  assert.equal(moveStop(noEdits(), plan, stops[1].key, 0, stops[1].key), null);
  assert.equal(moveStop(noEdits(), plan, stops[1].key, 0, stops[2].key), null);
  assert.equal(moveStop(noEdits(), plan, "0.nothing", 0, null), null);
  assert.equal(moveStop(noEdits(), plan, "0.checkin", 1, null), null);
});

test("every possible move gives a valid plan", () => {
  const plan = build(noEdits());
  for (const day of plan) for (const it of stopsOf(day)) plan.forEach((to, d) => {
    for (const before of [...stopsOf(to).map((x) => x.key), null]) {
      const moved = moveStop(noEdits(), plan, it.key, d, before);
      if (!moved) continue;
      const after = build(moved.edits);
      valid(after);
      assert.equal(name(after[d].items.find((i) => i.key === moved.key)).replace("undefined", ""), it.place || it.lodging ? name(it) : "note:");
      assert.equal(after.flatMap(stopsOf).filter((i) => i.lodging).length, 2);
    }
  });
});

test("own entries go where their time says, and can be edited and removed", () => {
  const plan = build(noEdits()), { edits, key } = putEntry(noEdits(), plan, 0, null, { at: 1000, stay: 45, text: "Tự túc" });
  let after = build(edits), own = after[0].items.find((i) => i.key === key);
  valid(after);
  assert.equal(own.text, "Tự túc");
  assert.ok(own.start >= 1000);
  assert.ok(after[0].items.every((i, n, all) => !n || all[n - 1].end <= i.start));
  const second = putEntry(edits, after, 0, key, { at: own.start, stay: 90, text: "Ngủ" });
  assert.equal(second.key, key);
  after = build(second.edits);
  own = after[0].items.find((i) => i.key === key);
  assert.deepEqual([own.text, own.end - own.start], ["Ngủ", 90]);
  assert.ok(!names(build(removeEntry(second.edits, after, key))[0]).includes("note:Ngủ"));
});

test("a day holds a limited number of entries", () => {
  let edits = noEdits(), full = null;
  for (let i = 0; i <= MAX_ENTRIES; i++) { full = putEntry(edits, build(edits), 0, null, { at: 480, stay: 5, text: "x" }); if (!full) break; edits = full.edits; }
  assert.equal(full, null);
  assert.equal(edits.days[0].length, MAX_ENTRIES);
});

test("choosing a place does not lock it: it stays, until the next reshuffle", () => {
  const plan = build(noEdits()), used = new Set(plan.flatMap((d) => d.items).map((i) => i.place?.id));
  const other = places.find((p) => p.kind === "food" && !used.has(p.id));
  const edits = choosePlace(noEdits(), "1.lunch", other.id), lunch = find(build(edits), 1, "lunch");
  assert.deepEqual([lunch.place.id, lunch.chosen, lunch.locked], [other.id, true, false]);
  assert.deepEqual(reshuffle(edits).pins, {});
  const kept = lockStop(edits, "1.lunch", other.id);
  assert.equal(find(build(kept), 1, "lunch").locked, true);
  assert.deepEqual(reshuffle(kept).pins, { "1.lunch": other.id });
  assert.deepEqual(reshuffle(unlockStop(kept, "1.lunch")).pins, {});
  assert.equal(find(build(removeStop(kept, "1.lunch")), 1, "lunch").empty, "removed");
  const free = choosePlace(noEdits(), "1.free", other.id);
  assert.deepEqual(reshuffle(free).pins, free.pins, "the app never fills the free slot, so the place would be lost");
});

test("a reshuffle leaves arranged days alone", () => {
  const plan = build(noEdits()), { edits } = moveStop(noEdits(), plan, find(plan, 1, "morning1").key, 1, null);
  const before = build(edits), after = build(reshuffle(edits));
  valid(after);
  assert.deepEqual(names(after[1]), names(before[1]));
  assert.notDeepEqual(names(after[2]), names(before[2]));
});

test("saved edits survive a round trip; unexpected values are dropped", () => {
  const plan = build(noEdits()), { edits } = putEntry(noEdits(), plan, 0, null, { at: 900, stay: 30, text: "Nghỉ" });
  assert.deepEqual(cleanEdits(JSON.parse(JSON.stringify(edits)), known, 3), edits);
  const [a, b] = places;
  const bad = cleanEdits({
    pins: { "0.lunch": a.id, "1.lunch": -5, "9.lunch": b.id, x: b.id }, locked: ["1.lunch", "0.lunch"], removed: ["0.cafe", 5, "7.cafe"], seed: "x",
    days: { 1: [{ stay: 30, place: a.id }, { stay: 30, place: a.id }, { stay: -1, text: "x" }, { stay: 30, text: "y".repeat(500), at: 1e9 }, { stay: 30, lodging: "hack" }, null, { stay: 30, text: {} }], 8: [], y: [] },
  }, known, 3);
  assert.deepEqual(bad, { pins: {}, locked: [], removed: ["0.cafe"], seed: 0, days: { 1: [{ stay: 30, place: a.id }, { stay: 30, text: "y".repeat(MAX_TEXT) }] } });
  assert.deepEqual(cleanEdits(null, known, 3), noEdits());
});

test("links made before locks were separate keep their places locked", () => {
  const [a] = places;
  assert.deepEqual(cleanEdits({ pins: { "0.lunch": a.id }, removed: [], seed: 2 }, known, 3).locked, ["0.lunch"]);
});

test("check-out falls between 10:30 and 12:00 unless the trip ends earlier", () => {
  for (const area of ["center", "south", "east"]) for (const style of ["famous", "balanced", "quiet"]) for (let seed = 0; seed < 6; seed++) {
    const plan = build({ ...noEdits(), seed }, { area, style }), out = plan[2].items.find((i) => i.lodging === "checkout");
    assert.ok(out.start >= 630 && out.end <= CHECKOUT_BY, `${area} ${style} ${seed}: ${out.start}`);
  }
});

test("self-arranged transport costs nothing and is not reported as missing", () => {
  const x = input({ origin: "self" }), plan = build(noEdits()), cost = costOf(x, plan, city), bus = costOf(input(), plan, city);
  const trip = cost.lines.find((l) => l.id === "trip");
  assert.deepEqual([trip.low, trip.high], [0, 0]);
  assert.ok(!cost.missing.some((m) => /đi và về/.test(m)));
  assert.equal(cost.priced, cost.lines.length - 1);
  assert.ok(Math.abs(bus.low - cost.low - bus.lines.find((l) => l.id === "trip").low) < 1);
});
