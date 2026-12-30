// Writes the capability sheet, site/capabilities/index.html: every house-bar program under its layer, with what it
// covers, how often it updates and how many sources it reads; the addresses a machine reads; and the site check's
// record. Nothing on the sheet is typed in by hand except the wording in this file:
//   - layers, their order and each program's layer: the doctrine kit's program registry (the pinned extract in
//     tests/fixtures/kit-registry-layers.json);
//   - each program's name, address, one-line description and stage: the house bar (site/shared/tic-nav.js);
//   - update intervals, source counts and the on-time count: COP's health file;
//   - the availability line: the site check's kept runs;
//   - the working rules: the home page's own list (site/index.html, ol.standards).
// The figures are made by the readers in site/status/status.js, which the page runs again on each visit, so the
// written copy is what a reader sees with scripts off, on paper, or when a record cannot be read.
//   node tools/capability-sheet.mjs                                   read both public records, write the page
//   node tools/capability-sheet.mjs --health a.json --history b.json  from saved copies
//   node tools/capability-sheet.mjs --out file.html                   write somewhere else
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import vm from "node:vm";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const HEALTH_URL = "https://cop.theintelligence.company/data/health.json";
export const HISTORY_URL = "https://tic-sitecheck.metacog.workers.dev/history";
export const OUT = "site/capabilities/index.html";
const MCP_URL = "https://cop.theintelligence.company/mcp";
const SNAPSHOT_URL = "https://cop.theintelligence.company/data/today.geojson";

// House-bar ids the registry spells differently.
const ALIASES = {};
const STAGE = { live: "Live", beta: "Beta", invite: "Invite only" };
const TOOLS = "Tools";

const read = (root, rel) => readFileSync(path.join(root, rel), "utf8");
const plain = (x) => JSON.parse(JSON.stringify(x));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// The hub's own lists and readers, from the files the site ships.
export function hubInputs(root = ROOT) {
  const nav = {};
  vm.runInNewContext(read(root, "site/shared/tic-nav.js"),
    { window: nav, document: { currentScript: null, body: null, addEventListener() {} }, location: { hostname: "" } });
  const status = {};
  vm.runInNewContext(read(root, "site/status/status.js"), { window: status });
  const list = /<ol class="standards">([\s\S]*?)<\/ol>/.exec(read(root, "site/index.html"));
  if (!list) throw new Error("site/index.html: no <ol class=\"standards\"> to take the working rules from");
  const standards = [...list[1].matchAll(/<h([34])>([^<]+)<\/h\1><p>([^<]+)<\/p>/g)].map((m) => ({ rule: m[2], text: m[3] }));
  if (!standards.length) throw new Error("site/index.html: the standards list has no <h3> or <h4> rule with its <p> items");
  return {
    registry: JSON.parse(read(root, "tests/fixtures/kit-registry-layers.json")),
    programs: plain(nav.TicNav.programs),
    S: status.TicStatus,
    standards,
  };
}

// The house bar's programs under the registry's layers, in the registry's order: every layer first, tools last.
export function byLayer(registry, programs) {
  const layerOf = Object.fromEntries(registry.programs.map((p) => [p.id, p.layer]));
  const groups = [{ key: "all", name: registry.all, programs: [] },
    ...registry.layers.map((l) => ({ key: l.key, name: l.short || l.name, programs: [] })),
    { key: null, name: TOOLS, programs: [] }];
  for (const p of programs) {
    const id = ALIASES[p.id] || p.id;
    if (!(id in layerOf)) throw new Error(`${p.id} is in the house bar but has no entry in the program registry`);
    const g = groups.find((x) => x.key === layerOf[id]);
    if (!g) throw new Error(`${p.id}: the registry gives it layer "${layerOf[id]}", which is not one of its layers`);
    if (!STAGE[p.status]) throw new Error(`${p.id}: no wording for stage "${p.status}"`);
    g.programs.push(p);
  }
  return groups.filter((g) => g.programs.length);
}

