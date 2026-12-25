import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { SITE, build } from "../../scripts/pages.js";

const file = (path) => new URL(`../../public/${path}`, import.meta.url);
const files = await build(), pages = Object.entries(files).filter(([p]) => p.endsWith(".html"));
const one = (html, re) => { const all = [...html.matchAll(re)]; assert.equal(all.length, 1, String(re)); return all[0][1]; };
/** The file behind a path on the site. */
const target = (path) => { const p = path.replace(/[?#].*$/, "").slice(1); return p === "" ? "index.html" : /\.\w+$/.test(p) ? p : `${p}/index.html`; };

test("generated pages are up to date; run `npm run pages` if this fails", () => {
  for (const [path, content] of Object.entries(files)) assert.ok(existsSync(file(path)) && readFileSync(file(path), "utf8") === content, path);
});

test("every page has its own title, description, canonical address and heading", () => {
  const all = [...pages.map(([p, h]) => [`/${p.replace("/index.html", "")}`, h]), ["/", readFileSync(file("index.html"), "utf8")], ["/find.html", readFileSync(file("find.html"), "utf8")]];
  const titles = new Set(), descriptions = new Set();
  for (const [path, html] of all) {
    assert.equal(one(html, /rel="canonical" href="([^"]+)"/g), SITE + path);
    titles.add(one(html, /<title>([^<]+)<\/title>/g));
    descriptions.add(one(html, /<meta name="description" content="([^"]+)"/g));
    one(html, /<h1[^>]*>([^<]+)</g);
    assert.ok(existsSync(file(one(html, /og:image" content="([^"]+)"/g).replace(`${SITE}/`, ""))), path);
    const ld = html.match(/ld\+json">(.*?)<\/script>/);
    if (ld) JSON.parse(ld[1]);
    assert.ok(!/undefined|NaN|\[object/.test(html), path);
  }
  assert.deepEqual([titles.size, descriptions.size], [all.length, all.length]);
});

test("links between pages lead somewhere, including anchors and the links on the app pages", () => {
  const html = { ...files, "index.html": readFileSync(file("index.html"), "utf8"), "find.html": readFileSync(file("find.html"), "utf8") };
  for (const [path, page] of Object.entries(html).filter(([p]) => p.endsWith(".html"))) {
    for (const [, href] of page.matchAll(/(?:href|src|srcset|data-en)="(\/[^"]*)"/g)) {
      assert.ok(existsSync(file(target(href))), `${path}: ${href}`);
      const id = href.split("#")[1];
      if (id) assert.ok(html[target(href)].includes(`id="${id}"`), `${path}: ${href}`);
    }
  }
});

test("language versions point at each other, and the sitemap lists every page once", () => {
  for (const [path, html] of pages) {
    const alternates = [...html.matchAll(/hreflang="(vi|en)" href="https?:\/\/[^/]+([^"]+)"/g)].map((m) => target(m[2]));
    assert.equal(alternates.length, 2);
    assert.ok(alternates.includes(path), path);
    for (const other of alternates) assert.ok(files[other].includes(`href="${SITE}/${path.replace("/index.html", "")}"`), `${other} -> ${path}`);
  }
  const listed = [...files["sitemap.xml"].matchAll(/<loc>([^<]+)</g)].map((m) => target(m[1].replace(SITE, "")));
  assert.deepEqual(listed.sort(), [...pages.map(([p]) => p), "index.html", "find.html"].sort());
});
