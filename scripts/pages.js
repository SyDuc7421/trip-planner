// Writes the static guide pages, sitemap.xml and robots.txt, so search engines can read plans and places without JavaScript.
// Run `npm run pages` after changing the data, the planner or this file; tests/web/pages.test.js fails when the files are out of date.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

globalThis.location ??= { search: "" }; // page.js reads it when loaded
const { formatDate, formatNumber, monthName, setLang, tr } = await import("../public/i18n.js");
const { cap, hoursText, pickTexts, range, ticketPrice } = await import("../public/page.js");
const { buildPlan, checkPlan, costOf, prepare, toClock, wellSourced } = await import("../public/planner.js");
const { CITIES } = await import("../public/cities/index.js");
const { ICONS } = await import("../public/icons.js");

/** The public address. When the site gets its own domain, change it here and in the head of index.html and find.html. */
export const SITE = "https://trip-planner-vietnam.vercel.app";
const PUBLIC = new URL("../public/", import.meta.url);
// Only cities with itineraries have pages here.
const SLUGS = { dalat: "da-lat", nhatrang: "nha-trang" };
const LENGTHS = [2, 3, 4];
const LANGS = ["vi", "en"];

/** A fixed date, so the pages only change when the data does. No date or weekday is shown. */
const sample = (days) => ({
  from: "2027-03-02", to: `2027-03-0${1 + days}`, arrive: "07:00", leave: "17:00", people: 2, budget: 0, tripCost: 0, roomCost: 0, style: "balanced", origin: "hcm",
  transport: "motorbike", room: "homestay", area: "center", diet: "any", pace: "normal", rare: "0", friend: false, earlyOut: false, likes: [], avoids: [],
});

export const cityPath = (id, lang) => `${lang === "en" ? "/en" : ""}/${SLUGS[id]}`;
export const planPath = (id, days, lang) => `${cityPath(id, lang)}/${lang === "en" ? `${days}-day-itinerary` : `lich-trinh-${days}-ngay-${days - 1}-dem`}`;

