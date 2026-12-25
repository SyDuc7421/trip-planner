// Feedback form. The site has no server: it opens a new GitHub issue with the text filled in, and the visitor sends it there.

import { lang, tr } from "./i18n.js";
import { button, cityId, el } from "./page.js";

const ISSUES = "https://github.com/SyDuc7421/trip-planner/issues/new";
const KINDS = ["Góp ý", "Báo lỗi", "Sai thông tin địa điểm"];
const MAX = 800; // Vietnamese letters take up to 9 characters in a link, and GitHub refuses links over about 8,000

/** Only the text, the page and the language are included; never the plan. */
export function issueUrl(kind, text, page) {
  const first = text.trim().split("\n")[0];
  const title = `[${kind}] ${first.length > 60 ? `${first.slice(0, 60)}…` : first}`;
  return `${ISSUES}?${new URLSearchParams({ title, body: `${text.trim()}\n\n---\n${page}` })}`;
}

export function feedback() {
  const text = el("textarea", { name: "text", rows: 4, maxLength: MAX, required: true, placeholder: tr("Bạn muốn app tốt hơn ở chỗ nào?") });
  const status = el("p", { role: "status", className: "meta" });
  const kindOf = () => new FormData(form).get("kind");
  const form = el("form", {},
    el("fieldset", { className: "tags" }, el("legend", {}, tr("Loại phản hồi")), el("div", {}, KINDS.map((k, i) => el("label", {}, el("input", { type: "radio", name: "kind", value: k, checked: i === 0 }), el("span", {}, tr(k)))))),
    el("label", {}, tr("Nội dung"), text),
    el("div", { className: "do" }, el("button", { className: "send" }, tr("Gửi qua GitHub")), button(tr("Chép nội dung"), async () => {
      if (!form.reportValidity()) return;
      try { await navigator.clipboard.writeText(`[${tr(kindOf())}] ${text.value.trim()}`); status.textContent = tr("Đã chép nội dung phản hồi."); }
      catch { status.textContent = tr("Trình duyệt không cho chép. Bôi đen nội dung rồi chép tay."); }
    })),
    status);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!text.value.trim()) return;
    open(issueUrl(tr(kindOf()), text.value, `${location.pathname}?city=${cityId}, ${lang}`), "_blank", "noopener");
    status.textContent = tr("Đã mở GitHub ở tab mới. Bấm nút tạo issue ở đó để gửi.");
  });
  return el("section", { id: "feedback", className: "wrap" }, el("h2", {}, tr("Góp ý cho app")),
    el("p", { className: "meta" }, tr("Phản hồi hiện công khai trên GitHub và cần tài khoản GitHub để gửi. Đừng ghi thông tin cá nhân.")), form);
}
