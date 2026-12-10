// The capability sheet (site/capabilities/index.html) and its generator (tools/capability-sheet.mjs): what the
// readers in status.js make of the two public records, what the generator writes from them, and that the committed
// page is the generator's own output with nothing changed by hand. No browser, no network:
// `node --test capability-sheet.test.js`. The page in a browser: capability-page.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { read, ticNav } from "./lib/source.js";
import { readFixture } from "./lib/registry.js";
import { hubInputs, byLayer, sheet } from "../tools/capability-sheet.mjs";

const IN = hubInputs();
const S = IN.S;
const plain = (x) => JSON.parse(JSON.stringify(x));
const fixture = (f) => JSON.parse(read("tests/fixtures/" + f));
const HEALTH = fixture("cop-health-status.json");
const HISTORY = fixture("sitecheck-history.json");
const PAGE = read("site/capabilities/index.html").replace(/\r\n/g, "\n");
const INDEX = read("site/index.html");

// The parts of the page that carry a record's figures; everything else is the generator's fixed text.
const skeleton = (html) => html
  .replace(/<td class="cap-(every|reads)">[^<]*<\/td>/g, '<td class="cap-$1"></td>')
  .replace(/<span id="cap-(asof|checks|ontime)">[\s\S]*?<\/span>/g, '<span id="cap-$1"></span>');

test("update intervals and source counts come from COP's health file, with COP's own line from its cycle", () => {
  const health = { generated_at: "2026-12-09T20:21:18Z", refresh: { cop: { every_hours: 2 } }, programs: [
    { id: "elements", refresh: { every_hours: 0.5, status: "on_time", lanes: { usgs: { state: "fresh" }, gdacs: { state: "failing" } } } },
    { id: "watchfloor", refresh: { every_hours: 24, status: "on_time", lanes: {} } },
    { id: "vis", refresh: { status: "not_read" } },
  ] };
  assert.deepEqual(plain(S.capCells(health)), {
    elements: { every: "Every 30 min", reads: "2 sources" },
    watchfloor: { every: "Every 24 h", reads: "" },
    vis: { every: "", reads: "" },
    cop: { every: "Every 2 h", reads: "3 programs" },
  }, "a failing source is still a source the program reads; no figure is invented where the record has none");
  assert.equal(S.capOnTime(health), "2 of 3 programs were on time against their own schedules");
  assert.equal(S.capOnTime({ programs: [{ id: "a", refresh: { status: "late" } }] }), "0 of 1 program was on time against its own schedule");
  assert.equal(S.capOnTime({ programs: [] }), "", "nothing to say without programs");
  assert.deepEqual(plain(S.capCells({ refresh: { cop: { every_hours: 2 } }, programs: [] })), {}, "no line for COP when it read nothing");
});

test("the availability line counts the kept runs that found every page open, and names the first and last", () => {
  const c = plain(S.capChecks([
    { finished_at: "2026-12-09T17:12:00Z", ok: 21, sites: 21 },
    { finished_at: "2026-12-09T05:11:57Z", ok: 20, sites: 21, failed: ["vis"] },
    { finished_at: "2026-12-08T17:11:45Z", ok: 21, sites: 21 },
    { ok: 21, sites: 21 }, null,
  ]));
  assert.deepEqual(c, { text: "2 of its last 3 runs found every page open", from: "2026-12-08T17:11:45Z", to: "2026-12-09T17:12:00Z" });
  assert.equal(S.capChecks([{ finished_at: "2026-12-09T17:12:00Z", ok: 3, sites: 3 }]).text, "1 of its last 1 run found every page open");
  assert.equal(S.capChecks([]), null);
  assert.equal(S.capChecks("down"), null);
  assert.equal(S.dayText("2026-12-09T20:21:18Z"), "9 Dec 2026");
  assert.equal(S.dayText("2026-12-31T23:30:00-06:00"), "1 Jan 2027", "the UTC day");
  assert.equal(S.dayText(""), "");
  assert.equal(S.dayText("soon"), "");
});

test("programs sit under the registry's layers in the registry's order: every layer first, tools last", () => {
  const reg = readFixture();
  const groups = byLayer(IN.registry, IN.programs);
  const order = [reg.all, ...reg.layers.map((l) => l.short || l.name), "Tools"];
  assert.deepEqual(groups.map((g) => g.name), order.filter((n) => groups.some((g) => g.name === n)), "layer order");
  assert.equal(groups[0].name, reg.all);
  assert.deepEqual(groups[0].programs.map((p) => p.id), ["cop", "verdict"]);
  assert.equal(groups.at(-1).name, "Tools");
  assert.deepEqual(groups.flatMap((g) => g.programs.map((p) => p.id)).sort(), ticNav().programs.map((p) => p.id).sort(),
    "every house-bar program once, and nothing else");
});

test("the generator stops on a program the registry does not know, or a stage it has no word for", () => {
  const extra = [...IN.programs, { id: "newcomer", name: "Newcomer", href: "https://example.org", short: "x", status: "beta" }];
  assert.throws(() => byLayer(IN.registry, extra), /newcomer is in the house bar but has no entry in the program registry/);
  const odd = IN.programs.map((p) => (p.id === "cop" ? { ...p, status: "alpha" } : p));
  assert.throws(() => byLayer(IN.registry, odd), /cop: no wording for stage "alpha"/);
  assert.throws(() => sheet({ ...IN, health: { programs: [] }, history: HISTORY }), /names no programs or no time/);
  assert.throws(() => sheet({ ...IN, health: HEALTH, history: [] }), /holds no finished run/);
});

