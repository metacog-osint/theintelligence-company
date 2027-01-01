// House rules for the hub site, checked from its files. No browser, no network, no packages: `node --test site.test.js`.
// Each test's name states its rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { ROOT, SITE, read, ticNav, oe, feedUrls, veteransOrigins, productList, links, houseDate } from "./lib/source.js";

const INDEX = read("site/index.html");
const NOT_FOUND = read("site/404.html");
const SITE_JS = read("site/site.js");
const OE_JS = read("site/oe/oe.js");
const STATUS_JS = read("site/status/status.js");
const STATUS_PAGE = read("site/status/index.html");
const SOURCES_PAGE = read("site/sources/index.html");
const NAV = ticNav();
const OE = oe();
const HTML_PAGES = { "index.html": INDEX, "404.html": NOT_FOUND };
const SCRIPTS = Object.fromEntries(["site.js", "oe/oe.js", "shared/tic-nav.js", "shared/tic-time.js",
  "shared/tic-related.js", "shared/tic-tabs.js", "shared/tic-fold.js", "shared/tic-area.js", "shared/tic-swx.js"]
  .map((f) => [f, read("site/" + f)]));
const byHref = (a, b) => a.href.localeCompare(b.href);
const STATUS_WORDS = { live: "Live", beta: "Beta", invite: "Invite only" };

// ---------------------------------------------------------------- the program lists agree

test("the home page's product list and the house bar list the same programs, names, links and statuses", () => {
  const home = productList(INDEX).filter((p) => !/data-offbar/.test(p.li)).map((p) => ({ name: p.name, href: p.href, status: p.statusClass })).sort(byHref);
  const bar = NAV.programs.map((p) => ({ name: p.name, href: p.href, status: p.status })).sort(byHref);
  assert.deepEqual(home, bar, "keep PROGRAMS in tic-nav.js in step with the product list in index.html");
});

test("each product list status reads the same as its class (Live · Open, Beta · Open, Invite only · Open)", () => {
  for (const [page, html] of Object.entries(HTML_PAGES)) {
    for (const p of productList(html)) {
      assert.ok(STATUS_WORDS[p.statusClass], `${page}: ${p.name} has an unknown status class st-${p.statusClass}`);
      assert.equal(p.statusText, STATUS_WORDS[p.statusClass] + " · Open", `${page}: ${p.name}'s status text`);
    }
  }
});

test("the product list runs COP first, then programs by home layer from Systems down, then the other tools", () => {
  const order = productList(INDEX).map((p) => p.a);
  const layerOf = (a) => (/data-product="([a-z0-9]+)"/.exec(a) || [])[1];
  const ids = [...INDEX.matchAll(/<li data-product="([a-z0-9]+)" data-layer="([a-z]+)"/g)].map((m) => ({ id: m[1], layer: m[2] }));
  assert.ok(ids.length > 0, "the product list's items carry data-product and data-layer");
  assert.equal(ids[0].id, "cop", "COP comes first");
  assert.equal(ids[0].layer, "all");
  const rank = (l) => (l === "all" ? -1 : OE.LK.indexOf(l) < 0 ? OE.LK.length : OE.LK.indexOf(l)); // Verdict joins COP under "Every layer"
  const ranks = ids.slice(1).map((x) => rank(x.layer));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), "programs follow the drawing's layer order");
  for (const x of ids.slice(1)) {
    const p = OE.PROGRAMS.find((q) => q.id === x.id);
    if (p && p.home) assert.equal(x.layer, p.home, `${x.id}'s data-layer is its home layer on the drawing`);
  }
  assert.ok(order.length >= ids.length && layerOf);
});

test("How we work names no time-zone feature (the Time button already says the zone; 31 Oct and 15 Nov 2026)", () => {
  const std = /<section id="standards"[\s\S]*?<\/section>/.exec(INDEX)[0];
  assert.ok(!/time zone|your clock/i.test(std));
});

test("house bar v2.0: each program's layer is its home layer on the drawing, and the menu runs in the drawing's layer order", () => {
  const order = ["all", ...OE.LK];
  for (const p of NAV.programs.filter((q) => q.group === "layers")) {
    const drawn = OE.PROGRAMS.find((q) => q.id === p.id);
    assert.equal(p.layer, drawn.home || (drawn.core ? "all" : undefined), `${p.name}'s layer in tic-nav.js vs its home in oe.js`);
  }
  const ranks = NAV.programs.map((p) => (p.group === "tools" ? order.length : order.indexOf(p.layer)));
  assert.ok(ranks.every((r) => r >= 0), "every program across the layers names a layer");
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), "PROGRAMS in tic-nav.js runs in the drawing's layer order");
});

