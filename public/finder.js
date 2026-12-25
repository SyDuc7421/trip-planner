// Finding one place that is open at a given time. Pure functions: no DOM or network access.

import { favored, parseHours, toMinutes, wellSourced } from "./planner.js";

const DAY = 1440;
const CLOSING_SOON = 60; // minutes
const TOP_SIGHTS = 6;
export const KINDS = { food: ["food"], cafe: ["cafe"], sight: ["sight", "activity"] };

// ---- opening hours by weekday ----

const DAY_NAMES = { hai: 0, ba: 1, tư: 2, năm: 3, sáu: 4, bảy: 5, 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5 };
const WORD = /hai|ba|tư|năm|sáu|bảy/.source;
const FULL_DAY = `(?:thứ\\s*(?:${WORD}|[2-7])|t[2-7]|chủ nhật|cn)(?![\\p{L}\\d])`;
const DAY_LIST = `(?<![\\p{L}\\d])${FULL_DAY}(?:\\s*(?:,|và|-|–|đến)\\s*(?:${FULL_DAY}|(?:${WORD})(?![\\p{L}\\d])))*`;
const has = (source, text) => new RegExp(source, "u").test(text);

/** "thứ 2 đến thứ 5" becomes [0,1,2,3]; "thứ tư, sáu, cn" becomes [2,4,6]. */
function readDays(list) {
  const out = [];
  let range = false;
  for (const [token] of list.matchAll(new RegExp(`chủ nhật|cn|${WORD}|[2-7]|-|–|đến`, "gu"))) {
    if (/^(-|–|đến)$/.test(token)) { range = true; continue; }
    const day = DAY_NAMES[token] ?? 6;
    if (range) for (let d = out.at(-1) + 1; d < day; d++) out.push(d);
    out.push(day);
    range = false;
  }
  return out;
}

/** Opening hours per weekday, Monday first. Each day is a list of [from, to] in minutes, [] when closed, or null when unknown. */
export function parseWeek(text) {
  const unknown = () => Array(7).fill(null);
  if (!text) return unknown();
  const s = text.normalize("NFC").toLowerCase();
  if (!has(DAY_LIST, s)) return Array(7).fill(parseHours(text));

  // "T2 - T5: 08h00 - 22h00, CN: đóng cửa"
  const heads = [...s.matchAll(new RegExp(`(${DAY_LIST})\\s*:`, "gu"))];
  if (heads.length && !s.slice(0, heads[0].index).trim()) {
    const week = unknown();
    heads.forEach((h, i) => {
      const part = s.slice(h.index + h[0].length, heads[i + 1]?.index);
      const spans = /đóng cửa|nghỉ/.test(part) ? [] : has(DAY_LIST, part) ? null : parseHours(part);
      for (const d of readDays(h[1])) week[d] = spans;
    });
    return week;
  }
  // "07h30 - 22h00 (đóng cửa thứ 5 hàng tuần)"
  const closed = s.match(new RegExp(`(?:đóng cửa|nghỉ)(?: vào)?\\s*(${DAY_LIST})`, "u"));
  if (closed) {
    const rest = s.replace(closed[0], "");
    if (has(DAY_LIST, rest)) return unknown();
    const week = Array(7).fill(parseHours(rest));
    for (const d of readDays(closed[1])) week[d] = [];
    return week;
  }
  // "06h00 - 22h00 các ngày trong tuần, trừ thứ 6 mở cửa từ 06h00 - 21h30"
  const except = s.match(new RegExp(`^(.*)trừ\\s*(${DAY_LIST})\\s*mở cửa(.*)$`, "u"));
  if (except && !has(DAY_LIST, except[1]) && !has(DAY_LIST, except[3])) {
    const week = Array(7).fill(parseHours(except[1]));
    for (const d of readDays(except[2])) week[d] = parseHours(except[3]);
    return week;
  }
  // "18:00 – 19:00 (thứ Tư, Sáu)": nothing is said about the other days
  const only = s.match(new RegExp(`^([^(]*)\\(\\s*(${DAY_LIST})\\s*\\)\\s*$`, "u"));
  if (only && !has(DAY_LIST, only[1])) {
    const week = unknown();
    for (const d of readDays(only[2])) week[d] = parseHours(only[1]);
    return week;
  }
  return unknown();
}

