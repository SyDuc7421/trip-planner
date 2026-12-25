// Changes the user makes to a plan by hand. Pure functions: each returns new edits, so earlier ones can be restored.
//
// edits:
//   pins    {"0.lunch": id}  places the user chose for a slot
//   locked  ["0.lunch"]      chosen or auto-picked slots that a reshuffle must keep
//   removed ["0.cafe"]       dropped slots
//   days    {"0": [entry]}   days the user arranged; the app no longer picks anything on them
//   seed    number           switches to other options
// entry: {at?, stay, place | text | lodging, home?}. at: earliest start in minutes; without it the entry follows the previous one.
// Stops on arranged days have the key "<day>.m<position>".

export const MAX_TEXT = 80;
export const MAX_ENTRIES = 24;
export const MAX_STAY = 720;

export const noEdits = () => ({ pins: {}, locked: [], removed: [], days: {}, seed: 0 });
export const dayOf = (key) => Number(key.split(".")[0]);
/** Items that take up time; empty slots only exist until a day is arranged by hand. */
export const stopsOf = (day) => day.items.filter((it) => !it.empty);

function entryOf(it) {
  if (it.entry) return { ...it.entry };
  const what = it.place ? { place: it.place.id } : it.lodging ? { lodging: it.lodging } : { text: "", ...(it.home && { home: true }) };
  return { at: it.start, stay: it.end - it.start, ...what };
}

const without = (map, drop) => Object.fromEntries(Object.entries(map).filter(([k]) => !drop(k)));
/** Sets arranged days. Slot edits of those days are dropped, so they cannot come back later and repeat a place. */
function withDays(edits, days) {
  const drop = (k) => dayOf(k) in days;
  return { ...edits, pins: without(edits.pins, drop), locked: edits.locked.filter((k) => !drop(k)), removed: edits.removed.filter((k) => !drop(k)), days: { ...edits.days, ...days } };
}

// Meals, check-in, check-out and own entries keep their time when a stop is moved past them; sights and cafes move up into the gap.
const keepsTime = (it) => !it.place || it.place.kind === "food";

/**
 * Moves a stop before another one, or to the end of the day when before is null. Check-in and check-out stay on their day.
 * Returns {edits, key} with the new key of the stop, or null when nothing changes.
 */
export function moveStop(edits, plan, key, toDay, before = null) {
  const fromDay = dayOf(key), source = stopsOf(plan[fromDay]), from = source.findIndex((it) => it.key === key), item = source[from];
  if (!item || !plan[toDay] || (item.lodging && toDay !== fromDay)) return null;
  const target = stopsOf(plan[toDay]);
  // An empty slot cannot be a position, so use the next stop after it.
  const all = plan[toDay].items, next = before === null ? null : all.slice(all.findIndex((it) => it.key === before)).find((it) => !it.empty);
  let to = next ? target.indexOf(next) : target.length;
  const entries = target.map(entryOf), { at, ...moved } = entryOf(item);
  if (toDay === fromDay) {
    if (to === from || to === from + 1) return null;
    entries.splice(from, 1);
    if (to > from) {
      to -= 1;
      for (let i = from; i < to && !keepsTime(target[i + 1]); i++) {
        if (i === from) entries[i].at = item.start; else delete entries[i].at;
      }
    }
    entries.splice(to, 0, moved);
    return { edits: withDays(edits, { [toDay]: entries }), key: `${toDay}.m${to}` };
  }
  if (entries.length >= MAX_ENTRIES) return null;
  entries.splice(to, 0, moved);
  const rest = source.filter((it) => it !== item).map(entryOf);
  return { edits: withDays(edits, { [fromDay]: rest, [toDay]: entries }), key: `${toDay}.m${to}` };
}

/**
 * Adds an entry (key null or an empty slot) or changes the one with this key. change: {at, stay, text | place}.
 * A new time also puts the entry in its place in the day. Returns {edits, key}, or null when the day is full.
 */
