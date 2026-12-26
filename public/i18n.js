// Interface language. The Vietnamese text in the code is the key; en.js holds the English version.
// Place data stays Vietnamese, because the planner matches on it. Translate only when displaying.

let words = null; // null: Vietnamese, no lookup needed
export let lang = "vi";

/** Loads the dictionary. Call before anything is drawn. */
export async function setLang(code) {
  words = code === "en" ? (await import("./en.js")).default : null;
  lang = words ? "en" : "vi";
}

/** Translates a text and fills in {name} from values. Text without a translation is returned as it is. */
export function tr(text, values = {}) {
  const found = words && Object.hasOwn(words, text) ? words[text] : text;
  return typeof found === "function" ? found(values) : found.replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(values, k) ? String(values[k]) : all));
}

/** The language in the link wins, then the one chosen earlier on this device. */
export const pickLang = (inLink, stored) => [inLink, stored].find((x) => x === "vi" || x === "en") ?? "vi";

export const formatNumber = (n, digits = 0) =>
  n.toLocaleString(lang === "en" ? "en-US" : "vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits });

// English dates spell out the month, since 05/01 reads differently in the UK and the US.
const english = (iso, options) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
export const formatDate = (iso) => (lang === "en" ? english(iso, { day: "numeric", month: "short", year: "numeric" }) : iso.split("-").reverse().join("/"));
export const formatShortDate = (iso) => (lang === "en" ? english(iso, { day: "numeric", month: "short" }) : iso.slice(5, 10).split("-").reverse().join("/"));
export const monthName = (iso) => (lang === "en" ? english(`${iso.slice(0, 7)}-01`, { month: "long" }) : `tháng ${Number(iso.slice(5, 7))}`);

/** Translates the text already in the HTML page. */
export function translatePage(root) {
  if (!words) return;
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode, text = node.data.trim();
    if (text) node.data = node.data.replace(text, () => tr(text));
  }
  for (const name of ["aria-label", "placeholder"]) {
    for (const node of root.querySelectorAll(`[${name}]`)) node.setAttribute(name, tr(node.getAttribute(name)));
  }
}

const DAYS = { T2: "Mon", T3: "Tue", T4: "Wed", T5: "Thu", T6: "Fri", T7: "Sat", CN: "Sun" };
/** "T2–T6: 08:00–17:00, T7–CN: đóng cửa" in English; null for hours written any other way. */
export const weekInEnglish = (text) => (/^(T[2-7]|CN)(–(T[2-7]|CN))?: /.test(text) ? text.replace(/T[2-7]|CN/g, (d) => DAYS[d]).replaceAll("đóng cửa", "closed") : null);
