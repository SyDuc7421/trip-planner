// Scheduling and costs. Pure functions: same input, same result; no DOM or network access. Only cost labels depend on the language.

import { tr } from "./i18n.js";

const DAY = 1440;
const GAP = 60; // max minutes a stop may start after its slot time
const WAIT = 45; // max minutes to wait for a place to open

// by: auto-picked sights must end before this time, so the next meal is not lost.
export const SLOTS = [
  { id: "breakfast", at: 450, stay: 45, role: "breakfast", label: "Ăn sáng" },
  { id: "morning1", at: 510, by: 690, role: "sight", label: "Buổi sáng" },
  { id: "morning2", at: 615, by: 740, role: "sight", label: "Buổi sáng" },
  { id: "lunch", at: 720, stay: 60, role: "main", label: "Ăn trưa" },
  { id: "free", at: 780, stay: 45, role: "free", label: "Để trống" },
  { id: "afternoon", at: 870, by: 1050, role: "sight", label: "Buổi chiều" },
  { id: "cafe", at: 1005, stay: 60, role: "cafe", label: "Cà phê" },
  { id: "dinner", at: 1110, stay: 75, role: "main", label: "Ăn tối" },
  { id: "night", at: 1215, stay: 60, role: "night", label: "Buổi tối" },
];

// Check in after lunch on the first day. Check out between 10:30 and 12:00 on the last day: most places ask for the room by noon,
// and leaving earlier means carrying bags around. Users who prefer that can choose the early check-out.
const CHECKIN = { id: "checkin", at: 780, stay: 30, role: "lodging", label: "Nhận phòng" };
const CHECKOUT = { id: "checkout", at: 630, stay: 30, role: "lodging", label: "Trả phòng" };
const EARLY_OUT = { ...CHECKOUT, at: 0, stay: 10 };
export const CHECKOUT_BY = 720;

const AFTERNOON = SLOTS.find((s) => s.id === "afternoon").at; // the midday break lasts until this time
const REST_TRAVEL = 30; // max minutes back to the lodging; beyond that, rest near lunch

const CAFE = SLOTS.find((s) => s.id === "cafe");

// Rare places: little known, only seen on Google. Max auto-picked per day, by travel style.
const RARE_PER_DAY = { famous: 0, balanced: 1, quiet: 2 };
export const rarePerDay = (input) => (["0", "1", "2"].includes(input.rare) ? Number(input.rare) : RARE_PER_DAY[input.style] ?? 0);
const TRIP_END = 1080; // auto-picked day trips must end before this time, so dinner is not lost
const TRIP_SLOTS = ["morning1", "morning2", "lunch", "free", "afternoon"]; // slots a day trip replaces
const NEARBY = 7; // km; how far to look for a sight when the day's direction and the center have none left
const DETOUR = 4; // max extra km for food and drinks, compared with going straight to the next stop
const RARE_TRAVEL = 20; // max travel minutes to a rare place, even when it is on the way

export const toMinutes = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
export const toClock = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** "6h30 – 12h và 15h30 – 20h" becomes [[390,720],[930,1200]]. Null if unreadable. */
export function parseHours(text) {
  if (!text) return null;
  const s = text.toLowerCase().replace(/nửa đêm/g, "24:00").replace(/(\d{1,2})\.(\d{2})(?!\d)/g, "$1:$2").replace(/(\d{1,2})\s*-\s*(\d{1,2})h/g, "$1h-$2h").replace(/(\d)h\s+(\d{2})(?!\d|h)/g, "$1h$2").replace(/\/\s*\d{1,2}(h|:)\d{0,2}/g, "");
  if (/cả ngày|24\/7/.test(s)) return [[0, DAY]];
  const times = [...s.matchAll(/(\d{1,2})(?::(\d{2})|h(\d{2})?|\s*giờ)\s*(sáng|trưa|chiều|tối|đêm|am|pm)?/g)].map((m) => {
    const h = +m[1];
    return (h + (h < 12 && /chiều|tối|pm/.test(m[4] ?? "") ? 12 : 0)) * 60 + +(m[2] ?? m[3] ?? 0);
  });
  if (times.length === 1 && /^\s*từ /.test(s)) return [[times[0], DAY]];
  if (!times.length || times.length % 2) return null;
  const spans = [];
  for (let i = 0; i < times.length; i += 2) spans.push([times[i], times[i + 1] <= times[i] ? times[i + 1] + DAY : times[i + 1]]);
  return spans;
}

