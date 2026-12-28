// The feed checks, with a stand-in fetch. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { atomProblem, indexProblem, checkFeeds, FEED_STALE_MS } from "./feeds.js";
import { SITES } from "./sites.js";

const NOW = Date.UTC(2026, 11, 28, 17, 10);
const atom = (entries = "<entry><id>a</id></entry>") => `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>tag:a.example,2026:feed</id>
  <title>A: new items</title>
  <updated>2026-12-28T12:00:00Z</updated>
  ${entries}
</feed>
`;
const index = { format: "tic-feeds/1", generated_at: "2026-12-28T12:00:00Z", feeds: [{ path: "feeds/feed.xml" }, { path: "feeds/feed.json" }] };
const site = { id: "a", url: "https://a.example/", feeds: "/feeds/index.json" };
const serve = (files) => async (url) => {
  const f = files[url.slice("https://a.example".length)];
  return f === undefined ? new Response("no", { status: 404 }) : new Response(f);
};

test("a whole Atom feed passes, with entries or without", () => {
  assert.equal(atomProblem(atom()), null);
  assert.equal(atomProblem(atom("")), null);
  assert.equal(atomProblem("\uFEFF" + atom()), null);
});

test("a page served in place of the feed, a cut-off feed and one missing its time are named", () => {
  assert.match(atomProblem("<!doctype html><html></html>"), /not an Atom feed/);
  assert.match(atomProblem(atom().replace("</feed>", "")), /cut off/);
  assert.match(atomProblem(atom("<entry><updated>2026-12-28T12:00:00Z</updated></entry>").replace(/<updated>.*<\/updated>\n/, "\n")), /no feed-level updated/);
  assert.match(atomProblem(atom("<entry><id>a</id>")), /not closed/);
});

test("an index must be the kit's, list the main pair and be recent", () => {
  assert.equal(indexProblem(index, NOW), null);
  assert.match(indexProblem(null, NOW), /not a tic-feeds\/1 index/);
  assert.match(indexProblem({ ...index, feeds: [{ path: "feeds/feed.xml" }] }, NOW), /does not list feeds\/feed\.json/);
  assert.match(indexProblem({ ...index, generated_at: "" }, NOW), /no generated_at/);
  const built = Date.parse(index.generated_at);
  assert.equal(indexProblem(index, built + FEED_STALE_MS), null);
  assert.match(indexProblem(index, built + FEED_STALE_MS + 1), /more than 3 days ago/);
});

test("checkFeeds reads the index and then the main feed", async () => {
  const ok = await checkFeeds(site, serve({ "/feeds/index.json": JSON.stringify(index), "/feeds/feed.xml": atom() }), NOW);
  assert.deepEqual(ok, { url: "https://a.example/feeds/index.json", ok: true, files: 2, entries: 1, problem: null });
  const noFeed = await checkFeeds(site, serve({ "/feeds/index.json": JSON.stringify(index) }), NOW);
  assert.equal(noFeed.problem, "/feeds/feed.xml answered HTTP 404");
  const html = await checkFeeds(site, serve({ "/feeds/index.json": "<html>" }), NOW);
  assert.equal(html.problem, "/feeds/index.json is not a tic-feeds/1 index");
});

test("a single Atom feed is read alone, and a site with no feeds is left out", async () => {
  const one = await checkFeeds({ ...site, feeds: "/api/feed?format=atom" }, serve({ "/api/feed?format=atom": atom() }), NOW);
  assert.equal(one.ok, true);
  assert.equal(one.files, null);
  assert.equal(await checkFeeds({ ...site, feeds: undefined }, serve({}), NOW), null);
});

test("a feed that never answers is a problem, not a throw", async () => {
  const r = await checkFeeds(site, async () => { throw new Error("The operation was aborted due to timeout"); }, NOW);
  assert.match(r.problem, /did not load: The operation was aborted due to timeout/);
});

test("every feeds path in sites.js is a path on its own site", () => {
  const listed = SITES.filter((s) => s.feeds);
  assert.ok(listed.length >= 14);
  for (const s of listed) assert.ok(s.feeds.startsWith("/"), s.id);
});
