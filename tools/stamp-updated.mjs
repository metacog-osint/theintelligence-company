// Sets the home page's "Updated" date: the footer <time> in site/index.html and the home page's <lastmod> in
// site/sitemap.xml. hub-deploy.yml runs it on the checked-out copy just before deploying, with the time of the last
// commit that changed the home page's own files, so the live footer never lags the page. The committed date stays
// as the fallback for hand deploys.
//   node tools/stamp-updated.mjs <ISO time> [root]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function stamp(iso, root = ".") {
  const t = new Date(iso);
  if (!iso || Number.isNaN(t.getTime())) throw new Error(`not a time: ${iso}`);
  const utc = t.toISOString().replace(/\.\d{3}Z$/, "Z");
  const day = utc.slice(0, 10);
  const shown = `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

  const swap = (file, re, to) => {
    const p = path.join(root, file);
    const s = readFileSync(p, "utf8");
    const n = (s.match(new RegExp(re.source, "g")) || []).length;
    if (n !== 1) throw new Error(`${file}: expected one match, found ${n}`);
    writeFileSync(p, s.replace(re, to));
  };
  swap("site/index.html", /Updated <time datetime="[^"]+" data-tic="date" data-tic-year>[^<]+<\/time>/,
    `Updated <time datetime="${utc}" data-tic="date" data-tic-year>${shown}</time>`);
  swap("site/sitemap.xml", /(<loc>https:\/\/theintelligence\.company\/<\/loc>\s*<lastmod>)[^<]+(<\/lastmod>)/,
    `$1${day}$2`);
  return { utc, day, shown };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("stamp-updated.mjs")) {
  const r = stamp(process.argv[2], process.argv[3] || ".");
  console.log(`Updated ${r.shown} (${r.utc})`);
}
