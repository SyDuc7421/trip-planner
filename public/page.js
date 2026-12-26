// Shared by both pages: creating elements, language, city, links and texts about a place.

import { CITIES } from "./cities/index.js";
import { formatDate, formatNumber, lang, pickLang, setLang, tr, translatePage, weekInEnglish } from "./i18n.js";
import { ICONS } from "./icons.js";
import { hasExactMap, isPlainHours, mapsLink, mergeGoogle, prepare, toClock } from "./planner.js";

export const $ = (s) => document.querySelector(s);
const query = new URLSearchParams(location.search);
const asked = query.get("city");
export const cityId = Object.hasOwn(CITIES, asked ?? "") ? asked : Object.keys(CITIES)[0];
/** True for cities without itineraries. */
export const onlyFind = (id) => CITIES[id].planner === false;

/** Creates an element. Text always goes through textContent, so data cannot inject HTML. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  return node;
}
export const link = (href, text) => (/^https?:\/\//.test(href) ? el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text) : text);
export const button = (text, onclick) => el("button", { type: "button", onclick }, text);
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** The name of the app, with the city being viewed. */
export const appName = (city) => tr("{city}, đi đâu thế", { city: tr(city.name) });

/** name: a key of ICONS. */
export function drawIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 256 256", fill: "currentColor", "aria-hidden": "true" })) svg.setAttribute(k, v);
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

// ---- language and links ----

function stored(key) { try { return localStorage.getItem(key); } catch { return null; } }
/** The current page with other query parameters; what follows the # is kept only if asked. */
const pageUrl = (params, hash = "") => { const q = new URLSearchParams(query); for (const [k, v] of Object.entries(params)) q.set(k, v); return `?${q}${hash}`; };
/** Shared links name the language, so the reader sees the same version whatever their own setting is. */
export const shareUrl = () => new URL(pageUrl({ city: cityId, lang }, location.hash), location.href).href;

/** Sets the language and loads the city. beforeSwitch runs before the page reloads in the other language, to keep unsaved form edits. */
export async function openPage(beforeSwitch) {
  await setLang(pickLang(query.get("lang"), stored("lang")));
  document.documentElement.lang = lang;
  translatePage(document.body);
  $("#langs").append(...[["vi", "VI", "Tiếng Việt"], ["en", "EN", "English"]].map(([code, text, name]) => {
    const a = el("a", { href: pageUrl({ lang: code }), lang: code, hreflang: code, title: name, ariaLabel: name }, text);
    if (code === lang) a.ariaCurrent = "true";
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (code === lang) return;
      try {
        localStorage.setItem("lang", code);
        beforeSwitch();
      } catch { /* storage is off: the link still carries the language */ }
      location.href = pageUrl({ lang: code }, location.hash);
    });
    return a;
  }));
  if (lang === "en") for (const a of document.querySelectorAll("[data-en]")) a.href = a.dataset.en;
  for (const a of document.querySelectorAll(".modes a")) a.href = `${a.getAttribute("href")}${pageUrl({ city: cityId })}`;
  $(".modes").hidden = onlyFind(cityId);
  const city = (await CITIES[cityId].load()).default;
  paintCity(city);
  navigator.serviceWorker?.register("/sw.js").catch((e) => console.warn(e)); // offline copy; the page works without it
  return city;
}

/** Colors, photo, icon and city links. */
function paintCity(city) {
  const t = city.theme, root = document.documentElement.style;
  for (const k of ["pine", "mist", "wall", "dusk"]) root.setProperty(`--${k}`, t[k]);
  $("link[rel=icon]").href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -30 336 336"><path fill="${t.pine}" d="${ICONS[t.icon]}"/></svg>`)}`;
  $("#cities").append(...Object.entries(CITIES).map(([id, { name }]) => el("a", { href: `${onlyFind(id) ? "find.html" : ""}${pageUrl({ city: id })}`, ...(id === cityId && { ariaCurrent: "page" }) }, tr(name))));
  const img = $("#scene");
  if (img.getAttribute("src") !== t.photo.src) { $("#scene-small").srcset = t.photo.small; img.src = t.photo.src; }
}

/** Accent color of the month of a date such as "2027-01-05". */
export function paintSeason(city, date) {
  const month = Number(date.slice(5, 7));
  if (month) document.documentElement.style.setProperty("--accent", city.theme.accent(month));
}