const TEXT = {
  vi: {
    home: "Lên lịch du lịch", guide: (c) => `Du lịch ${c} tự túc`, plan: (c, d) => `Lịch trình ${c} ${d} ngày ${d - 1} đêm`,
    guideTitle: (c) => `Du lịch ${c} tự túc: đi đâu, ăn gì, tháng nào ít mưa`,
    guideDescription: (c, n) => `${n} địa điểm ở ${c} được từ 3 nguồn độc lập nhắc đến: chỗ đi chơi, quán ăn, cà phê, kèm giờ mở cửa, giá vé và lịch trình mẫu 2 đến 4 ngày.`,
    planTitle: (c, d) => `Lịch trình ${c} ${d} ngày ${d - 1} đêm tự túc, có chi phí`,
    planDescription: (c, d, cost, names) => `Lịch trình ${c} ${d} ngày ${d - 1} đêm theo từng giờ: ${names}. Chi phí khoảng ${cost} mỗi người, có ghi nguồn giá.`,
    guideIntro: (n) => `Danh sách này chỉ gồm ${n} nơi được ít nhất 3 trang độc lập nhắc đến. Nhiều nguồn không có nghĩa là ngon hay đẹp, chỉ là khó do một bên tự quảng cáo.`,
    planIntro: (cost) => `Lịch mẫu cho 2 người đi xe khách từ TP.HCM, thuê xe máy, ở homestay khu trung tâm. Chi phí khoảng ${cost} mỗi người.`,
    open: "Tự xếp lịch theo ngày của bạn", openPlan: "Xếp lịch theo ngày của bạn", plans: "Lịch trình mẫu", days: (d) => `${d} ngày ${d - 1} đêm`, day: (n) => `Ngày ${n}`,
    kinds: { sight: "Chỗ đi chơi", food: "Quán ăn", cafe: "Quán cà phê" }, sources: (n) => `${n} nguồn`, free: "miễn phí", travel: (n) => `đi khoảng ${n} phút`, hours: "Mở cửa",
    rain: "Tháng nào ít mưa", rainNote: "Tỉ lệ ngày có mưa từ 1 mm trong 10 năm 2016–2025, tính từ dữ liệu Open-Meteo.", month: "Tháng", parts: ["Sáng", "Chiều", "Tối"],
    driest: (list) => `Buổi chiều ít mưa nhất: ${list}.`, cost: "Chi phí mỗi người", total: "Tổng, gồm 10% dự phòng", missing: (list) => `Chưa gồm mua sắm${list ? `, ${list}` : ""}.`,
    million: ({ low, high }) => `${formatNumber(low / 1e6, 1)}–${formatNumber(high / 1e6, 1)} triệu đồng`, item: "Khoản", amount: "Số tiền", other: "Xem thêm", all: (c) => `Tất cả địa điểm ở ${c}`,
    checkin: "Nhận phòng, cất đồ", checkout: "Trả phòng", rest: "Nghỉ ngơi", language: "Ngôn ngữ", cities: "Thành phố", crumbs: "Vị trí trang",
    footer: (date) => `Dữ liệu ghi ngày ${date}. Lịch và giá chỉ để tham khảo; kiểm tra giờ mở cửa và giá trước khi đến.`, photo: "Ảnh", find: "Tìm một chỗ còn mở",
  },
  en: {
    home: "Trip planner", guide: (c) => `${c} travel guide`, plan: (c, d) => `${c} ${d}-day itinerary`,
    guideTitle: (c) => `${c} travel guide: what to see, where to eat, driest months`,
    guideDescription: (c, n) => `${n} places in ${c} mentioned by at least 3 independent sources: sights, local food and cafes, with opening hours, ticket prices and sample 2 to 4 day itineraries.`,
    planTitle: (c, d) => `${c} ${d}-day itinerary with times and costs`,
    planDescription: (c, d, cost, names) => `An hour-by-hour ${d}-day ${c} itinerary: ${names}. About ${cost} per person, with price sources.`,
    guideIntro: (n) => `This list only has the ${n} places that at least 3 independent sites mention. More sources do not mean better, only that the praise is less likely to come from one paid source.`,
    planIntro: (cost) => `A sample plan for 2 people coming by bus from Ho Chi Minh City, renting a motorbike and staying in a homestay in the center. About ${cost} per person.`,
    open: "Make a plan for your dates", openPlan: "Plan it for your own dates", plans: "Sample itineraries", days: (d) => `${d} days, ${d - 1} ${d > 2 ? "nights" : "night"}`, day: (n) => `Day ${n}`,
    kinds: { sight: "Sights", food: "Where to eat", cafe: "Cafes" }, sources: (n) => `${n} sources`, free: "free", travel: (n) => `about ${n} min to get there`, hours: "Open",
    rain: "Driest months", rainNote: "Share of days with at least 1 mm of rain, 2016–2025, from Open-Meteo data.", month: "Month", parts: ["Morning", "Afternoon", "Evening"],
    driest: (list) => `Driest afternoons: ${list}.`, cost: "Cost per person", total: "Total, with 10% in reserve", missing: (list) => `Shopping${list ? `, ${list}` : ""} not included.`,
    million: ({ low, high }) => `${formatNumber(low / 1e6, 1)}–${formatNumber(high / 1e6, 1)} million VND`, item: "Item", amount: "Amount", other: "See also", all: (c) => `All places in ${c}`,
    checkin: "Check in and drop your bags", checkout: "Check out", rest: "Free time", language: "Language", cities: "Cities", crumbs: "Breadcrumb",
    footer: (date) => `Data from ${date}. Plans and prices are for reference; check opening hours and prices before you go.`, photo: "Photo", find: "Find a place open now",
  },
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const icon = (name) => `<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const symbols = (names) => `<svg hidden>${names.map((n) => `<symbol id="i-${n}" viewBox="0 0 256 256"><path d="${ICONS[n]}"/></symbol>`).join("")}</svg>`;
const kindOf = (p) => (p.kind === "food" || p.kind === "cafe" ? p.kind : "sight");
const anchor = (p) => `p${p.id}`;
const factsOf = (p, t) => [p.ticket?.free ? t.free : p.ticket ? ticketPrice(p) : null, t.sources(p.source_count)].filter(Boolean);

const pickHtml = (p) => { const { title, reason, basis } = pickTexts(p); return `<p><strong>${esc(title)}:</strong> <span lang="vi">${esc(reason)}</span></p><p class="meta">${esc(basis)}</p>`; };

function layout({ t, lang, city, path, alternates, title, description, h1, intro, cta, crumbs, body, data, exportedOn }) {
  const { theme } = city, url = SITE + path, image = `${SITE}/cities/${city.id}-og.jpg`, photo = theme.photo;
  const crumbData = { "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, at], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + at })) };
  const ld = JSON.stringify({ "@context": "https://schema.org", "@graph": [...data, crumbData] }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="${lang}" style="--pine:${theme.pine};--mist:${theme.mist};--wall:${theme.wall};--dusk:${theme.dusk}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}${alternates[l]}">`).join("\n")}
