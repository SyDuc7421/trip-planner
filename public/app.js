import { enableDrag } from "./drag.js";
import { choosePlace, cleanEdits, dayOf, lockStop, moveStop, noEdits, putEntry, releaseDay, removeEntry, removeStop, reshuffle, restoreSlot, stopsOf, unlockStop } from "./edits.js";
import { addFeedback } from "./feedback.js";
import { enhance } from "./fields.js";
import { formatDate, formatNumber, formatShortDate, lang, monthName, tr } from "./i18n.js";
import { musicButton } from "./music.js";
import { $, appName, button, callNote, calledOn, cap, cityId, closeOnBackdrop, confirmedNote, drawIcon, el, evidence, hoursText, link, loadPlaces, localDate, mapsButton, onlyFind, onlyGoogle, openPage, paintSeason, photoCredit, pickBox, priceLine, range, round, shareUrl, showDialog, stars, ticketPrice, vnd } from "./page.js";
import { CHECKOUT_BY, budgetIssue, buildPlan, checkPlan, costOf, dates, hasWeekend, holidaysIn, isVeggie, rarePerDay, toClock, wellSourced } from "./planner.js";
import { LIKELY, PARTS, VERY_LIKELY, fetchForecast, highest, rainDuring, rainOn } from "./weather.js";

const form = $("#form");
let city, places, exportedOn, input, plan, cost, forecast = null;
let edits = noEdits();
const fromLink = location.hash.length > 1; // a plan opened from a link does not replace the one kept on this device until it is changed
let mine = false;
const past = []; // earlier {input, edits}, for undo

const millions = ({ low, high }) => tr("{low}–{high} triệu", { low: formatNumber(low / 1e6, 1), high: formatNumber(high / 1e6, 1) });
const number = (text) => Number(String(text ?? "").replace(/\D/g, "")) || 0;

// ---- startup ----

start().catch((e) => {
  console.error(e);
  showError(tr("Không tải được dữ liệu. Kiểm tra mạng rồi tải lại trang."));
});

async function start() {
  if (onlyFind(cityId)) return location.replace(`find.html${location.search}`);
  city = await openPage(() => sessionStorage.setItem("draft", JSON.stringify({ values: readForm(), more: !$("#more").hidden })));
  $(".top").append(musicButton());
  addFeedback($("#footer"));
  applyTheme();
  setDefaults();
  form.addEventListener("submit", onSubmit);
  form.addEventListener("input", () => { toggleFields(); storeForm(); });
  $("#clear").addEventListener("click", clearOptions);
  $("#more-toggle").addEventListener("click", () => openMore($("#more").hidden));
  form.elements.from.addEventListener("change", showSeason);
  ({ places, exportedOn } = await loadPlaces(city));
  footer();
  const kept = readStore();
  const restored = fromLink ? restore() : useStore(kept);
  if (fromLink && restored && kept?.plan && encode(kept.plan) === encode({ input, edits })) { mine = true; useStore(kept); }
  restoreDraft();
  if (!restored) return;
  if (render({ quiet: true }) && !fromLink) toast(tr("Đã mở lại lịch bạn đang làm dở."));
}

/** Form edits not submitted yet, kept while switching language. */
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
  const t = city.theme;
  $("#title").textContent = appName(city);
  $("#intro").textContent = tr(t.intro);
  // Without ?city= the page is about every city, and its own title says so.
  if (lang === "en" || new URLSearchParams(location.search).has("city")) document.title = `${appName(city)} | ${tr("Lên lịch")}`;
  for (const [value, { label }] of Object.entries(city.rates.rooms)) form.elements.room.querySelector(`[value=${value}]`).textContent = tr(label);
  $("#area").append(...Object.entries(city.areas).map(([value, a]) => el("option", { value }, tr(a.name))));
  const eats = (tag) => ["food", "cafe"].includes(city.tags[tag][2]); // tags that only apply to restaurants or cafes
  for (const [box, name, show] of [["likes", "likes", (t) => !eats(t)], ["eats", "likes", eats], ["avoids", "avoids", () => true]]) {
    $(`#${box}`).append(...Object.entries(city.tags).filter(([t]) => show(t)).map(([value, [label]]) => el("label", {}, el("input", { type: "checkbox", name, value }), el("span", {}, tr(label)))));
  }
}

