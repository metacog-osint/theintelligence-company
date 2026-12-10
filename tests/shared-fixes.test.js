// Edge cases in the shared files: tic-time's month names and locale, tic-related's "Open in" links and ids,
// tic-tabs' hash decoding, and the hub's 404 markup and headers. No browser: `node --test shared-fixes.test.js`.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { read } from "./lib/source.js";

// tic-time in a bare window. `lang` stands in for the browser's language: Intl formats with no locale use it.
function loadTime(zone, lang) {
  const store = { tic_time: JSON.stringify({ zone, clock: "auto" }) };
  const DTF = function (loc, o) { return new Intl.DateTimeFormat(loc === undefined ? lang : loc, o); };
  DTF.supportedLocalesOf = Intl.DateTimeFormat.supportedLocalesOf;
  const IntlBox = Object.assign(Object.create(Intl), { DateTimeFormat: DTF });
  const window = { addEventListener() {} };
  const box = {
    window, Intl: IntlBox, Date, Math, Number, String, Array, JSON, Object, RegExp, encodeURIComponent, decodeURIComponent,
    navigator: { language: lang },
    document: { cookie: "", readyState: "complete", querySelectorAll: () => [], addEventListener() {} },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
  };
  vm.runInNewContext(read("site/shared/tic-time.js"), box);
  window.TicTime.set({ zone, clock: "auto" });
  return window.TicTime;
}

test("tic-time: a Zulu date in September reads Sep, as the year form does", () => {
  const T = loadTime("UTC", "en-GB");
  assert.equal(T.format("2026-09-15T06:00:00Z"), "15 Sep 06:00Z");
  assert.equal(T.format("2026-09-15T06:00:00Z", { year: true }), "15 Sep 2026 06:00Z");
});

test("tic-time: a non-English browser still gets English, Gregorian dates and Latin digits", () => {
  for (const [zone, lang] of [["Europe/Berlin", "de-DE"], ["Asia/Tehran", "fa-IR"], ["Asia/Shanghai", "zh-CN"]]) {
    const s = loadTime(zone, lang).format("2027-01-15T18:05:00Z", { year: false });
    assert.match(s, /^Jan 1[56], \d{1,2}:\d{2}/, `${lang}: ${s}`);
    assert.ok(/^[\x20-\x7e ]+$/.test(s), `${lang}: only ASCII text in ${JSON.stringify(s)}`);
  }
});

test("tic-time: an English browser keeps its own order", () => {
  assert.equal(loadTime("America/Chicago", "en-US").format("2027-01-15T18:05:00Z", { year: false }).replace(/ /g, " "), "Jan 15, 12:05 PM CST");
});

test("tic-time: a date outside the current year says the year, unless year: false", () => {
  const t = loadTime("UTC", "en-US");
  const y = new Date().getUTCFullYear();
  assert.match(t.format(`${y - 1}-03-08T16:00:00Z`, { time: false }), new RegExp(`${y - 1}`));
  assert.doesNotMatch(t.format(`${y}-03-08T16:00:00Z`, { time: false }), new RegExp(`${y}`));
  assert.doesNotMatch(t.format(`${y - 1}-03-08T16:00:00Z`, { time: false, year: false }), new RegExp(`${y - 1}`));
});

// tic-related's link rules, from the module in a bare window.
function loadRelated() {
  const window = {};
  vm.runInNewContext(read("site/shared/tic-related.js"), { window, document: { readyState: "complete", querySelectorAll: () => [] },
    Date, Intl, Math, Number, String, Array, JSON, Promise, URL });
  return window.TicRelated;
}

test("tic-related: an item's link is used only on its program's own origin", () => {
  const R = loadRelated(), base = "https://vigil.theintelligence.company";
  assert.equal(R._openHref(base + "/x", base), base + "/x");
  assert.equal(R._openHref("https://vigil.theintelligence.company.evil.example/x", base), base);
  assert.equal(R._openHref("https://vigil.theintelligence.company@evil.example/x", base), base);
  assert.equal(R._openHref("not a url", base), base);
});

test("tic-related: a program id that isn't letters, digits and hyphens builds no link", () => {
  const R = loadRelated(), idx = { programs: {} };
  assert.equal(R._program("evil.example/x#", idx), null);
  assert.equal(R._program("relief", idx).href, "https://relief.theintelligence.company");
});

test("tic-tabs: a malformed hash can't throw out of setup", () => {
  const src = read("site/shared/tic-tabs.js");
  const call = /[^\n]*decodeURIComponent\(\(location\.hash[^\n]*/.exec(src);
  assert.ok(call && /\btry\b/.test(call[0]), "decodeURIComponent(location.hash) sits in a try");
});

test("404.html: every </ul> closes a <ul>", () => {
  const html = read("site/404.html");
  assert.equal((html.match(/<\/ul>/g) || []).length, (html.match(/<ul\b/g) || []).length);
});

test("firebase.json: Permissions-Policy and the CSP's form-action are set for every page", () => {
  const all = JSON.parse(read("firebase.json")).hosting.find((h) => h.target === "hub").headers
    .find((h) => h.source === "**").headers;
  const get = (k) => (all.find((h) => h.key === k) || {}).value || "";
  assert.match(get("Permissions-Policy"), /geolocation=\(self\)/);
  assert.match(get("Permissions-Policy"), /camera=\(\)/);
  assert.match(get("Content-Security-Policy"), /form-action 'self'/);
});
