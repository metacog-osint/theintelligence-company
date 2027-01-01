// The Status and Sources pages in a browser: served by tools/serve.py (live CSP), fed sample copies of the site
// check's record and COP's health file, with the clock fixed at NOW in America/Chicago. Checks what each page shows,
// that a failed read leaves the static lines, and axe-core (WCAG 2.2 A and AA) in light and dark, desktop and phone.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { launch } from "./lib/browser.js";
import { startSite } from "./lib/server.js";
import { COUNTER, NOW, fulfillCounter, offSite } from "./lib/feeds.js";
import { DESKTOP, PHONE } from "./lib/hub.js";
import { axe, describe as explain } from "./lib/axe.js";
import { ROOT } from "./lib/source.js";

const fixture = (f) => readFileSync(path.join(ROOT, "tests/fixtures", f), "utf8");
const RECORDS = {
  "https://tic-sitecheck.metacog.workers.dev/": fixture("sitecheck-run.json"),
  "https://tic-sitecheck.metacog.workers.dev/history": fixture("sitecheck-history.json"),
  "https://cop.theintelligence.company/data/health.json": fixture("cop-health-status.json"),
  "https://cop.theintelligence.company/data/sources.json": fixture("cop-sources.json"),
};

let browser, site;
before(async () => { site = await startSite(); browser = await launch(); });
after(async () => { await browser?.close(); site?.close(); });

// opts: phone, colorScheme, fail (every record read fails), bypassCSP (only for injecting axe).
async function open(pathname, opts = {}) {
  const context = await browser.newContext({
    viewport: opts.phone ? PHONE : DESKTOP, hasTouch: !!opts.phone, isMobile: !!opts.phone,
    timezoneId: "America/Chicago", locale: "en-US", colorScheme: opts.colorScheme || "light", bypassCSP: !!opts.bypassCSP,
  });
  const strays = [];
  await context.route(offSite(site.url), (route) => {
    if (route.request().url() === COUNTER) return fulfillCounter(route);
    const body = RECORDS[route.request().url()];
    if (body === undefined) { strays.push(route.request().url()); return route.abort(); }
    if (opts.fail) return route.abort();
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !(opts.fail && /Failed to load resource/.test(m.text()))) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto(site.url + pathname, { waitUntil: "networkidle" });
  return { page, errors, strays, close: () => context.close() };
}
const rowsOf = (page, box) => page.$$eval(`${box} tbody tr`, (trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent.replace(/\s+/g, " ").trim())));