export function putEntry(edits, plan, day, key, change) {
  const stops = stopsOf(plan[day]), old = stops.findIndex((it) => it.key === key), others = stops.filter((it) => it.key !== key);
  if (old < 0 && stops.length >= MAX_ENTRIES) return null;
  const entry = { ...(old >= 0 && entryOf(stops[old])), ...change };
  if ("place" in change) { delete entry.text; delete entry.home; }
  const sameTime = old >= 0 && (change.at === undefined || change.at === stops[old].start);
  if (sameTime && change.at !== undefined && stops[old].entry) entry.at = stops[old].entry.at; // unchanged in the form: stay flexible
  if (entry.at === undefined) delete entry.at;
  const to = sameTime ? old : others.filter((it) => it.start <= entry.at).length;
  const entries = others.map(entryOf);
  entries.splice(to, 0, entry);
  return { edits: withDays(edits, { [day]: entries }), key: `${day}.m${to}` };
}

export function removeEntry(edits, plan, key) {
  const day = dayOf(key);
  return withDays(edits, { [day]: stopsOf(plan[day]).filter((it) => it.key !== key).map(entryOf) });
}

/** Hands an arranged day back to the app. */
export const releaseDay = (edits, day) => ({ ...edits, days: without(edits.days, (k) => Number(k) === day) });

/** Chooses a place for a slot. It stays until the next reshuffle, unless it is locked. */
export const choosePlace = (edits, key, id) => ({ ...edits, pins: { ...edits.pins, [key]: id }, locked: edits.locked.filter((k) => k !== key), removed: edits.removed.filter((k) => k !== key) });
export const lockStop = (edits, key, id) => ({ ...edits, pins: { ...edits.pins, [key]: id }, locked: [...new Set([...edits.locked, key])] });
export const unlockStop = (edits, key) => ({ ...edits, locked: edits.locked.filter((k) => k !== key) });
export const removeStop = (edits, key) => ({ ...edits, pins: without(edits.pins, (k) => k === key), locked: edits.locked.filter((k) => k !== key), removed: key.endsWith(".free") ? edits.removed : [...edits.removed, key] });
export const restoreSlot = (edits, key) => ({ ...edits, removed: edits.removed.filter((k) => k !== key) });

/** New options for everything not locked. The app never fills the free slot itself, so a place added there is kept. */
export const reshuffle = (edits) => ({ ...edits, pins: without(edits.pins, (k) => !edits.locked.includes(k) && !k.endsWith(".free")), seed: edits.seed + 1 });

const isInt = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
function cleanEntry(raw, known, used) {
  if (!isInt(raw?.stay, 5, 1440)) return null;
  const entry = { ...(isInt(raw.at, 0, 1439) && { at: raw.at }), stay: raw.stay };
  if (raw.place !== undefined) {
    if (!known.has(raw.place) || used.has(raw.place)) return null;
    used.add(raw.place);
    return { ...entry, place: raw.place };
  }
  if (raw.lodging !== undefined) return ["checkin", "checkout"].includes(raw.lodging) ? { ...entry, lodging: raw.lodging } : null;
  return typeof raw.text === "string" ? { ...entry, text: raw.text.slice(0, MAX_TEXT), ...(raw.home === true && { home: true }) } : null;
}

/** Edits from a link or from storage; anything unexpected is dropped. known: ids of existing places. */
export function cleanEdits(saved, known, dayCount) {
  const slot = (k) => typeof k === "string" && /^\d\.\w+$/.test(k) && dayOf(k) < dayCount;
  const used = new Set(), days = {};
  for (const [d, entries] of Object.entries(saved?.days ?? {})) {
    if (/^\d$/.test(d) && Number(d) < dayCount && Array.isArray(entries)) days[d] = entries.slice(0, MAX_ENTRIES).map((e) => cleanEntry(e, known, used)).filter(Boolean);
  }
  const pins = {};
  for (const [k, id] of Object.entries(saved?.pins ?? {})) {
    if (slot(k) && known.has(id) && !used.has(id)) { pins[k] = id; used.add(id); }
  }
  // Links made before locks were separate: every chosen place was locked.
  const locked = Array.isArray(saved?.locked) ? saved.locked.filter((k) => Object.hasOwn(pins, k)) : Object.keys(pins);
  return withDays({ pins, locked, removed: (Array.isArray(saved?.removed) ? saved.removed : []).filter(slot), days: {}, seed: Number(saved?.seed) || 0 }, days);
}
