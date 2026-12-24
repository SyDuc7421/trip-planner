import { CITIES } from "./cities/index.js";
import { enhance } from "./fields.js";
import { formatDate, formatNumber, formatShortDate, lang, monthName, pickLang, setLang, tr, translatePage } from "./i18n.js";
import { ICONS } from "./icons.js";
import { budgetIssue, buildPlan, checkPlan, costOf, dates, hasExactMap, hasWeekend, holidaysIn, isPlainHours, isVeggie, mapsLink, mergeGoogle, prepare, rarePerDay, toClock } from "./planner.js";
import { LIKELY, PARTS, VERY_LIKELY, fetchForecast, highest, rainDuring, rainOn } from "./weather.js";

const $ = (s) => document.querySelector(s);
const form = $("#form");
const query = new URLSearchParams(location.search);
const asked = query.get("city");
const cityId = Object.hasOwn(CITIES, asked ?? "") ? asked : Object.keys(CITIES)[0];
let city, places, exportedOn, input, plan, cost, forecast = null;
let edits = { pins: {}, removed: [], seed: 0 };

/** Creates an element. Text always goes through textContent, so data cannot inject HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  return node;
}
const link = (href, text) => (/^https?:\/\//.test(href) ? el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text) : text);
const round = (n) => Math.round(n / 1000) * 1000;
const vnd = (n) => tr("{n}đ", { n: formatNumber(Math.round(n)) });
const range = (a, b) => (round(a) === round(b) ? vnd(round(a)) : `${formatNumber(round(a))}–${vnd(round(b))}`);
const millions = ({ low, high }) => tr("{low}–{high} triệu", { low: formatNumber(low / 1e6, 1), high: formatNumber(high / 1e6, 1) });
// Places with only a name and a Maps link have no rating to show.
const stars = (g) => g?.rating == null ? null : tr("{rating} sao, {reviews} đánh giá trên Google", { rating: formatNumber(g.rating, 1), reviews: formatNumber(g.reviews) });
const onlyGoogle = (p) => p.sources.length === 0 && !!p.google;
const number = (text) => Number(String(text ?? "").replace(/\D/g, "")) || 0;

// ---- startup ----

start().catch((e) => {
  console.error(e);
  showError(tr("Không tải được dữ liệu. Kiểm tra mạng rồi tải lại trang."));
});

async function start() {
  await setLang(pickLang(query.get("lang"), stored("lang")));
  document.documentElement.lang = lang;
  translatePage(document.body);
  languageLinks();
  city = (await CITIES[cityId].load()).default;
  applyTheme();
  setDefaults();
  form.addEventListener("submit", onSubmit);
  form.addEventListener("input", toggleFields);
  $("#more-toggle").addEventListener("click", () => openMore($("#more").hidden));
  form.elements.from.addEventListener("change", () => { paintSeason(); });
  const res = await fetch(`data/${cityId}.json`);
  if (!res.ok) throw new Error(`data/${cityId}.json: ${res.status}`);
  const extra = await fetch(`data/${cityId}-google.json`).catch(() => null); // optional: the page works without it
  const raw = mergeGoogle(await res.json(), extra?.ok ? await extra.json() : null);
  exportedOn = raw.exported_on;
  places = prepare(raw, city);
  footer();
  const restored = restore();
  restoreDraft();
  if (restored) render({ quiet: true });
}

// ---- language ----

function stored(key) { try { return localStorage.getItem(key); } catch { return null; } }
/** The current page with other query parameters; the plan after the # is kept only if asked. */
const pageUrl = (params, hash = "") => { const q = new URLSearchParams(query); for (const [k, v] of Object.entries(params)) q.set(k, v); return `?${q}${hash}`; };
/** Shared links name the language, so the reader sees the same version whatever their own setting is. */
const shareUrl = () => new URL(pageUrl({ city: cityId, lang }, location.hash), location.href).href;

function languageLinks() {
  $("#langs").append(...[["vi", "VI", "Tiếng Việt"], ["en", "EN", "English"]].map(([code, text, name]) => {
    const a = el("a", { href: pageUrl({ lang: code }), lang: code, hreflang: code, title: name, ariaLabel: name }, text);
    if (code === lang) a.ariaCurrent = "true";
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (code === lang) return;
      try {
        localStorage.setItem("lang", code);
        sessionStorage.setItem("draft", JSON.stringify({ values: readForm(), more: !$("#more").hidden })); // keeps form edits not submitted yet
      } catch { /* storage is off: the link still carries the language */ }
      location.href = pageUrl({ lang: code }, location.hash);
    });
    return a;
  }));
}

function restoreDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem("draft"));
    sessionStorage.removeItem("draft");
    if (!draft) return;
    fillForm(draft.values);
    openMore(draft.more);
  } catch (e) { console.warn(e); }
}

