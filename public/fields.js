// Select, time and date controls in the site's style. The native fields stay in the form and hold the values;
// if JavaScript fails, they still work.

import { formatDate, formatShortDate, lang, monthName, tr } from "./i18n.js";

const node = (tag, props = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in n ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...children);
  return n;
};
const pad = (n) => String(n).padStart(2, "0");
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${pad(i >> 1)}:${i % 2 ? "30" : "00"}`);

// Dates use UTC so they do not shift on devices in other time zones.
const parse = (iso) => new Date(`${iso}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (text, n) => { const d = parse(text); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const addMonths = (text, n) => {
  const d = parse(text), day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return iso(d);
};
/** Cells of one month, weeks starting on Monday; null is a blank cell before the 1st. */
export function monthCells(text) {
  const first = parse(`${text.slice(0, 7)}-01`);
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return [...Array((first.getUTCDay() + 6) % 7).fill(null), ...Array.from({ length: count }, (_, i) => `${text.slice(0, 7)}-${pad(i + 1)}`)];
}
const WEEKDAYS = ["Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy", "Chủ nhật"];
const SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const monthTitle = (month) => { const name = monthName(month); return `${name[0].toUpperCase()}${name.slice(1)}${lang === "en" ? "" : ","} ${month.slice(0, 4)}`; };
const weekday = (text) => (parse(text).getUTCDay() + 6) % 7;

let open = null; // {button, panel, close}
function closePanel(focus = false) {
  if (!open) return;
  const { button, panel } = open;
  open = null;
  panel.remove();
  button.setAttribute("aria-expanded", "false");
  button.removeAttribute("aria-activedescendant");
  if (focus) button.focus();
}
function showPanel(button, panel) {
  closePanel();
  document.body.append(panel);
  open = { button, panel };
  button.setAttribute("aria-expanded", "true");
  const box = button.closest("label").getBoundingClientRect();
  const width = Math.min(Math.max(box.width, panel.offsetWidth), document.documentElement.clientWidth - 16);
  panel.style.width = `${width}px`;
  const below = innerHeight - box.bottom;
  if (panel.classList.contains("list") && below > 220) panel.style.maxHeight = `min(19rem, ${below - 14}px)`; // open downwards when there is room and scroll inside
  const tall = panel.offsetHeight + 12;
  const up = below < tall && box.top > below;
  panel.style.left = `${Math.max(8, Math.min(box.left, document.documentElement.clientWidth - width - 8)) + scrollX}px`;
  panel.style.top = `${(up ? Math.max(8, box.top - tall + 6) : box.bottom + 6) + scrollY}px`;
}
document.addEventListener("pointerdown", (e) => { if (open && !open.panel.contains(e.target) && !open.button.closest("label").contains(e.target)) closePanel(); });
addEventListener("resize", () => closePanel());

function setValue(field, value) {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

const selectText = (select) => {
  const chosen = [...select.selectedOptions];
  return chosen.length > 2 ? tr("{n} khu vực", { n: chosen.length }) : chosen.map((o) => o.textContent).join(", ") || select.options[0]?.textContent || "";
};

let count = 0;
/** Hides the native field and puts a button in its place. */
function replace(field, popup, text) {
  const label = field.closest("label"), name = label.firstChild.textContent.trim();
  const button = node("button", { type: "button", className: "pick", "aria-haspopup": popup, "aria-expanded": "false" });
  field.before(button);
  field.classList.add("native");
  field.tabIndex = -1;
  field.setAttribute("aria-hidden", "true");
  const paint = () => { button.textContent = text(); button.setAttribute("aria-label", `${name}: ${text()}`); };
  field.addEventListener("change", paint);
  paint();
  return { button, name, paint };
}

/** A native select with "multiple" lets several rows be ticked while the list stays open; its first option, with no value, means all. */
function listField(field, options, text) {
  const { button, name, paint } = replace(field, "listbox", text);
  button.setAttribute("role", "combobox");
  const id = `list-${++count}`;
  let active = 0, typed = "", typedAt = 0;
  const isOpen = () => open?.button === button;
  const mark = (i) => {
    const rows = open.panel.children;
    rows[active]?.classList.remove("active");
    active = Math.max(0, Math.min(rows.length - 1, i));
    rows[active].classList.add("active");
    rows[active].scrollIntoView({ block: "nearest" });
    button.setAttribute("aria-activedescendant", rows[active].id);
  };
  const isChosen = (value) => (!field.multiple ? value === field.value : value ? [...field.selectedOptions].some((o) => o.value === value) : !field.selectedOptions[0]?.value);
  const choose = (i) => {
    const [value] = options()[i];
    if (field.multiple) return tick(value);
    closePanel(true);
    if (value !== field.value) setValue(field, value);
  };
  const tick = (value) => {
    for (const o of field.options) o.selected = value && o.value ? (o.value === value) !== o.selected : false;
    field.dispatchEvent(new Event("change", { bubbles: true }));
    if (!value) return closePanel(true);
    options().forEach(([v], i) => open.panel.children[i].setAttribute("aria-selected", String(isChosen(v))));
  };
  const show = () => {
    const all = options();
    const panel = node("ul", { id, className: `panel list${field.multiple ? " multiple" : ""}`, role: "listbox", "aria-label": name, "aria-multiselectable": String(!!field.multiple) }, ...all.map(([value, label], i) => {
      const row = node("li", { id: `${id}-${i}`, role: "option", "aria-selected": String(isChosen(value)) }, label);
      row.addEventListener("click", () => choose(i));
      row.addEventListener("pointermove", () => { if (active !== i) mark(i); });
      return row;
    }));
    panel.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") e.preventDefault(); }); // keep focus on the button
    panel.addEventListener("mousedown", (e) => e.preventDefault()); // the same after a tap
    showPanel(button, panel);
    button.setAttribute("aria-controls", id);
    // Odd values from a link, such as 06:40, are not in the list: start at the next option.
    const at = all.findIndex(([v]) => isChosen(v)), next = all.findIndex(([v]) => v > field.value);
    mark(at >= 0 ? at : Math.max(0, next));
    if (panel.scrollHeight > panel.clientHeight) panel.scrollTop = panel.children[active].offsetTop - panel.clientHeight / 3;
  };
  button.addEventListener("click", () => (isOpen() ? closePanel() : show()));
  button.addEventListener("blur", () => { if (isOpen()) closePanel(); });
  button.addEventListener("keydown", (e) => {
    if (!isOpen()) { if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); show(); } return; }
    const move = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: options().length - 1, PageDown: active + 6, PageUp: active - 6 }[e.key];
    if (move !== undefined) { e.preventDefault(); mark(move); }
    else if (e.key === "Enter" || (e.key === " " && !typed)) { e.preventDefault(); choose(active); }
    else if (e.key === "Escape") { e.preventDefault(); closePanel(); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      typed = e.timeStamp - typedAt > 800 ? e.key : typed + e.key;
      typedAt = e.timeStamp;
      const hit = options().findIndex(([, label]) => label.toLowerCase().startsWith(typed.toLowerCase()));
      if (hit >= 0) mark(hit);
    }
    if (e.key.length !== 1) typed = "";
  });
  return paint;
}

