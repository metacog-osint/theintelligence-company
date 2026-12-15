// "Space weather now" (site/shared/tic-swx.js + .css), the one line any program page can carry with NOAA's three
// scales and any ICAO aviation advisory in force, from Noisefloor's current space weather file (contract nf-swx/1).
// The reading rules are tested in Node on hand-made files; the line, its one read and its failures in a browser on a
// stand-in program page under a strict CSP; axe in light and dark.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { launch } from "./lib/browser.js";
import { read } from "./lib/source.js";
import { openModulePage } from "./lib/modpage.js";
import { axe, describe as explain } from "./lib/axe.js";

const SRC = read("site/shared/tic-swx.js");
const MIN = 60e3, H = 36e5;
const NF = "https://noisefloor.theintelligence.company";

// The module in a bare window, for its reading rules (TicSwx._model).
function loadModule() {
  const window = { location: { origin: "https://blackout.theintelligence.company" } };
  const document = { readyState: "complete", querySelectorAll: () => [], addEventListener() {}, hidden: false };
  vm.runInNewContext(SRC, { window, document, Date, Math, Number, String, Array, Object, JSON, Promise, URL,
    setInterval: () => 0, setTimeout, clearTimeout });
  return window.TicSwx;
}
const S = loadModule();
// The model as plain data: objects made in the vm context have that context's prototypes.
const M = (d, now) => { const m = S._model(d, now); return m && JSON.parse(JSON.stringify(m)); };

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
// A fixed clock for the Node tests.
const NOW = Date.UTC(2026, 11, 11, 3, 30, 0);

// A file in the contract's shape, holding the keys the module reads and a few it must ignore. `age` is how old the
// file is, in minutes.
function file({ age = 10, now = NOW, G = {}, R = {}, S: s = {}, ...over } = {}) {
  const generated = iso(now - age * MIN);
  return {
    contract: "nf-swx/1", generated, valid_for_s: 10800, about: NF + "/methods.html",
    scale_reference: "https://www.swpc.noaa.gov/noaa-scales-explanation",
    scales: {
      G: { now: 0, text: "below G1", kp: 1.33, max_24h: 0, ...G },
      R: { now: 0, text: "below R1", flare: "B5.6", max_24h: 0, ...R },
      S: { now: 0, text: "below S1", pfu_10mev: 0.291, max_24h: 0, ...s },
      noaa_updated: generated,
    },
    alerts: [], advisories: [],
    effects: {
      hf: { text: "NOAA's scales are below the levels at which NOAA names HF radio effects (R1, S1 or G2).", level: "none", rules: [] },
      spacecraft: { text: "NOAA's scales are below the levels at which NOAA names effects on satellite operations (G1 or S2).", level: "none", rules: [] },
      stale: false,
    },
    sources: [{ id: "noaa-swpc", stale: false, fetched: generated }, { id: "esa-swe-scint", stale: false }],
    ...over,
  };
}
const advisory = (over = {}) => ({ id: "PECASUS-2026/201", centre: "PECASUS", effect: "HF COM", effect_name: "HF radio",
  level: "MOD", level_name: "moderate", forecast_level: null, observed: true, status: "in force", in_force: true,
  area: "high latitudes of the northern hemisphere", valid_from: iso(NOW - 2 * H), valid_to: null, ...over });
const texts = (m) => m.scales.map((s) => `${s.name}: ${s.text}`);