/** Today plus a number of days, in the visitor's own time zone. */
export function localDate(offset = 0) {
  const d = new Date(), x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

export async function loadPlaces(city) {
  const res = await fetch(`data/${cityId}.json`);
  if (!res.ok) throw new Error(`data/${cityId}.json: ${res.status}`);
  const raw = mergeGoogle(await res.json(), await loadOptional(`data/${cityId}-google.json`)); // the page works without Google data
  return { places: prepare(raw, city), exportedOn: raw.exported_on, list: raw.list ?? null };
}
export async function loadOptional(path) {
  const res = await fetch(path).catch(() => null);
  return res?.ok ? res.json() : null;
}

export function photoCredit({ theme: { photo } }) {
  return el("p", {}, tr("Ảnh"), ": ", link(photo.page, `${photo.by}, ${photo.from ?? "Unsplash"}`), ...(photo.licence ? [", ", link(photo.licence.url, tr(photo.licence.name))] : []), ".");
}

/** Opens a dialog from the top. The page behind does not scroll (style.css); --bar keeps its width when its scrollbar goes away. */
export function showDialog(dialog) {
  document.documentElement.style.setProperty("--bar", `${innerWidth - document.documentElement.clientWidth}px`);
  dialog.showModal();
  dialog.scrollTop = 0;
}

/** Closes a dialog when the area around it is clicked. */
export function closeOnBackdrop() {
  for (const d of document.querySelectorAll("dialog")) d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
}

// ---- texts about a place ----

export const round = (n) => Math.round(n / 1000) * 1000;
export const vnd = (n) => tr("{n}đ", { n: formatNumber(Math.round(n)) });
export const range = (a, b) => (round(a) === round(b) ? vnd(round(a)) : `${formatNumber(round(a))}–${vnd(round(b))}`);
// Places with only a name and a Maps link have no rating to show.
export const stars = (g) => g?.rating == null ? null : tr("{rating} sao, {reviews} đánh giá trên Google", { rating: formatNumber(g.rating, 1), reviews: formatNumber(g.reviews) });
export const onlyGoogle = (p) => p.sources.length === 0 && !!p.google;
export const ticketPrice = (p) => tr("vé {price}", { price: range(p.ticket.low, p.ticket.high) });

/** Articles write hours in many ways. In English, notes such as closing days come from the dictionary; plain times are rewritten. */
export function hoursText(p) {
  const text = p.opening_hours;
  if (!text) return tr("chưa có giờ");
  const known = tr(text);
  if (lang === "vi" || known !== text) return known;
  if (weekInEnglish(text)) return weekInEnglish(text);
  if (!p.open || !isPlainHours(text)) return known;
  return p.open.map(([from, to]) => `${toClock(from)}–${toClock(to)}`).join(", ");
}

export function priceLine(p) {
  if (p.ticket?.free) return tr("vào cửa miễn phí");
  if (p.ticket) return `${ticketPrice(p)}, ${tr(p.ticket.good ? "giá tốt" : "giá tham khảo")}`;
  const x = p.kind === "sight" || p.kind === "activity" ? null : p.prices[0];
  return x ? `${tr(x.item)} ${range(x.low, x.high)}, ${tr(p.price_good ? "giá tốt" : "giá tham khảo")}` : tr("chưa có");
}

const PICK_BASES = { visit: "đã đến", phone: "đã gọi", research: "tự đối chiếu nguồn" };
/** Why the person running the app recommends a place, as texts. The reason stays in the language it was written in. */
export const pickTexts = ({ recommended: r }) => ({ title: tr("Người làm app gợi ý"), reason: r.reason, basis: tr("Căn cứ: {basis}, ngày {date}. Đây là ý riêng, không tính là nguồn.", { basis: tr(PICK_BASES[r.basis]), date: formatDate(r.on) }) });
export function pickBox(p) {
  if (!p.recommended) return null;
  const { title, reason, basis } = pickTexts(p);
  return el("blockquote", { className: "advice" }, el("strong", {}, title), el("p", { lang: "vi" }, reason), el("small", {}, basis));
}

const CONFIRMED = { phone: "Đã gọi xác nhận ngày {date}", visit: "Đã đến xem ngày {date}", official: "Theo trang chính thức, xem ngày {date}", research: "Đã đối chiếu nguồn ngày {date}" };
/** Who confirmed a value and when; null when it only comes from articles. */
export function confirmedNote(p, field) {
  const c = p.confirmed?.[field];
  return c ? el("small", { className: "confirmed" }, tr(CONFIRMED[c.basis], { date: formatDate(c.on) })) : null;
}

/** Day of the last call to the place, also when only its hours or address were confirmed by phone. */
export const calledOn = (p) => [p.called_on, ...Object.values(p.confirmed ?? {}).filter((c) => c.basis === "phone").map((c) => c.on)].filter(Boolean).sort().at(-1);
export function callNote(p) {
  const day = calledOn(p);
  return day ? tr("Gọi xác nhận ngày {date}.", { date: formatDate(day) }) : tr("Chưa ai gọi xác nhận.");
}

export function mapsButton(p, city) {
  const a = link(mapsLink(p, city), tr(hasExactMap(p) ? "Mở trên Google Maps" : "Tìm trên Google Maps (chưa xác định được đúng địa điểm)"));
  a.className = "maps";
  return a;
}

/** Prices and articles, for the bottom of the details dialog. */
export const evidence = (p) => [
  p.prices.length ? el("h3", {}, tr(p.listed ? "Giá trong danh sách" : "Giá các bài đã ghi")) : null,
  p.prices.length ? el("ul", { className: "prices" }, p.prices.map((x) => el("li", {}, cap(tr(x.item)), el("span", { className: "num" }, range(x.low, x.high)), el("small", {}, `${x.domain ?? tr("gọi điện")}, ${x.observed_on ? formatDate(x.observed_on) : tr("không rõ ngày")}`)))) : null,
  p.sources.length ? el("h3", {}, tr("Các bài nhắc đến")) : null,
  p.sources.length ? el("ul", { className: "from" }, p.sources.map((s) => el("li", {}, link(s.url, s.title), ` (${s.domain}${s.published_on ? `, ${formatDate(s.published_on)}` : ""})`, s.counted ? null : `, ${tr("bài tài trợ hoặc của chính quán, không tính")}`))) : null,
];
