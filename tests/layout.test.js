// How the pages sit on the screen: the home page's button on the first screen, tables on a phone, and the space around
// headings and links. Served by tools/serve.py and fed the sample feeds and records, with the clock fixed at NOW.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { launch } from "./lib/browser.js";
import { startSite } from "./lib/server.js";
import { COUNTER, NOW, fulfillCounter, offSite } from "./lib/feeds.js";
import { openHub } from "./lib/hub.js";
import { ROOT, SITE } from "./lib/source.js";

const fixture = (f) => readFileSync(path.join(ROOT, "tests/fixtures", f), "utf8");
const RECORDS = {
  "https://tic-sitecheck.metacog.workers.dev/": fixture("sitecheck-run.json"),
  "https://tic-sitecheck.metacog.workers.dev/history": fixture("sitecheck-history.json"),
  "https://cop.theintelligence.company/data/health.json": fixture("cop-health-status.json"),
  "https://cop.theintelligence.company/data/sources.json": fixture("cop-sources.json"),
};
const PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1440, height: 900 };
const SMALL_PHONE = { width: 375, height: 812 }; // 15px under PHONE, so a table that only just fits there still fails

let browser, site;
before(async () => { site = await startSite(); browser = await launch(); });
after(async () => { await browser?.close(); site?.close(); });

// opts: viewport, colorScheme, fail (every record read fails), bypassCSP (only to read pixels back in the page).
async function open(pathname, opts = {}) {
  const viewport = opts.viewport || PHONE, phone = viewport.width < 600;
  const context = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone, timezoneId: "America/Chicago",
    locale: "en-US", colorScheme: opts.colorScheme || "light", bypassCSP: !!opts.bypassCSP });
  await context.route(offSite(site.url), (route) => {
    if (route.request().url() === COUNTER) return fulfillCounter(route);
    const body = RECORDS[route.request().url()];
    if (body === undefined || opts.fail) return route.abort();
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body });
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto(site.url + pathname, { waitUntil: "networkidle" });
  await page.evaluate(() => { document.querySelectorAll("details").forEach((d) => { d.open = true; }); return document.fonts.ready; });
  return { page, close: () => context.close() };
}

for (const viewport of [LAPTOP, PHONE]) {
  test(`the home page's button shows in full on the first screen at ${viewport.width}×${viewport.height}`, async () => {
    const t = await openHub(browser, site, "/", { viewport, phone: viewport.width < 600 });
    try {
      await t.page.evaluate(() => document.fonts.ready);
      const room = await t.page.$eval(".hero .actions .btn", (b) => innerHeight - b.getBoundingClientRect().bottom);
      assert.ok(room >= 16, `the button ends ${Math.round(room)}px above the bottom of the screen; 16 leaves room for rounding`);
    } finally { await t.close(); }
  });
}