/** True when the text holds only times, so nothing is lost by showing the parsed hours instead. */
export const isPlainHours = (text) => /^[\d\s:.h–-]*$/.test(text.toLowerCase().replace(/đến|và|am|pm|[,;&~]/g, " "));

/**
 * Merges Google data into the verified data. Google-only places have no sources,
 * so users pick them by hand; only those with rare: true are auto-picked, up to RARE_PER_DAY.
 */
export function mergeGoogle(raw, google) {
  if (!google) return raw;
  const linked = new Set(raw.places.map((p) => p.google_place_id).filter(Boolean)); // already in the verified data
  return {
    ...raw,
    places: [
      ...raw.places.map((p) => (google.ratings[p.id] ? { ...p, google: google.ratings[p.id] } : p)),
      ...google.places.filter((p) => !linked.has(p.id)).map((p) => ({
        lat: null, lng: null, reviewed: false, called_on: null, level: "nominated", source_count: 0, suggest: false,
        why_not: "mới có đánh giá trên Google, chưa có bài viết nào nhắc", price_good: false, sources: [], prices: [], ...p,
      })),
    ],
  };
}

/** Enough independent sources. A place can also be auto-picked because the person running the app went there; that is not "well sourced". */
export const wellSourced = (p) => p.suggest && p.level !== "nominated";
/** A recommendation only gives priority among places that may be picked anyway. */
export const favored = (p) => !!p.recommended && p.suggest;
const PICK_BONUS = 3; // as much as one matching preference

export const hasExactMap = (p) => !!(p.google?.link || p.google_place_id);
/** Opens the exact place when its Google place ID is known; otherwise a search by name and address. */
export function mapsLink(p, city) {
  if (p.google?.link) return p.google.link;
  const query = encodeURIComponent(p.google_place_id ? p.name : [p.name, p.address, city.name].filter(Boolean).join(" "));
  return `https://www.google.com/maps/search/?api=1&query=${query}${p.google_place_id ? `&query_place_id=${encodeURIComponent(p.google_place_id)}` : ""}`;
}

/** Adds to each place: area, tags, parsed hours, length of stay, ticket price. */
export function prepare(raw, city) {
  return raw.places.map((p) => {
    const text = `${p.name}, ${p.address ?? ""}`;
    const rule = city.areaRules.find(([re]) => re.test(text));
    return {
      ...p,
      area: p.area ? p.area : rule ? rule[1] : /\d/.test(p.address ?? "") ? "center" : null, // street number without a ward: assume the city center
      tags: Object.keys(city.tags).filter((t) => city.tags[t][1].test(p.dish ? `${p.name} ${p.dish}` : p.name) && (!city.tags[t][2] || city.tags[t][2] === p.kind)),
      open: parseHours(p.opening_hours),
      stay: city.stay.find(([re]) => re.test(p.name))?.[1] ?? 60,
      dayTrip: (p.kind === "sight" || p.kind === "activity") && !!city.dayTrips?.test(p.name),
      ticket: ticketOf(p, city, raw.exported_on),
    };
  });
}

function ticketOf(p, city, today) {
  if (p.kind !== "sight" && p.kind !== "activity") return null;
  if (city.free.test(p.name)) return { free: true, low: 0, high: 0, good: false };
  const entry = p.prices.filter((x) => x.unit === "person" && /^(vé|combo)/i.test(x.item) && !/trẻ em|kèm|buffet|cáp|xe jeep/i.test(x.item));
  if (!entry.length) return null;
  // Prices from the last 183 days replace older ones. A "good" price needs 3 different sites listing the entry ticket in that period.
  const recent = entry.filter((x) => x.observed_on && Date.parse(today) - Date.parse(x.observed_on) <= 183 * 864e5);
  const shown = recent.length ? recent : entry;
  const dates = shown.map((x) => x.observed_on).filter(Boolean).sort();
  return {
    low: Math.min(...shown.map((x) => x.low)),
    high: Math.max(...shown.map((x) => x.high)),
    oldest: dates[0] ?? null,
    good: p.price_good && (recent.some((x) => x.origin !== "blog") || new Set(recent.map((x) => x.domain)).size >= 3),
  };
}

