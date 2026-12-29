// "Find one place" page: which places are open at a given time and match the filters.

import { enhance } from "./fields.js";
import { closingSoon, findNear, findPlaces, OUTSIDE_KM, readSearch, tagsFor, whereIs, withFacts, withSpots, writeSearch } from "./finder.js";
import { addFeedback } from "./feedback.js";
import { formatDate, formatNumber, formatShortDate, lang, tr } from "./i18n.js";
import { musicButton } from "./music.js";
import { $, appName, callNote, cap, cityId, closeOnBackdrop, confirmedNote, drawIcon, el, evidence, hoursText, link, loadOptional, loadPlaces, localDate, mapsButton, openPage, paintSeason, photoCredit, pickBox, priceLine, shareUrl, showDialog, stars, ticketPrice } from "./page.js";
import { favored, holidaysIn, toClock, toMinutes } from "./planner.js";

const PAGE_SIZE = 10;
const ROUGH_GPS = 500; // meters
const form = $("#form");
let city, places, list, search, repaint = () => {};
/** The visitor's position while "near me" is on. Kept only here: never stored, sent or put in the link. */
let here = null, asking = false;

start().catch((e) => {
  console.error(e);
  $("#form-error").textContent = tr("Không tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.");
});

async function start() {
  city = await openPage(() => sessionStorage.setItem("find-draft", writeSearch(readForm())));
  $(".top").append(musicButton());
  addFeedback($("#footer"));
  $("#title").textContent = appName(city);
  if (lang === "en" || new URLSearchParams(location.search).has("city")) document.title = `${appName(city)} | ${tr("Tìm một chỗ")}`;
  form.elements.area.append(...Object.entries(city.areas).map(([value, a]) => el("option", { value }, tr(a.name))));
  form.elements.from.value = localDate();
  const showSeason = () => paintSeason(city, form.elements.from.value);
  showSeason();
  showFilters();
  repaint = enhance(form, { today: localDate() });
  form.elements.from.addEventListener("change", showSeason);
  form.addEventListener("change", (e) => {
    if (e.target.name === "kind") showFilters();
    if (e.target.name === "area") stopNear();
    showClear();
    if (!$("#found").hidden) run();
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); run({ focus: true }); });
  $("#near").addEventListener("click", () => { if (here || asking) { stopNear(); if (!$("#found").hidden) run(); } else startNear(); });
  $("#clear").addEventListener("click", () => {
    chooseAreas([]);
    showFilters({ tags: [] });
    repaint();
    $("#form .primary").focus(); // the clear button is hidden now
    if (!$("#found").hidden) run();
  });

  const [data, extra, geo] = await Promise.all([loadPlaces(city), loadOptional(`data/${cityId}-extra.json`), loadOptional(`data/${cityId}-geo.json`)]);
  list = data.list;
  places = withSpots(withFacts(data.places, extra), geo);
  $("#near").hidden = !places.some((p) => p.spot);
  $("#near").disabled = false;
  footer(data.exportedOn);
  const linked = readSearch(location.hash, city, localDate());
  if (linked) { fillForm(linked); run(); }
  restoreDraft();
}

/** Form edits not searched yet, kept while switching language. */
function restoreDraft() {
  try {
    const draft = readSearch(sessionStorage.getItem("find-draft") ?? "", city, localDate());
    sessionStorage.removeItem("find-draft");
    if (draft && $("#found").hidden) fillForm(draft);
  } catch (e) { console.warn(e); }
}

// ---- form ----

function chips(title, name, type, options, checked = []) {
  return el("fieldset", { className: "tags" }, el("legend", {}, tr(title)), el("div", {}, options.map(([value, label]) =>
    el("label", {}, el("input", { type, name, value, checked: checked.includes(value) }), el("span", {}, tr(label))))));
}

const TAG_TITLES = { food: "Món", cafe: "Kiểu quán", sight: "Kiểu chỗ" };
/** Filters depend on the kind of place. */
function showFilters({ kind = form.elements.kind.value, space = "", airCon = false, tags = [] } = {}) {
  const extra = kind === "sight" ? chips("Không gian", "space", "radio", [["", "Đều được"], ["in", "Trong nhà"], ["out", "Ngoài trời"]], [space])
    : city.airCon ? chips("Cần có", "ac", "checkbox", [["1", "Máy lạnh"]], airCon ? ["1"] : []) : null;
  $("#filters").replaceChildren(...[extra, chips(TAG_TITLES[kind], "tag", "checkbox", tagsFor(kind, city).map((t) => [t, city.tags[t][0]]), tags)].filter(Boolean));
  showClear();
}