describe("the reading rules, on hand-made files", () => {
  test("a current file gives the three scales by name, in the file's own words, and the file's own page", () => {
    const m = M(file(), NOW);
    assert.deepEqual(texts(m), ["Geomagnetic storm: below G1", "Radio blackout: below R1", "Solar radiation storm: below S1"]);
    assert.equal(m.generated, iso(NOW - 10 * MIN));
    assert.equal(m.link, NF + "/methods.html");
    assert.deepEqual(m.advisories, { state: "none", list: [] });
  });

  test("a level of 1 or more keeps the file's text, or is worded from the level when the text is missing", () => {
    const m = M(file({ G: { now: 3, text: "G3 (strong)", max_24h: 4 }, R: { now: 2, text: undefined, max_24h: 2 },
      S: { now: 0, text: undefined, max_24h: 1 } }), NOW);
    assert.deepEqual(texts(m), ["Geomagnetic storm: G3 (strong)", "Radio blackout: R2 (moderate)", "Solar radiation storm: below S1"]);
    assert.deepEqual(m.scales.map((s) => s.max24), ["G4", null, "S1"], "the last 24 hours only when higher than now");
  });

  test("no current reading: older than valid_for_s, dated ahead, no date, another contract, or NOAA marked stale", () => {
    assert.ok(M(file({ age: 179 }), NOW), "one minute inside three hours");
    assert.equal(M(file({ age: 181 }), NOW), null, "one minute past three hours");
    assert.ok(M(file({ age: 181, valid_for_s: 14400 }), NOW), "the file's own valid_for_s is used");
    assert.equal(M(file({ age: 61, valid_for_s: 3600 }), NOW), null);
    assert.equal(M(file({ age: 181, valid_for_s: undefined }), NOW), null, "three hours when the file states none");
    assert.ok(M(file({ age: 179, valid_for_s: "x" }), NOW));
    assert.ok(M(file({ age: -5 }), NOW), "a clock five minutes apart is tolerated");
    assert.equal(M(file({ age: -30 }), NOW), null, "a file dated half an hour ahead is not");
    assert.equal(M(file({ generated: "soon" }), NOW), null);
    assert.equal(M(file({ generated: undefined }), NOW), null);
    assert.equal(M(file({ contract: "nf-swx/2" }), NOW), null);
    assert.ok(M(file({ contract: "nf-swx/1.1" }), NOW));
    assert.ok(M(file({ contract: undefined }), NOW), "a missing contract key is tolerated");
    assert.equal(M(file({ sources: [{ id: "noaa-swpc", stale: true }] }), NOW), null);
    assert.ok(M(file({ sources: [{ id: "noaa-swpc", stale: false }, { id: "esa-swe-scint", stale: true }] }), NOW),
      "another source being stale does not hide NOAA's levels");
    assert.ok(M(file({ sources: undefined }), NOW));
    for (const junk of [null, undefined, "x", 7, []]) assert.equal(M(junk, NOW), null);
  });

  test("a level NOAA could not give reads 'not read', never 'below'; none of the three means no reading", () => {
    const m = M(file({ R: { now: null, text: "below R1" } }), NOW);
    assert.deepEqual(texts(m), ["Geomagnetic storm: below G1", "Radio blackout: not read", "Solar radiation storm: below S1"]);
    assert.equal(M(file({ G: { now: null }, R: { now: null }, S: { now: "0" } }), NOW), null);
    assert.equal(M(file({ scales: undefined }), NOW), null);
    assert.equal(M(file({ G: { now: 6 }, R: { now: -1 }, S: { now: 1.5 } }), NOW), null, "levels are whole numbers 0 to 5");
  });

  test("advisories: unread is not none; in force is worded from the centre's codes; a forecast is called one", () => {
    const state = (over) => M(file(over), NOW).advisories;
    assert.deepEqual(state({ advisories_state: "not collected yet" }), { state: "unread", list: [] });
    assert.equal(state({ advisories: undefined }), null, "a file with no list says nothing about advisories");
    assert.deepEqual(state({ advisories: [advisory({ status: "ended", in_force: false })] }), { state: "none", list: [] });
    assert.deepEqual(state({ advisories: [advisory()] }), { state: "in force", list: ["moderate HF radio effects (PECASUS)"] });
    assert.deepEqual(state({ advisories: [advisory({ effect: "GNSS", effect_name: "GNSS", level: "SEV", level_name: "severe", centre: "ACFJ" })] }).list,
      ["severe satellite navigation effects (ACFJ)"]);
    assert.deepEqual(state({ advisories: [advisory({ effect: "HF COM AND GNSS" })] }).list,
      ["moderate HF radio and satellite navigation effects (PECASUS)"]);
    assert.deepEqual(state({ advisories: [advisory({ level: null, level_name: null, forecast_level: "SEV", observed: false })] }).list,
      ["forecast severe HF radio effects (PECASUS)"]);
    assert.deepEqual(state({ advisories: [advisory({ effect: "AURORA", effect_name: "aurora", in_force: undefined })] }).list,
      ["moderate aurora effects (PECASUS)"], "an unknown code falls back to the file's name; status alone counts");
    assert.deepEqual(state({ advisories: [null, advisory({ effect: undefined, effect_name: undefined, centre: undefined, level: undefined, level_name: undefined })] }).list,
      ["space weather effects"]);
  });

  test("effect lines are quoted whole, and dropped when the file marks them stale; the link stays on Noisefloor", () => {
    const m = M(file(), NOW);
    assert.equal(m.effects.hf, "NOAA's scales are below the levels at which NOAA names HF radio effects (R1, S1 or G2).");
    assert.equal(m.effects.stale, undefined, "only entries with a text");
    assert.deepEqual(Object.keys(M(file({ effects: { hf: { text: "x" }, stale: true } }), NOW).effects), []);
    for (const about of ["http://noisefloor.theintelligence.company/space.html", "https://noisefloor.theintelligence.company.evil.example/",
      "javascript:alert(1)", undefined, 7]) {
      assert.equal(M(file({ about }), NOW).link, NF + "/", String(about));
    }
    assert.equal(M(file({ about: NF + "/space.html#now" }), NOW).link, NF + "/space.html#now");
  });
});

