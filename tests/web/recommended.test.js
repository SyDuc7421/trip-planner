import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import dalat from "../../public/cities/dalat.js";
import { findPlaces, withFacts } from "../../public/finder.js";
import { buildPlan, checkPlan, prepare, wellSourced } from "../../public/planner.js";

const raw = JSON.parse(readFileSync(new URL("../../public/data/dalat.json", import.meta.url), "utf8"));
const input = { from: "2027-01-08", to: "2027-01-10", arrive: "07:00", leave: "17:00", people: 2, budget: 0, tripCost: 0, roomCost: 0, style: "balanced", origin: "hcm", transport: "motorbike", room: "homestay", area: "center", diet: "any", pace: "normal", rare: "0", friend: false, earlyOut: false, likes: [], avoids: [] };
const pick = (basis) => ({ reason: "ngon", basis, on: "2026-12-25" });
const planned = (places) => {
  const plan = buildPlan(input, places, dalat);
  assert.deepEqual(checkPlan(plan, dalat, input.transport), []);
  return new Set(plan.flatMap((d) => d.items).map((i) => i.place?.id));
};
const cafe = (props) => prepare({ ...raw, places: [{ ...raw.places.find((p) => p.kind === "cafe"), id: 99999, name: "Quán thử", address: "1 Yersin, Phường 1", opening_hours: null, sources: [], prices: [], ...props }] }, dalat)[0];

test("a visited place is not counted as well sourced", () => {
  assert.ok(!wellSourced({ suggest: true, level: "nominated", recommended: pick("visit") }));
  assert.ok(wellSourced({ suggest: true, level: "multi_source" }));
});

test("a recommendation gives priority among places that may be picked", () => {
  const base = { suggest: true, level: "multi_source" }, day = { ...input, to: input.from, leave: "22:00" };
  const chosen = (extra) => buildPlan(day, [cafe({ ...base, id: 1, source_count: 5 }), cafe({ ...base, id: 2, source_count: 4, ...extra })], dalat)[0].items.find((i) => i.slot.id === "cafe").place.id;
  assert.equal(chosen({}), 1);
  assert.equal(chosen({ recommended: pick("phone") }), 2);
});

test("a recommendation without a visit never makes the planner pick a place", () => {
  assert.ok(!planned([...prepare(raw, dalat), cafe({ suggest: false, level: "nominated", source_count: 2, recommended: pick("phone") })]).has(99999));
});

test("the find page lists eligible recommendations first, and leaves the others in place", () => {
  const search = { date: "2027-01-08", at: "10:00", kind: "cafe", areas: [], space: "", airCon: false, tags: [] };
  const base = { opening_hours: "08:00 – 22:00" };
  const places = withFacts([
    cafe({ ...base, id: 1, source_count: 9, suggest: true }), cafe({ ...base, id: 2, source_count: 1, suggest: true, level: "nominated", recommended: pick("visit") }),
    cafe({ ...base, id: 3, source_count: 2, suggest: false, recommended: pick("phone") }),
  ], null);
  assert.deepEqual(findPlaces(places, search).open.map((x) => x.place.id), [2, 1, 3]);
});

test("the sights to try first are the well sourced ones, not those only recommended after a visit", () => {
  const sight = (id, extra) => ({ ...cafe({ id, opening_hours: "08:00 – 22:00", suggest: true, ...extra }), kind: "sight" });
  const search = { date: "2027-01-08", at: "10:00", kind: "sight", areas: [], space: "", airCon: false, tags: [] };
  const { top, open } = findPlaces(withFacts([sight(1, { level: "multi_source", source_count: 3 }), sight(2, { level: "nominated", source_count: 1, recommended: pick("visit") })], null), search);
  assert.deepEqual([top, open].map((g) => g.map((x) => x.place.id)), [[1], [2]]);
});

test("what a person confirmed replaces the facts collected by hand", () => {
  const extra = { places: { 1: { name: "A", hours: { value: "08:00 – 20:00" }, space: { value: "out" } } } };
  const place = { id: 1, name: "A", kind: "sight", opening_hours: "09:00 – 21:00", indoor: true };
  const [p] = withFacts([{ ...place, confirmed: { opening_hours: { basis: "phone", on: "2026-12-25" }, indoor: { basis: "visit", on: "2026-12-25" } } }], extra);
  assert.deepEqual([p.space, p.facts.hours, p.facts.space], ["in", undefined, undefined]);
  assert.equal(withFacts([place], extra)[0].space, "out");
  assert.ok(extra.places[1].hours, "the file itself is not changed");
});