function applyTheme() {
  const t = city.theme, root = document.documentElement.style;
  for (const k of ["pine", "mist", "wall", "dusk"]) root.setProperty(`--${k}`, t[k]);
  $("#title").textContent = tr(t.title);
  $("#intro").textContent = tr(t.intro);
  document.title = tr("Lên lịch đi {city}", { city: tr(city.name) });
  $("link[rel=icon]").href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -30 336 336"><path fill="${t.pine}" d="${ICONS[t.icon]}"/></svg>`)}`;
  $("#cities").append(...Object.entries(CITIES).map(([id, { name }]) => el("a", { href: pageUrl({ city: id }), ...(id === cityId && { ariaCurrent: "page" }) }, tr(name))));
  for (const [value, { label }] of Object.entries(city.rates.rooms)) form.elements.room.querySelector(`[value=${value}]`).textContent = tr(label);
  $("#area").append(...Object.entries(city.areas).map(([value, a]) => el("option", { value }, value === "center" ? tr("{area}, chưa đặt phòng", { area: tr(a.name) }) : tr(a.name))));
  const eats = (tag) => ["food", "cafe"].includes(city.tags[tag][2]); // tags that only apply to restaurants or cafes
  for (const [box, name, show] of [["likes", "likes", (t) => !eats(t)], ["eats", "likes", eats], ["avoids", "avoids", () => true]]) {
    $(`#${box}`).append(...Object.entries(city.tags).filter(([t]) => show(t)).map(([value, [label]]) => el("label", {}, el("input", { type: "checkbox", name, value }), el("span", {}, tr(label)))));
  }
  const img = $("#scene");
  if (img.getAttribute("src") !== t.photo.src) { $("#scene-small").srcset = t.photo.small; img.src = t.photo.src; }
}

let repaint = () => {}; // redraws the controls after values are set from code
function setDefaults() {
  const d = new Date();
  const local = (offset) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  form.elements.from.value = local(14);
  form.elements.to.value = local(16);
  repaint = enhance(form, { today: local(0), maxDays: 4 });
  toggleFields();
  paintSeason();
}

function paintSeason() {
  const month = Number(form.elements.from.value.slice(5, 7));
  if (month) document.documentElement.style.setProperty("--accent", city.theme.accent(month));
}

function openMore(open) {
  $("#more").hidden = !open;
  $("#more-toggle").setAttribute("aria-expanded", open);
}

function toggleFields() {
  for (const node of form.querySelectorAll("[data-when]")) {
    const [name, value] = node.dataset.when.split("=");
    node.hidden = form.elements[name].value !== value;
  }
  // Staying with friends: no room type, room price or check-out questions.
  const friend = form.elements.friend.checked;
  form.elements.room.closest("label").hidden = friend;
  if (friend) form.elements.roomCost.closest("label").hidden = true;
  form.elements.earlyOut.closest("label").hidden = friend;
}

// ---- input ----

function readForm() {
  const f = new FormData(form);
  const x = Object.fromEntries(f);
  return {
    ...x, arrive: x.arrive || "07:00", leave: x.leave || "17:00", people: Number(x.people), budget: number(x.budget), tripCost: number(x.tripCost), roomCost: number(x.roomCost),
    friend: f.has("friend"), earlyOut: f.has("earlyOut"), likes: f.getAll("likes"), avoids: f.getAll("avoids"),
  };
}

function problemWith(x) {
  const n = dates(x).length;
  if (!x.from || !x.to || n < 2 || n > 4) return tr("Chuyến đi cần từ 2 đến 4 ngày. Sửa lại ngày đến hoặc ngày về.");
  if (!(x.people >= 1 && x.people <= 10)) return tr("Số người từ 1 đến 10.");
  if (x.diet === "veggie" && x.avoids.includes("veggie")) return tr("Đang chọn chỉ ăn chay mà lại tránh món chay. Bỏ chọn ở một bên.");
  if (x.likes.some((t) => x.avoids.includes(t))) return tr("Có mục vừa muốn đi vừa muốn tránh. Bỏ chọn ở một bên.");
  return null;
}

function showError(message) { $("#form-error").textContent = message ?? ""; }

function onSubmit(e) {
  e.preventDefault();
  if (!places) return showError(tr("Dữ liệu chưa tải xong. Thử lại sau vài giây."));
  const next = readForm();
  const problem = problemWith(next);
  showError(problem);
  if (problem) return;
  input = next;
  edits = { pins: {}, removed: [], seed: 0 };
  render();
}

// ---- share link: the whole plan lives after the #, so it is never sent to a server ----

function save() {
  const bytes = new TextEncoder().encode(JSON.stringify({ input, edits }));
  history.replaceState(null, "", `#${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`);
}

/** Puts saved values into the form. Unexpected names are ignored. */
function fillForm(values) {
  for (const [name, value] of Object.entries(values)) {
    const field = form.elements[name];
    if (Array.isArray(value)) form.querySelectorAll(`[name="${name === "likes" ? "likes" : "avoids"}"]`).forEach((b) => { b.checked = value.includes(b.value); });
    else if (typeof value === "boolean") { if (field) field.checked = value; }
    else if (field) field.value = value || (typeof value === "number" ? "" : value);
  }
  toggleFields();
  repaint();
  paintSeason();
}