const out = (href, text) =>
  `<a href="${esc(href)}" target="_blank" rel="noopener" aria-describedby="newtab">${esc(text)}&nbsp;<span aria-hidden="true">↗</span></a>`;

// The whole page. `health` and `history` are the two public records as read; the rest comes from hubInputs().
export function sheet({ registry, programs, S, standards, health, history }) {
  const cells = S.capCells(health);
  const checks = S.capChecks(history);
  const onTime = S.capOnTime(health);
  if (!health || !health.generated_at || !onTime) throw new Error("the health file names no programs or no time");
  if (!checks) throw new Error("the site check's history holds no finished run");
  const day = (iso) => `<time datetime="${esc(iso)}" data-tic="date" data-tic-year>${esc(S.dayText(iso))}</time>`;

  const body = byLayer(registry, programs).map((g) => `    <tbody>
      <tr class="cap-layer"><th colspan="5" scope="rowgroup">${esc(g.name)}</th></tr>
${g.programs.map((p) => {
    const c = cells[p.id] || { every: "", reads: "" };
    return `      <tr data-cap-program="${esc(p.id)}"><th scope="row">${out(p.href, p.name)}</th><td>${esc(p.short)}</td><td class="cap-every">${esc(c.every)}</td><td class="cap-reads">${esc(c.reads)}</td><td>${STAGE[p.status]}</td></tr>`;
  }).join("\n")}
    </tbody>`).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Capabilities · The Intelligence Company</title>
<link rel="canonical" href="https://theintelligence.company/capabilities/">
<meta name="description" content="The suite on one page: each program by layer, what it covers, how often it updates, how many sources it reads, and where a machine reads it.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="The Intelligence Company">
<meta property="og:title" content="Capabilities · The Intelligence Company">
<meta property="og:description" content="The suite on one page: each program by layer, what it covers, how often it updates, how many sources it reads, and where a machine reads it.">
<meta property="og:url" content="https://theintelligence.company/capabilities/">
<meta property="og:image" content="https://theintelligence.company/img/og-card.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The Intelligence Company: open-source intelligence, from seabed to orbit. A drawing shows the layers that the programs watch, stacked from land and maritime at the bottom to systems at the top.">
<meta name="twitter:card" content="summary_large_image">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#F7F5F0" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0F151E" media="(prefers-color-scheme: dark)">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23142235'/%3E%3Ccircle cx='16' cy='16' r='9' fill='none' stroke='%23e3a83b' stroke-width='3'/%3E%3Ccircle cx='16' cy='16' r='3' fill='%23e3a83b'/%3E%3C/svg%3E">
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/shared/tic-time.css">
<link rel="stylesheet" href="/shared/tic-nav.css">
</head>
<body class="cap-page">
<!-- Written by tools/capability-sheet.mjs: change the generator, not this file. -->
<a class="skip" href="#main">Skip to content</a>
<div id="tic-nav"></div>

<header>
<div class="util">
  <div class="wrap util-inner">
    <span>Publicly available information only</span>
    <span class="util-time"><span id="time-settings"></span></span>
  </div>
</div>
<div class="wrap mast">
  <div class="mast-inner">
    <a class="brand" href="/">
      <svg class="mark" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="13" fill="none" stroke="#E3A83B" stroke-width="3.5"/><circle cx="17" cy="17" r="4.5" class="mark-dot"/></svg>
      <span>The Intelligence Company <span class="brand-line">Monitoring of world events from public sources</span></span>
    </a>
  </div>
</div>
</header>

<main id="main" class="wrap tagging cap">
  <p class="kicker">Capabilities</p>
  <h1 class="section-h">The suite on one page</h1>
  <p class="tagging-lede">Every program in the suite under the layer it watches: what it covers, how often it
    updates and how many sources it reads. Publicly available information only.</p>
  <p class="st-sum">Update and source figures are COP's reading of each program's feed, <span id="cap-asof">${day(health.generated_at)}</span>.
    A blank means COP's record gives no figure for that program.</p>

  <div class="tagging-scroll" tabindex="0" role="region" aria-label="Each program, by layer">
  <table class="tagging-table cap-table">
    <caption class="st-cap">Each program, by layer</caption>
    <thead><tr><th scope="col">Program</th><th scope="col">What it covers</th><th scope="col">Updates</th><th scope="col">Reads</th><th scope="col">Stage</th></tr></thead>
${body}
  </table>
  </div>

  <div class="cap-cols">
  <section aria-labelledby="cap-reach-h">
    <h2 class="tagging-h" id="cap-reach-h">Reach the data</h2>
    <ul class="points">
      <li><strong>For AI agents.</strong> COP's MCP server, read-only, public, no sign-in: <span class="cap-url">${esc(MCP_URL)}</span></li>
      <li><strong>As a file.</strong> COP's snapshot of every program's latest findings, each item with its sources, their licences and a credit line:
        <span class="cap-url">${out(SNAPSHOT_URL, SNAPSHOT_URL.replace("https://", ""))}</span></li>
      <li><strong>The record behind this page.</strong> <span class="cap-url">${out(HEALTH_URL, HEALTH_URL.replace("https://", ""))}</span></li>
    </ul>
  </section>
  <section aria-labelledby="cap-avail-h">
    <h2 class="tagging-h" id="cap-avail-h">Availability</h2>
    <p>The site check opens every program's page in a browser twice a day:
      <span id="cap-checks">${esc(checks.text)}, ${day(checks.from)} to ${day(checks.to)}.</span>
      By COP's last reading, <span id="cap-ontime">${esc(onTime)}</span>. Two checks a day are not continuous
      monitoring, and a late program or a failed page says nothing about what is happening in the world.
      The state now is on the <a href="/status/">Status</a> page.</p>
  </section>
  <section aria-labelledby="cap-terms-h">
    <h2 class="tagging-h" id="cap-terms-h">Sources and terms</h2>
    <p>Each program states the sources it reads, the terms they come under and its credit line, in its feed and on
      its own page. They are gathered program by program on the <a href="/sources/">Sources and licences</a> page.</p>
  </section>
  <section aria-labelledby="cap-work-h">
    <h2 class="tagging-h" id="cap-work-h">How we work</h2>
    <ul class="points">
${standards.map((s) => `      <li><strong>${esc(s.rule)}.</strong> ${esc(s.text)}</li>`).join("\n")}
    </ul>
  </section>
  </div>

  <p class="cap-contact">Contact: <a href="mailto:support@theintelligence.company">support@theintelligence.company</a> · theintelligence.company</p>
</main>

<footer class="foot">
  <div class="wrap foot-inner">
    <p>&copy; 2026 Thomas Brummer · The Intelligence Company</p>
    <p><a href="/about/">About</a> · <a href="/how-it-works/">How the programs work</a> · <a href="https://github.com/metacog-osint" target="_blank" rel="noopener" aria-describedby="newtab">Code on GitHub&nbsp;<span aria-hidden="true">↗</span></a>. Most of it is under the AGPL-3.0 licence.</p>
    <p>Page views are counted with Cloudflare Web Analytics, which sets no cookies. If you change the time settings or minimize the top bar, your browser keeps that choice for up to a year in a cookie that the company's other sites also read.</p>
  </div>
</footer>
<p id="newtab" hidden>Opens in a new tab</p>
<script src="/shared/tic-time.js"></script>
<script src="/shared/tic-nav.js"></script>
<script src="/status/status.js"></script>
<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "b57ed2949a6842e5a45837b0b6f8aef2", "spa": false}'></script>
</body>
</html>
`;
}

async function record(file, url) {
  if (file) return JSON.parse(readFileSync(file, "utf8"));
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

export async function build({ health, history, out: outFile, root = ROOT } = {}) {
  const html = sheet({ ...hubInputs(root), health: await record(health, HEALTH_URL), history: await record(history, HISTORY_URL) });
  const target = path.resolve(root, outFile || OUT);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, html);
  return target;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const arg = (name) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : undefined; };
  build({ health: arg("health"), history: arg("history"), out: arg("out") })
    .then((f) => console.log("wrote " + f))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