export function distanceKm(a, b, city) {
  const x = city.areas[a], y = city.areas[b];
  if (!x || !y) return null;
  if (a === b) return 2;
  return x.branch === y.branch ? Math.abs(x.km - y.km) : x.km + y.km;
}

export function travelMinutes(a, b, city, transport) {
  const km = distanceKm(a, b, city);
  if (km === null) return 30;
  const minutes = transport === "walk" ? km * 13 : 5 + (km / 28) * 60;
  return Math.ceil(minutes / 5) * 5;
}

/** Extra km for stopping at p on the way from here to next. Close to 0 for a distant place that is on the way. */
export function detourKm(here, p, next, city) {
  const km = (a, b) => (a === b ? 0 : distanceKm(a, b, city) ?? 30);
  return km(here, p) + km(p, next) - km(here, next);
}

/** Stable number per string, so the order of rare places varies by trip date without randomness. */
const hash = (text) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return (h ^ (h >>> 13)) >>> 0; };
const jitter = (id, seed) => (seed ? ((Math.imul(id + 1, 2654435761) ^ Math.imul(seed, 1597334677)) >>> 0) / 2 ** 32 : 0) * 4;

function score(p, input, seed, city) {
  const liked = p.tags.filter((t) => input.likes.includes(t)).length;
  const fame = { famous: 1, balanced: 0.5, quiet: -0.4 }[input.style] * p.source_count;
  const away = input.style === "quiet" && city.areas[p.area]?.km > 0 ? 1.5 : 0;
  return fame + away + liked * 3 + (favored(p) ? PICK_BONUS : 0) + jitter(p.id, seed);
}

function roleOf(p, role, city) {
  if (role === "sight") return (p.kind === "sight" || p.kind === "activity") && !city.evening.test(p.name);
  if (role === "night") return city.evening.test(p.name);
  if (role === "cafe") return p.kind === "cafe";
  if (role === "breakfast") return p.kind === "food" && city.meals.breakfast.test(p.name);
  if (role === "main") return p.kind === "food" && city.meals.main.test(p.name) && !city.meals.notMain.test(p.name);
  return true;
}

const isMeal = (slot) => slot.role === "breakfast" || slot.role === "main";
/** Places with "chay" or "vegan" in the name. Names do not reveal other places that also serve vegetarian dishes. */
export const isVeggie = (p, city) => (p.kind === "food" || p.kind === "cafe") && city.veggie.test(p.name);
const dishesOf = (p, city) => Object.keys(city.dishes).filter((k) => city.dishes[k].test(p.name));

/** Earliest valid start, or null if it is too late or the place is closed. */
function arrival(p, earliest, stay, latest) {
  if (earliest > latest) return null;
  if (!p.open) return earliest;
  for (const [from, to] of p.open) {
    const start = Math.max(earliest, from);
    if (start - earliest <= WAIT && start + stay <= to) return start;
  }
  return null;
}