function restore() {
  if (location.hash.length < 2) return false;
  try {
    const text = atob(location.hash.slice(1).replace(/-/g, "+").replace(/_/g, "/"));
    const saved = JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))));
    fillForm(saved.input);
    const next = readForm(); // re-read from the form so unexpected values in the link are dropped
    if (problemWith(next) || !form.checkValidity()) throw new Error("invalid data in the link");
    const known = new Set(places.map((p) => p.id));
    input = next;
    edits = {
      pins: Object.fromEntries(Object.entries(saved.edits.pins).filter(([k, id]) => /^\d\.\w+$/.test(k) && known.has(id))),
      removed: saved.edits.removed.filter((k) => /^\d\.\w+$/.test(k)),
      seed: Number(saved.edits.seed) || 0,
    };
    return true;
  } catch (e) {
    console.warn(e);
    showError(tr("Link kế hoạch bị thiếu hoặc hỏng. Nhập lại thông tin để xếp lịch mới."));
    return false;
  }
}

// ---- rendering ----

function render({ quiet = false } = {}) {
  paintSeason();
  plan = buildPlan(input, places, city, edits);
  const errors = checkPlan(plan, city, input.transport);
  if (errors.length) {
    console.error(errors);
    $("#result").hidden = true;
    return showError(tr("Không xếp được lịch hợp lệ với các lựa chọn này. Thử đổi giờ đến, giờ về hoặc phương tiện."));
  }
  cost = costOf(input, plan, city);
  save();
  $("#plan-title").textContent = tr("{city} {days} ngày {nights} đêm, {people} người", { city: tr(city.name), days: plan.length, nights: plan.length - 1, people: input.people });
  $("#plan-cost").replaceChildren(tr("Khoảng {range} mỗi người", { range: millions(cost.total) }), ", ", el("a", { href: "#cost", onclick: (e) => { e.preventDefault(); $("#cost").scrollIntoView(); } }, tr("xem từng khoản")));
  $("#budget").textContent = budgetNote();
  $("#days").style.setProperty("--n", plan.length);
  showDays();
  loadForecast();
  $("#cost").replaceChildren(...costView());
  $("#status").textContent = "";
  const result = $("#result");
  result.hidden = false;
  if (quiet) return;
  result.classList.remove("clearing");
  void result.offsetWidth; // restarts the mist animation
  result.classList.add("clearing");
  $("#plan-title").focus({ preventScroll: true });
  $("#plan-title").scrollIntoView({ block: "start" });
}

function showDays() {
  $("#days").replaceChildren(...plan.map(dayView));
  $("#notes").replaceChildren(el("h3", {}, tr("Trước khi đi")), el("ul", {}, notes().map((n) => el("li", {}, n))));
}

/** The plan shows immediately; days are redrawn once the forecast arrives. Offline, monthly figures stay in place. */
async function loadForecast() {
  if (forecast) return;
  const got = await fetchForecast(city, input.from, input.to);
  if (!got || forecast) return;
  forecast = got;
  const key = document.activeElement?.closest?.("[data-key]")?.dataset.key;
  showDays();
  if (key) document.querySelector(`[data-key="${key}"] button`)?.focus({ preventScroll: true });
}

function rerender(focusKey) {
  render({ quiet: true });
  document.querySelector(`[data-key="${focusKey}"] button`)?.focus();
}

function costView() {
  const c = cost, groups = new Map();
  for (const l of c.lines) {
    const id = l.ticket ? "ticket" : l.id, g = groups.get(id) ?? { low: 0, high: 0, label: l.ticket ? tr("Vé tham quan") : l.label, notes: [] };
    g.low += l.low; g.high += l.high;
    g.notes.push(l.ticket ? cap(l.name) : l.note);
    groups.set(id, g);
  }
  groups.set("reserve", { ...c.reserve, label: tr("Dự phòng 10%"), notes: [] });
  const list = [...groups];
  return [
    el("h3", {}, tr("Mỗi người cần khoảng")),
    el("p", { className: "total" }, millions(c.total)),
    el("div", { className: "split", ariaHidden: "true" }, list.map(([id, g]) => {
      const part = el("i", { className: `c-${id}` });
      part.style.flexGrow = g.low + g.high;
      return part;
    })),
    el("ul", { className: "lines" }, list.map(([id, g]) =>
      el("li", { className: `c-${id}` }, el("span", {}, g.label), el("b", {}, range(g.low, g.high)), g.notes.length ? el("small", {}, g.notes.join(", ")) : null))),
    el("p", { className: "meta" }, [
      tr("{good}/{all} khoản có giá tốt, còn lại là giá tham khảo.", { good: c.good, all: c.lines.length }),
      c.oldest ? tr("Giá cũ nhất ghi ngày {date}.", { date: formatDate(c.oldest) }) : null,
      tr("Chưa gồm {list}.", { list: [tr("mua sắm"), ...c.missing].join(", ") }),
    ].filter(Boolean).join(" ")),
    el("details", {}, el("summary", {}, tr("Giá lấy từ đâu")), el("ul", { className: "from" }, c.lines.map((l) =>
      el("li", {}, `${l.label}: ${tr(l.good ? "giá tốt" : "giá tham khảo")}`, l.oldest ? `, ${tr("ghi ngày {date}", { date: formatDate(l.oldest) })}` : "", l.source ? [", ", link(l.source.url, l.source.domain)] : l.ticket ? `, ${tr("xem nguồn khi bấm vào điểm đó")}` : "")))),
  ];
}