/** limits(): {min, max} as "2026-12-24"; span(): [from, to], used to highlight the trip days. */
function dateField(field, limits, span) {
  const { button, name, paint } = replace(field, "dialog", () => (field.value ? `${tr(SHORT[weekday(field.value)])}, ${formatShortDate(field.value)}` : tr("Chọn ngày")));
  const show = () => {
    const { min, max } = limits();
    const clamp = (d) => (d < min ? min : max && d > max ? max : d);
    let at = clamp(field.value || min);
    const panel = node("div", { className: "panel calendar", role: "dialog", "aria-label": name });
    const draw = (focus) => {
      const [from, to] = span();
      const month = at.slice(0, 7);
      const go = (n, label, sign) => {
        const target = clamp(addMonths(at, n)), b = node("button", { type: "button", "aria-label": label, disabled: target.slice(0, 7) === month }, sign);
        b.addEventListener("click", () => { at = target; draw(); panel.querySelector(n < 0 ? ".head-row button:not(:disabled)" : ".head-row button:last-child:not(:disabled)")?.focus(); if (!panel.contains(document.activeElement)) panel.querySelector("[tabindex='0']").focus(); });
        return b;
      };
      const days = monthCells(at).map((d) => {
        if (!d) return node("span");
        const b = node("button", { type: "button", disabled: d !== clamp(d), tabIndex: d === at ? 0 : -1, "aria-label": `${tr(WEEKDAYS[weekday(d)])} ${formatDate(d)}` }, String(Number(d.slice(8))));
        b.dataset.date = d;
        if (d > from && d < to) b.classList.add("within");
        if (d === from || d === to) b.classList.add("end");
        if (d === field.value) b.setAttribute("aria-current", "date");
        b.addEventListener("click", () => { closePanel(true); if (d !== field.value) setValue(field, d); });
        return b;
      });
      panel.replaceChildren(
        node("div", { className: "head-row" }, go(-1, tr("Tháng trước"), "‹"), node("strong", { "aria-live": "polite" }, monthTitle(month)), go(1, tr("Tháng sau"), "›")),
        node("div", { className: "week", "aria-hidden": "true" }, ...SHORT.map((d) => node("span", {}, tr(d)))),
        node("div", { className: "days" }, ...days));
      if (focus) panel.querySelector(`[data-date="${at}"]`).focus();
    };
    panel.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); return closePanel(true); }
      if (!e.target.dataset.date) return;
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday(at), End: 6 - weekday(at) }[e.key];
      const month = { PageUp: -1, PageDown: 1 }[e.key];
      if (step === undefined && !month) return;
      e.preventDefault();
      at = clamp(month ? addMonths(at, month) : addDays(at, step));
      draw(true);
    });
    panel.addEventListener("focusout", (e) => { if (e.relatedTarget && !panel.contains(e.relatedTarget) && open?.panel === panel) closePanel(); });
    draw();
    showPanel(button, panel);
    panel.querySelector(`[data-date="${at}"]`).focus({ preventScroll: true });
  };
  button.addEventListener("click", () => (open?.button === button ? closePanel() : show()));
  return paint;
}

