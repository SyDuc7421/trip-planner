// Service worker: lets the installed app open without a connection.
// The network always comes first, so a new deploy shows up at once; the saved copy is only for when there is no usable connection.

const CACHE = "app-v1";
const SLOW = 5000; // ms to wait for a page before opening the saved copy

/** Everything the planner and "find a place" need, for all cities. tests/web/pwa.test.js fails when a file is missing. */
const SHELL = [
  "/", "/find.html", "/manifest.webmanifest", "/style.css", "/guide.css",
  "/app.js", "/drag.js", "/edits.js", "/en.js", "/feedback.js", "/fields.js", "/find.js", "/finder.js", "/i18n.js", "/icons.js", "/music.js", "/page.js", "/planner.js", "/weather.js",
  "/fonts/signika-latin.woff2", "/fonts/signika-vietnamese.woff2",
  "/cities/index.js",
  ...["dalat", "nhatrang", "saigon"].flatMap((id) => [
    `/cities/${id}.js`, `/cities/${id}.webp`, `/cities/${id}-small.webp`,
    `/data/${id}.json`, `/data/${id}-geo.json`, `/data/${id}-google.json`,
  ]),
  "/data/dalat-extra.json", "/data/nhatrang-extra.json", // facts checked by hand; Sài Gòn has none yet
];

/** addAll replaces all files or none, so the saved copy never mixes two deploys. Unchanged files cost only a 304. */
const saveShell = async () => (await caches.open(CACHE)).addAll(SHELL.map((path) => new Request(path, { cache: "no-cache" })));

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(saveShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

let refreshed = false; // once each time the browser starts this worker
const savedClients = new Set(); // pages opened from the saved copy: their files come from it too, not from a newer deploy

self.addEventListener("fetch", (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith(answer(event, url.pathname));
});

async function answer(event, path) {
  const { request } = event, isPage = request.mode === "navigate";
  // Saved by path: the query only names the city and language, which the page reads by itself.
  const saved = async () => (await caches.open(CACHE)).match(path);
  if (savedClients.has(event.clientId)) {
    const copy = await saved();
    if (copy) return copy;
  }

  const network = fetch(request).then((response) => {
    if (response.ok) event.waitUntil(keep(path, response.clone(), isPage).catch(() => {})); // storage may be full
    return response;
  });
  event.waitUntil(network.catch(() => {})); // a slow page is still saved after the copy was shown
  try {
    const response = await (isPage ? Promise.race([network, new Promise((done) => { setTimeout(done, SLOW); })]) : network);
    if (response) return response;
  } catch { /* offline */ }

  const copy = await saved();
  if (copy) {
    if (isPage) savedClients.add(event.resultingClientId);
    return copy;
  }
  // A guide page never opened before: go to the planner. A slow connection still gets its chance.
  return isPage ? network.catch(() => Response.redirect("/")) : network;
}

/** Shell files are only replaced together; other files, such as guide pages, are saved when visited. */
async function keep(path, response, isPage) {
  if (!SHELL.includes(path)) await (await caches.open(CACHE)).put(path, response);
  if (isPage && !refreshed) {
    refreshed = true;
    await saveShell().catch(() => { refreshed = false; });
  }
}