const GROUP = { trip: "đi và về", room: "chỗ ở", food: "ăn uống", local: "đi lại trong thành phố", ticket: "vé tham quan" };
const CUT = {
  trip: "chọn xe giường nằm giá thấp", room: "chuyển sang dorm hoặc ở ghép phòng", food: "bớt một bữa quán lẩu, nướng", local: "đi xe máy chung hai người", ticket: "đổi điểm có vé sang điểm miễn phí",
};

function budgetNote() {
  const b = budgetIssue(input, cost);
  if (!b) return "";
  const [first, second] = b.biggest;
  const cut = { ...CUT, ...(input.room === "dorm" && { room: "bớt một đêm" }), ...(input.transport === "motorbike" && { local: "đi bộ ở trung tâm" }) };
  const budget = vnd(input.budget);
  return [
    b.over ? tr("Budget {budget} thiếu ít nhất {short} mỗi người.", { budget, short: vnd(round(b.short)) }) : tr("Budget {budget} chỉ đủ nếu chọn mức giá thấp.", { budget }),
    tr("Tốn nhất là {first} và {second}.", { first: tr(GROUP[first]), second: tr(GROUP[second]) }),
    tr("Có thể {first}, hoặc {second}.", { first: tr(cut[first]), second: tr(cut[second]) }),
  ].join(" ");
}

function notes() {
  const out = [], days = dates(input);
  const holidays = holidaysIn(days);
  if (holidays.length) out.push(tr("Chuyến đi rơi vào {holidays}. Chưa có giá ngày lễ, nên giá thật có thể cao hơn khoảng ở trên.", { holidays: holidays.map((h) => tr(h)).join(", ") }));
  else if (hasWeekend(days)) out.push(tr("Có ngày cuối tuần. Phần lớn giá trong bài không ghi ngày thường hay cuối tuần, nên phòng có thể đắt hơn."));
  const chosen = plan.flatMap((d) => d.items).filter((i) => i.place).map((i) => i.place);
  const uncalled = chosen.filter((p) => !p.called_on).length;
  if (uncalled) out.push(uncalled === chosen.length ? tr("Chưa nơi nào được gọi điện xác nhận. Kiểm tra giờ mở cửa và giá trước khi đến.") : tr("Còn {n} nơi chưa được gọi điện xác nhận. Kiểm tra giờ mở cửa và giá trước khi đến.", { n: uncalled }));
  const missed = input.likes.filter((t) => city.tags[t]?.[2] && !chosen.some((p) => p.tags.includes(t))).map((t) => tr(city.tags[t][0]).toLowerCase());
  if (missed.length) out.push(tr("Chưa xếp được: {list}. Chưa có quán đủ nguồn hoặc tiện đường. Bấm một bữa rồi chọn “Đổi điểm khác”, quán hợp sở thích nằm trên cùng.", { list: missed.join("; ") }));
  if (chosen.some((p) => p.rare)) out.push(tr("Quán hiếm chưa có giờ mở cửa và giá. Xem Google Maps trước khi đi, và nên có sẵn quán khác gần đó."));
  if (input.diet === "veggie") out.push(tr("App nhận ra quán chay qua tên quán. Gọi hỏi trước nếu bạn kiêng trứng, sữa hoặc ngũ vị tân."));
  const rains = days.map((d) => rainOn(d, forecast, city));
  if (plan.some((d) => d.items.some((it) => needsRain(it) && wetAt(d, it)))) out.push(tr("Có lúc dễ mưa nên lịch đang hiện sẵn điểm trong nhà cho những giờ đó. Bấm “Nếu trời mưa” để xem lại điểm ban đầu."));
  if (rains.some((r) => r && !r.forecast)) out.push(tr("Dự báo mưa chỉ có trong 16 ngày tới. Ngày xa hơn dùng tỉ lệ ngày có mưa cùng tháng của 10 năm trước; mở lại link khi gần đi để xem dự báo."));
  if (input.style === "quiet") out.push(tr("Chưa có dữ liệu đông hay vắng theo giờ. Lịch này chỉ ưu tiên nơi ít được nhắc và xa trung tâm, không chắc sẽ vắng."));
  if (Object.keys(edits.pins).length === 0 && plan.some((d) => d.items.some((i) => i.empty === "nodata"))) out.push(tr("Vài khung giờ còn trống vì chưa có nơi nào đủ nguồn và hợp giờ. Bạn có thể tự chọn."));
  return out;
}

