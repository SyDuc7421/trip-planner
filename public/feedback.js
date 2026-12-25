// Feedback form. It posts to the Vercel Function in api/feedback.js, which saves the message to a private store.

import { lang, tr } from "./i18n.js";
import { button, cityId, el } from "./page.js";

const KINDS = { idea: "Góp ý", bug: "Báo lỗi", place: "Sai thông tin địa điểm" };
const MAX = 2000; // same as in api/_receive.js

/** Puts the form next to the footer: on the right on wide screens, above it on phones. */
export function addFeedback(footer) {
  const box = el("div", { className: "bottom wrap" });
  footer.replaceWith(box);
  box.append(feedback(), footer);
}

function feedback() {
  const text = el("textarea", { name: "text", rows: 4, maxLength: MAX, required: true, placeholder: tr("Bạn muốn app tốt hơn ở chỗ nào?") });
  const trap = el("input", { name: "website", tabIndex: -1, autocomplete: "off" }); // hidden; only bots fill it in
  const status = el("p", { role: "status", className: "meta" }), send = el("button", { className: "send" }, tr("Gửi góp ý"));
  const kindOf = () => new FormData(form).get("kind");
  const form = el("form", {},
    el("fieldset", { className: "tags" }, el("legend", {}, tr("Loại phản hồi")), el("div", {}, Object.entries(KINDS).map(([value, label], i) => el("label", {}, el("input", { type: "radio", name: "kind", value, checked: i === 0 }), el("span", {}, tr(label)))))),
    el("label", {}, tr("Nội dung"), text),
    el("div", { hidden: true }, trap),
    el("div", { className: "do" }, send, button(tr("Chép nội dung"), async () => {
      if (!form.reportValidity()) return;
      try { await navigator.clipboard.writeText(`[${tr(KINDS[kindOf()])}] ${text.value.trim()}`); status.textContent = tr("Đã chép nội dung phản hồi."); }
      catch { status.textContent = tr("Trình duyệt không cho chép. Bôi đen nội dung rồi chép tay."); }
    })),
    status);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!text.value.trim() || send.disabled) return;
    send.disabled = true;
    status.textContent = tr("Đang gửi…");
    try {
      const res = await fetch("api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ kind: kindOf(), text: text.value.trim(), city: cityId, lang, website: trap.value }),
      });
      if (!res.ok) throw new Error(`feedback: ${res.status}`);
      text.value = "";
      status.textContent = tr("Đã gửi. Cảm ơn bạn!");
    } catch (error) {
      console.warn(error);
      status.textContent = tr("Chưa gửi được. Nội dung vẫn còn ở trên, bạn thử lại sau nhé.");
    }
    send.disabled = false;
  });
  return el("section", { id: "feedback" }, el("h2", {}, tr("Góp ý cho app")),
    el("p", { className: "meta" }, tr("Chỉ người làm app đọc được. App gửi nội dung bạn viết, tên thành phố và ngôn ngữ đang xem, không gửi lịch của bạn.")), form);
}