<link rel="alternate" hreflang="x-default" href="${SITE}${alternates.vi}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="${lang === "en" ? "en_US" : "vi_VN"}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${theme.dusk}">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -30 336 336"><path fill="${theme.pine}" d="${ICONS[theme.icon]}"/></svg>`)}">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-title" content="Đi đâu thế">
<link rel="preload" href="/fonts/signika-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/signika-vietnamese.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/guide.css">
<script type="application/ld+json">${ld}</script>
</head>
<body class="guide">
${symbols([...new Set([theme.icon, "food", "cafe", "night", "stay", "rest"])])}
<header class="scene">
  <picture>
    <source media="(max-width: 40rem)" srcset="/${photo.small}">
    <img src="/${photo.src}" alt="${esc(tr(city.name))}" fetchpriority="high">
  </picture>
  <div class="wrap">
    <div class="top">
      <nav aria-label="${t.cities}">${Object.entries(CITIES).map(([id, c]) => `<a href="${SLUGS[id] ? cityPath(id, lang) : `/find.html?city=${id}&amp;lang=${lang}`}"${id === city.id ? ' aria-current="true"' : ""}>${esc(tr(c.name))}</a>`).join("")}</nav>
      <nav id="langs" aria-label="${t.language}">${LANGS.map((l) => `<a href="${alternates[l]}" lang="${l}" hreflang="${l}"${l === lang ? ' aria-current="true"' : ""}>${l.toUpperCase()}</a>`).join("")}</nav>
    </div>
    <h1>${esc(h1)}</h1>
    <p>${esc(intro)}</p>
    <a class="cta" href="${esc(cta.href)}">${esc(cta.text)}</a>
  </div>
</header>
<main class="wrap">
<nav class="crumbs" aria-label="${t.crumbs}">${crumbs.map(([name, at], i) => (i === crumbs.length - 1 ? `<span aria-current="page">${esc(name)}</span>` : `<a href="${at}">${esc(name)}</a>`)).join(" › ")}</nav>
${body}
</main>
<footer class="wrap">
<p>${esc(t.footer(formatDate(exportedOn)))}</p>
<p>${t.photo}: <a href="${esc(photo.page)}" rel="noopener">${esc(`${photo.by}, ${photo.from ?? "Unsplash"}`)}</a>${photo.licence ? `, <a href="${esc(photo.licence.url)}" rel="license noopener">${esc(tr(photo.licence.name))}</a>` : ""}.</p>
</footer>
</body>
</html>
`;
}

const schemaOf = (p, city) => ({ "@type": { food: "Restaurant", cafe: "CafeOrCoffeeShop", sight: "TouristAttraction" }[kindOf(p)], name: cap(p.name), address: { "@type": "PostalAddress", ...(p.address && { streetAddress: p.address }), addressLocality: city.name, addressCountry: "VN" } });

function planLinks(id, lang, t, skip) {
  return `<ul class="plans">${LENGTHS.filter((d) => d !== skip).map((d) => `<li><a href="${planPath(id, d, lang)}">${esc(t.plan(tr(CITIES[id].name), d))}</a></li>`).join("")}</ul>`;
}

