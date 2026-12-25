// The admin page. Everything read from articles is added as text, never as HTML.

const $ = (selector) => document.querySelector(selector);
const LABELS = {
  address: "Địa chỉ", opening_hours: "Giờ mở cửa", indoor: "Trong nhà", phone: "Số điện thoại", verdict: "Nhận định review", access_ok: "Vào được hợp pháp, an toàn",
  risky: "Hoạt động mạo hiểm", licence_ok: "Có giấy phép và bảo hiểm", recommended: "Nên thử",
};
const BASES = { phone: "gọi điện", visit: "đã đến", official: "trang chính thức của quán", research: "tự đọc và đối chiếu", legacy: "dữ liệu cũ" };
const PICK_BASES = { visit: "đã đến", phone: "đã gọi", research: "tự đối chiếu nguồn" };
const VERDICTS = { normal: "bình thường", suspect: "nghi ngờ", seeded: "rõ là seeding" };
const UNITS = { person: "mỗi người", item: "mỗi món, phần, ly", group: "cả nhóm", night: "mỗi đêm", day: "mỗi ngày" };
const DAYS = { unknown: "không rõ loại ngày", weekday: "ngày thường", weekend: "cuối tuần", holiday: "ngày lễ" };
const KINDS = { food: "quán ăn", cafe: "cà phê", sight: "tham quan", activity: "hoạt động" };
const QUEUES = {
  merges: ["Nghi trùng", "Bài viết nhắc một nơi giống nơi đã có. Chọn xem có phải là một không. Chưa chắc thì để lại, lần sau trả lời."],
  disputed: ["Cần xem lại", "Các bài ghi khác nhau, hoặc điều đã xác nhận có thể đã cũ."],
  call: ["Cần gọi", "Quán được tự xếp vào lịch mà chưa gọi được. Nhiều nguồn xếp trước, đã thử gọi xếp cuối."],
  hours: ["Thiếu giờ mở cửa", "Nơi được tự xếp vào lịch mà chưa biết giờ."],
  near: ["Còn thiếu một nguồn", "Có 2 nguồn độc lập. Tìm thêm một bài rồi thêm link vào file seeds."],
  risky: ["Cần xét mạo hiểm", "Hoạt động chưa rõ có mạo hiểm không, hoặc cờ được suy ra khi dựng lại database."],
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
/** A link from an article. Anything but http(s) is shown as plain text. */
const link = (href, text) => (/^https?:\/\//i.test(href) ? el("a", { href, target: "_blank", rel: "noreferrer noopener" }, text) : text);
const date = (iso) => (iso ? iso.split("-").reverse().join("/") : "không ghi ngày");
const money = (n) => `${n.toLocaleString("vi-VN")}đ`;
const range = (p) => (p.low === p.high ? money(p.low) : `${money(p.low)} – ${money(p.high)}`);
const options = (map, chosen) => Object.entries(map).map(([value, text]) => el("option", { value, selected: value === chosen }, text));
function show(field, value) {
  if (value === null) return "bỏ quyết định";
  if (field === "verdict") return VERDICTS[value] ?? value;
  return typeof value === "boolean" ? (value ? "có" : "không") : value;
}

async function api(path, body) {
  const init = body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  let response;
  try { response = await fetch(`/api/${path}`, init); } catch { throw new Error("Không kết nối được. Lệnh trip admin còn chạy không?"); }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Máy chủ báo lỗi ${response.status}. Xem cửa sổ đang chạy trip admin.`);
  return data;
}

const state = { city: null, queue: "call", work: null, items: [], open: null, dirty: false };
let toastTimer, opening = 0;
function toast(text) {
  $("#toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("#toast").textContent = ""; }, 4000);
}
const report = (e) => toast(e.message);
const mayLeave = () => !state.dirty || confirm("Thay đổi chưa lưu sẽ mất. Vẫn rời đi?");

// --- the list on the left ---

async function loadWork() {
  state.work = await api(`${state.city}/work`);
  const { work } = state;
  $("#progress").textContent = `Đã gọi được ${work.called}/${work.to_call} quán được tự xếp lịch`;
  $("#queues").replaceChildren(...Object.entries(QUEUES).map(([id, [name]]) => {
    const count = id === "merges" ? work.merges : work.lists[id].length;
    const button = el("button", { type: "button", ariaPressed: String(id === state.queue) }, name, el("span", {}, String(count)));
    button.addEventListener("click", () => { if (mayLeave()) { $("#search").value = ""; choose(id).catch(report); } });
    return button;
  }));
}

async function choose(queue) {
  state.queue = queue;
  await loadWork();
  if (queue === "merges") {
    paintList([], QUEUES.merges[1], "");
    paintMerges(await api(`${state.city}/merges`));
  } else {
    paintList(state.work.lists[queue], QUEUES[queue][1], "Không còn việc nào ở mục này.");
  }
}

function paintList(items, about, empty) {
  state.items = items;
  $("#about").textContent = about;
  $("#list").replaceChildren(...items.map((item) => {
    const button = el("button", { type: "button" }, item.name, el("small", {}, [item.sources !== undefined && `${item.sources} nguồn`, item.note].filter(Boolean).join(", ")));
    button.dataset.id = item.id;
    if (item.id === state.open) button.ariaCurrent = "true";
    button.addEventListener("click", () => { if (mayLeave()) openPlace(item.id).catch(report); });
    return el("li", {}, button);
  }), ...(items.length || !empty ? [] : [el("li", { className: "empty" }, empty)]));
}

async function openPlace(id) {
  const ticket = ++opening, place = await api(`places/${id}`);
  if (ticket !== opening) return; // another place was opened meanwhile
  state.open = id;
  for (const b of document.querySelectorAll("#list button")) b.ariaCurrent = String(Number(b.dataset.id) === id);
  paintPlace(place);
  $("#detail").scrollTop = 0;
  $("#detail").focus({ preventScroll: true });
}

// --- one place ---

/** Radio buttons for a value found in articles. read() returns undefined when nothing was changed. */
function valueChooser(place, field) {
  const name = `f-${field}`, decided = place.decided[field], bool = field === "indoor";
  const text = (v) => (bool ? (v ? "trong nhà" : "ngoài trời") : v);
  const radio = (value, ...content) => el("label", { className: "choice" }, el("input", { type: "radio", name, value }), el("span", {}, ...content));
  const now = place[field], all = place.options[field] ?? [];
  const same = all.find((o) => o.value === now), choices = all.filter((o) => o !== same);
  const sources = (o) => el("span", { className: "soft" }, ...(o.said_by.length
    ? o.said_by.flatMap((s, n) => [n ? ", " : "", link(s.url, s.domain), ` ${date(s.published_on)}`]) : ["không rõ nguồn, có từ trước"]));
  const basis = decided && `, xác nhận ${date(decided.on)}, căn cứ: ${BASES[decided.basis]}`;
  const keep = radio("keep", "Giữ nguyên: ", el("strong", {}, now === null ? "chưa rõ" : text(now)), basis ?? "", " ", same ? sources(same) : "");
  keep.firstChild.checked = true;
  const confirmed = now === null ? null : radio("confirm", decided ? "Đã kiểm tra lại, vẫn đúng" : "Đã kiểm tra, đúng như trên");
  const rows = [keep, ...(confirmed ? [confirmed] : []), ...choices.map((o, i) => radio(`o${i}`, text(o.value), " ", sources(o)))];
  if (bool) for (const v of [true, false]) if (v !== now && !choices.some((o) => o.value === v)) rows.push(radio(String(v), text(v)));
  const other = el("input", { type: "text", maxLength: 300, ariaLabel: `${LABELS[field]}, giá trị khác` });
  if (!bool) {
    const row = radio("other", "Khác:");
    other.addEventListener("input", () => { row.firstChild.checked = true; });
    row.append(other);
    rows.push(row);
  }
  if (decided) rows.push(radio("drop", "Bỏ xác nhận, lấy theo bài viết"));
  const node = el("fieldset", {}, el("legend", {}, bool ? "Trong nhà hay ngoài trời" : LABELS[field]), ...rows);
  const read = () => {
    const value = node.querySelector("input[type=radio]:checked").value;
    if (value === "keep") return undefined;
    if (value === "confirm") return now;
    if (value === "drop") return null;
    if (value === "true" || value === "false") return value === "true";
    if (value !== "other") return choices[Number(value.slice(1))].value;
    if (!other.value.trim()) throw new Error(`Nhập ${LABELS[field].toLowerCase()} hoặc chọn mục khác.`);
    return other.value.trim();
  };
  return { node, read };
}

function priceRow() {
  const item = el("input", { placeholder: "Món hoặc vé", ariaLabel: "Món hoặc vé", maxLength: 100 });
  const price = el("input", { placeholder: "Giá, ví dụ 25-40k", ariaLabel: "Giá" });
  const unit = el("select", { ariaLabel: "Tính theo" }, ...options(UNITS, "item")), day = el("select", { ariaLabel: "Loại ngày" }, ...options(DAYS, "unknown"));
  const node = el("div", { className: "row price" }, item, price, unit, day);
  return { node, read: () => (item.value.trim() || price.value.trim() ? { item: item.value, price: price.value, unit: unit.value, day_type: day.value } : null) };
}

const flag = (value) => (value === null ? "" : String(value));
const readFlag = (select) => (select.value === "" ? null : select.value === "true");

/** The "Nên thử" mark. read() returns undefined when nothing was changed, null to take it back. */
function pickEditor(place) {
  const was = place.decided.recommended;
  const mark = el("input", { type: "checkbox", checked: !!was });
  const reason = el("input", { value: was?.value ?? "", maxLength: 200, placeholder: "Ví dụ: nước dùng đậm, ngồi ngoài vườn mát" });
  const basis = el("select", {}, el("option", { value: "" }, "Chọn căn cứ"), ...options(PICK_BASES, was?.basis));
  const again = was ? el("input", { type: "checkbox" }) : null;
  reason.addEventListener("input", () => { mark.checked = true; });
  const node = el("section", {}, el("h3", {}, "Nên thử"),
    el("div", { className: "row" }, el("label", {}, mark, "Gợi ý nơi này"), el("label", {}, "Căn cứ", basis)),
    el("div", { className: "row" }, el("label", { className: "grow" }, "Lý do (hiện công khai)", reason)),
    again && el("div", { className: "row" }, el("label", {}, again, `Đã xem lại, vẫn nên thử (đang ghi ngày ${date(was.on)})`)),
    el("p", { className: "soft" }, "Đã đến: được tự xếp lịch dù chưa đủ 3 nguồn, và nơi ít người biết cũng hiện lên web. Căn cứ khác: chỉ được ưu tiên khi đã đủ điều kiện. Không đánh dấu quán trả tiền, mời ăn hoặc có quan hệ với bạn."),
    el("p", { className: "notice" }, "Lý do và căn cứ hiện công khai trên web. Không ghi số điện thoại hay chuyện riêng."));
  const read = () => {
    if (!mark.checked) return was ? { reason: null } : undefined;
    const text = reason.value.trim();
    if (!text) { reason.focus(); throw new Error("Ghi lý do nên thử."); }
    if (!basis.value) { basis.focus(); throw new Error("Chọn căn cứ cho gợi ý “Nên thử”."); }
    return !was || again.checked || text !== was.value || basis.value !== was.basis ? { reason: text, basis: basis.value } : undefined;
  };
  return { node, read };
}

function paintPlace(place) {
  state.dirty = false;
  const fields = ["opening_hours", "address", "indoor"].map((f) => [f, valueChooser(place, f)]), pick = pickEditor(place);

  const phone = el("input", { type: "tel", value: place.phone ?? "", maxLength: 40, ariaLabel: "Số điện thoại" });
  const results = [["", "Chưa gọi hôm nay"], ["open", "Còn mở"], ["closed", "Đã đóng hẳn"], ["missed", "Không gọi được"]].map(([value, text]) =>
    el("label", {}, el("input", { type: "radio", name: "call", value, checked: value === "" }), text));
  const callNote = el("input", { maxLength: 500 });
  const prices = [], priceBox = el("div");
  const addPrice = () => { const row = priceRow(); prices.push(row); priceBox.append(row.node); return row; };
  addPrice();
  const more = el("button", { type: "button", className: "link" }, "Thêm mức giá");
  more.addEventListener("click", () => addPrice().node.firstChild.focus());

  const basis = el("select", {}, el("option", { value: "" }, "Chọn căn cứ"), ...options(Object.fromEntries(Object.entries(BASES).filter(([k]) => k !== "legacy"))));
  let basisTouched = false;
  basis.addEventListener("change", () => { basisTouched = true; });
  const called = () => $("#detail input[name=call]:checked").value;
  for (const label of results) label.firstChild.addEventListener("change", () => { if (!basisTouched) basis.value = ["open", "closed"].includes(called()) ? "phone" : ""; });

  const triple = { "": "chưa rõ", true: "có", false: "không" };
  const verdict = el("select", {}, ...options({ unreviewed: "chưa duyệt", ...VERDICTS }, place.verdict));
  const note = el("input", { value: place.decided.verdict?.note ?? "", maxLength: 500 });
  const flags = Object.fromEntries(["access_ok", "risky", "licence_ok"].map((f) => [f, el("select", {}, ...["", "true", "false"].map((v) => el("option", { value: v, selected: v === flag(place[f]) }, triple[v])))]));

  const collect = () => {
    const decisions = {};
    for (const [field, chooser] of fields) { const v = chooser.read(); if (v !== undefined) decisions[field] = v; }
    if (phone.value.trim() !== (place.phone ?? "")) decisions.phone = phone.value.trim() || null;
    const facts = Object.keys(decisions).length > 0;
    if (verdict.value !== place.verdict || note.value.trim() !== (place.decided.verdict?.note ?? "")) {
      if (verdict.value === "unreviewed" && note.value.trim()) throw new Error("Chọn nhận định review trước khi ghi chú.");
      decisions.verdict = verdict.value === "unreviewed" ? null : verdict.value;
    }
    // An inferred answer counts as checked once it is saved again, so it is sent when the person opened this list for it.
    for (const [f, select] of Object.entries(flags)) if (readFlag(select) !== place[f] || (confirmFlag?.checked && f === "risky")) decisions[f] = readFlag(select);
    if (facts && !basis.value) { basis.focus(); throw new Error("Chọn căn cứ cho thông tin vừa sửa."); }
    const picked = pick.read();
    if (picked) decisions.recommended = picked.reason;
    const result = called(), body = { decisions, basis: basis.value || null, recommended_basis: picked?.basis ?? null, verdict_note: note.value, prices: prices.map((p) => p.read()).filter(Boolean) };
    if (result) body.call = { reached: result !== "missed", still_open: result === "missed" ? null : result === "open", note: callNote.value };
    else if (callNote.value.trim() || body.prices.length) throw new Error("Chọn kết quả cuộc gọi trước khi ghi giá hoặc ghi chú.");
    if (!Object.keys(decisions).length && !body.call) throw new Error("Chưa có gì để lưu.");
    return body;
  };
  const inferred = place.kind === "activity" && place.decided.risky?.basis === "legacy";
  const confirmFlag = inferred ? el("input", { type: "checkbox" }) : null;

  const error = el("p", { className: "error", role: "alert" });
  const save = async (next) => {
    error.textContent = "";
    const buttons = [...form.querySelectorAll(".save button")];
    try {
      const body = collect();
      if (body.call?.still_open === false && !confirm(`Ghi ${place.name} đã đóng hẳn? Nơi này sẽ không còn trên web sau lần export tới.`)) return;
      for (const b of buttons) b.disabled = true;
      const ids = state.items.map((x) => x.id), at = ids.indexOf(place.id), following = at < 0 ? undefined : ids[at + 1];
      const saved = await api(`places/${place.id}`, body);
      state.dirty = false;
      toast(`Đã lưu ${place.name}.`);
      await refreshList();
      if (next && following !== undefined) await openPlace(following);
      else { paintPlace(saved); if (next) toast(`Đã lưu ${place.name}. Đây là nơi cuối danh sách.`); }
    } catch (e) {
      error.textContent = e.message;
    } finally {
      for (const b of buttons) b.disabled = false;
    }
  };
  const act = async (path, body, message) => {
    if (!mayLeave()) return;
    try { paintPlace(await api(`places/${place.id}/${path}`, body)); toast(message); await refreshList(); } catch (e) { report(e); }
  };
  const small = (text, run) => { const b = el("button", { type: "button", className: "link" }, text); b.addEventListener("click", run); return b; };

  const saveNext = el("button", { type: "button" }, "Lưu và mở nơi tiếp theo");
  saveNext.addEventListener("click", () => save(true));
  const form = el("form", {},
    el("section", {}, el("h3", {}, "Gọi điện"),
      el("div", { className: "row" }, el("label", {}, "Số điện thoại", phone), ...results),
      priceBox, el("div", { className: "row" }, more),
      el("div", { className: "row" }, el("label", { className: "grow" }, "Ghi chú", callNote))),
    el("section", {}, el("h3", {}, "Thông tin hiện trên web"), ...fields.map(([, c]) => c.node),
      el("div", { className: "row" }, el("label", {}, "Căn cứ cho thông tin vừa sửa", basis))),
    el("section", {}, el("h3", {}, "Nhận định sau khi đọc review trên Google Maps"),
      el("div", { className: "row" }, el("label", {}, "Review", verdict), el("label", { className: "grow" }, "Ghi chú", note)),
      el("p", { className: "soft" }, "Dấu hiệu seeding: nhiều review 5 sao dồn vào vài ngày, câu chữ giống nhau, người viết chỉ có 1–2 review. Không chép nội dung review."),
      el("div", { className: "row flags" }, ...Object.entries(flags).map(([f, select]) => el("label", {}, LABELS[f], select))),
      confirmFlag && el("div", { className: "row" }, el("label", {}, confirmFlag, "Tôi đã xét, cờ mạo hiểm này đúng"))),
    pick.node,
    el("div", { className: "save" }, el("button", { className: "main" }, "Lưu"), saveNext, error));
  form.addEventListener("submit", (e) => { e.preventDefault(); save(false); });
  form.addEventListener("input", () => { state.dirty = true; });

  const status = place.closed ? "Đã đóng cửa, không hiện trên web" : place.private ? "Ít người biết, không hiện trên web" : place.suggest ? "Được tự xếp vào lịch" : `Không tự xếp: ${place.why_not}`;
  $("#detail").replaceChildren(
    el("div", { className: "title" }, el("h2", {}, place.name), link(place.maps, "Mở Google Maps")),
    el("p", { className: "soft" }, `${KINDS[place.kind]}, ${place.source_count} nguồn độc lập. ${status}.`),
    place.recheck.length ? el("p", { className: "notice" }, `Cần xem lại: ${place.recheck.join("; ")}.`) : "",
    form,
    el("section", {}, el("h3", {}, "Giá đã có"), place.prices.length ? el("ul", { className: "lines" }, ...place.prices.map((p) => el("li", {},
      `${p.item}: ${range(p)}, ${UNITS[p.unit]}, ${DAYS[p.day_type]}. `, el("span", { className: "soft" }, `${p.domain ?? BASES[p.origin] ?? p.origin}, ${date(p.observed_on)} `),
      p.origin === "phone" && small("Xóa", () => act("delete", { type: "price", id: p.id }, "Đã xóa mức giá."))))) : el("p", { className: "soft" }, "Chưa có giá.")),
    el("section", {}, el("h3", {}, "Bài viết nhắc tới"), el("ul", { className: "lines" }, ...place.sources.map((s) => el("li", {},
      link(s.url, s.title), el("span", { className: "soft" }, ` ${s.domain}, ${date(s.published_on)}${s.counted ? "" : ", không tính là nguồn"}`), s.quote && el("p", { className: "soft" }, `“${s.quote}”`))))),
    el("section", {}, el("h3", {}, "Lịch sử"), place.calls.length || place.history.length ? el("ul", { className: "lines" },
      ...place.calls.map((c) => el("li", {}, `${date(c.called_on)}: gọi điện, ${!c.reached ? "không gọi được" : c.still_open === null ? "gọi được" : c.still_open ? "còn mở" : "đã đóng hẳn"}${c.note ? `. ${c.note}` : ""} `,
        small("Xóa", () => { if (confirm("Xóa cuộc gọi này khỏi lịch sử?")) act("delete", { type: "call", id: c.id }, "Đã xóa cuộc gọi."); }))),
      ...place.history.map((h) => el("li", {}, `${date(h.on)}: ${LABELS[h.field] ?? h.field}, ${show(h.field, h.value)} `, el("span", { className: "soft" }, `(căn cứ: ${BASES[h.basis]}${h.note ? `; ${h.note}` : ""}) `),
        h.latest && small("Hoàn tác", () => act("undo", { field: h.field }, `Đã hoàn tác ${(LABELS[h.field] ?? h.field).toLowerCase()}.`))))) : el("p", { className: "soft" }, "Chưa có ai xác nhận gì.")));
}

async function refreshList() {
  await loadWork();
  if (state.queue !== "merges" && !$("#search").value.trim()) paintList(state.work.lists[state.queue], QUEUES[state.queue][1], "Không còn việc nào ở mục này.");
}

// --- suspected duplicates ---

function paintMerges(items) {
  state.open = null;
  state.dirty = false;
  opening++;
  const answer = async (item, body) => {
    try {
      const { waiting } = await api(`${state.city}/merges/${item.id}`, body);
      toast(body.place_id === null ? "Đã tạo nơi mới." : "Đã gộp.");
      paintMerges(waiting);
      await loadWork();
    } catch (e) { report(e); }
  };
  const act = (item, text, body, main) => { const b = el("button", { type: "button", className: main ? "main" : "" }, text); b.addEventListener("click", () => answer(item, body)); return b; };
  $("#detail").replaceChildren(...(items.length ? items.map((item) => el("section", {},
    el("h3", {}, item.name),
    el("p", {}, `${KINDS[item.kind]}, ${item.address ?? "bài không ghi địa chỉ"}${item.opening_hours ? `, ${item.opening_hours}` : ""}`),
    el("p", { className: "soft" }, item.quote && `“${item.quote}” `, link(item.url, "Mở bài viết"), ` ${date(item.published_on)}`),
    el("div", { className: "cards" }, ...item.candidates.map((p) => el("div", { className: "card" }, el("strong", {}, p.name),
      el("p", {}, `${KINDS[p.kind]}, ${p.address ?? "chưa có địa chỉ"}`), el("p", { className: "soft" }, `${p.opening_hours ?? "chưa có giờ"}, ${p.mentions} bài nhắc tới`),
      act(item, "Là nơi này", { place_id: p.id }, true)))),
    act(item, "Là nơi khác, tạo mới", { place_id: null }))) : [el("p", { className: "empty" }, "Không có nơi nào nghi trùng.")]));
}

// --- start ---

let searchTimer;
$("#search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = e.target.value.trim();
    try {
      if (!q) return await refreshList();
      const found = await api(`${state.city}/search?q=${encodeURIComponent(q)}`);
      if (e.target.value.trim() === q) paintList(found, `Kết quả cho “${q}”, gồm cả nơi đã đóng hoặc bị loại.`, "Không tìm thấy nơi nào.");
    } catch (err) { report(err); }
  }, 250);
});
$("#city").addEventListener("change", (e) => {
  if (!mayLeave()) { e.target.value = state.city; return; }
  state.city = e.target.value;
  state.open = null;
  state.dirty = false;
  opening++;
  $("#search").value = "";
  $("#detail").replaceChildren(el("p", { className: "empty" }, "Chọn một nơi trong danh sách để bắt đầu."));
  choose(state.queue).catch(report);
});
addEventListener("beforeunload", (e) => { if (state.dirty) e.preventDefault(); });

try {
  const cities = await api("cities");
  $("#city").replaceChildren(...cities.map((c) => el("option", { value: c.id }, c.name)));
  state.city = cities[0].id;
  await choose("call");
} catch (e) {
  $("#detail").replaceChildren(el("p", { className: "error" }, e.message));
}