const WEEKDAY = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const button = (text, onclick) => el("button", { type: "button", onclick }, text);

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 256 256", fill: "currentColor", "aria-hidden": "true" })) svg.setAttribute(k, v);
  path.setAttribute("d", ICONS[name === "sight" ? city.theme.icon : name]);
  svg.append(path);
  return svg;
}
const KIND_LOOKS = { food: "food", cafe: "cafe" };
const looks = (it) => it.slot.role === "free" ? KIND_LOOKS[it.place?.kind] ?? "sight" : ({ breakfast: "food", main: "food", cafe: "cafe", night: "night", lodging: "stay" })[it.slot.role] ?? "sight";

function dayView(d, i) {
  const areas = [...new Set(d.items.filter((x) => x.place?.area && looks(x) === "sight").map((x) => tr(city.areas[x.place.area].name)))];
  const node = el("section", { className: "day" });
  const rain = rainOn(d.date, forecast, city);
  const rainy = el("button", { type: "button", className: "rainy", ariaPressed: "false" }, icon("rain"), ...(rain ? [el("span", { className: "num", title: tr("Khả năng mưa cao nhất trong ngày, 7:00 đến 22:00") }, `${highest(rain)}%`)] : []), tr("Nếu trời mưa"));
  const stops = d.items.map(stopView), swappable = stops.filter((li) => li.classList.contains("has-rain"));
  const swap = (list, on) => { list.forEach((li) => li.classList.toggle("wet-on", on)); rainy.ariaPressed = String(on && list.length > 0); };
  rainy.addEventListener("click", () => swap(swappable, rainy.ariaPressed !== "true"));
  swap(stops.filter((li, n) => needsRain(d.items[n]) && wetAt(d, d.items[n])), true); // only stops that fall in rainy hours
  node.append(
    el("header", {}, el("h3", {}, tr("Ngày {n}", { n: i + 1 })), el("p", {}, `${tr(WEEKDAY[new Date(`${d.date}T00:00:00Z`).getUTCDay()])} ${formatShortDate(d.date)}${areas.length ? `, ${areas.join(", ")}` : ""}`),
      chanceView(d.date), d.items.some(needsRain) ? rainy : null),
    el("ol", {}, stops));
  return node;
}

const wetAt = (d, it) => rainDuring(d.date, it.start, it.end, forecast) >= LIKELY;
function chanceView(date) {
  const r = rainOn(date, forecast, city);
  if (!r) return null;
  const parts = PARTS.flatMap(([id, label], i) => [i ? ", " : "", el(r[id] > VERY_LIKELY ? "b" : "span", {}, `${tr(label)} ${r[id]}%`)]);
  return el("p", { className: "chance" }, r.forecast ? tr("Dự báo mưa") : tr("Mưa vào {month} mọi năm", { month: monthName(date) }), ": ", ...parts);
}

const needsRain = (it) => it.place?.indoor === false && it.slot.role !== "night";

