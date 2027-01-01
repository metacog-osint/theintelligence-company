// The page view counter (Cloudflare Web Analytics): one on every page, a Content-Security-Policy that lets it load and
// report, and page text that agrees with it. A page that says it has no analytics carries no counter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { SITE, read } from "./lib/source.js";
import { COUNTER } from "./lib/feeds.js";

const PAGES = readdirSync(SITE, { recursive: true }).map((f) => f.replaceAll("\\", "/")).filter((f) => f.endsWith(".html"));
const SAYS_NONE = /\bno (accounts, )?analytics\b/i;
const NOT_COUNTED = ["veterans/veterans-day/index.html"];

test("every page carries one counter, except a page that says it has none", () => {
  assert.ok(PAGES.includes("index.html") && PAGES.includes("404.html"));
  for (const page of PAGES) {
    const html = read("site/" + page);
    const tags = html.match(/<script\b[^>]*cloudflareinsights[^>]*>/g) || [];
    if (NOT_COUNTED.includes(page)) {
      assert.match(html, SAYS_NONE, page);
      assert.equal(tags.length, 0, page);
      continue;
    }
    assert.doesNotMatch(html, SAYS_NONE, page);
    assert.equal(tags.length, 1, page);
    assert.ok(tags[0].startsWith(`<script type="module" src="${COUNTER}" `), page);
    assert.match(JSON.parse(/data-cf-beacon='([^']+)'/.exec(tags[0])[1]).token, /^[0-9a-f]{32}$/, page);
    // with "spa" on, each move to another #section of a page would count as another page view
    assert.match(tags[0], /"spa": false\}/, page);
    assert.match(html, /<\/script>\s*<\/body>\s*<\/html>\s*$/, `${page}: the counter comes last`);
  }
});

test("the CSP lets the counter load and report, and no other outside script load", () => {
  const headers = JSON.parse(read("firebase.json")).hosting[0].headers.flatMap((r) => r.headers);
  const csp = headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.equal(/script-src ([^;]+)/.exec(csp)[1], "'self' https://static.cloudflareinsights.com");
  assert.ok(/connect-src ([^;]+)/.exec(csp)[1].split(" ").includes("https://cloudflareinsights.com"));
});
