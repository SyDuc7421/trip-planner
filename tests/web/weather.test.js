import assert from "node:assert/strict";
import test from "node:test";

import city from "../../public/cities/dalat.js";
import { fetchForecast, highest, rainDuring, rainOn, readForecast } from "../../public/weather.js";

const hours = Array.from({ length: 24 }, (_, h) => (h === 15 ? 80 : h <= 12 ? 10 : 20));
const json = { hourly: { time: hours.map((_, h) => `2026-12-26T${String(h).padStart(2, "0")}:00`), precipitation_probability: hours } };

test("forecast by part of day and by hour at each stop", () => {
  const f = readForecast(json);
  assert.deepEqual(rainOn("2026-12-26", f, city), { forecast: true, morning: 10, afternoon: 80, evening: 20 });
  assert.equal(rainDuring("2026-12-26", 13 * 60 + 30, 14 * 60 + 30, f), 80);
  assert.equal(rainDuring("2026-12-26", 15 * 60, 16 * 60, f), 20);
});

test("without a forecast, uses monthly figures and says so", () => {
  const july = rainOn("2027-07-10", null, city);
  assert.equal(july.forecast, false);
  assert.ok(july.afternoon > 60 && july.morning < july.afternoon);
  assert.equal(rainDuring("2027-07-10", 600, 660, null), null);
  assert.equal(city.rain.months.length, 12);
});

test("the value stamped 15:00 covers 14:00–15:00", () => {
  const f = readForecast(json);
  assert.equal(rainDuring("2026-12-26", 14 * 60, 15 * 60, f), 80);
  assert.equal(rainDuring("2026-12-26", 13 * 60, 14 * 60, f), 20);
});

test("days with missing data are dropped, not counted as 0%", () => {
  const broken = structuredClone(json);
  broken.hourly.precipitation_probability[3] = null;
  assert.deepEqual(readForecast(broken), {});
});

test("no request beyond 16 days; null when the service fails", async () => {
  const now = new Date("2026-12-24T05:00:00Z"), real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error("offline"); };
  try {
    assert.equal(await fetchForecast(city, "2027-01-09", "2027-01-11", now), null);
    assert.equal(calls, 0);
    assert.equal(await fetchForecast(city, "2027-01-08", "2027-01-10", now), null);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = real; }
});

test("highest gives the peak of the day", () => {
  assert.equal(highest({ forecast: true, morning: 51, afternoon: 85, evening: 39 }), 85);
});