function stopView(it) {
  const li = el("li", { className: `stop k-${looks(it)}${it.locked ? " locked" : ""}` });
  li.dataset.key = it.key;
  const dot = (name) => el("span", { className: "dot" }, icon(name));
  const line = (...children) => el("span", { className: "meta" }, ...children);
  const time = toClock(it.start ?? it.slot.at);
  if (it.slot.role === "free" && !it.place) {
    li.classList.add("quiet");
    const open = button("", () => openPicker(it));
    open.append(dot("rest"), el("span", {}, ...[line(`${time}–${toClock(it.end)}`), el("span", { className: "name" }, tr("Để trống")), line(tr("Có thể nghỉ ngơi, hoặc bấm để thêm địa điểm")), it.nearby?.length ? line(tr("Gần đó có {places}", { places: it.nearby.map((p) => cap(p.name)).join(", ") })) : null].filter(Boolean)));
    li.append(open);
    return li;
  }
  if (it.empty) {
    li.classList.add("quiet");
    const open = button("", () => openPicker(it));
    open.append(dot("add"), el("span", {}, line(time), el("span", { className: "name" }, tr("Chọn chỗ {what}", { what: it.slot.role === "sight" ? tr("đi chơi") : tr(it.slot.label).toLowerCase() })), line(it.empty === "removed" ? tr("Bạn đã bỏ khung này") : it.empty !== "noveggie" ? tr("Chưa có nơi nào đủ nguồn và hợp giờ") : [tr("Chưa có quán chay đủ nguồn"), it.options.length ? tr("Có thể thử {places}", { places: it.options.map((p) => cap(p.name)).join(", ") }) : null].filter(Boolean).join(". "))));
    li.append(open);
    return li;
  }
  if (it.lodging) {
    const arriving = it.lodging === "checkin";
    li.append(dot("stay"), el("div", {}, line(`${time}–${toClock(it.end)}`), el("span", { className: "name" }, tr(arriving ? "Nhận phòng, cất đồ" : "Trả phòng")),
      line(tr(arriving ? (it.start < 840 ? "Chưa tới giờ nhận phòng thì gửi đồ trước" : "Hỏi trước nếu đến muộn") : it.slot.at ? "Gửi đồ lại nếu còn đi chơi buổi chiều" : "Gửi đồ lại hoặc mang theo cả ngày"))));
    return li;
  }
  const p = it.place, open = button("", () => openSheet(it));
  const facts = [p.ticket?.free ? tr("miễn phí") : p.ticket ? ticketPrice(p) : null, p.suggest ? tr("{n} nguồn", { n: p.source_count }) : onlyGoogle(p) ? [tr(p.rare ? "quán hiếm" : "tự chọn"), stars(p.google) ?? tr("chỉ có trên Google")].join(", ") : tr("đề cử, mới {n} nguồn", { n: p.source_count }), it.travel.minutes >= 20 ? tr("đi {n} phút", { n: it.travel.minutes }) : null, p.dayTrip ? tr("gần cả ngày, ăn trưa tại chỗ") : null].filter(Boolean);
  open.append(dot(looks(it)), el("span", {}, ...[
    line(`${time}–${toClock(it.end)}`, it.locked ? `, ${tr("đã khóa")}` : ""),
    el("span", { className: "name dry" }, cap(p.name)),
    line(cap(facts.join(", "))),
    it.conflict ? el("span", { className: "meta warn" }, tr("Ngoài giờ mở cửa hoặc quá giờ về")) : null].filter(Boolean)));
  if (needsRain(it)) {
    li.classList.add("has-rain");
    open.lastChild.children[1].after(el("span", { className: "name wet" }, it.rain ? cap(it.rain.name) : tr("Chưa có chỗ trong nhà để thay")));
    open.lastChild.lastChild.after(line(el("span", { className: "wet" }, tr("Thay cho {place}", { place: cap(p.name) }))));
    open.lastChild.children[3].classList.add("dry");
  }
  li.append(open);
  return li;
}

// ---- place details ----

function openSheet(it) {
  const p = it.place, sheet = $("#sheet");
  const act = (text, change) => button(text, () => { sheet.close(); change(); rerender(it.key); });
  const trust = tr(p.level === "visited" ? "Khách đã đến" : p.suggest ? "Được {n} nguồn độc lập nhắc đến" : p.rare ? "Quán hiếm: ít thông tin, chưa có bài viết nào nhắc. Có thể không như mong đợi, nên gọi hoặc xem Maps trước khi đi" : onlyGoogle(p) ? "Chỉ có đánh giá trên Google, chưa có bài viết nào nhắc. Có thể không như mong đợi" : "Đề cử, mới có {n} nguồn. Có thể không như mong đợi", { n: p.source_count });
  const row = (k, v) => [el("dt", {}, k), el("dd", {}, v)];
  $("#sheet-title").textContent = cap(p.name);
  $("#sheet-body").replaceChildren(...[
    el("p", {}, `${trust}. ${p.called_on ? tr("Gọi xác nhận ngày {date}.", { date: formatDate(p.called_on) }) : tr("Chưa ai gọi xác nhận.")}`),
    it.conflict ? el("p", { className: "warn" }, tr("Khung này nằm ngoài giờ mở cửa hoặc quá giờ về. Đổi sang khung khác hoặc bỏ khóa.")) : null,
    el("div", { className: "do" },
      it.slot.role === "free" ? null : act(tr(it.locked ? "Bỏ khóa" : "Khóa điểm này"), () => { if (it.locked) delete edits.pins[it.key]; else edits.pins[it.key] = p.id; }),
      button(tr("Đổi điểm khác"), () => { sheet.close(); openPicker(it); }),
      act(tr("Bỏ khỏi lịch"), () => { delete edits.pins[it.key]; if (it.slot.role !== "free") edits.removed.push(it.key); })),
    el("dl", {},
      ...row(tr("Trong lịch"), `${tr("{from} đến {to}", { from: toClock(it.start), to: toClock(it.end) })}, ${it.travel.km === null ? tr("chưa rõ đường đi") : tr("đi khoảng {n} phút", { n: it.travel.minutes })}`),
      ...(stars(p.google) ? row("Google", `${stars(p.google)}${p.google.checked_on ? `, ${tr("xem ngày {date}", { date: formatDate(p.google.checked_on) })}` : ""}`) : []),
      ...row(tr("Mở cửa"), hoursText(p)),
      ...row(tr("Địa chỉ"), p.address ?? tr("chưa có")),
      ...row(tr("Giá"), priceLine(p)),
      ...(needsRain(it) ? row(tr("Trời mưa"), it.rain ? tr("đổi sang {place}", { place: cap(it.rain.name) }) : tr("chưa có chỗ trong nhà để thay")) : []),
      ...row(tr("Vì sao"), p.suggest ? tr("từ 3 nguồn độc lập, hợp hướng đi và giờ trong ngày") : p.rare && !it.locked ? tr("quán ít người biết, tiện đường trong ngày; chưa đủ 3 nguồn") : tr("bạn tự thêm; {why}", { why: tr(p.why_not) }))),
    el("p", {}, link(mapsLink(p, city), tr(hasExactMap(p) ? "Mở trên Google Maps" : "Tìm trên Google Maps (chưa xác định được đúng địa điểm)"))),
    p.prices.length ? el("h3", {}, tr("Giá các bài đã ghi")) : null,
    p.prices.length ? el("ul", { className: "prices" }, p.prices.map((x) => el("li", {}, cap(tr(x.item)), el("span", { className: "num" }, range(x.low, x.high)), el("small", {}, `${x.domain ?? tr("gọi điện")}, ${x.observed_on ? formatDate(x.observed_on) : tr("không rõ ngày")}`)))) : null,
    p.sources.length ? el("h3", {}, tr("Các bài nhắc đến")) : null,
    p.sources.length ? el("ul", { className: "from" }, p.sources.map((s) => el("li", {}, link(s.url, s.title), ` (${s.domain}${s.published_on ? `, ${formatDate(s.published_on)}` : ""})`, s.counted ? null : `, ${tr("bài tài trợ hoặc của chính quán, không tính")}`))) : null,
  ].filter(Boolean));
  sheet.showModal();
  sheet.scrollTop = 0;
}