describe("tables on a phone", () => {
  // Every page with a table written in it, and the two whose tables come from the records.
  const PAGES = [...readdirSync(SITE).filter((d) => existsSync(path.join(SITE, d, "index.html")) &&
    readFileSync(path.join(SITE, d, "index.html"), "utf8").includes('class="tagging-scroll"')), "status", "sources"];
  // The two with a paragraph in most cells: they scroll sideways. Every other table fits or stacks.
  const WIDE = { tradecraft: ["Table 1: The nine standards"], oovs: ["Table 2: Requirement by requirement"] };

  test("every table fits the screen, except the two that keep a width they can be read at; each region takes the keyboard", async () => {
    assert.ok(PAGES.length >= 9, "found the pages with tables");
    for (const name of PAGES) {
      const t = await open(`/${name}/`, { viewport: SMALL_PHONE });
      try {
        const regions = await t.page.$$eval(".tagging-scroll", (els) => els.map((e) => ({ label: e.getAttribute("aria-label"),
          over: e.scrollWidth - e.clientWidth, table: e.querySelector("table").getBoundingClientRect().width,
          keyboard: e.tabIndex === 0 && e.getAttribute("role") === "region" })));
        assert.ok(regions.length > 0, `${name}: found its tables`);
        assert.deepEqual(regions.filter((r) => !r.keyboard || !r.label).map((r) => r.label), [], `${name}: a named region the keyboard reaches`);
        assert.deepEqual(regions.filter((r) => r.over > 1).map((r) => r.label), WIDE[name] || [], `${name}: the tables wider than the screen`);
        for (const r of regions.filter((x) => (WIDE[name] || []).includes(x.label))) assert.ok(r.table >= 700, `${name}: ${r.label} is ${r.table}px wide`);
      } finally { await t.close(); }
    }
  });

  test("a version or field name in a table is never broken inside a word", async () => {
    for (const name of PAGES) {
      const t = await open(`/${name}/`);
      try {
        const broken = await t.page.$$eval(".tagging-table td > code", (els) => els.flatMap((c) => {
          const node = c.firstChild, text = node.data, range = document.createRange();
          const top = (i) => { range.setStart(node, i); range.setEnd(node, i + 1); return range.getBoundingClientRect().top; };
          const cuts = [...Array(text.length).keys()].slice(1).filter((i) => /\w/.test(text[i - 1]) && /\w/.test(text[i]) && top(i) > top(i - 1) + 4);
          return cuts.map((i) => `${text.slice(0, i)}|${text.slice(i)}`);
        }));
        assert.deepEqual(broken, [], name);
      } finally { await t.close(); }
    }
  });

  // How far the region's first and last pixels are from the page's own background, just above the headings' text.
  async function edges(page, scrollTo) {
    const box = await page.evaluate((to) => {
      const all = [...document.querySelectorAll(".tagging-scroll")], e = all.find((x) => x.scrollWidth > x.clientWidth + 1) || all[0];
      e.scrollLeft = to === "end" ? e.scrollWidth : to === "middle" ? (e.scrollWidth - e.clientWidth) / 2 : 0;
      window.scrollTo({ top: e.getBoundingClientRect().top + scrollY - 200, behavior: "instant" });
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y + 2, width: r.width, height: 5 };
    }, scrollTo);
    const png = (await page.screenshot({ clip: box })).toString("base64");
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const c = document.createElement("canvas"), g = c.getContext("2d");
      c.width = img.width; c.height = img.height;
      g.drawImage(img, 0, 0);
      const at = (x) => { const [r, gr, b] = g.getImageData(x, 2, 1, 1).data; return 0.2126 * r + 0.7152 * gr + 0.0722 * b; };
      const [r, gr, b] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
      const paper = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      return { left: Math.abs(at(1) - paper), right: Math.abs(at(img.width - 2) - paper) };
    }, png);
  }
  for (const colorScheme of ["light", "dark"]) {
    test(`a table wider than the screen marks the side that holds more, and stops at the end of the scroll: ${colorScheme}`, async () => {
      const shown = (d) => d > 30, none = (d) => d < 3;
      for (const name of Object.keys(WIDE)) {
        const t = await open(`/${name}/`, { colorScheme, bypassCSP: true });
        try {
          const start = await edges(t.page, "start"), middle = await edges(t.page, "middle"), end = await edges(t.page, "end");
          assert.ok(none(start.left) && shown(start.right), `${name}, at the start: ${JSON.stringify(start)}`);
          assert.ok(shown(middle.left) && shown(middle.right), `${name}, in the middle: ${JSON.stringify(middle)}`);
          assert.ok(shown(end.left) && none(end.right), `${name}, at the end: ${JSON.stringify(end)}`);
        } finally { await t.close(); }
      }
      const fits = await open("/methods/", { colorScheme, bypassCSP: true });
      try {
        const e = await edges(fits.page, "start");
        assert.ok(none(e.left) && none(e.right), `a table that fits shows no mark: ${JSON.stringify(e)}`);
      } finally { await fits.close(); }
    });
  }

  test("a stacked table puts each heading where its values stand, and no cell over another", async () => {
    for (const [pathname, table] of [["/capabilities/", ".cap-table"], ["/tagging/", ".tagging-table"], ["/status/", "#st-data .tagging-table"]]) {
      const t = await open(pathname);
      try {
        const rows = await t.page.$$eval(`${table} tr`, (trs) => trs.map((tr) => [...tr.children].map((c) => {
          const words = document.createRange();
          words.selectNodeContents(c);
          const r = words.getBoundingClientRect(), row = tr.getBoundingClientRect();
          return { text: c.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom,
            atRight: Math.abs(r.right - row.right) < 2 && r.left - row.left > 40 };
        })));
        // Which line of the row each cell is on, and whether it is set against the right edge.
        const shape = (cells) => {
          const tops = [...new Set(cells.map((c) => Math.round(c.top / 6)))].sort((a, b) => a - b);
          return cells.map((c) => [tops.indexOf(Math.round(c.top / 6)), c.atRight]);
        };
        const [head, ...body] = rows, full = body.filter((r) => r.length === head.length && r.every((c) => c.text));
        assert.ok(new Set(shape(head).map((s) => s[0])).size === 3, `${pathname}: the headings take three lines`);
        assert.ok(full.length > 0, `${pathname}: found a full row`);
        assert.deepEqual(shape(full[0]), shape(head), `${pathname}: the headings and the values are laid out alike`);
        for (const cells of rows) {
          const seen = cells.filter((c) => c.text);
          for (const [i, a] of seen.entries()) for (const b of seen.slice(i + 1)) {
            assert.ok(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1,
              `${pathname}: "${a.text}" and "${b.text}" overlap`);
          }
        }
      } finally { await t.close(); }
    }
  });
});