let repaint = () => {}; // redraws the controls after values are set from code
function setDefaults() {
  form.elements.from.value = localDate(14);
  const days = Number(new URLSearchParams(location.search).get("days")); // set by links on the guide pages
  form.elements.to.value = localDate(13 + (days >= 2 && days <= 4 ? days : 3));
  repaint = enhance(form, { today: localDate(), maxDays: 4 });
  toggleFields();
  showSeason();
}

const showSeason = () => paintSeason(city, form.elements.from.value);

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

/** Back to the default options. Dates and group size are kept, and so is the plan until the next submit. */
function clearOptions() {
  const { from, to, people } = readForm();
  form.reset();
  Object.assign(form.elements.from, { value: from });
  Object.assign(form.elements.to, { value: to });
  form.elements.people.value = people || 2;
  showError();
  toggleFields();
  repaint();
  storeForm();
  toast(tr(input ? "Đã xóa lựa chọn. Bấm “Xếp lịch” để áp dụng." : "Đã xóa lựa chọn."));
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
  const before = input && { input, edits }, edited = input && (Object.keys(edits.days).length || Object.keys(edits.pins).length);
  input = next;
  edits = noEdits();
  mine = true;
  forecast = null; // the dates may have changed
  if (!render()) { if (before) ({ input, edits } = before); return; }
  if (before) past.push(before);
  $("#undo").hidden = past.length === 0;
  store();
  if (edited) toast(tr("Đã xếp lịch mới, bỏ các chỗ bạn tự sửa."), true);
}

// ---- share link: the whole plan lives after the #, so it is never sent to a server ----

function encode(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const save = () => history.replaceState(null, "", `#${encode({ input, edits })}`);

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
  showSeason();
}

function restore() {
  try {
    const text = atob(location.hash.slice(1).replace(/-/g, "+").replace(/_/g, "/"));
    const saved = JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))));
    usePlan(saved);
    return true;
  } catch (e) {
    console.warn(e);
    showError(tr("Link kế hoạch bị thiếu hoặc hỏng. Nhập lại thông tin để xếp lịch mới."));
    return false;
  }
}

/** Takes over a saved plan. Throws when it is not usable. */
function usePlan(saved) {
  fillForm(saved.input);
  const next = readForm(); // re-read from the form so unexpected values are dropped
  if (problemWith(next) || !form.checkValidity()) throw new Error("invalid saved plan");
  edits = cleanEdits(saved.edits, new Set(places.map((p) => p.id)), dates(next).length);
  input = next;
}

// ---- unfinished plan, kept in this browser for each city ----

const STORE = `plan-${cityId}`;
function store() {
  try { localStorage.setItem(STORE, JSON.stringify({ values: readForm(), more: !$("#more").hidden, plan: input ? { input, edits } : null })); } catch { /* storage is off or full */ }
}
/** Form edits are kept too, except after opening someone's link: the plan kept earlier must survive that. */
const storeForm = () => { if (mine || !fromLink) store(); };
function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; }
}
/** Puts back the plan and the form. Dates that have passed are left out. Returns true when there is a plan to show. */
function useStore(kept) {
  if (!kept?.values) return false;
  let found = false;
  try {
    if (kept.plan?.input.to >= localDate()) { usePlan(kept.plan); mine = found = true; }
    const { from, to, ...values } = kept.values;
    fillForm(to >= localDate() ? { from, to, ...values } : values);
    openMore(!!kept.more);
  } catch (e) { console.warn(e); }
  return found;
}

/** Applies a change by hand. message is shown with an undo button. If no valid plan comes out, nothing changes. */
function change(next, focusKey, message, { scroll = true, grip = false } = {}) {
  const before = { input, edits };
  edits = next;
  if (!render({ quiet: true })) {
    edits = before.edits;
    render({ quiet: true });
    return toast(tr("Không đổi được như vậy."));
  }
  past.push(before);
  mine = true;
  store();
  $("#undo").hidden = false;
  if (message) toast(message, true);
  const row = document.querySelector(`[data-key="${focusKey}"]`);
  row?.querySelector(grip ? ".grip" : "button")?.focus({ preventScroll: !scroll });
}

