// The Status and Sources pages' reading of the two public records (site/status/status.js): the site check's run and
// COP's health file. No browser, no network: `node --test status.test.js`.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { read } from "./lib/source.js";

function load() {
  const window = {};
  vm.runInNewContext(read("site/status/status.js"), { window });
  return window.TicStatus;
}
const S = load();
const plain = (x) => JSON.parse(JSON.stringify(x));

const RUN = {
  contract: "tic-sitecheck/1.2", finished_at: "2026-12-09T17:12:00.026Z", sites: 3, ok: 2, failed: ["vis"],
  results: [
    { id: "hub", url: "https://theintelligence.company/", ok: true, problems: [], warnings: [], load_ms: 1340, tries: 1 },
    { id: "cop", url: "https://cop.theintelligence.company/", ok: true, problems: [], warnings: ["no .legend, but a map drew"], load_ms: 584, tries: 2 },
    { id: "vis", url: "https://vis.theintelligence.company/", ok: false, problems: ["HTTP 503", "no house bar"], warnings: [], load_ms: 0, tries: 2 },
  ],
  other_work: [{ id: "propertycast", url: "https://propertycast.theintelligence.company/", ok: true }],
};

test("the script loads without a page and publishes its readers", () => {
  for (const f of ["checkRows", "checkSummary", "historyLines", "laneLine", "dataRows", "dataSummary", "every"]) {
    assert.equal(typeof S[f], "function", f);
  }
});

test("each checked page reads Opened, what a warning means in plain words, or Failed with the check's own reason", () => {
  const rows = plain(S.checkRows(RUN, { hub: "This site", cop: "COP" }));
  assert.deepEqual(rows.map((r) => [r.name, r.result, r.detail, r.seconds]), [
    ["This site", "Opened", "", "1.3 s"],
    ["COP", "The page opened on the second try. Its map drew, but a part the check looks for was missing.", "", "0.6 s"],
    ["vis", "Failed", "HTTP 503; no house bar", ""],
  ]);
  assert.equal(S.checkSummary(RUN), "2 of 3 pages opened.");
  assert.equal(S.checkSummary({}), "", "nothing to say without a run");
  assert.equal(S.checkNote(RUN), " The count includes 1 page outside the suite, not listed here.");
  assert.equal(S.checkNote({ results: [] }), "", "no note when every counted page is listed");
});

test("a warning is given by its meaning, once, and an unknown one points to the check's record", () => {
  const result = (r) => plain(S.checkRows({ results: [{ id: "x", ok: true, ...r }] }))[0].result;
  const NO_GL = "but the check's browser has no WebGL";
  assert.equal(result({ warnings: [`no .maplibregl-map, ${NO_GL}, so the map could not be judged`, `no .maplibregl-map (named by the page's data-sitecheck), ${NO_GL}`] }),
    "The page opened. The check's browser cannot draw this map, so the map was not checked.");
  assert.equal(result({ warnings: ["feed: /feeds/feed.xml did not load: The operation was aborted due to timeout"] }),
    "The page opened. Its subscription feed could not be read during the check.");
  assert.equal(result({ warnings: ["a warning written after this page"] }), "The page opened. The check gave a warning, which is in its own record.");
  assert.equal(result({ tries: 2 }), "Opened on the second try");
  assert.equal(result({ warnings: [] }), "Opened");
});

test("only the suite's pages are listed: the check's other work stays off the page", () => {
  assert.ok(!S.checkRows(RUN).some((r) => r.id === "propertycast"));
});

test("earlier runs name what failed, and skip entries without a time", () => {
  const lines = plain(S.historyLines([
    { finished_at: "2026-12-09T05:11:57Z", ok: 21, sites: 21, failed: [] },
    { finished_at: "2026-12-08T17:11:45Z", ok: 19, sites: 21, failed: ["vis", { id: "wake" }] },
    { ok: 1, sites: 1 },
  ]));
  assert.deepEqual(lines, [
    { at: "2026-12-09T05:11:57Z", text: "21 of 21 pages opened" },
    { at: "2026-12-08T17:11:45Z", text: "19 of 21 pages opened; failed: vis, wake" },
  ]);
  assert.deepEqual(plain(S.historyLines(null)), []);
});

const HEALTH = {
  generated_at: "2026-12-09T18:21:15Z",
  programs: [
    { id: "elements", name: "Elements", site: "https://elements.theintelligence.company", licence: "Elements code GNU AGPL-3.0",
      attribution: "Elements, The Intelligence Company.",
      refresh: { every_hours: 0.5, runs: "05 and 35 past every hour", status: "on_time", last_update: "2026-12-09T18:05:40Z",
        lanes: { usgs: { state: "fresh" }, emsc: { state: "fresh" }, gdacs: { state: "failing" }, nhc: { state: "up" }, x: { state: "odd" } } } },
    { id: "wake", name: "Wake", refresh: { every_hours: 6, status: "late", last_update: "2026-12-08T01:00:00Z", lanes: {} } },
    { id: "vis", name: "Vis", refresh: { status: "not_read" } },
    { id: "new", name: "New" },
  ],
};

test("each program reads in COP's words, with its sources counted by state", () => {
  const rows = plain(S.dataRows(HEALTH));
  assert.deepEqual(rows.map((r) => [r.name, r.status, r.late, r.every, r.sources]), [
    ["Elements", "On time", false, "Every 30 min", "5 sources: 2 fresh, 1 up, 1 failing, 1 odd"],
    ["Wake", "Late", true, "Every 6 h", ""],
    ["Vis", "Not read", true, "", ""],
    ["New", "No time given", false, "", ""],
  ]);
  assert.equal(rows[0].licence, "Elements code GNU AGPL-3.0");
  assert.equal(rows[0].credit, "Elements, The Intelligence Company.");
  assert.equal(S.dataSummary(HEALTH), "1 of 4 programs on time.");
  assert.equal(S.dataSummary({ programs: [] }), "");
});

test("a failing source is counted as failing, never folded into a quiet total", () => {
  assert.match(S.laneLine(HEALTH.programs[0].refresh), /1 failing/);
  assert.equal(S.laneLine({ lanes: { a: { state: "fresh" } } }), "1 source: 1 fresh");
});

test("the status script names its four records as constants, so the CSP test can see their origins", () => {
  const src = read("site/status/status.js");
  const urls = [...src.matchAll(/var [A-Z_]+ = "(https:\/\/[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(urls.map((u) => new URL(u).origin).sort(), [
    "https://cop.theintelligence.company", "https://cop.theintelligence.company", "https://tic-sitecheck.metacog.workers.dev", "https://tic-sitecheck.metacog.workers.dev"]);
  assert.ok(!/\sstyle=\\?["']/.test(src) && !/innerHTML/.test(src), "no inline styles and no innerHTML");
});

test("sourcesFor lists a program's named sources in name order and skips unnamed ones", () => {
  const cat = { sources: [
    { id: "b", name: "beta feed", licence: "CC0", programs: ["x", "y"] },
    { id: "a", name: "Alpha feed", programs: ["x"] },
    { id: "n", name: "", licence: "z", programs: ["x"] },
    { id: "o", name: "Other", licence: "z", programs: ["y"] },
  ] };
  assert.deepEqual(plain(S.sourcesFor(cat, "x")).map((r) => [r.name, r.licence]), [["Alpha feed", ""], ["beta feed", "CC0"]]);
  assert.deepEqual(plain(S.sourcesFor({}, "x")), []);
  assert.deepEqual(plain(S.sourcesFor(null, "x")), []);
});
