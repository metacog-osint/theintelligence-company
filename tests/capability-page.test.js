// The capability sheet in a browser: served by tools/serve.py (live CSP), fed sample copies of COP's health file and
// the site check's history, with the clock fixed at NOW in America/Chicago. Checks that the page fills itself to
// exactly what the generator writes from the same records, that a failed read leaves the written figures, that it
// prints on one sheet, and axe-core (WCAG 2.2 A and AA) in light and dark, desktop and phone.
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
import { hubInputs, sheet } from "../tools/capability-sheet.mjs";

const fixture = (f) => readFileSync(path.join(ROOT, "tests/fixtures", f), "utf8");
const HEALTH = "https://cop.theintelligence.company/data/health.json";
const HISTORY = "https://tic-sitecheck.metacog.workers.dev/history";
const RECORDS = { [HEALTH]: fixture("cop-health-status.json"), [HISTORY]: fixture("sitecheck-history.json") };
// What the generator writes from the same two sample records.
const WRITTEN = sheet({ ...hubInputs(), health: JSON.parse(RECORDS[HEALTH]), history: JSON.parse(RECORDS[HISTORY]) });

let browser, site;
before(async () => { site = await startSite(); browser = await launch(); });
after(async () => { await browser?.close(); site?.close(); });

// opts: phone, colorScheme, fail (every record read fails), html (serve this in place of the committed page),
// bypassCSP (only for injecting axe).
async function open(opts = {}) {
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
  if (opts.html) {
    await context.route(site.url + "/capabilities/", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: opts.html }));
  }
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !(opts.fail && /Failed to load resource/.test(m.text()))) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto(site.url + "/capabilities/", { waitUntil: "networkidle" });
  return { page, errors, strays, close: () => context.close() };
}
const mainText = (page) => page.$eval("main", (m) => m.textContent.replace(/\s+/g, " ").trim());
const figures = (page) => page.$$eval("[data-cap-program]", (trs) => Object.fromEntries(trs.map((tr) =>
  [tr.getAttribute("data-cap-program"), [tr.querySelector(".cap-every").textContent, tr.querySelector(".cap-reads").textContent]])));

test("the page fills itself from the two records: figures per program, the availability line, dates in the viewer's zone", async () => {
  const t = await open();
  try {
    const f = await figures(t.page);
    assert.deepEqual(f.elements, ["Every 30 min", "3 sources"]);
    assert.deepEqual(f.wake, ["Every 6 h", "1 source"]);
    assert.deepEqual(f.vis, ["Every 12 h", ""]);
    assert.deepEqual(f.blackout, ["", ""], "a program this sample leaves out loses the written figure: nothing stale is shown");
    assert.equal(Object.keys(f).length, 16);
    assert.equal(await t.page.textContent("#cap-checks"), "1 of its last 2 runs found every page open, 6 Nov 2026 to 7 Nov 2026.",
      "05:11 UTC on 7 Nov is 6 Nov in Chicago");
    assert.equal(await t.page.textContent("#cap-ontime"), "1 of 3 programs were on time against their own schedules");
    assert.equal(await t.page.textContent("#cap-asof"), "7 Nov 2026");
    assert.deepEqual(t.errors, []);
    assert.deepEqual(t.strays, [], "the page reads only its two records");
  } finally { await t.close(); }
});

test("what the page shows after filling itself is what the generator writes from the same records", async () => {
  const live = await open();
  const written = await open({ html: WRITTEN, fail: true });
  try {
    assert.equal(await mainText(live.page), await mainText(written.page));
    assert.deepEqual(await figures(live.page), await figures(written.page));
  } finally { await live.close(); await written.close(); }
});

test("when the records can't be read, the page keeps the figures it was written with, and raises no error", async () => {
  const t = await open({ fail: true });
  try {
    const f = await figures(t.page);
    assert.match(f.cop[0], /^Every \d/, "COP's written cycle stays");
    assert.ok(Object.values(f).filter((x) => x[0]).length >= 10, "the written update figures stay");
    assert.match(await t.page.textContent("#cap-checks"), /^\d+ of its last \d+ runs? found every page open, \d+ \w{3} \d{4} to \d+ \w{3} \d{4}\.$/);
    assert.match(await t.page.textContent("#cap-ontime"), /^\d+ of \d+ programs? (was|were) on time/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// A printed page object in Chromium's PDF output, not the page tree.
const pagesIn = (pdf) => (pdf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) || []).length;

for (const format of ["Letter", "A4"]) {
  test(`the sheet prints on one ${format} page, without the house bar or the time settings`, async () => {
    const t = await open({ fail: true });
    try {
      const pdf = await t.page.pdf({ format });
      assert.equal(pagesIn(pdf), 1, `${format}: the sheet runs to ${pagesIn(pdf)} pages`);
      await t.page.emulateMedia({ media: "print" });
      const shown = await t.page.evaluate(() => ["#tic-nav", ".util", ".skip"].filter((s) => {
        const e = document.querySelector(s);
        return e && getComputedStyle(e).display !== "none";
      }));
      assert.deepEqual(shown, [], "screen-only parts stay off the paper");
      const rows = await t.page.$$eval("[data-cap-program]", (trs) => trs.length);
      assert.equal(rows, 16, "every program is on the printed sheet");
    } finally { await t.close(); }
  });
}

for (const colorScheme of ["light", "dark"]) {
  for (const phone of [false, true]) {
    describe(`${phone ? "phone" : "desktop"}, ${colorScheme}`, () => {
      test("/capabilities/ passes axe and does not scroll sideways", async () => {
        const t = await open({ colorScheme, phone, bypassCSP: true });
        try {
          const v = await axe(t.page);
          assert.deepEqual(v, [], explain(v));
          const over = await t.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          assert.ok(over <= 1, `the page is ${over}px wider than the screen`);
        } finally { await t.close(); }
      });
    });
  }
}