/** The clear button is there only when it has something to clear. */
function showClear() {
  const { areas, space, airCon, tags } = readForm();
  $("#clear").hidden = !(areas.length || space || airCon || tags.length);
}

function readForm() {
  const f = new FormData(form);
  return { date: f.get("from"), at: f.get("at"), kind: f.get("kind"), areas: f.getAll("area").filter(Boolean), space: f.get("space") ?? "", airCon: f.has("ac"), tags: f.getAll("tag") };
}

function chooseAreas(areas) {
  for (const o of form.elements.area.options) o.selected = areas.includes(o.value);
}

function fillForm(s) {
  form.elements.from.value = s.date;
  form.elements.at.value = s.at;
  chooseAreas(s.areas);
  form.elements.kind.value = s.kind;
  showFilters(s);
  repaint();
  paintSeason(city, s.date);
}

// ---- near me ----

let request = 0; // a late answer to an older request is ignored

function startNear() {
  const id = ++request, status = $("#near-status");
  if (!navigator.geolocation) { status.textContent = tr("Trình duyệt này không cho biết vị trí. Chọn khu vực ở trên."); return; }
  asking = true;
  $("#near").ariaPressed = "true";
  status.textContent = tr("Đang tìm vị trí của bạn…");
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (id !== request) return;
    asking = false;
    const at = [coords.latitude, coords.longitude];
    if (whereIs(places, at).km > OUTSIDE_KM) return stopNear(tr("Bạn đang ở ngoài {city}. Đổi thành phố, hoặc chọn khu vực ở trên.", { city: tr(city.name) }));
    here = at;
    const now = new Date();
    form.elements.from.value = localDate();
    form.elements.at.value = toClock(now.getHours() * 60 + now.getMinutes());
    chooseAreas([]);
    showClear();
    repaint();
    paintSeason(city, form.elements.from.value);
    status.textContent = coords.accuracy > ROUGH_GPS ? tr("Vị trí chưa chính xác, có thể lệch {km} km. Khoảng cách chỉ để tham khảo.", { km: formatNumber(coords.accuracy / 1000, 1) }) : "";
    run({ focus: true });
  }, (e) => {
    if (id !== request) return;
    stopNear(tr(e.code === e.PERMISSION_DENIED ? "Bạn chưa cho phép dùng vị trí. Bật lại trong cài đặt trình duyệt, hoặc chọn khu vực ở trên." : "Chưa lấy được vị trí. Thử lại, hoặc chọn khu vực ở trên."));
  }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
}

function stopNear(message = "") {
  request++;
  asking = false;
  here = null;
  $("#near").ariaPressed = "false";
  $("#near-status").textContent = message;
}

const distance = (km) => (km < 0.05 ? tr("cách dưới 50 m") : km < 0.975 ? tr("cách khoảng {n} m", { n: Math.round(km * 20) * 50 }) : tr("cách khoảng {n} km", { n: formatNumber(km, 1) }));

function nearGroups({ radius, open, unsure, noHours, sameArea }) {
  const within = (name) => tr("Trong {km} km: {group}", { km: radius, group: tr(name).toLowerCase() });
  const area = whereIs(places, here).area;
  return [
    group(within("Còn mở"), null, open),
    group(within(search.airCon ? "Còn mở, chưa rõ có máy lạnh" : "Còn mở, chưa rõ trong nhà hay ngoài trời"), tr("Chưa thấy bài viết nào nói tới. Gọi hỏi hoặc xem ảnh trên Google Maps."), unsure, true),
    group(within("Chưa rõ giờ mở cửa"), tr("Xem Google Maps trước khi đi."), noHours, true),
    group(tr("Cùng khu vực, chưa rõ khoảng cách"), area && tr("Khu vực của bạn: {area}. Xem đường đi trên Google Maps.", { area: tr(city.areas[area].name) }), sameArea, true),
  ];
}

// ---- results ----

