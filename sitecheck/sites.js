// The pages sitecheck opens: the hub and every program in the house bar (site/shared/tic-nav.js PROGRAMS; a test
// keeps the two in step). A page can also say what it must draw in its own markup: an element in its static HTML with
// `data-sitecheck="<CSS selector>"`, and the check waits for that selector too. `draws: true` marks a site whose page
// must carry the attribute, so a page that drops it fails. `expect` is a selector the page must show once it has drawn,
// read from a headless Edge run of every site on 17 Nov 2026: the map's container where the page has one. Every page must also mount the house
// bar (.tic-house), which proves its scripts ran. Orbit's home page draws a Cesium globe since orbit-2.24 (21 Nov
// 2026; the MapLibre launch map moved to /launches), so its selector is the globe's canvas, as satmap.js mounts it.
// Since ideas#200 the globe loads on scroll, so the static preview (#sm-preview) counts too.
// `feeds` is what feeds.js reads: the index of the site's Atom and JSON Feed files, or one Atom feed where the site has
// no index. A site without it publishes no feeds, or none yet.
const INDEX = "/feeds/index.json";
export const SITES = [
  { id: "hub", url: "https://theintelligence.company/" },
  { id: "cop", url: "https://cop.theintelligence.company/", feeds: INDEX, expect: ".maplibregl-map", draws: true },
  { id: "watchfloor", url: "https://watchfloor.theintelligence.company/" },
  { id: "headwind", url: "https://headwind.theintelligence.company/", feeds: INDEX },
  { id: "context", url: "https://context.theintelligence.company/", feeds: "/feeds/feed.xml" },
  { id: "undertow", url: "https://undertow.theintelligence.company/", feeds: INDEX },
  { id: "relief", url: "https://relief.theintelligence.company/", feeds: INDEX },
  { id: "vigil", url: "https://vigil.theintelligence.company/", feeds: "/api/feed?format=atom" },
  { id: "blackout", url: "https://blackout.theintelligence.company/", feeds: INDEX, expect: ".maplibregl-map", draws: true },
  { id: "noisefloor", url: "https://noisefloor.theintelligence.company/", feeds: INDEX },
  { id: "orbit", url: "https://orbit.theintelligence.company/", feeds: INDEX, expect: "#sm-preview, #sm-globe .cesium-widget canvas", draws: true },
  { id: "launch", url: "https://launch.theintelligence.company/", feeds: INDEX, expect: ".maplibregl-map", draws: true },
  { id: "cordon", url: "https://cordon.theintelligence.company/", feeds: INDEX, expect: ".leaflet-container", draws: true },
  { id: "vis", url: "https://vis.theintelligence.company/", feeds: INDEX },
  { id: "elements", url: "https://elements.theintelligence.company/", feeds: INDEX, expect: ".leaflet-container", draws: true },
  { id: "wake", url: "https://wake.theintelligence.company/", feeds: INDEX },
  // Other work on the domain, not suite programs (24 Nov 2026): still checked and still in the totals and the
  // Healthchecks ping, but listed apart, under other_work, so the run record does not present them as programs.
  { id: "deaddrop", url: "https://deaddrop.theintelligence.company/", group: "other" },
  { id: "propertycast", url: "https://propertycast.theintelligence.company/", expect: "canvas", group: "other" },
  { id: "activation", url: "https://activation.theintelligence.company/", group: "other" },
  { id: "listeningpost", url: "https://listeningpost.theintelligence.company/", group: "other" },
  // Verdict has no house bar or suite address yet, so it is held to its own drawn board instead. When it joins the
  // house bar, drop `house: false` and move it to its theintelligence.company address.
  { id: "verdict", url: "https://verdict.theintelligence.company/", expect: "#tiles > *" },
];