function undo() {
  const before = past.pop();
  if (!before) return;
  if (before.input !== input) { forecast = null; fillForm(before.input); }
  ({ input, edits } = before);
  render({ quiet: true });
  store();
  toast(tr("Đã hoàn tác."));
}

let toastTimer = 0;
function toast(message, undoable = false) {
  const box = $("#toast");
  clearTimeout(toastTimer);
  box.replaceChildren(el("span", {}, message), ...(undoable ? [button(tr("Hoàn tác"), undo)] : []));
  box.hidden = false;
  toastTimer = setTimeout(() => { box.hidden = true; }, 7000);
}

// ---- rendering ----

/** Returns true when a valid plan is shown. */
function render({ quiet = false } = {}) {
  showSeason();
  plan = buildPlan(input, places, city, edits);
  const errors = checkPlan(plan, city, input.transport);
  if (errors.length) {
    console.error(errors);
    $("#result").hidden = true;
    showError(tr("Không xếp được lịch hợp lệ với các lựa chọn này. Thử đổi giờ đến, giờ về hoặc phương tiện."));
    return false;
  }
  showError();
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
  $("#undo").hidden = past.length === 0;
  const result = $("#result");
  result.hidden = false;
  if (quiet) return true;
  result.classList.remove("clearing");
  void result.offsetWidth; // restarts the mist animation
  result.classList.add("clearing");
  $("#plan-title").focus({ preventScroll: true });
  $("#plan-title").scrollIntoView({ block: "start" });
  return true;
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
      tr("{good}/{all} khoản có giá tốt, còn lại là giá tham khảo.", { good: c.good, all: c.priced }),
      c.oldest ? tr("Giá cũ nhất ghi ngày {date}.", { date: formatDate(c.oldest) }) : null,
      tr("Chưa gồm {list}.", { list: [tr("mua sắm"), ...c.missing].join(", ") }),
    ].filter(Boolean).join(" ")),
    el("details", {}, el("summary", {}, tr("Giá lấy từ đâu")), el("ul", { className: "from" }, c.lines.filter((l) => !l.skip).map((l) =>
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
  const uncalled = chosen.filter((p) => !calledOn(p)).length;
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
const icon = (name) => drawIcon(name === "sight" ? city.theme.icon : name);
const KIND_LOOKS = { food: "food", cafe: "cafe" };
const looks = (it) => it.slot.role === "free" ? KIND_LOOKS[it.place?.kind] ?? "sight" : ({ breakfast: "food", main: "food", cafe: "cafe", night: "night", lodging: "stay", note: "rest" })[it.slot.role] ?? "sight";

function dayView(d, i) {
  const areas = [...new Set(d.items.filter((x) => x.place?.area && looks(x) === "sight").map((x) => tr(city.areas[x.place.area].name)))];
  const node = el("section", { className: "day" });
  node.dataset.day = i;
  const rain = rainOn(d.date, forecast, city);
  const rainy = el("button", { type: "button", className: "rainy", ariaPressed: "false" }, icon("rain"), ...(rain ? [el("span", { className: "num", title: tr("Khả năng mưa cao nhất trong ngày, 7:00 đến 22:00") }, `${highest(rain)}%`)] : []), tr("Nếu trời mưa"));
  const stops = d.items.map(stopView), swappable = stops.filter((li) => li.classList.contains("has-rain"));
  const swap = (list, on) => { list.forEach((li) => li.classList.toggle("wet-on", on)); rainy.ariaPressed = String(on && list.length > 0); };
  rainy.addEventListener("click", () => swap(swappable, rainy.ariaPressed !== "true"));
  swap(stops.filter((li, n) => needsRain(d.items[n]) && wetAt(d, d.items[n])), true); // only stops that fall in rainy hours
  node.append(
    el("header", {}, el("h3", {}, tr("Ngày {n}", { n: i + 1 })), el("p", {}, `${tr(WEEKDAY[new Date(`${d.date}T00:00:00Z`).getUTCDay()])} ${formatShortDate(d.date)}${areas.length ? `, ${areas.join(", ")}` : ""}`),
      chanceView(d.date), d.items.some(needsRain) ? rainy : null,
      d.manual ? el("p", { className: "own" }, tr("Bạn đã tự sắp ngày này."), " ", el("button", { type: "button", className: "plain", onclick: () => change(releaseDay(edits, i), null, tr("App đã xếp lại ngày {n}.", { n: i + 1 })) }, tr("Để app xếp lại"))) : null),
    el("ol", {}, stops),
    el("button", { type: "button", className: "plain add", onclick: () => openEntry({ day: i }) }, tr("Thêm mục vào ngày {n}", { n: i + 1 })));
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

/** One row of a day, with a handle to move it unless the slot is empty. */
function stopView(it) {
  const li = rowOf(it);
  if (it.empty) return li;
  li.classList.add("movable");
  if (it.lodging) li.dataset.fixed = "1";
  const grip = el("button", { type: "button", className: "grip", title: tr("Kéo để di chuyển"), ariaLabel: tr("Di chuyển {name}: kéo, hoặc bấm phím mũi tên lên, xuống", { name: nameOf(it) }) }, drawIcon("grip"));
  grip.addEventListener("keydown", (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const day = dayOf(it.key), stops = stopsOf(plan[day]), at = stops.findIndex((x) => x.key === it.key);
    if (step < 0) move(it.key, at ? day : day - 1, at ? stops[at - 1].key : null, true);
    else if (at < stops.length - 1) move(it.key, day, stops[at + 2]?.key ?? null, true);
    else if (plan[day + 1]) move(it.key, day + 1, stopsOf(plan[day + 1])[0]?.key ?? null, true);
  });
  li.append(grip);
  return li;
}

const nameOf = (it) => it.place ? cap(it.place.name) : it.lodging ? tr(it.lodging === "checkin" ? "Nhận phòng" : "Trả phòng") : it.text || tr("Để trống");

function rowOf(it) {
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
  if (it.slot.role === "note") {
    li.classList.toggle("quiet", !it.text);
    const open = button("", () => openEntry({ day: dayOf(it.key), it }));
    open.append(dot("rest"), el("span", {}, ...[line(`${time}–${toClock(it.end)}`), el("span", { className: "name" }, nameOf(it)), it.text ? null : line(tr("Bấm để ghi nội dung hoặc thêm địa điểm")),
      it.conflict ? el("span", { className: "meta warn" }, tr("Quá giờ về")) : null].filter(Boolean)));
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
    const open = button("", () => openEntry({ day: dayOf(it.key), it })), late = !arriving && it.end > CHECKOUT_BY;
    open.append(dot("stay"), el("span", {}, line(`${time}–${toClock(it.end)}`), el("span", { className: "name" }, tr(arriving ? "Nhận phòng, cất đồ" : "Trả phòng")),
      late ? el("span", { className: "meta warn" }, tr("Nhiều nơi yêu cầu trả phòng trước 12:00")) : line(tr(arriving ? (it.start < 840 ? "Chưa tới giờ nhận phòng thì gửi đồ trước" : "Hỏi trước nếu đến muộn") : it.start < 600 ? "Gửi đồ lại hoặc mang theo cả ngày" : "Gửi đồ lại nếu còn đi chơi buổi chiều"))));
    li.append(open);
    return li;
  }
  const p = it.place, open = button("", () => openSheet(it));
  const facts = [p.ticket?.free ? tr("miễn phí") : p.ticket ? ticketPrice(p) : null, p.suggest ? tr("{n} nguồn", { n: p.source_count }) : onlyGoogle(p) ? [tr(p.rare ? "quán hiếm" : "tự chọn"), stars(p.google) ?? tr("chỉ có trên Google")].join(", ") : tr("đề cử, mới {n} nguồn", { n: p.source_count }), p.recommended ? tr("người làm app gợi ý") : null, it.travel.minutes >= 20 ? tr("đi {n} phút", { n: it.travel.minutes }) : null, p.dayTrip ? tr("gần cả ngày, ăn trưa tại chỗ") : null].filter(Boolean);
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
  const day = dayOf(it.key), act = (text, next, message) => button(text, () => { sheet.close(); change(next(), it.key, message); });
  const trust = tr(p.level === "visited" ? "Khách đã đến" : wellSourced(p) ? "Được {n} nguồn độc lập nhắc đến" : p.suggest ? "Mới có {n} nguồn độc lập nhắc đến" : p.rare ? "Quán hiếm: ít thông tin, chưa có bài viết nào nhắc. Có thể không như mong đợi, nên gọi hoặc xem Maps trước khi đi" : onlyGoogle(p) ? "Chỉ có đánh giá trên Google, chưa có bài viết nào nhắc. Có thể không như mong đợi" : "Đề cử, mới có {n} nguồn. Có thể không như mong đợi", { n: p.source_count });
  const row = (k, v) => [el("dt", {}, k), el("dd", {}, v)];
  $("#sheet-title").textContent = cap(p.name);
  $("#sheet-body").replaceChildren(...[
    el("p", {}, `${trust}. ${callNote(p)}`),
    pickBox(p),
    it.conflict ? el("p", { className: "warn" }, tr("Khung này nằm ngoài giờ mở cửa hoặc quá giờ về. Đổi giờ hoặc đổi điểm khác.")) : null,
    it.chosen && !it.locked && it.slot.role !== "free" ? el("p", {}, tr("Bạn đã chọn chỗ này. Khóa lại nếu muốn giữ khi bấm “Xếp lại phần chưa khóa”.")) : null,
    el("div", { className: "do" },
      it.manual || it.slot.role === "free" ? null : act(tr(it.locked ? "Bỏ khóa" : "Khóa điểm này"), () => it.locked ? unlockStop(edits, it.key) : lockStop(edits, it.key, p.id)),
      button(tr("Đổi điểm khác"), () => { sheet.close(); openPicker(it); }),
      button(tr("Sửa giờ"), () => { sheet.close(); openEntry({ day, it }); }),
      act(tr("Bỏ khỏi lịch"), () => it.manual ? removeEntry(edits, plan, it.key) : removeStop(edits, it.key), tr("Đã bỏ {name}.", { name: cap(p.name) }))),
    mapsButton(p, city),
    el("dl", {},
      ...row(tr("Trong lịch"), `${tr("{from} đến {to}", { from: toClock(it.start), to: toClock(it.end) })}, ${it.travel.km === null ? tr("chưa rõ đường đi") : tr("đi khoảng {n} phút", { n: it.travel.minutes })}`),
      ...(stars(p.google) ? row("Google", `${stars(p.google)}${p.google.checked_on ? `, ${tr("xem ngày {date}", { date: formatDate(p.google.checked_on) })}` : ""}`) : []),
      ...row(tr("Mở cửa"), [hoursText(p), confirmedNote(p, "opening_hours")]),
      ...row(tr("Địa chỉ"), [p.address ?? tr("chưa có"), confirmedNote(p, "address")]),
      ...row(tr("Giá"), priceLine(p)),
      ...(needsRain(it) ? row(tr("Trời mưa"), it.rain ? tr("đổi sang {place}", { place: cap(it.rain.name) }) : tr("chưa có chỗ trong nhà để thay")) : []),
      ...row(tr("Vì sao"), wellSourced(p) ? tr("từ 3 nguồn độc lập, hợp hướng đi và giờ trong ngày") : p.suggest ? tr("người làm app đã đến và gợi ý; chưa đủ 3 nguồn") : p.rare && !it.chosen && !it.manual ? tr("quán ít người biết, tiện đường trong ngày; chưa đủ 3 nguồn") : tr("bạn tự thêm; {why}", { why: tr(p.why_not) }))),
    ...evidence(p),
  ].filter(Boolean));
  showDialog(sheet);
}

closeOnBackdrop();

// ---- place picker ----

// picking: a stop or slot of the plan, or {adding: true, day, start} for a new entry.
let picking = null;
function openPicker(it) {
  picking = it;
  $("#picker-title").textContent = tr("Chọn chỗ lúc {time}", { time: toClock(it.start ?? it.slot.at) });
  $("#search").value = "";
  listOptions();
  showDialog($("#picker"));
}
$("#search").addEventListener("input", listOptions);

const plain = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
function listOptions() {
  const q = plain($("#search").value.trim());
  const role = picking.slot?.role;
  const own = picking.place?.kind;
  const kinds = picking.manual || picking.adding ? (own === "food" || own === "cafe" ? [own] : own ? ["sight", "activity"] : ["food", "cafe", "sight", "activity"])
    : role === "sight" || role === "night" ? ["sight", "activity"] : role === "cafe" ? ["cafe"] : role === "free" ? ["cafe", "sight", "activity"] : ["food"];
  const veggieMeal = input.diet === "veggie" && kinds.join() === "food"; // searching by name still finds every place
  const inPlan = new Set(plan.flatMap((d) => d.items).map((i) => i.place?.id));
  const near = picking.place?.area ?? picking.area;
  const fits = (p) => p.tags.filter((t) => input.likes.includes(t)).length;
  const found = places
    .filter((p) => !inPlan.has(p.id) && (q ? plain(`${p.name} ${p.address ?? ""}`).includes(q) : veggieMeal ? isVeggie(p, city) : kinds.includes(p.kind)))
    .sort((a, b) => fits(b) - fits(a) || (b.area === near) - (a.area === near) || b.source_count - a.source_count || (b.google?.reviews ?? 0) - (a.google?.reviews ?? 0));
  const others = found.filter((p) => !fits(p)), rest = others.filter((p) => !p.recommended);
  const group = (title, note, list) => list.length ? [el("h3", {}, title), note ? el("p", { className: "meta" }, note) : null, ...list.slice(0, 12).map(optionView)].filter(Boolean) : [];
  const undo = edits.removed.includes(picking.key) && !q ? [button(tr("Để máy xếp lại khung này"), () => { $("#picker").close(); change(restoreSlot(edits, picking.key), picking.key); })] : [];
  if (!picking.place && !q) undo.unshift(button(tr("Tự ghi: nghỉ ngơi, tự túc…"), () => { $("#picker").close(); openEntry(picking.adding ? { day: picking.day, at: picking.start } : { day: dayOf(picking.key), it: picking }); }));
  undo.forEach((b) => { b.className = "plain"; });
  const out = [
    ...undo,
    ...group(tr("Hợp sở thích của bạn"), tr("Gồm cả nơi chưa đủ nguồn, xem ghi chú ở từng nơi."), found.filter(fits)),
    ...group(tr("Người làm app gợi ý"), tr("Ý riêng, xem lý do ở từng nơi. Không tính là nguồn."), others.filter((p) => p.recommended)),
    ...group(tr("Nhiều nguồn"), null, rest.filter((p) => p.suggest)),
    ...group(tr("Quán hiếm"), `${tr("Ít người biết, chỉ thấy trên Google.")} ${rarePerDay(input) ? tr("App tự xếp tối đa {n} quán mỗi ngày, chỉ khi tiện đường.", { n: rarePerDay(input) }) : tr("Bạn đang chọn không tự xếp những quán này.")}`, rest.filter((p) => p.rare)),
    ...group(tr("Đề cử"), tr("Mới có 1–2 nguồn hoặc chưa được xét. App không tự chọn những nơi này."), rest.filter((p) => !p.suggest && !onlyGoogle(p))),
    ...group(tr("Đánh giá tốt trên Google"), tr("Chưa có bài viết nào nhắc. App không tự chọn những nơi này."), rest.filter((p) => onlyGoogle(p) && !p.rare)),
  ];
  $("#options").replaceChildren(...(out.length ? out : [el("p", {}, tr("Không có nơi nào khớp. Thử tên ngắn hơn."))]));
}

function optionView(p) {
  const b = el("button", { type: "button", className: "option" }, el("span", { className: "name" }, cap(p.name)),
    el("span", { className: "meta" }, [tr(p.area ? city.areas[p.area].name : "chưa rõ khu vực"), onlyGoogle(p) ? tr(p.rare ? "quán hiếm, chỉ có trên Google" : "chỉ có trên Google") : tr("{n} nguồn", { n: p.source_count }), p.recommended ? tr("người làm app gợi ý") : null, stars(p.google), input.diet === "veggie" && p.kind === "food" && !isVeggie(p, city) ? tr("không phải quán chay") : null, p.address].filter(Boolean).join(", ")));
  b.addEventListener("click", () => {
    $("#picker").close();
    if (!picking.manual && !picking.adding) return change(choosePlace(edits, picking.key, p.id), picking.key);
    const stay = p.kind === "sight" || p.kind === "activity" ? p.stay : picking.place ? picking.end - picking.start : 60;
    put(picking.adding ? picking.day : dayOf(picking.key), picking.adding ? null : picking.key, { place: p.id, stay, at: picking.start });
  });
  return b;
}

// ---- moving stops and own entries ----

/** Moves a stop and says where it went. */
function move(key, day, before, byKeyboard = false) {
  const moved = moveStop(edits, plan, key, day, before);
  if (!moved) return;
  change(moved.edits, moved.key, null, { scroll: byKeyboard, grip: true });
  const it = plan[day].items.find((x) => x.key === moved.key);
  if (it) toast(tr("Đã chuyển {name} sang {time}, ngày {n}.", { name: nameOf(it), time: toClock(it.start), n: day + 1 }), true);
}
enableDrag($("#days"), move);

function put(day, key, values) {
  const next = putEntry(edits, plan, day, key, values);
  if (!next) return toast(tr("Ngày này đã có quá nhiều mục."));
  change(next.edits, next.key, tr("Đã sửa ngày {n}.", { n: day + 1 }));
  const it = plan[day].items.find((x) => x.key === next.key);
  if (it && it.start !== values.at) toast(tr("Sớm nhất là {time}, tính cả lúc di chuyển, giờ mở cửa và mục trước đó.", { time: toClock(it.start) }), true);
}

const IDEAS = ["Nghỉ ngơi", "Ngủ trưa", "Tự túc", "Đi dạo", "Mua quà"];
const STAYS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480];
const QUARTERS = Array.from({ length: 96 }, (_, i) => i * 15);
const stayText = (n) => [n >= 60 ? tr("{n} giờ", { n: Math.floor(n / 60) }) : null, n % 60 ? tr("{n} phút", { n: n % 60 }) : null].filter(Boolean).join(" ");
const entryForm = $("#entry-form");
let editing = null;

/** Edits the time of a stop, or the text and time of an own entry. it: missing for a new entry; may be an empty slot. at: suggested start. */
function openEntry({ day, it = null, at = null }) {
  const filled = it && !it.empty, last = stopsOf(plan[day]).at(-1), f = entryForm.elements;
  const start = filled ? it.start : at ?? it?.slot.at ?? Math.min(last?.end ?? 540, 1380), stay = filled ? it.end - it.start : it?.slot.stay ?? 60;
  editing = { day, it };
  $("#entry-title").textContent = it?.place || it?.lodging ? nameOf(it) : tr(filled && it.text ? "Sửa mục" : "Thêm vào ngày {n}", { n: day + 1 });
  $("#entry-note").hidden = !!(it?.place || it?.lodging);
  f.text.value = it?.text ?? "";
  const fill = (field, values, now, text) => field.replaceChildren(...[...new Set([...values, now])].sort((a, b) => a - b).map((n) => el("option", { value: n, selected: n === now }, text(n))));
  fill(f.at, QUARTERS, Math.min(start, 1439), toClock);
  fill(f.stay, STAYS, stay, stayText);
  $("#entry-ideas").replaceChildren(...IDEAS.map((t) => button(tr(t), () => { f.text.value = tr(t); f.text.focus(); })));
  $("#entry-place").hidden = $("#entry-note").hidden;
  $("#entry-remove").hidden = !filled || it.slot.role === "free" && !it.place;
  showDialog($("#entry"));
}
entryForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const { day, it } = editing, f = entryForm.elements;
  $("#entry").close();
  put(day, it?.key ?? null, { at: Number(f.at.value), stay: Number(f.stay.value), ...(!it?.place && !it?.lodging && { text: f.text.value.trim() }) });
});
$("#entry-place").addEventListener("click", () => {
  const { day, it } = editing;
  $("#entry").close();
  openPicker(it ?? { adding: true, day, start: Number(entryForm.elements.at.value) });
});
$("#entry-remove").addEventListener("click", () => {
  const { it } = editing;
  $("#entry").close();
  change(removeEntry(edits, plan, it.key), null, tr("Đã bỏ {name}.", { name: nameOf(it) }));
});

// ---- buttons ----

$("#reshuffle").addEventListener("click", () => {
  const own = Object.keys(edits.days).length;
  if (own === plan.length) return toast(tr("Mọi ngày đều do bạn tự sắp. Bấm “Để app xếp lại” ở ngày muốn đổi."));
  change(reshuffle(edits), null, own ? tr("Đã xếp lại, giữ nguyên {n} ngày bạn tự sắp.", { n: own }) : tr("Đã xếp lại."));
});
$("#undo").addEventListener("click", undo);
$("#discard").addEventListener("click", () => {
  if (!confirm(tr("Xóa lịch này khỏi máy? Link đã chép vẫn mở được."))) return;
  input = plan = null;
  edits = noEdits();
  past.length = 0;
  $("#result").hidden = true;
  history.replaceState(null, "", location.pathname + location.search);
  storeForm();
  form.scrollIntoView({ block: "center" });
});
$("#share").addEventListener("click", () => copy(shareUrl(), tr("Đã chép link. Ai mở link cũng thấy kế hoạch này; sửa ở máy họ không đổi bản của bạn.")));
$("#text").addEventListener("click", () => copy(summary(), tr("Đã chép tóm tắt. Dán vào nhóm chat để gửi.")));

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); $("#status").textContent = done; }
  catch { $("#status").textContent = tr("Trình duyệt không cho chép. Chép link trên thanh địa chỉ."); }
}

