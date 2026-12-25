// Dragging stops within and between days. Mouse: grab the whole row. Touch: grab the handle, so the page still scrolls.
// Rows are .movable elements with data-key inside .day elements with data-day; rows with data-fixed stay on their own day.

const START = 6; // px before a press counts as a drag, so clicks still work
const EDGE = 90; // px from the top or bottom of the window where the page starts scrolling

/** move(key, day, before): before is the key of the row after the drop position, or null for the end of the day. */
export function enableDrag(root, move) {
  let drag = null;

  root.addEventListener("pointerdown", (e) => {
    const row = e.target.closest(".movable");
    if (drag || !row || e.button !== 0 || !(e.pointerType === "mouse" || e.target.closest(".grip"))) return;
    drag = { row, pointer: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, marker: null };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", cancel);
    addEventListener("keydown", onKey, true);
  });
  root.addEventListener("dragstart", (e) => e.preventDefault());

  function onMove(e) {
    if (e.pointerId !== drag.pointer) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.marker) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < START) return;
      begin();
    }
    place();
  }

  function begin() {
    const { row } = drag, box = row.getBoundingClientRect();
    drag.ghost = row.cloneNode(true);
    drag.ghost.className += " ghost";
    drag.ghost.setAttribute("aria-hidden", "true");
    drag.ghost.style.width = `${box.width}px`;
    drag.dx = drag.startX - box.left; drag.dy = drag.startY - box.top;
    drag.marker = document.createElement("li");
    drag.marker.className = "drop";
    document.body.append(drag.ghost);
    document.body.classList.add("is-dragging");
    row.classList.add("lifted");
    drag.frame = requestAnimationFrame(scroll);
  }

  function place() {
    const { x, y, row, ghost, marker } = drag;
    ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px)`;
    const day = document.elementFromPoint(x, y)?.closest(".day");
    if (!day || !root.contains(day)) return; // outside: keep the last position
    if (row.dataset.fixed && day !== row.closest(".day")) return;
    const next = [...day.querySelectorAll(".stop")].find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
    const list = day.querySelector("ol");
    if (marker.parentNode !== list || marker.nextElementSibling !== (next ?? null)) list.insertBefore(marker, next ?? null);
  }

  function scroll() {
    if (!drag?.marker) return;
    const over = drag.y < EDGE ? drag.y - EDGE : drag.y > innerHeight - EDGE ? drag.y - innerHeight + EDGE : 0;
    if (over) { scrollBy({ top: over / 6, behavior: "instant" }); place(); }
    drag.frame = requestAnimationFrame(scroll);
  }

  function onUp(e) {
    if (e.pointerId !== drag.pointer) return;
    const { row, marker } = drag;
    const drop = marker?.isConnected ? { day: Number(marker.closest(".day").dataset.day), before: marker.nextElementSibling?.dataset.key ?? null } : null;
    if (marker) {
      // The click that follows a drag must not open the stop.
      const stop = (c) => { c.stopPropagation(); c.preventDefault(); };
      addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", stop, { capture: true }));
    }
    cancel();
    if (drop) move(row.dataset.key, drop.day, drop.before);
  }

  function onKey(e) { if (e.key === "Escape" && drag.marker) { e.preventDefault(); e.stopPropagation(); cancel(); } }

  function cancel() {
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    drag.ghost?.remove();
    drag.marker?.remove();
    drag.row.classList.remove("lifted");
    document.body.classList.remove("is-dragging");
    drag = null;
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointercancel", cancel);
    removeEventListener("keydown", onKey, true);
  }
}