const ticketPrice = (p) => tr("vé {price}", { price: range(p.ticket.low, p.ticket.high) });

/** Articles write hours in many ways. In English, notes such as closing days come from the dictionary; plain times are rewritten. */
function hoursText(p) {
  const text = p.opening_hours;
  if (!text) return tr("chưa có giờ");
  const known = tr(text);
  if (lang === "vi" || known !== text || !p.open || !isPlainHours(text)) return known;
  return p.open.map(([from, to]) => `${toClock(from)}–${toClock(to)}`).join(", ");
}

function priceLine(p) {
  if (p.ticket?.free) return tr("vào cửa miễn phí");
  if (p.ticket) return `${ticketPrice(p)}, ${tr(p.ticket.good ? "giá tốt" : "giá tham khảo")}`;
  const x = p.kind === "sight" || p.kind === "activity" ? null : p.prices[0];
  return x ? `${tr(x.item)} ${range(x.low, x.high)}, ${tr(p.price_good ? "giá tốt" : "giá tham khảo")}` : tr("chưa có");
}

for (const d of document.querySelectorAll("dialog")) d.addEventListener("click", (e) => { if (e.target === d) d.close(); });

// ---- place picker ----

let picking = null;
function openPicker(it) {
  picking = it;
  $("#picker-title").textContent = tr("Chọn chỗ lúc {time}", { time: toClock(it.start ?? it.slot.at) });
  $("#search").value = "";
  listOptions();
  $("#picker").showModal();
  $("#picker").scrollTop = 0;
}
$("#search").addEventListener("input", listOptions);

const plain = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
function listOptions() {
  const q = plain($("#search").value.trim());
  const role = picking.slot.role;
  const kinds = role === "sight" || role === "night" ? ["sight", "activity"] : role === "cafe" ? ["cafe"] : role === "free" ? ["cafe", "sight", "activity"] : ["food"];
  const veggieMeal = input.diet === "veggie" && kinds[0] === "food"; // searching by name still finds every place
  const inPlan = new Set(plan.flatMap((d) => d.items).map((i) => i.place?.id));
  const near = picking.place?.area ?? picking.area;
  const fits = (p) => p.tags.filter((t) => input.likes.includes(t)).length;
  const found = places
    .filter((p) => !inPlan.has(p.id) && (q ? plain(`${p.name} ${p.address ?? ""}`).includes(q) : veggieMeal ? isVeggie(p, city) : kinds.includes(p.kind)))
    .sort((a, b) => fits(b) - fits(a) || (b.area === near) - (a.area === near) || b.source_count - a.source_count || (b.google?.reviews ?? 0) - (a.google?.reviews ?? 0));
  const rest = found.filter((p) => !fits(p));
  const group = (title, note, list) => list.length ? [el("h3", {}, title), note ? el("p", { className: "meta" }, note) : null, ...list.slice(0, 12).map(optionView)].filter(Boolean) : [];
  const undo = edits.removed.includes(picking.key) && !q ? [button(tr("Để máy xếp lại khung này"), () => { edits.removed = edits.removed.filter((k) => k !== picking.key); $("#picker").close(); rerender(picking.key); })] : [];
  undo.forEach((b) => { b.className = "plain"; });
  const out = [
    ...undo,
    ...group(tr("Hợp sở thích của bạn"), tr("Gồm cả nơi chưa đủ nguồn, xem ghi chú ở từng nơi."), found.filter(fits)),
    ...group(tr("Nhiều nguồn"), null, rest.filter((p) => p.suggest)),
    ...group(tr("Quán hiếm"), `${tr("Ít người biết, chỉ thấy trên Google.")} ${rarePerDay(input) ? tr("App tự xếp tối đa {n} quán mỗi ngày, chỉ khi tiện đường.", { n: rarePerDay(input) }) : tr("Bạn đang chọn không tự xếp những quán này.")}`, rest.filter((p) => p.rare)),
    ...group(tr("Đề cử"), tr("Mới có 1–2 nguồn hoặc chưa được xét. App không tự chọn những nơi này."), rest.filter((p) => !p.suggest && !onlyGoogle(p))),
    ...group(tr("Đánh giá tốt trên Google"), tr("Chưa có bài viết nào nhắc. App không tự chọn những nơi này."), rest.filter((p) => onlyGoogle(p) && !p.rare)),
  ];
  $("#options").replaceChildren(...(out.length ? out : [el("p", {}, tr("Không có nơi nào khớp. Thử tên ngắn hơn."))]));
}

