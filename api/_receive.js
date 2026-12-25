// Checks one feedback message and saves it. The underscore keeps Vercel from serving this file as a function.
// Only the text, its kind, the city and the language are kept: no IP address and no browser details.

const KINDS = ["idea", "bug", "place"];
const MAX_TEXT = 2000; // same as in public/feedback.js
const MAX_BYTES = 16_000;

const reply = (status) => Response.json({ ok: status === 200 }, { status, headers: { "Cache-Control": "no-store" } });
/** A short id such as "dalat", or null. */
const id = (value) => (typeof value === "string" && /^[a-z]{2,20}$/.test(value) ? value : null);

/** Browsers name the calling site in Origin, so other sites cannot post through their visitors. */
function sameSite(request) {
  try { return new URL(request.headers.get("origin")).host === request.headers.get("host"); } catch { return false; }
}

/** save(path, text) stores one file. */
export async function receive(request, save, now = new Date()) {
  if (!sameSite(request)) return reply(403);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return reply(413);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return reply(413);
    body = JSON.parse(raw);
  } catch { return reply(400); }
  if (body?.website) return reply(200); // hidden field that only bots fill in: look successful, save nothing
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_TEXT || !KINDS.includes(body.kind)) return reply(400);
  const at = now.toISOString();
  try {
    await save(`feedback/${at.slice(0, 10)}/${at.slice(11, 19).replaceAll(":", "")}-${body.kind}.json`, JSON.stringify({ at, kind: body.kind, city: id(body.city), lang: id(body.lang), text }, null, 2));
    return reply(200);
  } catch (e) {
    console.error("feedback not saved:", e?.message); // never log the text
    return reply(503);
  }
}
