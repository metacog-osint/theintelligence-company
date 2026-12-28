// Checks a site's subscribable feeds (Atom and JSON Feed) over plain HTTP, with no browser. sites.js gives each site's
// `feeds` path: the kit's index of its feed files (/feeds/index.json, format tic-feeds/1), or a single Atom feed on a
// site that serves its feeds without an index. Trouble is a warning on the site's result, not a failure: the page
// still works for a visitor, and trouble on STREAK_RUNS runs in a row (check.js) sends /fail.

// How long one feed file may take. The index and then the main feed are read while the browser loads the page, so
// both fit inside the page's own time.
export const FEED_TIMEOUT_MS = 10_000;
// Every site with an index rebuilds it at least daily, so one this old means its feed step has stopped.
export const FEED_STALE_MS = 3 * 86_400_000;

const count = (text, re) => (text.match(re) || []).length;

// The problem with an Atom document, or null. It must be a whole Atom feed: the root element and its closing tag, an
// id, a title and an updated time. A feed with no entries is valid.
export function atomProblem(text) {
  const body = String(text).replace(/^\uFEFF/, "").trim();
  if (!/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<feed\b[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/.test(body)) return "is not an Atom feed";
  if (!/<\/feed>$/.test(body)) return "is cut off before </feed>";
  const head = body.split(/<entry[\s>]/)[0];
  for (const tag of ["id", "title", "updated"]) {
    if (!new RegExp(`<${tag}[^>]*>[^<]+</${tag}>`).test(head)) return `has no feed-level ${tag}`;
  }
  if (count(body, /<entry[\s>]/g) !== count(body, /<\/entry>/g)) return "has an entry that is not closed";
  return null;
}

// The problem with a tic-feeds/1 index, or null.
export function indexProblem(doc, now) {
  if (!doc || typeof doc !== "object" || doc.format !== "tic-feeds/1") return "is not a tic-feeds/1 index";
  const paths = Array.isArray(doc.feeds) ? doc.feeds.map((f) => f && f.path) : [];
  for (const p of ["feeds/feed.xml", "feeds/feed.json"]) if (!paths.includes(p)) return `does not list ${p}`;
  const built = Date.parse(doc.generated_at);
  if (Number.isNaN(built)) return "has no generated_at time";
  if (now - built > FEED_STALE_MS) return `was last built ${doc.generated_at}, more than ${FEED_STALE_MS / 86_400_000} days ago`;
  return null;
}

// Reads the site's feeds and returns { url, ok, files, entries, problem }, or null for a site with no `feeds`. files is
// how many files the index lists (null without an index); entries is the main Atom feed's. It never throws.
export async function checkFeeds(site, get, now) {
  if (!site.feeds) return null;
  const url = new URL(site.feeds, site.url).href;
  const out = { url, ok: false, files: null, entries: null, problem: null };
  const read = async (u) => {
    const path = u.slice(new URL(u).origin.length);
    let text;
    try {
      const r = await get(u, { headers: { "User-Agent": "tic-sitecheck (+https://theintelligence.company)" }, signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
      if (r.status !== 200) return { problem: `${path} answered HTTP ${r.status}` };
      text = await r.text();
    } catch (e) {
      return { problem: `${path} did not load: ${e && e.message}` };
    }
    return { path, text };
  };
  let main = url;
  if (/\.json$/.test(new URL(url).pathname)) {
    const index = await read(url);
    if (index.problem) return { ...out, problem: index.problem };
    let doc = null;
    try { doc = JSON.parse(index.text); } catch (e) { /* indexProblem names it */ }
    const wrong = indexProblem(doc, now);
    if (wrong) return { ...out, problem: `${index.path} ${wrong}` };
    out.files = doc.feeds.length;
    main = new URL("/feeds/feed.xml", site.url).href;
  }
  const feed = await read(main);
  if (feed.problem) return { ...out, problem: feed.problem };
  const wrong = atomProblem(feed.text);
  if (wrong) return { ...out, problem: `${feed.path} ${wrong}` };
  return { ...out, ok: true, entries: count(feed.text, /<entry[\s>]/g) };
}