test("COP is described the same way in the house bar and on the hub (15 Nov 2026: convergence, not checking)", () => {
  const cop = NAV.programs.find((p) => p.id === "cop");
  assert.equal(cop.long, OE.PROGRAMS.find((p) => p.id === "cop").line);
  for (const s of [cop.label, cop.short, cop.long]) assert.ok(!/\b(check|checks|verif)/i.test(s.replace("checked by Verdict", "")), s);
});

test("each program row links to its own section of /sources/, named for the program (10 Dec 2026)", () => {
  const SOURCES = read("site/sources/index.html");
  for (const p of productList(INDEX)) {
    const m = /<a class="p-src" href="\/sources\/#(src-[a-z0-9]+)" aria-label="([^"]+)">Sources and processing<\/a>$/.exec(p.a);
    assert.ok(m, `${p.name}: the row ends with its Sources and processing link`);
    assert.ok(SOURCES.includes(`id="${m[1]}"`), `${p.name}: /sources/ has #${m[1]}`);
    assert.ok(new RegExp(`<h2 class="tagging-h" id="${m[1]}">${p.name}</h2>`).test(SOURCES), `${p.name}: #${m[1]} heads that program`);
    assert.equal(m[2], `${p.name}: sources and processing`);
  }
});

test("404.html's product list is the home page's, link for link and in the same order", () => {
  const home = productList(INDEX).map((p) => p.a);
  const nf = productList(NOT_FOUND).map((p) => p.a);
  assert.deepEqual(nf, home, "copy the product list from index.html into 404.html");
});

test("the drawing's linked programs are the house bar's programs across the layers, with the same names, links and statuses", () => {
  const drawn = OE.PROGRAMS.filter((p) => p.href).map((p) => ({ id: p.id, name: p.name, href: p.href, status: p.status }));
  const bar = NAV.programs.filter((p) => p.group === "layers").map((p) => ({ id: p.id, name: p.name, href: p.href, status: p.status }));
  const sort = (a, b) => a.id.localeCompare(b.id);
  assert.deepEqual(drawn.sort(sort), bar.sort(sort), "keep PROGRAMS in oe/oe.js in step with tic-nav.js");
});

test("the drawing's legend has one entry for each label, each with its own mark", () => {
  const legend = /<ul class="oe-legend"[\s\S]*?<\/ul>/.exec(INDEX)[0];
  const rows = [...legend.matchAll(/<li><i class="oe-sdot k-([a-z]+)" aria-hidden="true"><\/i>([^<]+)<\/li>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [["live", "Live"], ["beta", "Beta"], ["dev", "In development"], ["plan", "Planned"], ["hot", "Unusual findings today"]]);
  const css = read("site/oe/oe.css");
  for (const [k] of rows) assert.ok(css.includes(`.k-${k} {`), `oe.css draws .k-${k}`);
  for (const p of OE.PROGRAMS) assert.ok(rows.some(([k]) => k === (p.status === "planned" ? "plan" : p.status)), `${p.name}: ${p.status} is in the legend`);
});

test("the methods page defines Live and Beta, and says what is still open for every Beta program and no other", () => {
  // The build writes LF and a Windows checkout has CRLF, so line ends are left out of the comparison.
  const lf = (p) => read(p).replace(/\r\n/g, "\n");
  const own = lf("tools/live-and-beta.html");
  const page = lf("site/methods/index.html");
  assert.ok(page.includes(own), "site/methods/index.html carries tools/live-and-beta.html as written");
  assert.ok(page.indexOf(own) < page.indexOf('id="watchfloor"'), "before the first card");
  assert.equal((own.split("<table")[0].match(/<li><strong>/g) || []).length, 5, "five conditions");
  const rows = [...own.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><\/tr>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map((r) => r[0]), NAV.programs.filter((p) => p.status === "beta").map((p) => p.name), "in the menu's order");
  for (const [name, line] of rows) assert.match(line, /^[A-Z].{20,}\.$/, `${name}: a whole sentence`);
  assert.ok(INDEX.includes('<a href="/methods/#live-and-beta">What Live and Beta mean</a>'), "the home page's list links to it");
});

test("only live and beta programs are linked on the drawing, and each of them is", () => {
  for (const p of OE.PROGRAMS) {
    const out = p.status === "live" || p.status === "beta";
    assert.equal(Boolean(p.href), out, `${p.name} is ${p.status}${p.href ? " but has a link" : " but has no link"}`);
  }
});

test("PropertyCast stays off the drawing", () => {
  assert.ok(!OE.PROGRAMS.some((p) => p.id === "propertycast"));
});

test("every program with a guide question is in exactly one of the guide's three groups", () => {
  const ids = new Set(OE.PROGRAMS.map((p) => p.id));
  const seen = {};
  for (const g of OE.GROUPS) {
    for (const id of g.programs) {
      assert.ok(ids.has(id), `group ${g.id} lists unknown program ${id}`);
      seen[id] = (seen[id] || 0) + 1;
    }
    for (const k of g.layers) assert.ok(OE.LK.includes(k), `group ${g.id} lists unknown layer ${k}`);
  }
  for (const p of OE.PROGRAMS) {
    if (p.ask) assert.equal(seen[p.id], 1, `${p.name} has a question, so it belongs in exactly one group (found ${seen[p.id] || 0})`);
    else assert.ok(!seen[p.id], `${p.name} is in a group but has no question (ask)`);
  }
});

test("drawing data refers only to layers and programs that exist", () => {
  const ids = new Set(OE.PROGRAMS.map((p) => p.id));
  for (const p of OE.PROGRAMS) {
    assert.ok(["live", "beta", "dev", "planned"].includes(p.status), `${p.name}: unknown status ${p.status}`);
    assert.ok(Array.isArray(p.at) && p.at.length === 2, `${p.name}: needs at: [x, y]`);
    if (p.core) continue;
    assert.ok(OE.LK.includes(p.home), `${p.name}: unknown home layer ${p.home}`);
    for (const k of p.reach) {
      assert.ok(OE.LK.includes(k), `${p.name}: unknown reach layer ${k}`);
      assert.notEqual(k, p.home, `${p.name}: reach repeats its home layer`);
    }
  }
  for (const [key, t] of Object.entries(OE.THREADS)) {
    for (const k of t.layers) assert.ok(OE.LK.includes(k), `thread ${key}: unknown layer ${k}`);
    for (const id of t.programs) assert.ok(ids.has(id), `thread ${key}: unknown program ${id}`);
  }
  for (const z of [...Object.values(OE.ZONES), ...Object.values(OE.DZONES)]) {
    for (const k of z.layers) assert.ok(OE.LK.includes(k), `${z.name}: unknown layer ${k}`);
  }
  const svgThreads = (INDEX.match(/class="th[ "]/g) || []).length;
  assert.equal(svgThreads, Object.keys(OE.THREADS).length, "one THREADS entry per .th thread in the drawing (t0, t1, …)");
});