function run({ focus = false } = {}) {
  const error = $("#form-error");
  error.textContent = places ? "" : tr("Dữ liệu chưa tải xong. Thử lại sau vài giây.");
  if (!places) return;
  search = readForm();
  history.replaceState(null, "", `#${writeSearch(search)}`); // after the #, so it is never sent to a server
  const near = here && findNear(places, search, here);
  const { top = [], open, unsure, noHours } = near || findPlaces(places, search);
  $("#found-title").textContent = title(top.length + open.length);
  const holidays = holidaysIn([search.date]);
  $("#found-note").textContent = [
    list ? tr("Phần lớn tìm trên Google Maps, một phần quán ăn lấy từ một danh sách food tour. Chưa có bài viết xác nhận, giờ mở cửa có thể đã đổi. Ranh giới quận: © OpenStreetMap.") : tr([...top, ...open].some((x) => favored(x.place)) ? "Nơi người làm app gợi ý nằm trên cùng, rồi đến nơi được nhiều bài viết nhắc đến. Giờ mở cửa có thể đã đổi." : "Nơi được nhiều bài viết nhắc đến nằm trên. Giờ mở cửa lấy từ bài viết, có thể đã đổi."),
    near ? tr("Khoảng cách tính theo đường chim bay.") : null,
    holidays.length ? tr("Ngày này là {holidays}, giờ mở cửa có thể khác ngày thường.", { holidays: holidays.map((h) => tr(h)).join(", ") }) : null,
  ].filter(Boolean).join(" ");
  $("#status").textContent = "";
  $("#groups").replaceChildren(...(near ? nearGroups(near) : [
    group(tr("Nên thử check-in"), tr("Được từ 3 nguồn độc lập trở lên nhắc đến."), top),
    group(tr(top.length ? "Chỗ khác còn mở" : "Còn mở"), null, open),
    group(tr(search.airCon ? "Còn mở, chưa rõ có máy lạnh" : "Còn mở, chưa rõ trong nhà hay ngoài trời"), tr("Chưa thấy bài viết nào nói tới. Gọi hỏi hoặc xem ảnh trên Google Maps."), unsure, true),
    group(tr("Chưa rõ giờ mở cửa"), tr("Xem Google Maps trước khi đi."), noHours, true),
  ]).filter(Boolean));
  if (!$("#groups").children.length) $("#groups").append(el("p", {}, tr("Thử giờ khác, khu vực khác hoặc bỏ bớt điều kiện.")));
  $("#found").hidden = false;
  if (!focus) return;
  $("#found-title").focus({ preventScroll: true });
  $("#found-title").scrollIntoView({ block: "start" });
}

function title(n) {
  const time = `${search.at}, ${formatShortDate(search.date)}`;
  if (!n) return tr("Chưa chắc chỗ nào phù hợp lúc {time}", { time });
  const what = tr({ food: "{n} quán ăn", cafe: "{n} quán cà phê", sight: "{n} chỗ đi chơi" }[search.kind], { n });
  const filter = search.airCon ? "có máy lạnh" : { in: "trong nhà", out: "ngoài trời" }[search.space];
  return tr(here ? "{places} gần bạn, còn mở lúc {time}" : "{places} còn mở lúc {time}", { places: filter ? `${what} ${tr(filter)}` : what, time });
}

function group(name, note, list, dim = false) {
  if (!list.length) return null;
  const box = el("ul", { className: "spots" }), more = el("button", { type: "button", className: "plain more" });
  let shown = 0;
  const add = () => {
    const rows = list.slice(shown, shown + PAGE_SIZE).map(row);
    box.append(...rows);
    if (shown) rows[0].firstChild.focus();
    shown += rows.length;
    more.hidden = shown >= list.length;
    more.textContent = tr("Xem thêm {n} chỗ", { n: Math.min(PAGE_SIZE, list.length - shown) });
  };
  more.addEventListener("click", add);
  add();
  return el("section", { className: `group${dim ? " dim" : ""}` }, el("h3", {}, `${name} (${list.length})`), note ? el("p", { className: "meta" }, note) : null, box, more);
}

const SPACES = { in: "trong nhà", out: "ngoài trời", both: "có cả trong nhà và ngoài trời" };
const spaceText = (p) => tr(SPACES[p.space] ?? "chưa rõ trong nhà hay ngoài trời");
const mentions = (p) => (p.listed ? tr("từ danh sách food tour") : p.source_count ? tr("{n} nguồn", { n: p.source_count }) : tr("chỉ có trên Google"));