function guidePage({ id, lang, city, places, exportedOn }) {
  const t = TEXT[lang], name = tr(city.name), good = places.filter((p) => wellSourced(p) && p.area).sort((a, b) => b.source_count - a.source_count || a.id - b.id);
  const path = cityPath(id, lang), alternates = Object.fromEntries(LANGS.map((l) => [l, cityPath(id, l)]));
  const list = (kind) => `<section><h2>${t.kinds[kind]}</h2><ul class="places">${good.filter((p) => kindOf(p) === kind).map((p) => `
<li id="${anchor(p)}"><h3>${esc(cap(p.name))}</h3><p>${esc([tr(city.areas[p.area].name), ...factsOf(p, t)].join(", "))}</p>${p.opening_hours ? `<p>${t.hours}: ${esc(hoursText(p))}</p>` : ""}${p.address ? `<p>${esc(p.address)}</p>` : ""}${p.recommended ? pickHtml(p) : ""}</li>`).join("")}
</ul></section>`;
  const months = city.rain.months.map((m, i) => [monthName(`2027-${String(i + 1).padStart(2, "0")}-01`), m]);
  const driest = [...months].sort((a, b) => a[1][1] - b[1][1]).slice(0, 3).map(([m, r]) => `${m} (${r[1]}%)`).join(", ");
  const body = `<section><h2>${t.plans}</h2>${planLinks(id, lang, t)}</section>
${["sight", "food", "cafe"].map(list).join("\n")}
<section><h2>${t.rain}</h2><p>${esc(t.driest(driest))}</p>
<table><thead><tr><th scope="col">${t.month}</th>${t.parts.map((p) => `<th scope="col">${p}</th>`).join("")}</tr></thead><tbody>${months.map(([m, r]) => `<tr><th scope="row">${esc(cap(m))}</th>${r.map((n) => `<td>${n}%</td>`).join("")}</tr>`).join("")}</tbody></table>
<p class="meta">${esc(t.rainNote)}</p></section>`;
  const data = [{ "@type": "ItemList", name: t.guide(name), numberOfItems: good.length, itemListElement: good.map((p, i) => ({ "@type": "ListItem", position: i + 1, item: schemaOf(p, city) })) }];
  return { path, html: layout({ t, lang, city, path, alternates, exportedOn, title: t.guideTitle(name), description: t.guideDescription(name, good.length), h1: t.guide(name), intro: t.guideIntro(good.length),
    cta: { href: `/?city=${id}&lang=${lang}`, text: t.open }, crumbs: [[t.home, "/"], [t.guide(name), path]], body, data }) };
}