function optionView(p) {
  const b = el("button", { type: "button", className: "option" }, el("span", { className: "name" }, cap(p.name)),
    el("span", { className: "meta" }, [tr(p.area ? city.areas[p.area].name : "chưa rõ khu vực"), onlyGoogle(p) ? tr(p.rare ? "quán hiếm, chỉ có trên Google" : "chỉ có trên Google") : tr("{n} nguồn", { n: p.source_count }), stars(p.google), input.diet === "veggie" && p.kind === "food" && !isVeggie(p, city) ? tr("không phải quán chay") : null, p.address].filter(Boolean).join(", ")));
  b.addEventListener("click", () => {
    edits.pins[picking.key] = p.id;
    edits.removed = edits.removed.filter((k) => k !== picking.key);
    $("#picker").close();
    rerender(picking.key);
  });
  return b;
}

// ---- buttons ----

$("#reshuffle").addEventListener("click", () => { edits.seed += 1; render(); });
$("#share").addEventListener("click", () => copy(shareUrl(), tr("Đã chép link. Ai mở link cũng thấy kế hoạch này; sửa ở máy họ không đổi bản của bạn.")));
$("#text").addEventListener("click", () => copy(summary(), tr("Đã chép tóm tắt. Dán vào nhóm chat để gửi.")));

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); $("#status").textContent = done; }
  catch { $("#status").textContent = tr("Trình duyệt không cho chép. Chép link trên thanh địa chỉ."); }
}

function summary() {
  const lines = [$("#plan-title").textContent, tr("Khoảng {range} mỗi người", { range: millions(cost.total) })];
  plan.forEach((d, i) => {
    lines.push("", `${tr("Ngày {n}", { n: i + 1 })} (${formatShortDate(d.date)})`, ...d.items.filter((x) => x.place || x.lodging).map((x) => `${toClock(x.start)} ${x.place ? cap(x.place.name) : tr(x.lodging === "checkin" ? "Nhận phòng" : "Trả phòng")}`));
  });
  return [...lines, "", shareUrl()].join("\n");
}

function footer() {
  const { photo } = city.theme;
  $("#footer").replaceChildren(
    el("p", {}, `${tr("Dữ liệu {city} ghi ngày {date}, gồm {all} nơi, {enough} nơi đủ nguồn để tự xếp vào lịch", { city: tr(city.name), date: formatDate(exportedOn), all: places.length, enough: places.filter((p) => p.suggest).length })}${places.some(onlyGoogle) ? `, ${tr("{n} nơi chỉ có đánh giá trên Google", { n: places.filter(onlyGoogle).length })}` : ""}.`),
    el("p", {}, tr("Lịch và giá chỉ mang tính chất tham khảo. Trang này không nhận đặt phòng, đặt bàn hay bán vé.")),
    el("p", {}, tr("“Nhiều nguồn” nghĩa là từ 3 trang độc lập nhắc đến, không có nghĩa là ngon. Nhiều blog vẫn có thể cùng được trả tiền.")),
    el("p", {}, tr("Khoảng cách và thời gian đi lại ước tính theo khu vực. Xem bản đồ trước khi đi.")),
    el("p", {}, tr("Thời tiết"), ": ", link("https://open-meteo.com/", "Open-Meteo"), " (CC BY 4.0). ", tr("Trình duyệt của bạn hỏi thẳng dịch vụ này, chỉ gửi tọa độ của thành phố.")),
    el("p", {}, tr("Ảnh"), ": ", link(photo.page, `${photo.by}, ${photo.from ?? "Unsplash"}`), ...(photo.licence ? [", ", link(photo.licence.url, tr(photo.licence.name))] : []), "."));
}
