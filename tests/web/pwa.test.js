import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const root = new URL("../../public/", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const files = readdirSync(root, { recursive: true }).map((f) => f.replaceAll("\\", "/"));
const manifest = JSON.parse(read("manifest.webmanifest"));

test("manifest has what browsers need to install the app, and its files exist", () => {
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.ok(manifest.name && manifest.short_name.length <= 12);
  for (const { src, sizes } of manifest.icons) {
    const png = readFileSync(new URL(src.slice(1), root));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
  }
  assert.ok(["192x192", "512x512"].every((s) => manifest.icons.some((i) => i.sizes === s && i.purpose === "any")));
  assert.ok(manifest.icons.some((i) => i.purpose === "maskable"));
  for (const { url } of manifest.shortcuts) assert.ok(existsSync(new URL(url.slice(1), root)), url);
});

test("every page links the manifest and the iOS icon", () => {
  for (const path of files.filter((f) => f.endsWith(".html"))) {
    assert.match(read(path), /<link rel="manifest" href="\/manifest\.webmanifest">/, path);
    assert.match(read(path), /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png">/, path);
  }
});

test("the offline shell holds every file the two app pages can load", () => {
  const shell = vm.runInNewContext(`${read("sw.js")};SHELL`, { self: { addEventListener() {} } });
  const needed = files.filter((f) => /\.(js|css|woff2|webp|webmanifest)$|^data\/.*\.json$/.test(f) && f !== "sw.js").map((f) => `/${f}`);
  assert.deepEqual([...shell].sort(), ["/", "/find.html", ...needed].sort());
});