function summary() {
  const lines = [$("#plan-title").textContent, tr("Khoảng {range} mỗi người", { range: millions(cost.total) })];
  plan.forEach((d, i) => {
    lines.push("", `${tr("Ngày {n}", { n: i + 1 })} (${formatShortDate(d.date)})`, ...d.items.filter((x) => x.place || x.lodging || x.text).map((x) => `${toClock(x.start)} ${nameOf(x)}`));
  });
  return [...lines, "", shareUrl()].join("\n");
}

function footer() {
  $("#footer").replaceChildren(
    el("p", {}, `${tr("Dữ liệu {city} ghi ngày {date}, gồm {all} nơi, {enough} nơi đủ nguồn để tự xếp vào lịch", { city: tr(city.name), date: formatDate(exportedOn), all: places.length, enough: places.filter(wellSourced).length })}${places.some(onlyGoogle) ? `, ${tr("{n} nơi chỉ có đánh giá trên Google", { n: places.filter(onlyGoogle).length })}` : ""}.`),
    el("p", {}, tr("Lịch và giá chỉ mang tính chất tham khảo. Trang này không nhận đặt phòng, đặt bàn hay bán vé.")),
    el("p", {}, tr("“Nhiều nguồn” nghĩa là từ 3 trang độc lập nhắc đến, không có nghĩa là ngon. Nhiều blog vẫn có thể cùng được trả tiền.")),
    el("p", {}, tr("Lịch đang làm được lưu trong trình duyệt này, không gửi về máy chủ nào.")),
    el("p", {}, tr("Khoảng cách và thời gian đi lại ước tính theo khu vực. Xem bản đồ trước khi đi.")),
    el("p", {}, tr("Thời tiết"), ": ", link("https://open-meteo.com/", "Open-Meteo"), " (CC BY 4.0). ", tr("Trình duyệt của bạn hỏi thẳng dịch vụ này, chỉ gửi tọa độ của thành phố.")),
    photoCredit(city));
}
