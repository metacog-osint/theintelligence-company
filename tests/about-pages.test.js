// The About page, and what every hub page shares: the descriptive line beside the name, the footer links to About and
// to the code, a canonical address and link-preview tags.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { launch } from "./lib/browser.js";
import { startSite } from "./lib/server.js";
import { SITE, read, links } from "./lib/source.js";
import { axe, describe as explain } from "./lib/axe.js";

const NEW = ["about", "how-it-works"];
const SUB = readdirSync(SITE, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(SITE, d.name, "index.html"))).map((d) => d.name);
const page = (name) => read(`site/${name}/index.html`);
const meta = (html, key) => (new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`).exec(html) || [])[1];

test("every hub page has its own canonical address and link-preview tags", () => {
  assert.ok(SUB.length >= 15, "found the pages");
  for (const name of SUB) {
    const html = page(name), url = `https://theintelligence.company/${name}/`;
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${name}: canonical`);
    assert.equal(meta(html, "og:url"), url, `${name}: og:url`);
    assert.equal(meta(html, "og:title"), /<title>(.*?)<\/title>/.exec(html)[1], `${name}: og:title is the title`);
    assert.equal(meta(html, "og:description"), meta(html, "description"), `${name}: og:description is the description`);
    assert.equal(meta(html, "twitter:card"), "summary_large_image", `${name}: twitter:card`);
    assert.ok(existsSync(path.join(SITE, new URL(meta(html, "og:image")).pathname)), `${name}: its preview image exists`);
  }
});

test("every page says what the company does beside its name, and links About and the code", () => {
  for (const f of ["index.html", "404.html", ...SUB.map((n) => `${n}/index.html`)]) {
    const html = read(`site/${f}`), foot = /<footer[\s\S]*?<\/footer>/.exec(html)[0];
    assert.match(html, /<span class="brand-line">Monitoring of world events from public sources<\/span>/, f);
    for (const to of ["/about/", "/how-it-works/", "https://github.com/metacog-osint"]) assert.ok(foot.includes(`href="${to}"`), `${f}: ${to}`);
    assert.match(foot, /AGPL-3\.0/, `${f}: names the licence`);
  }
});

test("About and How the programs work are in the sitemap, linked from the home page, and carry no inline code", () => {
  const home = read("site/index.html"), byline = /<p class="byline">[\s\S]*?<\/p>/.exec(home)[0];
  for (const name of NEW) {
    const html = page(name);
    assert.ok(read("site/sitemap.xml").includes(`<loc>https://theintelligence.company/${name}/</loc>`), name);
    assert.ok(home.includes(`href="/${name}/"`), `the home page links /${name}/`);
    assert.ok(!/ style="|<style|<script>(?!<\/)/.test(html), `${name}: the CSP allows no inline code`);
    assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]), ["/shared/tic-time.js", "/time.js", "/shared/tic-nav.js"], `${name}: loads only the shared scripts and the time settings mount`);
    for (const l of links(html).filter((x) => /^https:/.test(x.attrs.href))) {
      assert.equal(l.attrs.target, "_blank", `${name}: ${l.attrs.href}`);
      assert.equal(l.attrs["aria-describedby"], "newtab", `${name}: ${l.attrs.href}`);
    }
    for (const l of links(html).filter((x) => /^\/[a-z-]*\/?(#|$)/.test(x.attrs.href))) {
      const [dir, frag] = l.attrs.href.slice(1).split("#"), file = `site/${dir}index.html`;
      assert.ok(existsSync(path.join(SITE, `${dir}index.html`)), `${name}: ${l.attrs.href}`);
      if (frag) assert.ok(read(file).includes(`id="${frag}"`), `${name}: ${l.attrs.href}`);
    }
  }
});

test("About names one person, no employer or unit, and keeps the house wording", () => {
  const html = page("about");
  assert.ok(!/\b25-year\b|employer|squadron|\bwing\b/i.test(html));
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);
  assert.equal(ld.mainEntity.name, "Thomas Brummer");
});

describe("in a browser", () => {
  let browser, server;
  before(async () => { server = await startSite(); browser = await launch(); });
  after(async () => { await browser?.close(); server?.close(); });
  for (const colorScheme of ["light", "dark"]) {
    for (const phone of [false, true]) {
      test(`both pages pass axe and do not scroll sideways: ${phone ? "phone" : "desktop"}, ${colorScheme}`, async () => {
        const context = await browser.newContext({
          colorScheme, bypassCSP: true, viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        });
        try {
          const p = await context.newPage();
          for (const name of NEW) {
            await p.goto(`${server.url}/${name}/`, { waitUntil: "networkidle" });
            const v = await axe(p);
            assert.deepEqual(v, [], `${name}:\n${explain(v)}`);
            const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            assert.ok(over <= 1, `${name} is ${over}px wider than the screen`);
          }
        } finally { await context.close(); }
      });
    }
  }
});