function numberField(field) {
  const name = field.closest("label").firstChild.textContent.trim().toLowerCase();
  const step = (n, sign, label) => {
    const b = node("button", { type: "button", "aria-label": tr(label, { name }) }, sign);
    b.addEventListener("click", () => setValue(field, String(Math.max(Number(field.min), Math.min(Number(field.max), (Number(field.value) || 0) + n)))));
    return b;
  };
  const row = node("span", { className: "stepper" }), minus = step(-1, "−", "Bớt {name}"), plus = step(1, "+", "Thêm {name}");
  field.before(row);
  row.append(field, minus, plus);
  const paint = () => { minus.disabled = Number(field.value) <= Number(field.min); plus.disabled = Number(field.value) >= Number(field.max); };
  field.addEventListener("input", paint);
  paint();
  return paint;
}

/** Replaces every field of the form. The "to" date is optional. maxDays: longest trip. Returns a repaint function to call after setting values from code. */
export function enhance(form, { today, maxDays }) {
  const { from, to } = form.elements;
  if (to) from.addEventListener("change", () => {
    if (from.value && !(to.value > from.value && to.value <= addDays(from.value, maxDays - 1))) setValue(to, addDays(from.value, Math.min(2, maxDays - 1)));
  });
  const span = () => [from.value, to?.value ?? from.value];
  const paints = [
    ...[...form.querySelectorAll("select")].map((s) => listField(s, () => [...s.options].map((o) => [o.value, o.textContent]), () => selectText(s))),
    ...[...form.querySelectorAll("input[type=time]")].map((t) => listField(t, () => HALF_HOURS.map((h) => [h, h]), () => t.value || tr("Chọn giờ"))),
    dateField(from, () => ({ min: today }), span),
    ...(to ? [dateField(to, () => ({ min: addDays(from.value, 1), max: addDays(from.value, maxDays - 1) }), span)] : []),
    ...[...form.querySelectorAll("input[type=number]")].map(numberField),
  ];
  return () => paints.forEach((paint) => paint());
}
