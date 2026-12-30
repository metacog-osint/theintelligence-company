# Hub tests

Checks for the hub site (`../site`), the house bar every program site carries, and `../tools/serve.py`. Built
7 Nov 2026. GitHub runs them on every push that touches the site (`.github/workflows/site-checks.yml`).

| File | What it checks | Needs |
| --- | --- | --- |
| `site.test.js` | The site's own rules, read from its files. The house bar, the drawing, the home page's product list and the 404 page name the same programs, with the same links and stages. Pages carry no inline scripts or styles, because the content security policy (CSP) blocks both, and the policy's `connect-src` lists exactly the sites that the scripts read. A link to another site opens in a new tab and says so to a screen reader. The 404 page uses absolute addresses, because it is served at any depth. Some wording stays out: the pages say GPS rather than GNSS, and never put "25-year" before a noun. The footer's date matches the sitemap, and each shared script reports the version that its header gives | Node only |
| `serve.test.js` | `serve.py` sends `firebase.json`'s headers, serves `404.html` for missing pages, and accepts many connections at once (a backlog of 5 made Windows refuse a browser's sixth) | Node, Python |
| `browser.test.js` | The home page in Chromium with sample feeds: Latest lines, "Updated … ago", "running late", fallbacks when feeds fail, the guide, keyboard, phone layout, the drawing's labels (no overlaps, inside their plates, 9 px at 1440×900), the 404 page | Playwright |
| `nav.test.js` | The house bar on a stand-in product page: menu, "You are here", keyboard, phone | Playwright |
| `related.test.js` | "Elsewhere today" (`tic-related.js`): the pick rules on a fixture index in Node (48 hours, day and month precision, own program, stale, expired, individuals, order); the card on a stand-in program page under a strict CSP: one per program, labels, links, one read without cookies, a failed read stays hidden, no read until the card nears the screen; axe light and dark | Node, Playwright, axe |
| `swx.test.js` | "Space weather now" (`tic-swx.js`): the reading rules on hand-made files in Node (older than `valid_for_s`, NOAA marked stale, levels not read, another contract, advisories unread, in force or forecast, the link kept on Noisefloor); the line on a stand-in program page under a strict CSP: wording, one read without cookies, file text as text, hidden with no current reading, hidden once a reading passes its time and back after a newer read, time settings; axe light and dark, 320 px | Node, Playwright, axe |
| `tabs.test.js` | The sections row (`tic-tabs.js`): one group at a time on phones, every group on desktop, deep links into a group, keyboard, resize, no script; axe light and dark from the top of the page | Playwright, axe |
| `about-pages.test.js` | /about/: sitemap, links, no inline code, one person and no employer named, axe light and dark, no sideways scroll; and on every hub page the line beside the name, the footer links, the canonical address and the link-preview tags | Node, Playwright, axe |
| `layout.test.js` | How the pages sit on the screen: the home page's button on the first screen at 1440×900 and 390×844; every table on a phone fits, stacks or scrolls with a shadow on the side that holds more; space around headings and links | Playwright |
| `a11y.test.js` | axe (WCAG 2.2 AA and best practices) in light and dark, desktop and phone; contrast of the drawing's labels | Playwright, axe |
| `registry.test.js` | The drawing (`oe/oe.js` `LAYERS`, each program's `home`) and the house bar (`tic-nav.js` `GROUPS`, each program's `layer`) against the doctrine kit's program registry (`vocab/programs.json`: `layers`, each program's `layer`), read from the pinned extract `fixtures/kit-registry-layers.json`. Ids on one side only are listed in the test with why | Node only |
| `feeds.test.js` | `check-live.js` itself, against a stand-in server | Node |
| `veterans.test.js` | The Veterans Day planner's house rules and data: no inline code, CSP, page text (privacy, sources), deals vs stores vs drive tables | Node only |
| `veterans-engine.test.js` | The planner's route engine (`engine.js`) | Node only |
| `veterans-roads.test.js` | The Map's route line (`roads.js`): splitting OSRM's answer into legs, one request a second, legs kept, failures and timeouts stay straight | Node only |
| `veterans-map.test.js` | The planner's Map in Chromium with a stand-in OSRM: only store coordinates are sent (never a start point or GPS position), the road line replaces the straight one, offline fallback, colours in light and dark | Playwright |
| `check-live.js` | The eighteen live feeds have every field the hub reads, and the pinned registry extract still matches the kit's current file (not a test; needs the internet). `--update-registry` rewrites the extract from the kit's `main` and records the commit | Node |

## Run

```
cd tests
npm ci                              # once
npx playwright install chromium     # once
npm test                            # everything, about 2 minutes
npm run test:static                 # the rules and serve.py only, no browser
npm run check:live                  # the real feeds
```

`serve.py` is started as `python3` (Linux, macOS) or `python` / `py` (Windows); set `PYTHON` to choose another.

### On an installed browser instead of Playwright's Chromium

The browser tests launch Playwright's own Chromium (`lib/browser.js`), which GitHub's runner installs. To skip the
download (about 150 MB), set `BROWSER_CHANNEL` to a browser that is already installed: `msedge` (Edge, on every
Windows machine), `chrome`, or another channel Playwright's `chromium.launch` accepts. Without it, a machine with no
Playwright Chromium fails at launch with a message pointing here.

```
$env:BROWSER_CHANNEL = "msedge"; npm test     # PowerShell (stays set in that window)
BROWSER_CHANNEL=msedge npm test               # Git Bash, Linux, macOS
```

Edge and Playwright's Chromium share the Chromium engine, so results match apart from text rendering details. The
drawing's label checks have to pass on both, and on GitHub's runner: no label or program tag may overlap another, leave
its plate or run off the edge, and on a screen of 1440×900 or larger each is at least 9 px tall. Browsers round letter
widths differently, so leave a few units of room around a label when you move one.

## Sample feeds

`fixtures/*.json` are hand-made, not captures. They hold the fields `site.js` and `oe/oe.js` read, listed in
`lib/feeds.js` (`SHAPES`). Their times are set against a fixed clock, 12:00 PM CST on 7 Nov 2026 (`NOW`). When a
product changes its feed, change `SHAPES`, the sample and the hub's code together; `check-live.js` checks the real
feeds against the same `SHAPES`.

## When a check fails

The message names the rule and the file. Adding or renaming a program fails the list checks until `tic-nav.js`,
`oe/oe.js`, `index.html` and `404.html` agree, and until the footer credits the new program's Sources page. It also
fails `registry.test.js` until the kit's registry carries the program with the same layer (change the kit, then
refresh the extract with `node check-live.js --update-registry`), or the test's `HUB_ONLY` list names it with why.