export function dates(input) {
  const out = [];
  const d = new Date(`${input.from}T00:00:00Z`);
  const end = new Date(`${input.to}T00:00:00Z`);
  while (d <= end && out.length < 10) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

/**
 * edits: see edits.js. Without a locked list, every pin counts as locked.
 */
export function buildPlan(input, places, city, edits = {}) {
  const { pins = {}, locked = Object.keys(pins), removed = [], days: own = {}, seed = 0 } = edits;
  const byId = new Map(places.map((p) => [p.id, p]));
  const pinned = new Set([...Object.values(pins), ...Object.values(own).flat().map((e) => e.place).filter((x) => x !== undefined)]);
  const avoided = (p) => p.tags.some((t) => input.avoids.includes(t));
  const pool = places
    .filter((p) => p.suggest && p.area && !pinned.has(p.id) && !avoided(p))
    .filter((p) => input.transport !== "walk" || p.area === "center")
    .map((p) => ({ p, s: score(p, input, seed, city) }))
    .sort((a, b) => b.s - a.s || a.p.id - b.p.id);
  const rares = places
    .filter((p) => p.rare && p.area && !pinned.has(p.id) && !avoided(p))
    .filter((p) => input.transport !== "walk" || p.area === "center")
    .map((p) => ({ p, s: hash(`${p.id} ${input.from} ${seed}`) / 2 ** 32 + p.tags.filter((t) => input.likes.includes(t)).length }));
  const veggie = input.diet === "veggie";
  const used = new Set();
  const days = dates(input);
  const trip = own[TRIP_DAY] ? null : pickDayTrip(days.length, pool, input, pins, removed);
  const branches = pickBranches(days.length - (trip ? 1 : 0), pool, city, trip && city.areas[trip.area].branch);
  if (trip) branches.splice(TRIP_DAY, 0, city.areas[trip.area].branch);
  const base = city.areas[input.area] ? input.area : "center";

  const slow = input.pace === "slow", wake = slow ? 480 : 420;

  const plan = days.map((date, d) => {
    const branch = branches[d];
    const startOfDay = d === 0 ? Math.max(toMinutes(input.arrive), wake) : wake;
    const endOfDay = d === days.length - 1 ? toMinutes(input.leave) : DAY;
    if (own[d]) {
      const { items, here } = followOrder(own[d], d, { byId, city, input, base, startOfDay, endOfDay });
      items.forEach((it) => it.place && used.add(it.place.id));
      return { date, branch, items, manual: true, backKm: distanceKm(here, base, city) ?? 0 };
    }
    let now = startOfDay, here = base, tripEnd = 0;
    const items = [];
    let rareLeft = rarePerDay(input) - Object.entries(pins).filter(([k, id]) => k.startsWith(`${d}.`) && byId.get(id)?.rare).length;
    // Count dishes of the day's locked meals first, so breakfast and lunch do not repeat a chosen dinner.
    const eaten = new Set(SLOTS.filter(isMeal).flatMap((s) => { const p = byId.get(pins[`${d}.${s.id}`]); return p ? dishesOf(p, city) : []; }));
    // Where the trip goes after eating: sights after breakfast, back to rest after lunch (or sights once checked out), the lodging later on.
    const outing = trip && d === TRIP_DAY ? trip.area : Object.keys(city.areas).filter((a) => city.areas[a].branch === branch).sort((a, b) => city.areas[a].km - city.areas[b].km)[0] ?? "center";
    const after = (slot) => slot.id === "breakfast" || (slot.id === "lunch" && (days.length === 1 || leaving)) ? outing : slot.id === "dinner" && d === 0 ? "center" : base;
    const lodges = days.length > 1 && !input.friend, leaving = lodges && d === days.length - 1;
    const outAt = Math.min(CHECKOUT.at, endOfDay - CHECKOUT.stay), outBy = Math.min(CHECKOUT_BY, endOfDay) - CHECKOUT.stay;
    // On the last morning, leave time to return and check out.
    const early = leaving && input.earlyOut;
    let home = leaving && !early ? { by: outBy, area: base } : null;
    const slots = [...(early ? [EARLY_OUT] : []), ...SLOTS.flatMap((s) =>
      s.id === "lunch" && leaving && !early ? [CHECKOUT, s] : s.id === "free" && lodges && d === 0 ? [CHECKIN, s] : [s])];
    for (const slot of slots) {
      const key = `${d}.${slot.id}`;
      if (slot.role === "lodging") {
        const waking = slot === EARLY_OUT || slot === CHECKOUT && !items.some((i) => i.end); // still at the lodging
        const minutes = waking ? 0 : travelMinutes(here, base, city, input.transport);
        const start = Math.max(slot === CHECKOUT ? outAt : slot.at, now + minutes);
        items.push({ key, slot, lodging: slot.id, start, end: start + slot.stay, area: base, travel: { minutes, km: waking ? 0 : distanceKm(here, base, city) } });
        now = start + slot.stay; here = base; home = null;
        continue;
      }
      if (slot.at + 60 < startOfDay || slot.at >= endOfDay) continue;
      if (slot.at < tripEnd && !pins[key]) continue; // still on the day trip
      if (slot.role === "night" && d > 0 && !pins[key]) continue;
      if (slow && slot.id === "morning2" && !pins[key]) continue;
      const target = Math.max(slot.at, now);
      if (removed.includes(key) && !pins[key]) { items.push({ key, slot, empty: "removed" }); continue; }
      if (slot.role === "free" && !byId.has(pins[key])) { // a place added by the user is scheduled like a locked stop
        const back = travelMinutes(here, base, city, input.transport);
        const home = days.length > 1 && !leaving && back <= REST_TRAVEL;
        const travel = home ? { minutes: back, km: distanceKm(here, base, city) } : { minutes: 0, km: 0 };
        // Right after check-in, no travel is needed.
        if (items.at(-1)?.lodging === "checkin") Object.assign(travel, { minutes: 0, km: 0 });
        const start = Math.max(slot.at, now + travel.minutes), end = Math.max(AFTERNOON, start + slot.stay);
        if (end > endOfDay) continue;
        if (home) here = base;
        items.push({ key, slot, start, end, area: here, home, travel });
        now = end;
        continue;
      }
      let chosen = null;
      const pin = byId.get(pins[key]);
      if (pin) {
        const earliest = Math.max(target, now + travelMinutes(here, pin.area, city, input.transport));
        const stay = slot.role === "free" ? pin.stay : slot.stay ?? pin.stay;
        const at = arrival(pin, earliest, stay, DAY);
        chosen = { p: pin, start: at ?? earliest, stay, chosen: true, locked: locked.includes(key), conflict: at === null || (at ?? earliest) + stay > endOfDay };
      } else if (trip && key === `${TRIP_DAY}.morning1`) {
        const start = arrival(trip, Math.max(target, now + travelMinutes(here, trip.area, city, input.transport)), trip.stay, TRIP_END - trip.stay);
        if (start !== null) chosen = { p: trip, start, stay: trip.stay };
      }
      if (!chosen && !pin) {
        // With one pick left, alternate between lunch and cafe; use lunch when leaving before cafe time.
        const noCafe = CAFE.at + CAFE.stay > endOfDay;
        const wantRare = rareLeft > 0 && (slot.id === "cafe" || (slot.id === "lunch" && (rareLeft > 1 || d % 2 === 1 || noCafe || veggie)));
        const meal = isMeal(slot);
        const edible = (p) => !meal || !veggie || isVeggie(p, city);
        const fresh = (p) => edible(p) && (!meal || veggie || !dishesOf(p, city).some((k) => eaten.has(k)));
        const at = { used, city, input, here, now, target, endOfDay, branch, home, next: after(slot) };
        if (wantRare) chosen = chooseRare(slot, { ...at, rares: rares.filter(({ p }) => fresh(p)) });
        if (chosen) rareLeft--;
        else chosen = choose(slot, { ...at, pool: pool.filter(({ p }) => fresh(p)) }) ?? (meal ? choose(slot, { ...at, pool: pool.filter(({ p }) => edible(p)) }) : null);
      }
      if (!chosen && home && target + (slot.stay ?? 60) + travelMinutes(here, base, city, input.transport) > home.by) continue; // check-out is coming up
      if (!chosen && slot.role === "sight" && now > slot.at + 30) continue; // the previous stop already took this slot
      if (!chosen && target + (slot.stay ?? 35) > endOfDay) continue; // does not fit before departure
      if (!chosen && veggie && isMeal(slot)) { items.push({ key, slot, empty: "noveggie", area: here }); continue; }
      if (!chosen) { items.push({ key, slot, empty: "nodata" }); continue; }
      const { p, start, stay } = chosen;
      used.add(p.id);
      if (isMeal(slot)) dishesOf(p, city).forEach((k) => eaten.add(k));
      items.push({
        key, slot, place: p, start, end: start + stay, chosen: !!chosen.chosen, locked: !!chosen.locked, conflict: !!chosen.conflict,
        travel: { minutes: travelMinutes(here, p.area, city, input.transport), km: distanceKm(here, p.area, city) },
      });
      now = start + stay;
      here = p.area ?? here;
      if (p.dayTrip) tripEnd = now;
    }
    return { date, branch, items, backKm: distanceKm(here, base, city) ?? 0 };
  });

  addRainOptions(plan, places, used, city, input, avoided);
  const offered = new Set(); // different vegetarian suggestions for each meal
  for (const day of plan) {
    for (const it of day.items) {
      if (it.empty === "noveggie") {
        const far = (p) => distanceKm(it.area, p.area, city) ?? 99;
        it.options = places.filter((p) => isVeggie(p, city) && !used.has(p.id) && !avoided(p))
          .sort((a, b) => offered.has(a.id) - offered.has(b.id) || far(a) - far(b) || b.source_count - a.source_count).slice(0, 2);
        it.options.forEach((p) => offered.add(p.id));
      }
      if (it.slot.role === "free" && !it.place) {
        it.nearby = pool.filter(({ p }) => (!veggie || p.kind !== "food" || isVeggie(p, city)) && !used.has(p.id) && p.area === it.area && !city.evening.test(p.name)).slice(0, 2).map(({ p }) => p);
      }
    }
  }
  return plan;
}

/** A day arranged by the user: keeps the order and only works out the times. Nothing is picked or dropped. */
function followOrder(entries, d, { byId, city, input, base, startOfDay, endOfDay }) {
  let now = startOfDay, here = base, resting = true; // resting: still at the lodging, no travel needed to get there
  const items = entries.map((entry, i) => {
    const { stay } = entry, place = byId.get(entry.place), toLodging = !!(entry.lodging || entry.home);
    const moves = place || (toLodging && !resting), goal = place ? place.area : base;
    const travel = moves ? { minutes: travelMinutes(here, goal, city, input.transport), km: distanceKm(here, goal, city) } : { minutes: 0, km: 0 };
    const earliest = Math.max(entry.at ?? 0, now + travel.minutes);
    const opening = place ? arrival(place, earliest, stay, DAY) : earliest;
    const start = opening ?? earliest, end = start + stay;
    if (place) { here = place.area ?? here; resting = false; } else if (toLodging) { here = base; resting = true; }
    now = end;
    const role = !place ? (entry.lodging ? "lodging" : "note") : city.evening.test(place.name) ? "night" : "free";
    const what = place ? { place } : entry.lodging ? { lodging: entry.lodging } : { text: entry.text, home: !!entry.home };
    return { key: `${d}.m${i}`, slot: { id: `m${i}`, at: start, role, label: "" }, entry, manual: true, start, end, area: here, travel, conflict: opening === null || end > endOfDay, ...what };
  });
  return { items, here };
}

const TRIP_DAY = 1; // the first full day

/** One place that takes a whole day, or null. Needs a full day between arrival and departure with no locked stops in it. */
function pickDayTrip(count, pool, input, pins, removed) {
  if (count < 3 || removed.includes(`${TRIP_DAY}.morning1`) || TRIP_SLOTS.some((id) => pins[`${TRIP_DAY}.${id}`])) return null;
  const liked = (p) => p.tags.some((t) => input.likes.includes(t));
  // The quiet style only gets one when the user asked for something it offers.
  return pool.find(({ p }) => p.dayTrip && (input.style !== "quiet" || liked(p)))?.p ?? null;
}

/** One direction per day, best first. The day trip already covers the direction in visited, so that one comes last. */
function pickBranches(count, pool, city, visited = null) {
  const totals = {};
  for (const { p, s } of pool) {
    if (!roleOf(p, "sight", city) || p.dayTrip) continue;
    const b = city.areas[p.area].branch;
    (totals[b] ??= []).push(s);
  }
  const rank = Object.keys(totals)
    .filter((b) => b !== "center" && totals[b].length > 1)
    .sort((a, b) => (a === visited) - (b === visited) || sum(totals[b].slice(0, 3)) - sum(totals[a].slice(0, 3)));
  return Array.from({ length: count }, (_, i) => (i === 0 ? "center" : rank[i - 1] ?? "center"));
}

function choose(slot, { pool, used, city, input, here, now, target, endOfDay, branch, home, next }) {
  // Sights follow the day's direction, then fall back to the center.
  // Food and drinks: on the way to the next stop, otherwise near the current one or in the center.
  const branchOf = (p) => city.areas[p.area].branch, near = [city.areas[here].branch, "center"];
  const zones = slot.role === "sight" ? [(p) => branchOf(p) === branch, (p) => branchOf(p) === "center", (p) => (distanceKm(here, p.area, city) ?? 99) <= NEARBY]
    : slot.role === "night" ? [(p) => near.includes(branchOf(p))]
      : [(p) => detourKm(here, p.area, next, city) <= DETOUR, (p) => near.includes(branchOf(p))];
  for (const zone of zones) {
    let best = null;
    for (const { p, s } of pool) {
      if (used.has(p.id) || p.dayTrip || !roleOf(p, slot.role, city) || !zone(p)) continue;
      const travel = travelMinutes(here, p.area, city, input.transport);
      const stay = slot.stay ?? p.stay;
      const start = arrival(p, Math.max(target, now + travel), stay, slot.at + GAP);
      if (start === null || start + stay > Math.min(endOfDay, slot.by ?? DAY)) continue;
      if (home && start + stay + travelMinutes(p.area, home.area, city, input.transport) > home.by) continue;
      const value = s - travel / 12;
      if (!best || value > best.value) best = { p, start, stay, value };
    }
    if (best) return best;
  }
  return null;
}

function chooseRare(slot, { rares, used, city, input, here, now, target, endOfDay, next }) {
  let best = null;
  for (const { p, s } of rares) {
    if (used.has(p.id) || !roleOf(p, slot.role, city)) continue;
    const travel = travelMinutes(here, p.area, city, input.transport);
    if (travel > RARE_TRAVEL || detourKm(here, p.area, next, city) > DETOUR) continue; // no long trips for a place with little information
    const start = arrival(p, Math.max(target, now + travel), slot.stay, slot.at + GAP);
    if (start === null || start + slot.stay > endOfDay) continue;
    const value = s - travel / 60; // slightly prefer closer places
    if (!best || value > best.value) best = { p, start, stay: slot.stay, value };
  }
  return best;
}

function addRainOptions(plan, places, used, city, input, avoided) {
  const indoor = places.filter((p) => p.suggest && p.indoor === true && p.area && !avoided(p) && (input.transport !== "walk" || p.area === "center"));
  const taken = new Map();
  for (const day of plan) {
    for (const it of day.items) {
      if (!it.place || it.place.indoor !== false) continue;
      const cost = (p) => (distanceKm(it.place.area, p.area, city) ?? 30) + (taken.get(p.id) ?? 0) * 40 + (used.has(p.id) ? 40 : 0);
      const fits = indoor.filter((p) => p.kind !== "food" && arrival(p, it.start, Math.min(p.stay, 60), it.start + WAIT) !== null && !day.items.some((o) => o.place?.id === p.id));
      const best = fits.sort((a, b) => cost(a) - cost(b) || a.id - b.id)[0] ?? null;
      it.rain = best;
      if (best) taken.set(best.id, (taken.get(best.id) ?? 0) + 1);
    }
  }
}

/** Validates a plan before it is shown. Returns the errors in the auto-scheduled part. */
export function checkPlan(plan, city, transport) {
  const errors = [];
  const seen = new Set();
  for (const day of plan) {
    let prev = null;
    for (const it of day.items) {
      if (it.empty) continue;
      if (prev && it.start < prev.end + (it.travel?.minutes ?? 0)) errors.push(`${it.key}: not enough travel time`);
      if (it.place) {
        if (seen.has(it.place.id)) errors.push(`${it.key}: duplicate place`);
        seen.add(it.place.id);
        if (it.place.open && !it.conflict && !it.place.open.some(([a, b]) => it.start >= a && it.end <= b)) errors.push(`${it.key}: outside opening hours`);
      }
      prev = it;
    }
  }
  return errors;
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/** Costs per person. Unknown prices are listed in missing instead of silently counting as 0. */
export function costOf(input, plan, city) {
  const n = input.people, days = plan.length, nights = days - 1, r = city.rates;
  const lines = [], missing = [];
  const add = (id, label, note, low, high, source, good = false) => lines.push({ id, label, note, low: low / n, high: high / n, source, good, oldest: source?.date ?? null });

  if (input.origin === "hcm") add("trip", tr("Xe khách khứ hồi"), tr("từ TP.HCM"), r.bus.low * 2 * n, r.bus.high * 2 * n, r.bus.source);
  else if (input.origin === "self") lines.push({ id: "trip", label: tr("Đi và về"), note: tr("tự túc, không tính"), low: 0, high: 0, source: null, good: false, oldest: null, skip: true });
  else if (input.tripCost > 0) add("trip", tr("Đi và về"), tr("bạn nhập"), input.tripCost * n, input.tripCost * n, null, true);
  else missing.push(tr("tiền đi và về từ nơi bạn ở"));

  if (nights > 0 && !input.friend) {
    if (input.room === "booked") {
      if (input.roomCost > 0) add("room", tr("Chỗ ở"), tr("{nights} đêm, giá bạn nhập", { nights }), input.roomCost * nights, input.roomCost * nights, null, true);
      else missing.push(tr("tiền phòng bạn đã đặt"));
    } else {
      const room = r.rooms[input.room], units = room.per === "person" ? n : Math.ceil(n / 2);
      add("room", tr(room.label), tr(room.per === "person" ? "{units} giường, {nights} đêm" : "{units} phòng, {nights} đêm", { units, nights }), room.low * units * nights, room.high * units * nights, room.source);
    }
  }
  add("food", tr("Ăn uống, gồm cà phê"), tr("{days} ngày", { days }), r.food.low * n * days, r.food.high * n * days, r.food.source);

  if (input.transport === "motorbike") {
    const bikes = Math.ceil(n / 2);
    add("local", tr("Thuê xe máy"), tr("{bikes} xe, {days} ngày, chưa gồm xăng", { bikes, days }), r.motorbike.low * bikes * days, r.motorbike.high * bikes * days, r.motorbike.source);
  } else if (input.transport === "taxi") {
    const km = sum(plan.map((day) => day.backKm + sum(day.items.map((it) => it.travel?.km ?? 0)))), cars = Math.ceil(n / 4);
    add("local", "Taxi", tr("khoảng {km} km, {cars} xe", { km, cars }), r.taxiKm.low * km * cars, r.taxiKm.high * km * cars, r.taxiKm.source);
  }

  const sights = plan.flatMap((day) => day.items).filter((it) => it.place && ["sight", "activity"].includes(it.place.kind)).map((it) => it.place);
  const paid = sights.filter((p) => p.ticket && !p.ticket.free);
  for (const p of paid) {
    lines.push({ id: `ticket-${p.id}`, ticket: true, name: p.name, label: tr("Vé {place}", { place: p.name }), low: p.ticket.low, high: p.ticket.high, good: p.ticket.good, oldest: p.ticket.oldest, source: null });
  }
  for (const p of sights) if (!p.ticket) missing.push(tr("vé {place}", { place: p.name }));

  const low = sum(lines.map((l) => l.low)), high = sum(lines.map((l) => l.high));
  const reserve = { low: low * 0.1, high: high * 0.1 };
  const oldest = lines.map((l) => l.oldest).filter(Boolean).sort()[0] ?? null;
  return { lines, missing, low, high, reserve, total: { low: low + reserve.low, high: high + reserve.high }, good: lines.filter((l) => l.good).length, priced: lines.filter((l) => !l.skip).length, oldest };
}

/** Says which costs exceed the budget. Null if there is no budget or it is enough. */
export function budgetIssue(input, cost) {
  if (!input.budget || cost.total.high <= input.budget) return null;
  const groups = {};
  for (const l of cost.lines) { const k = l.ticket ? "ticket" : l.id; groups[k] = (groups[k] ?? 0) + l.low; }
  const biggest = Object.keys(groups).sort((a, b) => groups[b] - groups[a]);
  return { over: cost.total.low > input.budget, short: cost.total.low - input.budget, biggest };
}

const HOLIDAYS = [
  ["2027-02-03", "2027-02-11", "Tết Nguyên đán"], ["2028-01-23", "2028-01-31", "Tết Nguyên đán"],
  ["2027-04-16", "2027-04-16", "Giỗ Tổ"], ["2028-04-04", "2028-04-04", "Giỗ Tổ"],
];
const FIXED = { "01-01": "Tết Dương lịch", "04-30": "30/4", "05-01": "1/5", "09-02": "Quốc khánh", "12-24": "Giáng sinh", "12-25": "Giáng sinh", "12-31": "Tết Dương lịch" };

export function holidaysIn(days) {
  const names = days.flatMap((d) => [FIXED[d.slice(5)], ...HOLIDAYS.filter(([a, b]) => d >= a && d <= b).map((h) => h[2])]);
  return [...new Set(names.filter(Boolean))];
}

export const hasWeekend = (days) => days.some((d) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()));