function row({ place: p, left, km = null }) {
  const sight = search.kind === "sight", line = (...parts) => el("span", { className: "meta" }, cap(parts.filter(Boolean).join(", ")));
  const price = p.ticket?.free ? tr("miễn phí") : p.ticket ? ticketPrice(p) : !sight && p.prices.length ? priceLine(p) : null;
  const open = el("button", { type: "button", className: `spot k-${search.kind}`, onclick: () => openSheet(p) },
    el("span", { className: "dot" }, drawIcon(sight ? city.theme.icon : search.kind)),
    el("span", {},
      el("span", { className: "name" }, cap(p.name)),
      km === null ? null : el("span", { className: "meta far" }, cap(distance(km))),
      line(tr(p.area ? city.areas[p.area].name : "chưa rõ khu vực"), sight ? spaceText(p) : null),
      line(mentions(p), price),
      p.recommended ? el("span", { className: "meta has" }, tr("Người làm app gợi ý")) : null,
      p.airCon && city.airCon && !sight ? el("span", { className: "meta has" }, tr("Có máy lạnh")) : null),
    until(left));
  return el("li", {}, open);
}

function until(left) {
  if (left === null) return el("span", { className: "until" }, tr("chưa rõ giờ"));
  if (left === Infinity) return el("span", { className: "until" }, el("b", {}, tr("Cả ngày")));
  const soon = closingSoon(left);
  return el("span", { className: `until${soon ? " soon" : ""}` }, `${tr(soon ? "sắp đóng" : "mở tới")} `, el("b", {}, toClock(toMinutes(search.at) + left)));
}

// ---- place details ----

function openSheet(p) {
  const sheet = $("#sheet"), eats = p.kind === "food" || p.kind === "cafe";
  const item = (k, v) => [el("dt", {}, tr(k)), el("dd", {}, v)];
  /** The words of the article behind a fact, in their original language. */
  const quote = (f) => (f ? el("blockquote", {}, `“${f.quote}” `, link(f.url, f.domain)) : null);
  const trust = p.listed ? tr("Từ danh sách food tour, chưa có bài viết nào xác nhận") : p.source_count ? tr("Được {n} nguồn độc lập nhắc đến", { n: p.source_count }) : tr("Chỉ có trên Google, chưa có bài viết nào nhắc");
  $("#sheet-title").textContent = cap(p.name);
  $("#sheet-body").replaceChildren(...[
    el("p", {}, `${trust}. ${callNote(p)}`),
    pickBox(p),
    mapsButton(p, city),
    el("dl", {},
      ...item("Mở cửa", [hoursText(p), p.hours_from === "google" ? el("small", { className: "confirmed" }, tr("Theo Google Maps")) : null, confirmedNote(p, "opening_hours"), quote(p.facts.hours)]),
      ...item("Địa chỉ", [p.address ?? tr("chưa có"), confirmedNote(p, "address")]),
      ...(eats ? [] : item("Không gian", [spaceText(p), confirmedNote(p, "indoor"), quote(p.facts.space)])),
      ...(eats && city.airCon ? item("Máy lạnh", [tr(p.airCon ? "có, theo bài viết" : "chưa rõ"), quote(p.facts.airCon)]) : []),
      ...(p.dish ? item("Món chính", p.dish) : []),
      ...(p.note ? item("Ghi chú", el("span", { lang: "vi" }, p.note)) : []),
      ...item("Giá", priceLine(p)),
      ...(p.listed ? item("Danh sách", link(list.url, list.title)) : []),
      ...(stars(p.google) ? item("Google", stars(p.google)) : [])),
    ...evidence(p),
  ].filter(Boolean));
  showDialog(sheet);
}
closeOnBackdrop();

$("#share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(shareUrl()); $("#status").textContent = tr("Đã chép link. Ai mở link cũng thấy kết quả với cùng điều kiện này."); }
  catch { $("#status").textContent = tr("Trình duyệt không cho chép. Chép link trên thanh địa chỉ."); }
});

function footer(exportedOn) {
  $("#footer").replaceChildren(
    el("p", {}, tr("Dữ liệu {city} ghi ngày {date}, gồm {all} nơi, {hours} nơi có giờ mở cửa.", { city: tr(city.name), date: formatDate(exportedOn), all: places.length, hours: places.filter((p) => p.opening_hours).length })),
    el("p", {}, tr("Trang này không biết quán đang đông hay vắng, và không nhận đặt bàn hay bán vé.")),
    list ? el("p", {}, tr("Một phần quán ăn lấy từ bảng tính"), " ", link(list.url, list.title), ". ", tr("Người lập ghi rõ là lưu quán thấy thú vị, không chọn theo ngon hay rẻ. Đã bỏ quán Google ghi đóng cửa vĩnh viễn và quán dưới 4 sao."))
    : el("p", {}, tr("“Nguồn” là trang độc lập nhắc đến nơi đó. Nhiều nguồn không có nghĩa là ngon; nhiều blog vẫn có thể cùng được trả tiền.")),
    photoCredit(city));
}
