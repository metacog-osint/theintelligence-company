// tools/stamp-updated.mjs: the deploy-time "Updated" stamp keeps the footer and the sitemap in step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ROOT, houseDate } from "./lib/source.js";
import { stamp } from "../tools/stamp-updated.mjs";

function copy() {
  const dir = mkdtempSync(path.join(tmpdir(), "hub-stamp-"));
  mkdirSync(path.join(dir, "site"));
  for (const f of ["index.html", "sitemap.xml"]) copyFileSync(path.join(ROOT, "site", f), path.join(dir, "site", f));
  return dir;
}

test("stamp sets the footer time, its text and the home page's lastmod, in UTC", () => {
  const dir = copy();
  const r = stamp("2026-12-08T22:30:05-06:00", dir);
  assert.equal(r.utc, "2026-12-09T04:30:05Z", "a commit time with an offset is stored as UTC");
  const index = readFileSync(path.join(dir, "site/index.html"), "utf8");
  const m = /Updated <time datetime="([^"]+)" data-tic="date" data-tic-year>([^<]+)<\/time>/.exec(index);
  assert.equal(m[1], "2026-12-09T04:30:05Z");
  assert.equal(m[2], houseDate("2026-12-09"));
  const sitemap = readFileSync(path.join(dir, "site/sitemap.xml"), "utf8");
  assert.equal(/<lastmod>([^<]+)<\/lastmod>/.exec(sitemap)[1], "2026-12-09", "the home page's entry is the first");
  const others = (xml) => [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((x) => x[1]).slice(1);
  assert.deepEqual(others(sitemap), others(readFileSync(path.join(ROOT, "site/sitemap.xml"), "utf8")), "no other page's lastmod changes");
});

test("stamp refuses a value that isn't a time, and changes nothing", () => {
  const dir = copy();
  const before = readFileSync(path.join(dir, "site/index.html"), "utf8");
  assert.throws(() => stamp("", dir));
  assert.throws(() => stamp("yesterday", dir));
  assert.equal(readFileSync(path.join(dir, "site/index.html"), "utf8"), before);
});