test('every "Updated … ago" that site.js sets has a row in the product list, and every row with data-product gets one', () => {
  const set = new Set([...SITE_JS.matchAll(/setFresh\("([a-z]+)"/g)].map((m) => m[1]));
  const rows = new Set(productList(INDEX).filter((p) => p.product).map((p) => p.product));
  assert.deepEqual([...set].sort(), [...rows].sort());
});

// ---------------------------------------------------------------- CSP: no inline code or styles

test("pages have no inline scripts, styles or event handlers (the CSP allows only 'self' and the page view counter)", () => {
  for (const [page, html] of Object.entries(HTML_PAGES)) {
    for (const m of html.matchAll(/<script\b([^>]*)>/g)) {
      const attrs = m[1];
      assert.ok(/\ssrc="/.test(attrs) || /type="application\/ld\+json"/.test(attrs), `${page}: inline <script${attrs}>`);
    }
    assert.ok(!/<style\b/.test(html), `${page}: <style> element`);
    assert.ok(!/\sstyle="/.test(html), `${page}: style="…" attribute`);
    const handler = /<[^>]*\son[a-z]+="/.exec(html);
    assert.ok(!handler, `${page}: event handler attribute ${handler && handler[0].slice(0, 80)}`);
  }
});

test("the JSON-LD block is valid JSON", () => {
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(INDEX);
  assert.ok(m, "index.html has its JSON-LD block");
  const data = JSON.parse(m[1]);
  assert.equal(data["@context"], "https://schema.org");
});

test("scripts build no inline styles or handlers and use no eval (the CSP blocks both)", () => {
  for (const [file, src] of Object.entries(SCRIPTS)) {
    assert.ok(!/setAttribute\(\s*["']style["']/.test(src), `${file}: setAttribute("style", …)`);
    assert.ok(!/\sstyle=\\?["']/.test(src), `${file}: style="…" in an HTML string`);
    assert.ok(!/<[a-z][^>]*\son[a-z]+=\\?["']/.test(src), `${file}: an on…= handler in an HTML string`);
    assert.ok(!/\beval\(|new Function\(/.test(src), `${file}: eval or new Function`);
  }
});

test("firebase.json's CSP stays strict, and connect-src lists exactly the origins the scripts fetch", () => {
  const fb = JSON.parse(read("firebase.json"));
  const headers = fb.hosting[0].headers.flatMap((r) => r.headers);
  const csp = headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.ok(!/unsafe-inline|unsafe-eval/.test(csp), "no 'unsafe-inline' or 'unsafe-eval'");
  for (const d of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'"]) {
    assert.ok(csp.includes(d), `CSP keeps ${d}`);
  }
  const listed = /connect-src ([^;]+)/.exec(csp)[1].split(/\s+/).filter((s) => s !== "'self'").sort();
  const fetched = new Set(Object.values(feedUrls()).map((u) => new URL(u).origin));
  fetched.add("https://cloudflareinsights.com");   // where the page view counter reports (page-counter.test.js)
  for (const m of OE_JS.matchAll(/fetch\("(https:\/\/[^"]+)"/g)) fetched.add(new URL(m[1]).origin);
  for (const o of veteransOrigins()) fetched.add(o);
  for (const m of STATUS_JS.matchAll(/var [A-Z_]+ = "(https:\/\/[^"]+)"/g)) fetched.add(new URL(m[1]).origin);
  assert.deepEqual(listed, [...fetched].sort());
});

// ---------------------------------------------------------------- links

const NEW_TAB_SOURCES = { "index.html": INDEX, "404.html": NOT_FOUND, "oe/oe.js": OE_JS };
function footerOf(html) { return (/<footer[\s\S]*?<\/footer>/.exec(html) || [""])[0]; }

test('links that open a new tab carry rel="noopener" and the screen-reader note, and the note exists', () => {
  for (const [file, src] of Object.entries(NEW_TAB_SOURCES)) {
    for (const l of links(src.replace(/\\"/g, '"'))) {
      if (l.attrs.target !== "_blank") continue;
      assert.match(l.attrs.rel || "", /\bnoopener\b/, `${file}: ${l.tag.slice(0, 90)} needs rel="noopener"`);
      assert.equal(l.attrs["aria-describedby"], "newtab", `${file}: ${l.tag.slice(0, 90)} needs aria-describedby="newtab"`);
    }
  }
  for (const [page, html] of Object.entries(HTML_PAGES)) {
    if (html.includes('aria-describedby="newtab"')) assert.match(html, /<p id="newtab" hidden>Opens in a new tab<\/p>/, page);
  }
});

test("every link to another site opens in a new tab", () => {
  for (const [page, html] of Object.entries(HTML_PAGES)) {
    for (const l of links(html)) {
      if (!/^https?:/.test(l.attrs.href || "")) continue;
      assert.equal(l.attrs.target, "_blank", `${page}: ${l.attrs.href} should open in a new tab`);
    }
  }
});

test("new-tab links end in ↗, and in-page links never do", () => {
  for (const [file, src] of Object.entries(NEW_TAB_SOURCES)) {
    for (const l of links(src.replace(/\\"/g, '"'))) {
      const text = l.inner.replace(/<span class="oe-sr">[\s\S]*?<\/span>/g, "").replace(/<[^>]+>/g, "").trim();
      if (l.attrs.target === "_blank") assert.ok(text.endsWith("↗"), `${file}: "${text}" opens a new tab, so it ends in ↗`);
      else assert.ok(!text.includes("↗"), `${file}: "${text}" stays on the page, so it has no ↗`);
    }
  }
});

test("the footer credits every program's sources, and says which programs feed the Latest lines", () => {
  const foot = footerOf(INDEX);
  const credited = links(foot).map((l) => new URL(l.attrs.href, "https://theintelligence.company/")).filter((u) => u.hostname.endsWith(".theintelligence.company") || u.hostname === "metacog-osint.github.io"); // Verdict, until its suite address
  const hosts = credited.map((u) => u.hostname).sort();
  assert.deepEqual(hosts, NAV.programs.map((p) => new URL(p.href).hostname).sort(), "one Sources link per program in the house bar");
  const latest = [...INDEX.matchAll(/<article class="latest-item" id="latest-[a-z]+">\s*<p class="latest-meta">([^<]+)<\/p>/g)].map((m) => m[1]);
  const named = /The latest lines come from ([^;]+);/.exec(foot)[1].replace(" and ", ", ").split(", ");
  assert.deepEqual(named, latest, "the footer names the programs behind the Latest lines, in their order");
});

test("the Status and Sources pages are linked from the footer, listed in the sitemap, and carry no inline script", () => {
  const foot = footerOf(INDEX);
  const sitemap = read("site/sitemap.xml");
  for (const [dir, title, html] of [["status", "Status", STATUS_PAGE], ["sources", "Sources and licences", SOURCES_PAGE]]) {
    assert.ok(foot.includes(`<a href="/${dir}/">`), `the home page's footer links /${dir}/`);
    assert.ok(sitemap.includes(`<loc>https://theintelligence.company/${dir}/</loc>`), `sitemap.xml lists /${dir}/`);
    assert.ok(html.includes(`<title>${title} · The Intelligence Company</title>`), `${dir}: title`);
    assert.ok(html.includes(`<link rel="canonical" href="https://theintelligence.company/${dir}/">`), `${dir}: canonical`);
    assert.ok(!/<script>(?!<\/)/.test(html) && !/\sstyle="/.test(html), `${dir}: no inline script or style under the CSP`);
    assert.ok(html.includes('<script src="/status/status.js"></script>'), `${dir}: loads status.js`);
    assert.match(footerOf(html), /&copy; 2026 Thomas Brummer · The Intelligence Company · Updated/, `${dir}: footer`);
    assert.match(footerOf(html), /Page views are counted with Cloudflare Web Analytics, which sets no cookies\./, `${dir}: the privacy line`);
    for (const l of links(html).filter((l) => /^https:/.test(l.attrs.href))) {
      assert.equal(l.attrs.target, "_blank", `${dir}: ${l.attrs.href} opens a new tab`);
      assert.equal(l.attrs["aria-describedby"], "newtab", `${dir}: ${l.attrs.href} says so`);
    }
  }
  // The page keeps a line and a link to each record for when a read fails or scripts are off.
  for (const id of ["st-pages", "st-history", "st-data"]) assert.ok(STATUS_PAGE.includes(`<div id="${id}"><p>`), `status: #${id} has a static line`);
  assert.match(STATUS_PAGE, /says nothing about\s+what is happening in the world/,
    "status: a late program or failed page is about the systems, not the world");
  assert.match(STATUS_PAGE, /never an all-clear/, "status: a quiet layer is never an all-clear");
});

test("the Sources page has one block per house-bar program, in the bar's order, each with the footer's Sources link", () => {
  const blocks = [...SOURCES_PAGE.matchAll(/<section class="src" data-src-program="([a-z]+)"[^>]*>([\s\S]*?)<\/section>/g)];
  assert.deepEqual(blocks.map((b) => b[1]), NAV.programs.map((p) => p.id), "keep the Sources page in step with PROGRAMS in tic-nav.js");
  const foot = links(footerOf(INDEX)).map((l) => l.attrs.href);
  for (const [, id, inner] of blocks) {
    const p = NAV.programs.find((x) => x.id === id);
    const [link] = links(inner);
    assert.ok(foot.includes(link.attrs.href), `${id}: its link is the home page footer's Sources link`);
    assert.equal(new URL(link.attrs.href).hostname, new URL(p.href).hostname, `${id}: the link goes to its own site`);
    assert.ok(inner.includes(`>${p.name}</h2>`), `${id}: headed by its name in the house bar`);
    assert.ok(inner.includes('<div class="src-live"></div>'), `${id}: a place for its licence statement`);
  }
});

test("404.html uses only absolute URLs (Firebase serves it at any depth)", () => {
  for (const m of NOT_FOUND.matchAll(/\s(href|src)="([^"]*)"/g)) {
    assert.match(m[2], /^(\/|https:\/\/|mailto:|data:|#)/, `404.html: ${m[1]}="${m[2]}" is relative`);
  }
});

test("in-page links on the home page point at ids that exist", () => {
  const ids = new Set([...INDEX.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of INDEX.matchAll(/\shref="#([^"]*)"/g)) assert.ok(ids.has(m[1]), `href="#${m[1]}" has no target`);
});

// ---------------------------------------------------------------- files the pages need

function localRefs() {
  const refs = [];
  const add = (from, ref) => {
    if (/^(https?:|mailto:|data:|#)/.test(ref) || ref === "") return;
    let clean = ref.split(/[?#]/)[0];
    if (clean.endsWith("/")) clean += "index.html";
    const base = clean.startsWith("/") ? SITE : path.dirname(path.join(SITE, from));
    refs.push({ from, ref, file: path.join(base, clean.replace(/^\//, "")) });
  };
  for (const [page, html] of Object.entries(HTML_PAGES)) {
    for (const m of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) add(page, m[1]);
  }
  for (const css of ["style.css", "oe/oe.css", "shared/tic-time.css", "shared/tic-nav.css", "shared/tic-related.css",
    "shared/tic-tabs.css", "shared/tic-fold.css"]) {
    for (const m of read("site/" + css).matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) add(css, m[1]);
  }
  for (const icon of JSON.parse(read("site/site.webmanifest")).icons) add("site.webmanifest", icon.src);
  for (const m of INDEX.matchAll(/"(https:\/\/theintelligence\.company\/[^"]+\.(?:png|webp|jpg))"/g)) {
    add("index.html", new URL(m[1]).pathname);
  }
  return refs;
}

test("every file the pages, stylesheets and manifest refer to exists", () => {
  const refs = localRefs();
  assert.ok(refs.length > 20, "found the references");
  for (const r of refs) assert.ok(existsSync(r.file) && statSync(r.file).isFile(), `${r.from}: ${r.ref} is missing`);
});

function pngSize(file) {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test("home-screen icons and the link-preview image are the sizes they claim", () => {
  for (const icon of JSON.parse(read("site/site.webmanifest")).icons) {
    const [w, h] = pngSize(path.join(SITE, icon.src));
    assert.equal(`${w}x${h}`, icon.sizes, icon.src);
  }
  assert.deepEqual(pngSize(path.join(SITE, "img/apple-touch-icon.png")), [180, 180]);
  const og = [/og:image:width" content="(\d+)"/, /og:image:height" content="(\d+)"/].map((re) => Number(re.exec(INDEX)[1]));
  assert.deepEqual(pngSize(path.join(SITE, "img/og-card.png")), og);
});

test("fonts each ship with their licence file", () => {
  const files = readdirSync(path.join(SITE, "fonts"));
  assert.ok(files.some((f) => f.endsWith(".woff2")), "fonts are self-hosted");
  assert.ok(files.some((f) => /licen[cs]e|ofl/i.test(f)), "a licence file sits beside them");
});

// ---------------------------------------------------------------- dates, versions, indexing

test("the footer's Updated date matches its datetime and the sitemap's lastmod", () => {
  const m = /Updated <time datetime="([^"]+)" data-tic="date" data-tic-year>([^<]+)<\/time>/.exec(INDEX);
  assert.ok(m, "the footer has its Updated <time>");
  const day = new Date(m[1]).toISOString().slice(0, 10);
  assert.equal(m[2], houseDate(day), "the text shown before the script runs is the same date");
  const lastmod = /<lastmod>([^<]+)<\/lastmod>/.exec(read("site/sitemap.xml"))[1];
  assert.equal(lastmod, day, "bump sitemap.xml's lastmod with the footer date");
});

test("the shared files' version lines match the versions they report", () => {
  const nav = SCRIPTS["shared/tic-nav.js"], time = SCRIPTS["shared/tic-time.js"];
  assert.equal(/tic-nav\.js v([\d.]+)/.exec(nav)[1], NAV.version, "tic-nav.js header vs TicNav.version");
  assert.equal(/tic-time\.js v([\d.]+)/.exec(time)[1], /TicTime = \{ version: "([\d.]+)"/.exec(time)[1], "tic-time.js header vs TicTime.version");
  const related = SCRIPTS["shared/tic-related.js"], tabs = SCRIPTS["shared/tic-tabs.js"];
  assert.equal(/tic-related\.js v([\d.]+)/.exec(related)[1], /TicRelated = \{ version: "([\d.]+)"/.exec(related)[1],
    "tic-related.js header vs TicRelated.version");
  assert.equal(/tic-tabs\.js v([\d.]+)/.exec(tabs)[1], /TicTabs = \{ version: "([\d.]+)"/.exec(tabs)[1],
    "tic-tabs.js header vs TicTabs.version");
  const fold = SCRIPTS["shared/tic-fold.js"];
  assert.equal(/tic-fold\.js v([\d.]+)/.exec(fold)[1], /TicFold = \{ version: "([\d.]+)"/.exec(fold)[1],
    "tic-fold.js header vs TicFold.version");
  assert.match(SCRIPTS["shared/tic-area.js"], /^\/\*! tic-area\.js v\d+\.\d+ /, "tic-area.js version line");
  const swx = SCRIPTS["shared/tic-swx.js"];
  assert.equal(/tic-swx\.js v([\d.]+)/.exec(swx)[1], /TicSwx = \{ version: "([\d.]+)"/.exec(swx)[1],
    "tic-swx.js header vs TicSwx.version");
  for (const css of ["shared/tic-nav.css", "shared/tic-time.css", "shared/tic-related.css", "shared/tic-tabs.css", "shared/tic-fold.css",
    "shared/tic-swx.css"]) {
    assert.match(read("site/" + css), /^\/\*! tic-[a-z]+\.css v\d+\.\d+/, css);
  }
});

test("the home page is public and canonical on the apex domain; the 404 page is not indexed", () => {
  assert.match(INDEX, /<link rel="canonical" href="https:\/\/theintelligence\.company\/">/);
  assert.match(INDEX, /<meta property="og:url" content="https:\/\/theintelligence\.company\/">/);
  assert.ok(!/noindex/i.test(INDEX), "no noindex on the home page");
  assert.match(NOT_FOUND, /<meta name="robots" content="noindex">/);
  assert.ok(!/^Disallow:\s*\/\s*$/m.test(read("site/robots.txt")), "robots.txt doesn't block the site");
  assert.match(read("site/sitemap.xml"), /<loc>https:\/\/theintelligence\.company\/<\/loc>/);
  const fb = JSON.parse(read("firebase.json"));
  assert.ok(!JSON.stringify(fb).includes("X-Robots-Tag"), "no X-Robots-Tag header");
});

// ---------------------------------------------------------------- wording

test("wording the notes rule out stays out (GNSS, 25-year)", () => {
  const files = { ...HTML_PAGES, ...SCRIPTS, "site.webmanifest": read("site/site.webmanifest") };
  for (const [file, src] of Object.entries(files)) {
    assert.ok(!/\bGNSS\b/.test(src), `${file}: say GPS, not GNSS`);
    assert.ok(!/contested radio spectrum/i.test(src), `${file}: "the contested radio spectrum"`);
    assert.ok(!/\b25-year\b/i.test(src), `${file}: "25-year" before a noun reads as an age`);
  }
});

test("Every program is one list, open by default and grouped by the drawing's layers, that names every row (8 Dec 2026)", () => {
  const fold = /<details class="plist-fold" open>([\s\S]*?)<\/details>/.exec(INDEX);
  assert.ok(fold, "the program list is a <details> that starts open");
  const heads = [...fold[1].matchAll(/<h3 class="label pgroup-h">([^<]+)<\/h3>\s*<ul class="plist">([\s\S]*?)<\/ul>/g)];
  assert.ok(heads.length > 1, "it is grouped by layer");
  for (const [, head, ul] of heads) {
    const names = [...ul.matchAll(/data-layer-name="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(names.length && names.every((n) => n === head), `the ${head} group holds only its own layer's programs`);
  }
  assert.equal(new Set(heads.map((h) => h[1])).size, heads.length, "each layer heads one group");
  const rows = (fold[1].match(/<li\b/g) || []).length;
  assert.equal(Number(/class="plist-n">(\d+)</.exec(fold[1])[1]), rows, "the count in its summary matches its rows");
});

test("reviewer front door: Listening Post is off the public lists, and the About wording holds (21 Nov 2026)", () => {
  for (const [page, html] of Object.entries(HTML_PAGES)) assert.ok(!/listening ?post/i.test(html), `${page}: no Listening Post`);
  assert.ok(!NAV.programs.some((p) => p.id === "listeningpost"), "not in the house bar");
  assert.ok(/about half his career as a signals intelligence \(SIGINT\)/.test(INDEX));
  assert.ok(!/employer/i.test(INDEX), "the About section names no employer");
  assert.ok(/href="\/tagging\/"/.test(INDEX), "Start here links the tagging page");
});

test("Start here links the worked cases page, and each case says what it did not establish (ideas#194)", () => {
  assert.ok(/href="\/cases\/"/.test(INDEX), "Start here links the cases page");
  const cases = read("site/cases/index.html");
  assert.ok(/<title>Worked cases · The Intelligence Company<\/title>/.test(cases));
  assert.ok(!/<script>(?!<\/)/.test(cases), "no inline script under the CSP");
  const cs = cases.match(/<h2 class="tagging-h" id="[^"]+">/g) || [];
  const nots = cases.match(/What it does not establish/g) || [];
  assert.ok(cs.length >= 1 && nots.length === cs.length, "every case has a 'does not establish' part");
});

test("the hub offers no paid work: no Work with us section, nav item or button (18 Nov 2026: a personal project)", () => {
  for (const [page, html] of Object.entries(HTML_PAGES)) {
    assert.ok(!/id="services"|href="#services"/.test(html), `${page}: the Work with us section and its links are gone`);
    assert.ok(!/work with us|tell us what you need|for every client|consulting/i.test(html), `${page}: no wording that offers work`);
  }
});

// The suite's own pages name no place for the company. The words are held as hashes, so this file does not list them.
const PLACE_HASHES = new Set(["426360c45191c86f201756e3", "eda6b2b3a5ba5a37ddbe52d2", "e7d64cf7a05fa9e972bd2eca", "02f060799c641548909eb90e", "f32ef63218d5ab218276b2c8", "244733cd00c81dfd7d14f0b2"]);
function namesPlace(text) {
  const words = (text.toLowerCase().match(/[a-z0-9]+/g) || []);
  return words.some((w, i) => [w, `${w} ${words[i + 1]}`].some((t) =>
    PLACE_HASHES.has(createHash("sha256").update("hub-place-v1:" + t).digest("hex").slice(0, 24))));
}
const HUB_FILES = ["index.html", "404.html", "site.webmanifest", ...readdirSync(SITE, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(SITE, d.name, "index.html"))).map((d) => `${d.name}/index.html`)];

test("no hub page, link preview or manifest names a place for the company", () => {
  assert.ok(namesPlace('"addressLocality": "X"'), "the check finds a listed word");
  for (const f of HUB_FILES) assert.ok(!namesPlace(read(`site/${f}`)), f);
});

test("the hub links only the suite, and the Dead Drop toolbox once on About; other pages are unlisted", () => {
  const unlisted = ["veterans/index.html", "experimental/index.html"];
  const tools = /<div class="gloss-row"><dt>Tools<\/dt><dd><a href="https:\/\/deaddrop\.theintelligence\.company\/"/g;
  assert.equal((read("site/about/index.html").match(tools) || []).length, 1, "About has one Tools row, for Dead Drop");
  for (const f of HUB_FILES.filter((x) => !unlisted.includes(x))) {
    const html = f === "about/index.html" ? read(`site/${f}`).replace(tools, "") : read(`site/${f}`);
    assert.doesNotMatch(html, /href="[^"]*(?:\/veterans\/|\/experimental\/|(?:deaddrop|propertycast|activation|listeningpost)\.)/, f);
  }
  for (const f of [...unlisted, "veterans/veterans-day/index.html"]) assert.match(read(`site/${f}`), /<meta name="robots" content="noindex">/, f);
  assert.doesNotMatch(read("site/sitemap.xml"), /\/veterans\/|\/experimental\//);
});

test("each Latest item keeps its bold topic and a body for the feed to fill", () => {
  const items = [...INDEX.matchAll(/<article class="latest-item" id="(latest-[a-z]+)">([\s\S]*?)<\/article>/g)];
  assert.deepEqual(items.map((m) => m[1]), ["latest-cop", "latest-noisefloor", "latest-watchfloor", "latest-vigil"]);
  for (const [, id, body] of items) {
    assert.match(body, /<p class="latest-meta">[^<]+<\/p>/, id);
    assert.match(body, /<b class="latest-topic">[^<]+:<\/b> <span class="latest-body">[^<]+<\/span>/, id);
  }
});

test("the COP item links COP's daily brief, monthly direction and interests demo (ideas#259)", () => {
  const cop = /<article class="latest-item" id="latest-cop">([\s\S]*?)<\/article>/.exec(INDEX)[1];
  assert.match(cop, /<a class="latest-link" href="https:\/\/cop\.theintelligence\.company\/brief\/"[^>]*>Today's brief/);
  assert.match(cop, /<a class="latest-link" href="https:\/\/cop\.theintelligence\.company\/direction\/"[^>]*>Direction of concern, by month/);
  assert.match(cop, /<a class="latest-link" href="https:\/\/cop\.theintelligence\.company\/interests"[^>]*>Match an interests file to today's findings/);
});

test("no site file is left over from editing (backups, notes, scratch)", () => {
  const walk = (dir) => readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [path.relative(SITE, p)];
  });
  for (const f of walk(SITE)) {
    assert.ok(!/(\.bak|\.orig|\.tmp|~|\.md|\.log)$/i.test(f) && !/(^|[\\/])\.(?!well-known[\\/]security\.txt$)/.test(f), `site/${f} would be deployed`);
  }
  assert.ok(existsSync(path.join(ROOT, "firebase.json")));
});

test("security.txt (RFC 9116) and favicon.ico are served", () => {
  const st = read("site/.well-known/security.txt");
  assert.match(st, /^Contact: mailto:support@theintelligence\.company$/m);
  assert.match(st, /^Preferred-Languages: en$/m);
  assert.match(st, /^Canonical: https:\/\/theintelligence\.company\/\.well-known\/security\.txt$/m);
  const exp = /^Expires: (\d{4}-\d{2}-\d{2}T[\d:.]+Z)$/m.exec(st);
  assert.ok(exp && Date.parse(exp[1]) > Date.now(), "Expires is a future UTC time (renew before it passes)");
  const ign = JSON.parse(read("firebase.json")).hosting[0].ignore.join(" ");
  assert.ok(!ign.includes("**/.*"), "the ignore list must not hide .well-known");
  assert.ok(existsSync(path.join(SITE, "favicon.ico")), "site/favicon.ico exists");
});

test("the glossary page: one entry per id, and the ids other sites link to exist", () => {
  const g = read("site/glossary/index.html");
  assert.match(g, /<title>Glossary · The Intelligence Company<\/title>/);
  assert.ok(!/<script>(?!<\/)/.test(g), "no inline script under the CSP");
  const ids = [...g.matchAll(/<dt id="([a-z0-9-]+)">/g)].map((m) => m[1]);
  assert.ok(ids.length > 50, "the glossary lists its terms");
  assert.equal(new Set(ids).size, ids.length, "each term id is used once");
  // Watchfloor (more-context web/app.js) links https://theintelligence.company/glossary/#<id> for these.
  for (const id of ["baseline", "claimed-reported-assessed", "escalation", "framing", "freshness", "gdelt", "goldstein-scale",
    "news-attention", "news-tone", "pai", "report", "source-group", "unusual", "watch-zone", "z-score"]) {
    assert.ok(ids.includes(id), `/glossary/#${id} has an entry`);
  }
  assert.match(read("site/sitemap.xml"), /<loc>https:\/\/theintelligence\.company\/glossary\/<\/loc>/);
});

test("every page with a place for the time settings loads a script that mounts them", () => {
  const files = readdirSync(SITE, { recursive: true }).map((f) => f.replaceAll("\\", "/"));
  const mounts = new Set(files.filter((f) => f.endsWith(".js") && !f.startsWith("shared/") &&
    readFileSync(path.join(SITE, f), "utf8").includes("mountSettings(")));
  for (const f of files.filter((f) => f.endsWith(".html"))) {
    const page = readFileSync(path.join(SITE, f), "utf8");
    if (!page.includes('id="time-settings"')) continue;
    const scripts = [...page.matchAll(/<script src="([^"]+)"/g)]
      .map((m) => (m[1].startsWith("/") ? m[1].slice(1) : path.posix.join(path.posix.dirname(f), m[1])));
    assert.ok(scripts.some((s) => mounts.has(s)), `${f}: no script mounts the time settings`);
  }
});