test("Status lists each checked page and each program COP reads, in words, with times in the viewer's zone", async () => {
  const t = await open("/status/");
  try {
    assert.deepEqual(await rowsOf(t.page, "#st-pages"), [
      ["This site ↗", "Opened", "1.3 s"],
      ["COP ↗", "The page opened. Its map drew, but a part the check looks for was missing.", "0.6 s"],
      ["Elements ↗", "Opened on the second try", "0.8 s"],
      ["Vis ↗", "Failed: HTTP 503", ""],
    ], "the suite's pages only; the check's other work is not listed");
    const sum = await t.page.textContent("#st-pages .st-sum");
    assert.match(sum, /^3 of 4 pages opened\. Checked /);
    assert.match(sum, /C[SD]T/, "the time names its zone");
    assert.match(sum, /\. The count includes 1 page outside the suite, not listed here\.$/, "the count and the table are reconciled");
    assert.equal(await t.page.$$eval("#st-history li", (l) => l.length), 2);
    assert.match(await t.page.textContent("#st-history li:first-child"), /3 of 4 pages opened; failed: vis$/);
    const data = await rowsOf(t.page, "#st-data");
    assert.deepEqual(data.map((r) => [r[0], r[1], r[3], r[4]]), [
      ["Elements ↗", "On time", "Every 30 min", "3 sources: 2 fresh, 1 failing"],
      ["Wake ↗", "Late", "Every 6 h", "1 source: 1 stale"],
      ["Vis ↗", "Not read", "Every 12 h", ""],
    ]);
    assert.equal(data[2][2], "unknown", "no time is invented for a program COP could not read");
    assert.match(await t.page.textContent("#st-data .st-sum"), /^1 of 3 programs on time\. COP's picture of /);
    assert.deepEqual(t.errors, []);
    assert.deepEqual(t.strays, [], "the page reads only its four records");
  } finally { await t.close(); }
});

test("Sources fills each program's block from its own licence statement, and leaves the others with their link", async () => {
  const t = await open("/sources/");
  try {
    const el = await t.page.$$eval('[data-src-program="elements"] .src-dl > *', (n) => n.map((x) => x.textContent));
    assert.deepEqual(el, ["Updates", "Every 30 min (05 and 35 past every hour, UTC)", "Reads", "3 sources",
      "Licence and terms", "Elements code GNU AGPL-3.0; USGS, NOAA and NASA content US public domain or open",
      "Credit line", "Elements, The Intelligence Company. Earthquakes: USGS."]);
    const vis = await t.page.$$eval('[data-src-program="vis"] .src-dl > *', (n) => n.map((x) => x.textContent));
    assert.deepEqual(vis, ["Updates", "Every 12 h"], "a program that gave no statement in this sample gets no empty rows");
    assert.equal(await t.page.$$eval('[data-src-program="cop"] .src-dl', (n) => n.length), 0, "a program COP does not read keeps its link alone");
    assert.equal(await t.page.$$eval("section.src", (n) => n.length), 16);
    assert.equal(await t.page.$$eval("section.src > p > a", (n) => n.length), 16, "every program keeps its own Sources link");
    assert.match(await t.page.textContent("#src-asof"), /^As COP read each program's feed, .*C[SD]T\.$/);
    assert.deepEqual(t.errors, []);
    assert.deepEqual(t.strays, []);
  } finally { await t.close(); }
});

test("Sources lists each program's sources by name and licence from COP's catalog, ten first and the rest under Show all", async () => {
  const t = await open("/sources/");
  try {
    const first = await rowsOf(t.page, '[data-src-program="elements"] .src-live > .tagging-scroll');
    assert.equal(first.length, 10);
    assert.deepEqual(first[0], ["GDACS", "Credited; free to use"]);
    assert.deepEqual(first[2], ["Source D", "None stated"], "a source with no licence says so");
    assert.equal(await t.page.textContent('[data-src-program="elements"] details summary'), "Show all 11");
    assert.deepEqual(await rowsOf(t.page, '[data-src-program="elements"] details'), [["USGS Earthquake Hazards", "US public domain"]]);
    assert.equal(await t.page.$$eval('[data-src-program="relief"] .src-live table tbody tr', (n) => n.length), 2);
    assert.equal(await t.page.$$eval('[data-src-program="cop"] .src-live table', (n) => n.length), 0, "a program the catalog does not name keeps its link alone");
    assert.match(await t.page.textContent("#src-cat-asof"), /^Source names and licences as COP's catalog read them, .*C[SD]T\.$/);
    assert.deepEqual(t.errors, []);
    assert.deepEqual(t.strays, []);
  } finally { await t.close(); }
});

test("when the records can't be read, both pages keep their static lines and links, and raise no error", async () => {
  for (const pathname of ["/status/", "/sources/"]) {
    const t = await open(pathname, { fail: true });
    try {
      assert.equal(await t.page.$$eval("table, .src-dl", (n) => n.length), 0, pathname);
      if (pathname === "/status/") {
        assert.match(await t.page.textContent("#st-pages"), /The site check's latest run is in its own record/);
        assert.match(await t.page.textContent("#st-data"), /Each program's last update is in COP's own record/);
      } else {
        assert.match(await t.page.textContent("#src-asof"), /load from COP's reading/);
      }
      assert.deepEqual(t.errors, [], pathname);
    } finally { await t.close(); }
  }
});

for (const colorScheme of ["light", "dark"]) {
  for (const phone of [false, true]) {
    describe(`${phone ? "phone" : "desktop"}, ${colorScheme}`, () => {
      for (const pathname of ["/status/", "/sources/"]) {
        test(`${pathname} passes axe and does not scroll sideways`, async () => {
          const t = await open(pathname, { colorScheme, phone, bypassCSP: true });
          try {
            const v = await axe(t.page);
            assert.deepEqual(v, [], explain(v));
            const over = await t.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            assert.ok(over <= 1, `the page is ${over}px wider than the screen`);
          } finally { await t.close(); }
        });
      }
    });
  }
}