test("the sheet written from sample records shows each program's line, figures and stage", () => {
  const html = sheet({ ...IN, health: HEALTH, history: HISTORY });
  const rows = [...html.matchAll(/<tr data-cap-program="([^"]+)"><th scope="row"><a href="([^"]+)"[^>]*>([^<&]+)&nbsp;.*?<\/th><td>([^<]*)<\/td><td class="cap-every">([^<]*)<\/td><td class="cap-reads">([^<]*)<\/td><td>([^<]*)<\/td><\/tr>/g)]
    .map((m) => m.slice(1));
  const nav = ticNav().programs;
  assert.equal(rows.length, nav.length);
  const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  for (const p of nav) {
    const r = rows.find((x) => x[0] === p.id);
    assert.ok(r, p.id);
    assert.equal(r[1], p.href, `${p.id}: address from the house bar`);
    assert.equal(r[2], p.name, `${p.id}: name from the house bar`);
    assert.equal(unesc(r[3]), p.short, `${p.id}: the house bar's own one-line description`);
    assert.equal(r[6], { live: "Live", beta: "Beta", invite: "Invite only" }[p.status], `${p.id}: stage`);
  }
  const fig = Object.fromEntries(rows.map((r) => [r[0], [r[4], r[5]]]));
  assert.deepEqual(fig.elements, ["Every 30 min", "3 sources"]);
  assert.deepEqual(fig.wake, ["Every 6 h", "1 source"]);
  assert.deepEqual(fig.vis, ["Every 12 h", ""]);
  assert.deepEqual(fig.cop, ["", ""], "this sample has no cycle for COP");
  assert.deepEqual(fig.verdict, ["", ""], "a program COP does not read has no figures");
  assert.match(html, /<span id="cap-checks">1 of its last 2 runs found every page open, <time datetime="2026-11-07T05:11:57Z" data-tic="date" data-tic-year>7 Nov 2026<\/time> to <time datetime="2026-11-07T17:12:00Z" data-tic="date" data-tic-year>7 Nov 2026<\/time>\.<\/span>/);
  assert.match(html, /<span id="cap-ontime">1 of 3 programs were on time against their own schedules<\/span>/);
  assert.match(html, /<span id="cap-asof"><time datetime="2026-11-07T17:30:00Z" data-tic="date" data-tic-year>7 Nov 2026<\/time><\/span>/);
});

test("the committed page is the generator's output: only the records' figures differ from a fresh run", () => {
  assert.equal(skeleton(PAGE), skeleton(sheet({ ...IN, health: HEALTH, history: HISTORY })),
    "site/capabilities/index.html differs from what tools/capability-sheet.mjs writes: change the generator and run it");
  assert.match(PAGE, /<span id="cap-checks">\d+ of its last \d+ runs? found every page open, <time /, "the committed copy carries a real availability line");
  assert.match(PAGE, /<span id="cap-ontime">\d+ of \d+ programs? (was|were) on time/);
  const filled = [...PAGE.matchAll(/<td class="cap-every">([^<]*)<\/td>/g)].filter((m) => m[1]).length;
  assert.ok(filled >= 10, `the committed copy carries update figures (${filled} programs)`);
});

test("the working rules on the sheet are the home page's own list, word for word", () => {
  const list = /<ol class="standards">([\s\S]*?)<\/ol>/.exec(INDEX)[1];
  const home = [...list.matchAll(/<h([34])>([^<]+)<\/h\1><p>([^<]+)<\/p>/g)].map((m) => `<li><strong>${m[2]}.</strong> ${m[3]}</li>`);
  assert.ok(home.length >= 3);
  for (const li of home) assert.ok(PAGE.includes(li), `the sheet carries: ${li}`);
});

test("the sheet follows the hub's page rules and makes no claim the records don't carry", () => {
  assert.ok(PAGE.includes("<title>Capabilities · The Intelligence Company</title>"));
  assert.ok(PAGE.includes('<link rel="canonical" href="https://theintelligence.company/capabilities/">'));
  assert.ok(!/<script>(?!<\/)/.test(PAGE) && !/\sstyle="/.test(PAGE), "no inline script or style under the CSP");
  assert.ok(PAGE.includes('<script src="/status/status.js"></script>'), "the page fills itself with status.js");
  const foot = /<footer[\s\S]*<\/footer>/.exec(PAGE)[0];
  assert.match(foot, /&copy; 2026 Thomas Brummer · The Intelligence Company · Fargo-Moorhead, ND\/MN/);
  assert.match(foot, /No analytics or tracking\./);
  for (const m of PAGE.matchAll(/<a href="(https:[^"]+)"([^>]*)>/g)) {
    assert.match(m[2], /target="_blank" rel="noopener" aria-describedby="newtab"/, `${m[1]} opens a new tab and says so`);
  }
  assert.ok(PAGE.includes("https://cop.theintelligence.company/mcp"), "the MCP address");
  assert.ok(PAGE.includes('href="mailto:support@theintelligence.company"'), "the contact address");
  assert.ok(PAGE.includes('<a href="/status/">') && PAGE.includes('<a href="/sources/">'), "links the live Status and Sources pages");
  assert.match(PAGE, /not continuous\s+monitoring/, "says what two checks a day are not");
  const text = PAGE.replace(/<[^>]+>/g, " ");
  for (const word of [/uptime/i, /guarantee/i, /\bSLA\b/, /\bGNSS\b/]) assert.ok(!word.test(text), `the sheet does not say ${word}`);
});

test("the sheet is linked from the home page's footer and listed in the sitemap", () => {
  const foot = /<footer[\s\S]*<\/footer>/.exec(INDEX)[0];
  assert.ok(foot.includes('<a href="/capabilities/">'), "the home page's footer links /capabilities/");
  assert.ok(read("site/sitemap.xml").includes("<loc>https://theintelligence.company/capabilities/</loc>"), "sitemap.xml lists /capabilities/");
});