describe("space around headings and links", () => {
  for (const viewport of [LAPTOP, PHONE]) {
    const at = `at ${viewport.width} px`;
    const gap = (page, above, below) => page.evaluate(([a, b]) => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      return Math.round(box(b).top - box(a).bottom);
    }, [above, below]);

    test(`each heading over the home page's reading lists stands clear of the list above it, ${at}`, async () => {
      const t = await openHub(browser, site, "/", { viewport, phone: viewport.width < 600 });
      try {
        const gaps = await t.page.$$eval(".start-by", (hs) => hs.map((h) => Math.round(h.getBoundingClientRect().top - h.previousElementSibling.getBoundingClientRect().bottom)));
        assert.equal(gaps.length, 2);
        for (const g of gaps) assert.ok(g >= 24, `${g}px`);
      } finally { await t.close(); }
    });

    test(`the Veterans and Experimental pages keep their heading and last link clear of the rules, ${at}`, async () => {
      for (const pathname of ["/veterans/", "/experimental/"]) {
        const t = await open(pathname, { viewport });
        try {
          assert.ok(await gap(t.page, ".mast-inner", "main h1") >= 40, `${pathname}: under the header's rule`);
          assert.ok(await gap(t.page, "main .plist", "main .plist + p") >= 20, `${pathname}: under the list's last rule`);
          assert.ok(await gap(t.page, "main .plist + p", ".foot") >= 40, `${pathname}: over the footer's rule`);
        } finally { await t.close(); }
      }
    });

    test(`each program on the Sources page ends clear of the next rule, with its records or with its link alone, ${at}`, async () => {
      for (const fail of [false, true]) {
        const t = await open("/sources/", { viewport, fail });
        try {
          const tight = await t.page.$$eval("section.src", (secs) => secs.map((s) => {
            const last = [...s.querySelectorAll("p, dl, table, summary")].filter((e) => e.getClientRects().length).pop();
            return { id: s.dataset.srcProgram, room: Math.round(s.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom) };
          }).filter((x) => x.room < 20 || x.room > 40));
          assert.deepEqual(tight, [], fail ? "with the link alone" : "with the records");
        } finally { await t.close(); }
      }
    });
  }
});
