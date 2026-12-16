// The five pages built from the doctrine kit by tools/build_doctrine.py.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./lib/browser.js";
import { startSite } from "./lib/server.js";
import { axe, describe as explain } from "./lib/axe.js";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const read = (p) => readFileSync(path.join(SITE, p), "utf8");
const PAGES = ["tradecraft", "methods", "standards", "corrections", "oovs"];

test("each standards page is linked from the home page, listed in the sitemap and names its source", () => {
  for (const name of PAGES) {
    const html = read(`${name}/index.html`);
    assert.ok(read("index.html").includes(`href="/${name}/"`), `home links /${name}/`);
    assert.ok(read("sitemap.xml").includes(`/${name}/</loc>`), `sitemap lists /${name}/`);
    assert.ok(html.includes(`rel="canonical" href="https://theintelligence.company/${name}/"`), name);
    assert.match(html, /built from <a href="https:\/\/github\.com\/metacog-osint\/tic-doctrine\//, name);
    assert.ok(!/ style="|<style/.test(html), `${name}: the CSP allows no inline style`);
  }
});

test("links between the standards pages resolve, anchors included", () => {
  for (const name of PAGES) {
    const html = read(`${name}/index.html`);
    for (const [, to, frag] of html.matchAll(/href="(\/[a-z]+\/)?(?:#([a-z0-9-]+))?"/g)) {
      if (!to && !frag) continue;
      const page = to ? `${to.slice(1)}index.html` : `${name}/index.html`;
      assert.ok(existsSync(path.join(SITE, page)), `${name}: ${to}`);
      if (frag && frag !== "main") assert.ok(read(page).includes(`id="${frag}"`), `${name}: ${page}#${frag}`);
    }
  }
});

describe("in a browser", () => {
  let browser, server;
  before(async () => { server = await startSite(); browser = await launch(); });
  after(async () => { await browser?.close(); server?.close(); });

  for (const colorScheme of ["light", "dark"]) {
    for (const phone of [false, true]) {
      test(`the five pages pass axe and do not scroll sideways: ${phone ? "phone" : "desktop"}, ${colorScheme}`, async () => {
        const context = await browser.newContext({
          colorScheme, bypassCSP: true, viewport: phone ? { width: 375, height: 812 } : { width: 1280, height: 900 },
        });
        try {
          const page = await context.newPage();
          for (const name of PAGES) {
            await page.goto(`${server.url}/${name}/`, { waitUntil: "networkidle" });
            const v = await axe(page);
            assert.deepEqual(v, [], `${name}:\n${explain(v)}`);
            const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            assert.ok(over <= 1, `${name} is ${over}px wider than the screen`);
          }
        } finally { await context.close(); }
      });
    }
  }
});