/** Minutes left before closing (Infinity when open all day), 0 when closed, or null when the hours are unknown. */
export function minutesLeft(week, day, at) {
  const until = (spans, time) => {
    const span = spans?.find(([from, to]) => time >= from && time < to);
    return !span ? 0 : span[1] - span[0] >= DAY ? Infinity : span[1] - time;
  };
  return until(week[day], at) || until(week[(day + 6) % 7], at + DAY) || (week[day] ? 0 : null); // the day before may run past midnight
}

export const closingSoon = (left) => left <= CLOSING_SOON;

// ---- places ----

/**
 * Adds the hours by weekday, the space ("in", "out", "both" or null) and air conditioning to prepared places.
 * extra: hand-checked facts from data/<city>-extra.json, each with a quote and its source. They are not used by the planner.
 */
export function withFacts(places, extra) {
  return places.map((p) => {
    const found = extra?.places[p.id], facts = found?.name === p.name ? { ...found } : {}; // ids could change in a new export
    // What a person confirmed is newer than the hand-checked file.
    if (p.confirmed?.opening_hours) delete facts.hours;
    if (p.confirmed?.indoor) delete facts.space;
    const hours = p.opening_hours ?? facts.hours?.value ?? null;
    return {
      ...p, facts,
      opening_hours: hours, open: parseHours(hours), week: parseWeek(hours),
      space: facts.space?.value ?? (p.indoor === true ? "in" : p.indoor === false ? "out" : null),
      airCon: facts.airCon?.value ?? null,
    };
  }).filter((p) => !p.facts.closed);
}

export const weekdayOf = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** Groups matching places: top (sights to try first), open, unsure (open, but a wanted fact is unknown), noHours. Closed places are left out. */
export function findPlaces(places, search) {
  const day = weekdayOf(search.date), at = toMinutes(search.at);
  const checks = (p) => [
    !search.space || (p.space && (p.space === "both" || p.space === search.space)),
    !search.airCon || p.airCon,
  ];
  const out = { top: [], open: [], unsure: [], noHours: [] };
  const matching = places
    .filter((p) => KINDS[search.kind].includes(p.kind) && (!search.area || p.area === search.area) && (!search.tags.length || p.tags.some((t) => search.tags.includes(t))))
    .sort((a, b) => favored(b) - favored(a) || b.source_count - a.source_count || (b.google?.reviews ?? 0) - (a.google?.reviews ?? 0));
  for (const place of matching) {
    const left = minutesLeft(place.week, day, at), results = checks(place);
    if (left === 0 || results.includes(false)) continue; // closed, or known not to match
    const sure = results.every(Boolean);
    const group = left === null ? "noHours" : !sure ? "unsure" : search.kind === "sight" && wellSourced(place) && out.top.length < TOP_SIGHTS ? "top" : "open";
    out[group].push({ place, left });
  }
  return out;
}

// ---- the search in the link ----

export const writeSearch = (s) => String(new URLSearchParams(Object.entries({ date: s.date, at: s.at, kind: s.kind, area: s.area, space: s.space, ac: s.airCon ? "1" : "", tags: s.tags.join(",") }).filter(([, v]) => v)));

/** Reads a search from a link. Unknown values are dropped; a past date becomes today. Null when the link holds no search. */
export function readSearch(text, city, today) {
  const q = new URLSearchParams(text.replace(/^#/, "")), date = q.get("date") ?? "", at = q.get("at") ?? "", kind = q.get("kind");
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date)) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at) || !Object.hasOwn(KINDS, kind ?? "")) return null;
  const area = q.get("area"), space = q.get("space");
  return {
    date: date < today ? today : date, at, kind,
    area: Object.hasOwn(city.areas, area ?? "") ? area : "",
    space: kind === "sight" && ["in", "out"].includes(space) ? space : "",
    airCon: kind !== "sight" && !!city.airCon && q.get("ac") === "1",
    tags: (q.get("tags") ?? "").split(",").filter((t) => tagsFor(kind, city).includes(t)),
  };
}

/** Tags that make sense for the kind of place being searched. */
export const tagsFor = (kind, city) => Object.keys(city.tags).filter((t) => { const only = city.tags[t][2]; return kind === "sight" ? !["food", "cafe"].includes(only) : only === kind; });