// ---------------------------------------------------------------- in a browser

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

const LINE = `<h1>Stand-in</h1><p id="swx" data-tic-swx hidden></p><p>Other text.</p>`;
const MODS = ["tic-time", "tic-swx"];
const live = (over = {}) => file({ now: Date.now(), ...over });
const squash = (s) => s.replace(/\s+/g, " ").trim();

test("the line: three scales in words, no advisory, the read time in the viewer's zone, one read without cookies", async () => {
  const t = await openModulePage(browser, { body: LINE, modules: MODS, swx: live({ age: 20 }), cookie: true,
    timezoneId: "America/Chicago" });
  try {
    const line = t.page.locator("#swx");
    await line.waitFor({ state: "visible" });
    const text = squash(await line.innerText());
    assert.match(text, /^Space weather now · Geomagnetic storm: below G1 · Radio blackout: below R1 · Solar radiation storm: below S1 · No ICAO aviation advisory in force · NOAA scales read \d{1,2}:\d{2} [AP]M C[SD]T · Space weather on Noisefloor ↗/);
    const when = line.locator("time");
    assert.match(await when.getAttribute("datetime"), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    const a = line.locator("a");
    assert.equal(await a.getAttribute("href"), NF + "/methods.html");
    assert.equal(await a.getAttribute("target"), "_blank");
    assert.equal(await a.getAttribute("rel"), "noopener");
    assert.match(await a.textContent(), /\(opens in a new tab\)/);
    assert.equal(await line.locator(".tic-swx-up").count(), 0, "nothing is bold on a quiet reading");
    assert.equal(t.swxHits.n, 1, "one read");
    assert.deepEqual(t.swxHits.cookie, [""], "without cookies");
    assert.deepEqual(t.strays, []);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test("a storm and an advisory in force are bold and worded; options set the lead-in, an effect line and no link", async () => {
  const body = `<p id="swx" data-tic-swx data-label="Space weather:" data-effect="hf" data-link="off" hidden></p>`;
  const t = await openModulePage(browser, { body, modules: MODS, swx: live({ G: { now: 3, text: "G3 (strong)", max_24h: 4 },
    advisories: [advisory(), advisory({ centre: "SWPC", effect: "GNSS", level: "SEV" }), advisory({ centre: "ACFJ" })],
    effects: { hf: { text: "PECASUS reports moderate (MOD) HF radio effects over high latitudes." } } }) });
  try {
    const line = t.page.locator("#swx");
    await line.waitFor({ state: "visible" });
    const text = squash(await line.innerText());
    assert.match(text, /^Space weather: · Geomagnetic storm: G3 \(strong\) \(G4 in the last 24 hours\) · Radio blackout: below R1 · /);
    assert.match(text, / · ICAO aviation advisories in force: moderate HF radio effects \(PECASUS\); severe satellite navigation effects \(SWPC\); and 1 more · /);
    assert.match(text, / · PECASUS reports moderate \(MOD\) HF radio effects over high latitudes\. · NOAA scales read /);
    assert.deepEqual(await line.locator(".tic-swx-up").allTextContents().then((a) => a.map(squash)),
      ["G3 (strong)", "ICAO aviation advisories in force: moderate HF radio effects (PECASUS); severe satellite navigation effects (SWPC); and 1 more"]);
    assert.equal(await line.locator("a").count(), 0);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test("text from the file goes in as text, never as markup", async () => {
  const hostile = `<img src=x onerror="document.title='pwned'"><b>bold</b>`;
  const t = await openModulePage(browser, { body: LINE, modules: MODS,
    swx: live({ G: { now: 1, text: hostile.slice(0, 40) }, advisories: [advisory({ effect: "X", effect_name: "<i>x</i>", centre: "<u>c</u>" })] }) });
  try {
    const line = t.page.locator("#swx");
    await line.waitFor({ state: "visible" });
    assert.equal(await line.locator("img, b, i, u").count(), 0);
    assert.ok((await line.innerText()).includes(hostile.slice(0, 40)));
    assert.equal(await t.page.title(), "Stand-in program");
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test("no current reading leaves the line hidden: a stale file, NOAA marked stale, a failed read", async () => {
  const cases = { "past three hours": live({ age: 185 }), "NOAA stale": live({ sources: [{ id: "noaa-swpc", stale: true }] }),
    "HTTP 503": { status: 503 }, "not the contract": { hello: "world" } };
  for (const [name, swx] of Object.entries(cases)) {
    const t = await openModulePage(browser, { body: LINE, modules: MODS, swx });
    try {
      assert.equal(await t.page.evaluate(() => window.TicSwx.render(document.getElementById("swx"))), false, name);
      assert.equal(await t.page.locator("#swx").isHidden(), true, name);
      assert.equal(await t.page.locator("#swx").textContent(), "", name);
      assert.equal(t.swxHits.n, 1, name + ": one read, shared by the second render");
      assert.deepEqual(t.errors.filter((e) => !/503/.test(e)), [], name);
    } finally { await t.close(); }
  }
});

test("a line on screen is hidden when its reading passes its time, and comes back after a newer read", async () => {
  let age = 170;
  const t = await openModulePage(browser, { body: LINE, modules: MODS, swx: () => live({ age }) });
  try {
    const line = t.page.locator("#swx");
    await line.waitFor({ state: "visible" });
    // Twenty minutes on, the copy held is past three hours. The module reread less than 15 minutes ago, so it only hides.
    assert.equal(await t.page.evaluate(() => window.TicSwx._check(Date.now() + 20 * 60e3).then(() => document.getElementById("swx").hidden)), true);
    assert.equal(await line.textContent(), "");
    assert.equal(t.swxHits.n, 1);
    // Once the retry gap has passed, a check reads the file again and the newer reading shows.
    age = 5;
    await t.page.evaluate(() => {
      const real = Date.now; Date.now = () => real() + 16 * 60e3;
      const fetched = window.fetch; window.asked = [];
      window.fetch = (url, init) => { window.asked.push({ url, cache: init.cache, credentials: init.credentials }); return fetched(url, init); };
    });
    await t.page.evaluate(() => window.TicSwx._check());
    await line.waitFor({ state: "visible" });
    assert.equal(t.swxHits.n, 2);
    assert.deepEqual(await t.page.evaluate(() => window.asked), [{ url: NF + "/data/swx/current.json", cache: "no-cache", credentials: "omit" }],
      "a read checks the browser's copy with the server and sends no cookies");
    assert.match(squash(await line.innerText()), /^Space weather now · Geomagnetic storm: below G1/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test("without tic-time.js the time reads in UTC; changing the time setting redraws it", async () => {
  const bare = await openModulePage(browser, { body: LINE, modules: ["tic-swx"], swx: live() });
  try {
    await bare.page.locator("#swx").waitFor({ state: "visible" });
    assert.match(await bare.page.locator("#swx time").textContent(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    assert.deepEqual(bare.errors, []);
  } finally { await bare.close(); }
  const t = await openModulePage(browser, { body: LINE, modules: MODS, swx: live(), timezoneId: "America/Chicago" });
  try {
    await t.page.locator("#swx").waitFor({ state: "visible" });
    assert.match(await t.page.locator("#swx time").textContent(), /^\d{1,2}:\d{2} [AP]M C[SD]T$/);
    await t.page.evaluate(() => window.TicTime.set({ zone: "UTC" }));
    assert.match(await t.page.locator("#swx time").textContent(), /^\d{2}:\d{2}Z$/);
  } finally { await t.close(); }
});

for (const colorScheme of ["light", "dark"]) {
  for (const phone of [false, true]) {
    test(`axe: the line with a storm and an advisory, ${colorScheme}, ${phone ? "phone at 320 px" : "desktop"}`, async () => {
      const t = await openModulePage(browser, { body: LINE, modules: MODS, phone, width: 320, colorScheme, bypassCSP: true,
        swx: live({ S: { now: 2, text: "S2 (moderate)", max_24h: 3 }, advisories: [advisory()] }) });
      try {
        await t.page.locator("#swx").waitFor({ state: "visible" });
        const v = await axe(t.page);
        assert.deepEqual(v, [], explain(v));
        const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(wide <= 0, `no sideways scroll (${wide} px)`);
      } finally { await t.close(); }
    });
  }
}
