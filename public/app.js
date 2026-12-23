import { CITIES } from "./cities/index.js";
import { budgetIssue, buildPlan, checkPlan, costOf, dates, hasWeekend, holidaysIn, prepare, toClock } from "./planner.js";

const $ = (s) => document.querySelector(s);
const form = $("#form");
const asked = new URLSearchParams(location.search).get("city");
const cityId = Object.hasOwn(CITIES, asked ?? "") ? asked : Object.keys(CITIES)[0];
let city, places, exportedOn, input, plan, cost;
let edits = { pins: {}, removed: [], seed: 0 };

/** Tạo phần tử. Chữ luôn đi qua textContent nên dữ liệu không thể chèn HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  return node;
}
const link = (href, text) => (/^https?:\/\//.test(href) ? el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text) : text);
const day = (iso) => iso.split("-").reverse().join("/");
const round = (n) => Math.round(n / 1000) * 1000;
const vnd = (n) => `${Math.round(n).toLocaleString("vi-VN")}đ`;
const range = (a, b) => (round(a) === round(b) ? vnd(round(a)) : `${round(a).toLocaleString("vi-VN")}–${vnd(round(b))}`);
const million = (n) => (n / 1e6).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const number = (text) => Number(String(text ?? "").replace(/\D/g, "")) || 0;

// ---- khởi động ----

start().catch((e) => {
  console.error(e);
  showError("Không tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.");
});

async function start() {
  city = (await CITIES[cityId]()).default;
  applyTheme();
  setDefaults();
  form.addEventListener("submit", onSubmit);
  form.addEventListener("input", toggleFields);
  form.elements.from.addEventListener("change", () => { paintSeason(); });
  const res = await fetch(`data/${cityId}.json`);
  if (!res.ok) throw new Error(`data/${cityId}.json: ${res.status}`);
  const raw = await res.json();
  exportedOn = raw.exported_on;
  places = prepare(raw, city);
  footer();
  if (restore()) render({ quiet: true });
}

function applyTheme() {
  const t = city.theme, root = document.documentElement.style;
  for (const k of ["pine", "mist", "wall"]) root.setProperty(`--${k}`, t[k]);
  $("#title").textContent = t.title;
  $("#intro").textContent = t.intro;
  document.title = `Lên lịch đi ${city.name}`;
  $("#area").append(...Object.entries(city.areas).map(([value, a]) => el("option", { value }, value === "center" ? `${a.name}, chưa đặt phòng` : a.name)));
  for (const name of ["likes", "avoids"]) {
    $(`#${name}`).append(...Object.entries(city.tags).map(([value, [label]]) => el("label", {}, el("input", { type: "checkbox", name, value }), el("span", {}, label))));
  }
  $("#roof").innerHTML = ROOFS[t.art] ?? "";
}

// Ba mái nhọn của ga Đà Lạt, ô kính màu bên trong. Hình tự vẽ.
const glass = (cx, base, h) =>
  [-2, -1, 0, 1, 2].map((i) => {
    const edge = (x) => base - h * (1 - Math.abs(x - cx) / 62); // đỉnh ô kính chạy song song mái
    const l = cx + i * 20 - 8, r = l + 16;
    const peak = i === 0 ? `L${cx} ${edge(cx)}` : "";
    return `<path fill="${["var(--mist)", "var(--accent)", "var(--wall)"][Math.abs(i)]}" d="M${l} ${base}V${edge(l)}${peak}L${r} ${edge(r)}V${base}z"/>`;
  }).join("");
const ROOFS = {
  gables: `<svg viewBox="0 0 1000 220" preserveAspectRatio="none">
    <path fill="var(--soft)" opacity=".28" d="M0 220V150l90-50 70 35 120-75 95 60 110-80 130 85 95-45 120 60 80-40 90 50v70z"/>
    <path fill="var(--pine)" d="M0 220 205 62l110 85L500 6l185 141 110-85 205 158z"/>
    <path fill="none" stroke="var(--wall)" stroke-width="5" d="m62 200 143-110 98 76M330 163 500 34l170 129M697 166l98-76 143 110"/>
    ${glass(205, 200, 66)}${glass(500, 200, 104)}${glass(795, 200, 66)}</svg>`,
};

function setDefaults() {
  const d = new Date();
  const local = (offset) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  form.elements.from.value = local(14);
  form.elements.to.value = local(16);
  toggleFields();
  paintSeason();
}

function paintSeason() {
  const month = Number(form.elements.from.value.slice(5, 7));
  if (month) document.documentElement.style.setProperty("--accent", city.theme.accent(month));
}

function toggleFields() {
  for (const node of form.querySelectorAll("[data-when]")) {
    const [name, value] = node.dataset.when.split("=");
    node.hidden = form.elements[name].value !== value;
  }
}

// ---- nhập ----

function readForm() {
  const f = new FormData(form);
  const x = Object.fromEntries(f);
  return {
    ...x, people: Number(x.people), budget: number(x.budget), tripCost: number(x.tripCost), roomCost: number(x.roomCost),
    likes: f.getAll("likes"), avoids: f.getAll("avoids"),
  };
}

function problemWith(x) {
  const n = dates(x).length;
  if (!x.from || !x.to || n < 2 || n > 4) return "Chuyến đi cần từ 2 đến 4 ngày. Sửa lại ngày đến hoặc ngày về.";
  if (!(x.people >= 1 && x.people <= 10)) return "Số người từ 1 đến 10.";
  if (x.likes.some((t) => x.avoids.includes(t))) return "Có mục vừa muốn đi vừa muốn tránh. Bỏ chọn ở một bên.";
  return null;
}

function showError(message) { $("#form-error").textContent = message ?? ""; }

function onSubmit(e) {
  e.preventDefault();
  if (!places) return showError("Dữ liệu chưa tải xong. Thử lại sau vài giây.");
  const next = readForm();
  const problem = problemWith(next);
  showError(problem);
  if (problem) return;
  input = next;
  edits = { pins: {}, removed: [], seed: 0 };
  render();
}

// ---- link chia sẻ: toàn bộ kế hoạch nằm trong phần sau dấu #, không gửi lên máy chủ ----

function save() {
  const bytes = new TextEncoder().encode(JSON.stringify({ input, edits }));
  history.replaceState(null, "", `#${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`);
}

function restore() {
  if (location.hash.length < 2) return false;
  try {
    const text = atob(location.hash.slice(1).replace(/-/g, "+").replace(/_/g, "/"));
    const saved = JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))));
    for (const [name, value] of Object.entries(saved.input)) {
      const field = form.elements[name];
      if (Array.isArray(value)) form.querySelectorAll(`[name="${name === "likes" ? "likes" : "avoids"}"]`).forEach((b) => { b.checked = value.includes(b.value); });
      else if (field) field.value = value || (typeof value === "number" ? "" : value);
    }
    const next = readForm(); // đọc lại từ form để giá trị lạ trong link không lọt vào
    if (problemWith(next) || !form.checkValidity()) throw new Error("dữ liệu trong link không hợp lệ");
    const known = new Set(places.map((p) => p.id));
    input = next;
    edits = {
      pins: Object.fromEntries(Object.entries(saved.edits.pins).filter(([k, id]) => /^\d\.\w+$/.test(k) && known.has(id))),
      removed: saved.edits.removed.filter((k) => /^\d\.\w+$/.test(k)),
      seed: Number(saved.edits.seed) || 0,
    };
    toggleFields();
    return true;
  } catch (e) {
    console.warn(e);
    showError("Link kế hoạch bị thiếu hoặc hỏng. Nhập lại thông tin để xếp lịch mới.");
    return false;
  }
}

// ---- hiển thị ----

function render({ quiet = false } = {}) {
  paintSeason();
  plan = buildPlan(input, places, city, edits);
  const errors = checkPlan(plan, city, input.transport);
  if (errors.length) {
    console.error(errors);
    $("#result").hidden = true;
    return showError("Không xếp được lịch hợp lệ với các lựa chọn này. Thử đổi giờ đến, giờ về hoặc phương tiện.");
  }
  cost = costOf(input, plan, city);
  save();
  $("#plan-title").textContent = `${city.name} ${plan.length} ngày ${plan.length - 1} đêm, ${input.people} người`;
  $("#cost").replaceChildren(...costView());
  $("#notes").replaceChildren(el("ul", {}, notes().map((n) => el("li", {}, n))));
  $("#days").replaceChildren(...plan.map(dayView));
  $("#status").textContent = "";
  const result = $("#result");
  result.hidden = false;
  if (quiet) return;
  result.classList.remove("clearing");
  void result.offsetWidth; // để hiệu ứng sương chạy lại
  result.classList.add("clearing");
  $("#plan-title").focus({ preventScroll: true });
  $("#plan-title").scrollIntoView({ block: "start" });
}

function rerender(focusKey) {
  render({ quiet: true });
  document.querySelector(`[data-key="${focusKey}"] button`)?.focus();
}

function costView() {
  const c = cost;
  const rows = c.lines.map((l) =>
    el("tr", {},
      el("td", {}, l.label, el("small", {}, [l.note, l.good ? "giá tốt" : l.oldest ? `giá tham khảo, ${day(l.oldest)}` : "giá tham khảo"].filter(Boolean).join(", "), l.source ? [", nguồn ", link(l.source.url, l.source.domain)] : null)),
      el("td", {}, range(l.low, l.high))));
  rows.push(el("tr", {}, el("td", {}, "Dự phòng 10%"), el("td", {}, range(c.reserve.low, c.reserve.high))));
  return [
    el("p", { className: "total" }, `${million(c.total.low)}–${million(c.total.high)} triệu mỗi người`,
      el("small", {}, `${c.good}/${c.lines.length} khoản có giá tốt.${c.oldest ? ` Giá cũ nhất ghi ngày ${day(c.oldest)}.` : ""} Chưa gồm mua sắm${c.missing.length ? ` và ${c.missing.length} khoản chưa có giá` : ""}.`)),
    el("details", {}, el("summary", {}, "Xem từng khoản"), el("table", {}, el("tbody", {}, rows)),
      c.missing.length ? el("p", { className: "meta" }, `Chưa có giá: ${c.missing.join(", ")}.`) : null),
  ];
}

const GROUP = { trip: "đi và về", room: "chỗ ở", food: "ăn uống", local: "đi lại trong thành phố", ticket: "vé tham quan" };
const CUT = {
  trip: "chọn xe giường nằm giá thấp", room: "chuyển sang dorm hoặc ở ghép phòng", food: "bớt một bữa quán lẩu, nướng", local: "đi xe máy chung hai người", ticket: "đổi điểm có vé sang điểm miễn phí",
};

function notes() {
  const out = [], days = dates(input);
  const b = budgetIssue(input, cost);
  if (b) {
    const [first, second] = b.biggest;
    const cut = { ...CUT, ...(input.room === "dorm" && { room: "bớt một đêm" }), ...(input.transport === "motorbike" && { local: "đi bộ ở trung tâm" }) };
    out.push(`${b.over ? `Budget ${vnd(input.budget)} thiếu ít nhất ${vnd(round(b.short))} mỗi người` : `Budget ${vnd(input.budget)} chỉ đủ nếu chọn mức giá thấp`}. Tốn nhất là ${GROUP[first]} và ${GROUP[second]}. Có thể ${cut[first]}, hoặc ${cut[second]}.`);
  }
  const holidays = holidaysIn(days);
  if (holidays.length) out.push(`Chuyến đi rơi vào ${holidays.join(", ")}. Chưa có giá ngày lễ, nên giá thật có thể cao hơn khoảng ở trên.`);
  else if (hasWeekend(days)) out.push("Có ngày cuối tuần. Phần lớn giá trong bài không ghi ngày thường hay cuối tuần, nên phòng có thể đắt hơn.");
  const chosen = plan.flatMap((d) => d.items).filter((i) => i.place).map((i) => i.place);
  const uncalled = chosen.filter((p) => !p.called_on).length;
  if (uncalled) out.push(`${uncalled === chosen.length ? "Chưa nơi nào" : `Còn ${uncalled} nơi chưa`} được gọi điện xác nhận. Kiểm tra giờ mở cửa và giá trước khi đến.`);
  if (input.style === "quiet") out.push("Chưa có dữ liệu đông hay vắng theo giờ. Lịch này chỉ ưu tiên nơi ít được nhắc và xa trung tâm, không chắc sẽ vắng.");
  if (Object.keys(edits.pins).length === 0 && plan.some((d) => d.items.some((i) => i.empty === "nodata"))) out.push("Vài khung giờ còn trống vì chưa có nơi nào đủ nguồn và hợp giờ. Bạn có thể tự chọn.");
  return out;
}

const WEEKDAY = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
function dayView(d, i) {
  const areas = [...new Set(d.items.filter((x) => x.place?.area).map((x) => city.areas[x.place.area].name))];
  return el("section", { className: "day" },
    el("h3", {}, `Ngày ${i + 1}, ${WEEKDAY[new Date(`${d.date}T00:00:00Z`).getUTCDay()].toLowerCase()} ${day(d.date).slice(0, 5)}`, el("small", {}, areas.join(", "))),
    el("ol", {}, d.items.map(stopView)));
}

const button = (text, onclick) => el("button", { type: "button", onclick }, text);

function stopView(it) {
  const li = el("li", { className: `stop${it.locked ? " locked" : ""}` });
  li.dataset.key = it.key;
  const body = el("div", { className: "body" });
  li.append(el("time", {}, it.start === undefined ? toClock(it.slot.at) : toClock(it.start)), body);
  if (it.empty) {
    li.classList.add("empty");
    body.append(el("h4", {}, it.slot.label), el("p", {}, it.empty === "removed" ? "Bạn đã bỏ khung này." : "Chưa có nơi nào đủ nguồn và hợp giờ."),
      el("div", { className: "tools" }, button("Chọn điểm", () => openPicker(it)), it.empty === "removed" && button("Để máy xếp lại", () => { edits.removed = edits.removed.filter((k) => k !== it.key); rerender(it.key); })));
    return li;
  }
  if (it.slot.role === "free") {
    body.append(el("h4", {}, "Để trống"), el("p", {}, it.nearby?.length ? `Nghỉ, hoặc ghé gần đó: ${it.nearby.map((p) => p.name).join(", ")}.` : "Nghỉ, đi dạo hoặc ở lại lâu hơn chỗ trước."));
    return li;
  }
  const p = it.place;
  body.append(...[
    el("h4", {}, p.name),
    el("p", { className: "meta" }, [it.slot.label, `đến ${toClock(it.end)}`, it.travel.km === null ? "chưa rõ đường đi" : `đi khoảng ${it.travel.minutes} phút`].join(", ")),
    trustView(p), priceLine(p),
    it.conflict ? el("p", { className: "warn" }, "Khung này nằm ngoài giờ mở cửa hoặc quá giờ về. Đổi sang khung khác hoặc bỏ khóa.") : null,
    p.indoor === false && it.slot.role !== "night" ? el("p", { className: "rain" }, it.rain ? `Trời mưa thì đổi sang ${it.rain.name}, trong nhà.` : "Ngoài trời. Chưa có chỗ trong nhà nào đủ nguồn để thay khi mưa.") : null,
    el("div", { className: "tools" },
      button(it.locked ? "Bỏ khóa" : "Khóa", () => { if (it.locked) delete edits.pins[it.key]; else edits.pins[it.key] = p.id; rerender(it.key); }),
      button("Đổi", () => openPicker(it)),
      button("Bỏ", () => { delete edits.pins[it.key]; edits.removed.push(it.key); rerender(it.key); })),
    detailView(p)].filter(Boolean));
  return li;
}

function trustView(p) {
  const text = p.level === "visited" ? "Khách đã đến" : p.level === "multi_source" ? `Được ${p.source_count} nguồn độc lập nhắc đến` : `Đề cử, mới có ${p.source_count} nguồn. Có thể không như mong đợi`;
  return el("p", { className: `trust ${p.level}` }, text, p.called_on ? `, gọi ngày ${day(p.called_on)}` : ", chưa gọi xác nhận");
}

function priceLine(p) {
  if (p.ticket?.free) return el("p", {}, "Vào cửa miễn phí");
  if (p.ticket) return el("p", {}, `Vé ${range(p.ticket.low, p.ticket.high)}, ${p.ticket.good ? "giá tốt" : "giá tham khảo"}`);
  if (p.kind === "sight" || p.kind === "activity") return el("p", {}, "Chưa có giá vé");
  const x = p.prices[0];
  return el("p", {}, x ? `${x.item} ${range(x.low, x.high)}${x.unit === "person" ? " mỗi người" : ""}, ${p.price_good ? "giá tốt" : "giá tham khảo"}` : "Chưa có giá");
}

function detailView(p) {
  return el("details", {}, el("summary", {}, "Nguồn, giá và lý do"), el("div", { className: "facts" },
    el("p", {}, p.suggest ? "Được chọn vì có từ 3 nguồn độc lập trở lên, hợp hướng đi và giờ trong ngày." : `Bạn tự thêm. App không tự chọn nơi này: ${p.why_not}.`),
    el("p", {}, `Địa chỉ: ${p.address ?? "chưa có"}`),
    el("p", {}, `Giờ mở cửa theo bài: ${p.opening_hours ?? "chưa có"}`),
    el("p", {}, link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.address ?? ""} ${city.name}`)}`, "Mở trên Google Maps")),
    p.prices.length ? [el("p", {}, "Giá các bài đã ghi:"), el("ul", {}, p.prices.map((x) => el("li", {}, `${x.item}: ${range(x.low, x.high)}, ${x.domain ?? "gọi điện"}${x.observed_on ? `, ${day(x.observed_on)}` : ", không rõ ngày"}`)))] : null,
    el("p", {}, "Các bài nhắc đến:"),
    el("ul", {}, p.sources.map((s) => el("li", {}, link(s.url, s.title), ` (${s.domain}${s.published_on ? `, ${day(s.published_on)}` : ""})`, s.counted ? null : ", bài tài trợ hoặc của chính quán, không tính")))));
}

// ---- đổi điểm ----

let picking = null;
function openPicker(it) {
  picking = it;
  $("#picker-title").textContent = `Chọn điểm lúc ${toClock(it.start ?? it.slot.at)}`;
  $("#search").value = "";
  listOptions();
  $("#picker").showModal();
}
$("#search").addEventListener("input", listOptions);

const plain = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
function listOptions() {
  const q = plain($("#search").value.trim());
  const role = picking.slot.role;
  const kinds = role === "sight" || role === "night" ? ["sight", "activity"] : role === "cafe" ? ["cafe"] : ["food"];
  const inPlan = new Set(plan.flatMap((d) => d.items).map((i) => i.place?.id));
  const near = picking.place?.area;
  const found = places
    .filter((p) => !inPlan.has(p.id) && (q ? plain(`${p.name} ${p.address ?? ""}`).includes(q) : kinds.includes(p.kind)))
    .sort((a, b) => (b.area === near) - (a.area === near) || b.source_count - a.source_count || a.id - b.id);
  const group = (title, note, list) => list.length ? [el("h3", {}, title), note ? el("p", { className: "meta" }, note) : null, ...list.slice(0, 12).map(optionView)].filter(Boolean) : [];
  const out = [
    ...group("Nhiều nguồn", null, found.filter((p) => p.suggest)),
    ...group("Đề cử", "Mới có 1–2 nguồn hoặc chưa được xét. App không tự chọn những nơi này.", found.filter((p) => !p.suggest)),
  ];
  $("#options").replaceChildren(...(out.length ? out : [el("p", {}, "Không có nơi nào khớp. Thử tên ngắn hơn.")]));
}

function optionView(p) {
  const b = el("button", { type: "button", className: "option" }, el("b", {}, p.name),
    el("small", {}, [p.area ? city.areas[p.area].name : "chưa rõ khu vực", `${p.source_count} nguồn`, p.address].filter(Boolean).join(", ")));
  b.addEventListener("click", () => {
    edits.pins[picking.key] = p.id;
    edits.removed = edits.removed.filter((k) => k !== picking.key);
    $("#picker").close();
    rerender(picking.key);
  });
  return b;
}

// ---- nút ----

$("#reshuffle").addEventListener("click", () => { edits.seed += 1; render(); });
$("#share").addEventListener("click", () => copy(location.href, "Đã chép link. Ai mở link cũng thấy kế hoạch này; sửa ở máy họ không đổi bản của bạn."));
$("#text").addEventListener("click", () => copy(summary(), "Đã chép tóm tắt. Dán vào nhóm chat để gửi."));

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); $("#status").textContent = done; }
  catch { $("#status").textContent = "Trình duyệt không cho chép. Chép link trên thanh địa chỉ."; }
}

function summary() {
  const lines = [$("#plan-title").textContent, `Khoảng ${million(cost.total.low)}–${million(cost.total.high)} triệu mỗi người`];
  plan.forEach((d, i) => {
    lines.push("", `Ngày ${i + 1} (${day(d.date).slice(0, 5)})`, ...d.items.filter((x) => x.place).map((x) => `${toClock(x.start)} ${x.place.name}`));
  });
  return [...lines, "", location.href].join("\n");
}

function footer() {
  $("#footer").replaceChildren(
    el("p", {}, `Dữ liệu ${city.name} ghi ngày ${day(exportedOn)}, gồm ${places.length} nơi, ${places.filter((p) => p.suggest).length} nơi đủ nguồn để tự xếp vào lịch. ${places.some((p) => p.reviewed) ? "" : "Chưa nơi nào được người duyệt."}`),
    el("p", {}, "“Nhiều nguồn” nghĩa là từ 3 trang độc lập nhắc đến, không có nghĩa là ngon. Nhiều blog vẫn có thể cùng được trả tiền."),
    el("p", {}, "Khoảng cách và thời gian đi lại ước tính theo khu vực. Xem bản đồ trước khi đi."));
}