function planPage({ id, lang, city, places, exportedOn, days }) {
  const t = TEXT[lang], name = tr(city.name), input = sample(days), plan = buildPlan(input, places, city), errors = checkPlan(plan, city, input.transport);
  if (errors.length) throw new Error(`${id} ${days}: ${errors.join("; ")}`);
  const cost = costOf(input, plan, city), path = planPath(id, days, lang), alternates = Object.fromEntries(LANGS.map((l) => [l, planPath(id, days, l)]));
  const looks = (it) => (!it.place ? (it.lodging ? "stay" : "rest") : it.slot.role === "night" ? "night" : kindOf(it.place));
  const stop = (it) => {
    const p = it.place, k = looks(it), label = p ? `<a href="${cityPath(id, lang)}#${anchor(p)}">${esc(cap(p.name))}</a>` : esc(it.lodging ? t[it.lodging] : t.rest);
    const facts = p ? [...factsOf(p, t), it.travel.minutes ? t.travel(it.travel.minutes) : null].filter(Boolean).join(", ") : "";
    return `<li class="k-${k}"><span class="dot">${icon(k === "sight" ? city.theme.icon : k)}</span><div><span class="meta">${toClock(it.start)}–${toClock(it.end)}</span><span class="name">${label}</span>${facts ? `<span class="meta">${esc(facts)}</span>` : ""}${p?.address ? `<span class="meta">${esc(p.address)}</span>` : ""}</div></li>`;
  };
  const groups = new Map();
  for (const l of cost.lines) { const key = l.ticket ? "ticket" : l.id, g = groups.get(key) ?? { label: l.ticket ? tr("Vé tham quan") : l.label, low: 0, high: 0, source: l.source }; g.low += l.low; g.high += l.high; groups.set(key, g); }
  const stops = plan.flatMap((d) => d.items).filter((it) => it.place);
  const top = stops.filter((it) => kindOf(it.place) === "sight").sort((a, b) => b.place.source_count - a.place.source_count).slice(0, 4).map((it) => cap(it.place.name)).join(", ");
  const body = `<div class="itinerary">${plan.map((d, i) => `<section><h2>${t.day(i + 1)}: ${esc([...new Set(d.items.filter((it) => it.place?.area && kindOf(it.place) === "sight").map((it) => tr(city.areas[it.place.area].name)))].join(", ") || name)}</h2><ol>${d.items.filter((it) => !it.empty).map(stop).join("")}</ol></section>`).join("\n")}</div>
<section><h2>${t.cost}</h2><table><thead><tr><th scope="col">${t.item}</th><th scope="col">${t.amount}</th></tr></thead><tbody>${[...groups.values()].map((g) => `<tr><th scope="row">${esc(g.label)}${g.source ? ` <a class="meta" href="${esc(g.source.url)}" rel="nofollow noopener">${esc(g.source.domain)}</a>` : ""}</th><td>${esc(range(g.low, g.high))}</td></tr>`).join("")}</tbody><tfoot><tr><th scope="row">${t.total}</th><td>${esc(range(cost.total.low, cost.total.high))}</td></tr></tfoot></table>
<p class="meta">${esc(t.missing(cost.missing.join(", ")))}</p></section>
<section><h2>${t.other}</h2>${planLinks(id, lang, t, days)}<ul class="plans"><li><a href="${cityPath(id, lang)}">${esc(t.all(name))}</a></li><li><a href="/find.html?city=${id}&amp;lang=${lang}">${t.find}</a></li></ul></section>`;
  const description = t.planDescription(name, days, t.million(cost.total), top);
  const data = [{ "@type": "TouristTrip", name: t.plan(name, days), description, itinerary: { "@type": "ItemList", itemListElement: stops.map((it, i) => ({ "@type": "ListItem", position: i + 1, item: schemaOf(it.place, city) })) } }];
  return { path, html: layout({ t, lang, city, path, alternates, exportedOn, title: t.planTitle(name, days), description, h1: t.plan(name, days), intro: t.planIntro(t.million(cost.total)),
    cta: { href: `/?city=${id}&days=${days}&lang=${lang}`, text: t.openPlan }, crumbs: [[t.home, "/"], [t.guide(name), cityPath(id, lang)], [t.days(days), path]], body, data }) };
}

/** Every generated file as {path in public/: content}. */
export async function build() {
  const files = {}, urls = [["/", null], ["/find.html", null]];
  for (const id of Object.keys(SLUGS)) {
    // Google ratings are left out: these pages only show what the articles say.
    const city = (await CITIES[id].load()).default, raw = JSON.parse(readFileSync(new URL(`data/${id}.json`, PUBLIC), "utf8"));
    // These pages say that every place has 3 sources, so places picked only because of a visit are left out.
    const places = prepare(raw, city).filter((p) => wellSourced(p) || !p.suggest);
    for (const lang of LANGS) {
      await setLang(lang);
      const about = { id, lang, city, places, exportedOn: raw.exported_on };
      for (const { path, html } of [guidePage(about), ...LENGTHS.map((days) => planPage({ ...about, days }))]) {
        files[`${path.slice(1)}/index.html`] = html;
        urls.push([path, raw.exported_on]);
      }
    }
  }
  await setLang("vi");
  files["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([path, date]) => `<url><loc>${SITE}${path}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`;
  files["robots.txt"] = `User-agent: *\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`;
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = await build();
  for (const [path, content] of Object.entries(files)) {
    const file = fileURLToPath(new URL(path, PUBLIC));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  console.log(`${Object.keys(files).length} files written to public/`);
}
