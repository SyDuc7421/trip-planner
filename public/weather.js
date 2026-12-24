// Chance of rain. Within 16 days, uses the hourly Open-Meteo forecast (no key; only the city coordinates are sent).
// Beyond that there is no reliable forecast, so it uses the share of rainy days for that month from city.rain.

export const PARTS = [["morning", "sáng", 7, 12], ["afternoon", "chiều", 12, 18], ["evening", "tối", 18, 22]];
export const LIKELY = 60; // from this level the rainy-day option is shown by default
export const VERY_LIKELY = 80; // above this level the part of the day is shown in bold

/**
 * {"2026-12-26": [percent per hour, from midnight]}. The value stamped 14:00 covers 13:00–14:00, so it shifts back one hour.
 * Keeps only days with complete data from 00:00 to 23:00.
 */
export function readForecast(json) {
  const out = {};
  json.hourly.time.forEach((t, i) => {
    const hour = Number(t.slice(11, 13));
    if (hour > 0) (out[t.slice(0, 10)] ??= [])[hour - 1] = json.hourly.precipitation_probability[i];
  });
  for (const [d, hours] of Object.entries(out)) if (hours.length !== 23 || Array.from(hours).some((x) => typeof x !== "number")) delete out[d];
  return out;
}

const peak = (hours, from, to) => Math.max(...hours.slice(from, to));

/** Chance of rain for one day: {forecast, morning, afternoon, evening}. */
export function rainOn(date, forecast, city) {
  const hours = forecast?.[date];
  if (hours) return { forecast: true, ...Object.fromEntries(PARTS.map(([id, , a, b]) => [id, peak(hours, a, b)])) };
  const usual = city.rain?.months[Number(date.slice(5, 7)) - 1];
  return usual ? { forecast: false, morning: usual[0], afternoon: usual[1], evening: usual[2] } : null;
}

/** Highest percentage of the day, from rainOn(). */
export const highest = (rain) => Math.max(...PARTS.map(([id]) => rain[id]));

/** Highest percentage during a stop (minutes of the day); null if that day has no forecast. */
export function rainDuring(date, start, end, forecast) {
  const hours = forecast?.[date];
  return hours ? peak(hours, Math.min(22, Math.floor(start / 60)), Math.max(Math.floor(start / 60) + 1, Math.ceil(end / 60))) : null;
}

/** The forecast, or null if the trip is beyond 16 days or the service does not respond. */
export async function fetchForecast(city, from, to, now = new Date()) {
  const day = (n) => new Date(now.getTime() + n * 864e5 + 7 * 36e5).toISOString().slice(0, 10); // Vietnam time
  if (!city.rain || to < day(0) || from > day(15)) return null;
  const q = new URLSearchParams({ latitude: city.rain.lat, longitude: city.rain.lng, hourly: "precipitation_probability", timezone: "Asia/Ho_Chi_Minh", forecast_days: 16 });
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(6000) });
    return res.ok ? readForecast(await res.json()) : null;
  } catch { return null; }
}
