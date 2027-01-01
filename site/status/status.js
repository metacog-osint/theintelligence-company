/* The Status, Sources and Capabilities pages. Status shows two public records as tables: the site check's latest
   run (does each program's page open in a browser) and COP's health file (when each program last updated, against
   its own schedule). Sources shows each program's own licence statement and credit line from the same health file.
   Capabilities shows each program's update interval and source count, and the site check's kept runs as one line.
   Both reads are public JSON with open CORS; a failed read leaves the page's static line and its link to the record.
   The wording for states is COP's own (its Refresh times page). No inline scripts or styles under the CSP. */
(function () {
  var SITECHECK = "https://tic-sitecheck.metacog.workers.dev/";
  var SITECHECK_HISTORY = "https://tic-sitecheck.metacog.workers.dev/history";
  var COP_HEALTH = "https://cop.theintelligence.company/data/health.json";
  var COP_SOURCES = "https://cop.theintelligence.company/data/sources.json";

  var STATUS = { on_time: "On time", late: "Late", not_read: "Not read", unknown: "No time given" };
  var LANE = { fresh: "fresh", late: "late", stale: "stale", failing: "failing", never: "never read", up: "up" };
  var LANE_ORDER = ["fresh", "up", "late", "stale", "failing", "never"];

  // ---- reading the records (no page needed; tests/status.test.js runs these)

  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

  // "Every 30 min", "Every 6 h".
  function every(hours) {
    var h = Number(hours);
    if (!(h > 0)) return "";
    return h < 1 ? "Every " + Math.round(h * 60) + " min" : "Every " + (Math.round(h * 10) / 10) + " h";
  }

  // What the check's warnings mean, in plain words. The check's own words stay in its record, which the page links.
  var WARNINGS = [
    [/no WebGL/, "The check's browser cannot draw this map, so the map was not checked."],
    [/^feed:/, "Its subscription feed could not be read during the check."],
    [/but a map drew/, "Its map drew, but a part the check looks for was missing."]
  ];
  // Each meaning once: the check can warn twice about one map.
  function plainWarnings(warnings) {
    var out = [];
    (warnings || []).forEach(function (w) {
      var known = WARNINGS.filter(function (k) { return k[0].test(w); })[0];
      var text = known ? known[1] : "The check gave a warning, which is in its own record.";
      if (out.indexOf(text) < 0) out.push(text);
    });
    return out;
  }

  // One row per page the site check opened. A page that failed says why, in the check's own words.
  function checkRows(run, names) {
    return ((run && run.results) || []).map(function (r) {
      var second = r.tries > 1 ? " on the second try" : "";
      var notes = r.ok ? plainWarnings(r.warnings) : [];
      var result = !r.ok ? "Failed" : notes.length ? ["The page opened" + second + "."].concat(notes).join(" ") : "Opened" + second;
      var detail = r.ok ? "" : (r.problems || []).join("; ");
      return {
        id: r.id, name: (names && names[r.id]) || r.id, url: r.url, ok: !!r.ok, result: result, detail: detail,
        seconds: Number(r.load_ms) > 0 ? (r.load_ms / 1000).toFixed(1) + " s" : ""
      };
    });
  }
  function checkSummary(run) {
    if (!run || !(run.sites > 0)) return "";
    return run.ok + " of " + plural(run.sites, "page", "pages") + " opened.";
  }
  // The check's count covers every page it opens; the table lists the suite's. Say so when they differ.
  function checkNote(run) {
    var n = ((run && run.other_work) || []).length;
    return n ? " The count includes " + plural(n, "page", "pages") + " outside the suite, not listed here." : "";
  }
  // Earlier runs, newest first: "21 of 21 pages opened" or "20 of 21 pages opened; failed: vis".
  function historyLines(history) {
    return (Array.isArray(history) ? history : []).filter(function (h) { return h && h.finished_at; }).map(function (h) {
      var failed = (h.failed || []).map(function (f) { return typeof f === "string" ? f : f.id; }).filter(Boolean);
      return { at: h.finished_at, text: h.ok + " of " + plural(h.sites, "page", "pages") + " opened" +
        (failed.length ? "; failed: " + failed.join(", ") : "") };
    });
  }

  // "15 sources: 14 fresh, 1 failing". Counts each source a program reads by the state the program gives it.
  function laneLine(refresh) {
    var lanes = (refresh && refresh.lanes) || {}, ids = Object.keys(lanes), by = {};
    if (!ids.length) return "";
    ids.forEach(function (id) { var s = lanes[id].state; by[s] = (by[s] || 0) + 1; });
    var parts = LANE_ORDER.filter(function (s) { return by[s]; }).map(function (s) { return by[s] + " " + LANE[s]; });
    Object.keys(by).forEach(function (s) { if (!LANE[s]) parts.push(by[s] + " " + s); });
    return plural(ids.length, "source", "sources") + ": " + parts.join(", ");
  }
  // One row per program COP reads.
  function dataRows(health) {
    return ((health && health.programs) || []).map(function (p) {
      var r = p.refresh || {};
      return {
        id: p.id, name: p.name || p.id, site: p.site || "", status: STATUS[r.status] || STATUS.unknown,
        late: r.status === "late" || r.status === "not_read", last: r.last_update || "", every: every(r.every_hours),
        runs: r.runs || "", sources: laneLine(r), licence: p.licence || "", credit: p.attribution || ""
      };
    });
  }
  function dataSummary(health) {
    var rows = dataRows(health);
    if (!rows.length) return "";
    var on = rows.filter(function (r) { return r.status === STATUS.on_time; }).length;
    return on + " of " + plural(rows.length, "program", "programs") + " on time.";
  }

  // One program's sources from COP's catalog (data/sources.json): name and licence, in name order. The catalog lists,
  // for each source, the programs whose feed items cite it.
  function sourcesFor(catalog, programId) {
    return ((catalog && catalog.sources) || []).filter(function (s) {
      return s && s.name && (s.programs || []).indexOf(programId) >= 0;
    }).map(function (s) { return { id: s.id, name: s.name, licence: s.licence || "" }; })
      .sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; });
  }

  // ---- the capability sheet (/capabilities/). tools/capability-sheet.mjs writes the page with these readers and the
  // page fills itself again with them on each visit, so the written figures and the live ones are made the same way.

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // "9 Dec 2026", the UTC day: what a <time> holds until the time settings repaint it in the viewer's zone.
  function dayText(iso) {
    var t = new Date(iso);
    return !iso || isNaN(t.getTime()) ? "" : t.getUTCDate() + " " + MONTHS[t.getUTCMonth()] + " " + t.getUTCFullYear();
  }
  // Per program id: how often it updates and how many sources it reads. COP's own line is its cycle and the number
  // of programs it reads. A program the health file leaves out, or gives no figure for, gets no entry or an empty one.
  function capCells(health) {
    var out = {}, rows = dataRows(health), cop = health && health.refresh && health.refresh.cop;
    rows.forEach(function (r) { out[r.id] = { every: r.every, reads: r.sources.split(":")[0] }; });
    if (cop && rows.length) out.cop = { every: every(cop.every_hours), reads: plural(rows.length, "program", "programs") };
    return out;
  }
  // "13 of 14 programs were on time against their own schedules".
  function capOnTime(health) {
    var rows = dataRows(health);
    if (!rows.length) return "";
    var on = rows.filter(function (r) { return r.status === STATUS.on_time; }).length;
    return on + " of " + plural(rows.length, "program", "programs") + " " + (rows.length === 1 ? "was" : "were") +
      " on time against " + (rows.length === 1 ? "its own schedule" : "their own schedules");
  }
  // Of the runs the site check keeps, how many found every page open, and the first and last of them.
  function capChecks(history) {
    var runs = (Array.isArray(history) ? history : []).filter(function (h) { return h && h.finished_at && h.sites > 0; });
    if (!runs.length) return null;
    var clean = runs.filter(function (h) { return h.ok === h.sites; }).length;
    var times = runs.map(function (h) { return h.finished_at; }).sort();
    return { text: clean + " of its last " + plural(runs.length, "run", "runs") + " found every page open",
      from: times[0], to: times[times.length - 1] };
  }

  window.TicStatus = { every: every, checkRows: checkRows, checkSummary: checkSummary, checkNote: checkNote, historyLines: historyLines,
    laneLine: laneLine, sourcesFor: sourcesFor, dataRows: dataRows, dataSummary: dataSummary,
    dayText: dayText, capCells: capCells, capOnTime: capOnTime, capChecks: capChecks };

  // ---- the pages

  if (typeof document === "undefined" || !document.getElementById) return;
  var T = window.TicTime;
  var settings = document.getElementById("time-settings");
  if (T && settings) T.mountSettings(settings);
  function paintTimes() { if (T) T.renderAll(document); }
  if (T) T.onChange(paintTimes);

  function el(tag, attrs, kids) {
    var n = document.createElement(tag), k;
    for (k in attrs || {}) { if (k === "text") n.textContent = attrs[k]; else if (attrs[k] != null) n.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function when(iso) { return iso ? el("time", { datetime: iso, "data-tic": "datetime", text: iso }) : el("span", { text: "unknown" }); }
  function day(iso) { return el("time", { datetime: iso, "data-tic": "date", "data-tic-year": "", text: dayText(iso) }); }
  function outLink(href, text) {
    return el("a", { href: href, target: "_blank", rel: "noopener", "aria-describedby": "newtab" },
      [text + " ", el("span", { "aria-hidden": "true", text: "↗" })]);
  }
  function table(caption, heads, rows) {
    return el("div", { class: "tagging-scroll", tabindex: "0", role: "region", "aria-label": caption }, [
      el("table", { class: "tagging-table" }, [
        el("caption", { class: "st-cap", text: caption }),
        el("thead", {}, [el("tr", {}, heads.map(function (h) { return el("th", { scope: "col", text: h }); }))]),
        el("tbody", {}, rows)
      ])
    ]);
  }
  function fill(id, kids) {
    var box = document.getElementById(id);
    if (!box) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    kids.forEach(function (k) { box.appendChild(typeof k === "string" ? document.createTextNode(k) : k); });
    paintTimes();
  }
  function getJSON(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(url + ": HTTP " + r.status);
      return r.json();
    });
  }
  function names() {
    var out = { hub: "This site" };
    ((window.TicNav && window.TicNav.programs) || []).forEach(function (p) { out[p.id] = p.name; });
    return out;
  }

  // Status: the site check.
  if (document.getElementById("st-pages")) {
    getJSON(SITECHECK).then(function (run) {
      var rows = checkRows(run, names()).map(function (r) {
        return el("tr", {}, [
          el("th", { scope: "row" }, [outLink(r.url, r.name)]),
          el("td", { class: r.ok ? null : "st-bad", text: r.result + (r.detail ? ": " + r.detail : "") }),
          el("td", { text: r.seconds })
        ]);
      });
      fill("st-pages", [
        el("p", { class: "st-sum" }, [checkSummary(run) + " Checked ", when(run.finished_at), "." + checkNote(run)]),
        table("Each page, as the site check last found it", ["Page", "Result", "Loaded in"], rows),
        el("p", {}, ["The check's own wording is in ", outLink(SITECHECK, "its public record"), "."])
      ]);
    }).catch(function () { /* the static line and its link stay */ });
    getJSON(SITECHECK_HISTORY).then(function (history) {
      var lines = historyLines(history).map(function (h) { return el("li", {}, [when(h.at), ": " + h.text]); });
      if (lines.length) fill("st-history", [el("ul", { class: "points" }, lines)]);
    }).catch(function () {});
  }

  // Capabilities: the site check's kept runs, as one line.
  if (document.getElementById("cap-checks")) {
    getJSON(SITECHECK_HISTORY).then(function (history) {
      var c = capChecks(history);
      if (c) fill("cap-checks", [c.text + ", ", day(c.from), " to ", day(c.to), "."]);
    }).catch(function () { /* the written line stays */ });
  }

  // Status, Sources and Capabilities: COP's health file.
  var wantsData = document.getElementById("st-data"), wantsSources = document.querySelector("[data-src-program]");
  var capRows = document.querySelectorAll("[data-cap-program]");
  if (wantsData || wantsSources || capRows.length) {
    getJSON(COP_HEALTH).then(function (health) {
      var rows = dataRows(health);
      if (wantsData && rows.length) {
        fill("st-data", [
          el("p", { class: "st-sum" }, [dataSummary(health) + " COP's picture of ", when(health.generated_at), "."]),
          table("Each program COP reads: its last update against its own schedule",
            ["Program", "Status", "Last update", "Expected", "Sources it reads"], rows.map(function (r) {
              return el("tr", {}, [
                el("th", { scope: "row" }, [r.site ? outLink(r.site, r.name) : r.name]),
                el("td", { class: r.late ? "st-bad" : null, text: r.status }),
                el("td", {}, [when(r.last)]),
                el("td", { text: r.every }),
                el("td", { text: r.sources })
              ]);
            }))
        ]);
      }
      rows.forEach(function (r) {
        var box = document.querySelector('[data-src-program="' + r.id + '"] .src-live');
        if (!box) return;
        var pairs = [["Updates", (r.every + (r.runs ? " (" + r.runs + ", UTC)" : "")).trim()], ["Reads", r.sources.split(":")[0]],
          ["Licence and terms", r.licence], ["Credit line", r.credit]].filter(function (p) { return p[1]; });
        if (!pairs.length) return;
        while (box.firstChild) box.removeChild(box.firstChild);
        box.appendChild(el("dl", { class: "src-dl" }, pairs.reduce(function (acc, p) {
          return acc.concat([el("dt", { text: p[0] }), el("dd", { text: p[1] })]);
        }, [])));
      });
      if (capRows.length && rows.length) {
        var cells = capCells(health);
        Array.prototype.forEach.call(capRows, function (tr) {
          var c = cells[tr.getAttribute("data-cap-program")] || { every: "", reads: "" };
          tr.querySelector(".cap-every").textContent = c.every;
          tr.querySelector(".cap-reads").textContent = c.reads;
        });
        fill("cap-asof", [day(health.generated_at)]);
        fill("cap-ontime", [capOnTime(health)]);
      }
      var asOf = document.getElementById("src-asof");
      if (asOf && rows.length) { fill("src-asof", ["As COP read each program's feed, ", when(health.generated_at), "."]); }
    }).catch(function () { /* the static lines stay */ });
  }

  // Sources: each program's sources by name and licence, from COP's catalog. The first ten show; the rest sit under
  // a "Show all" line. A failed read leaves the licence statements above as they are.
  if (wantsSources) {
    getJSON(COP_SOURCES).then(function (catalog) {
      Array.prototype.forEach.call(document.querySelectorAll("[data-src-program]"), function (sec) {
        var id = sec.getAttribute("data-src-program"), list = sourcesFor(catalog, id), box = sec.querySelector(".src-live");
        if (!list.length || !box) return;
        var heads = ["Source", "Licence or terms"];
        function rowsOf(items) {
          return items.map(function (s) {
            return el("tr", {}, [el("th", { scope: "row", text: s.name }), el("td", { text: s.licence || "None stated" })]);
          });
        }
        var shown = list.slice(0, 10), more = list.slice(10);
        var kids = [table(plural(list.length, "source", "sources") + " named in " + (names()[id] || id) + "'s feed", heads, rowsOf(shown))];
        if (more.length) {
          kids.push(el("details", { class: "src-more" }, [
            el("summary", { text: "Show all " + list.length }),
            table("The other " + more.length + " sources", heads, rowsOf(more))
          ]));
        }
        kids.forEach(function (k) { box.appendChild(k); });
      });
      var note = document.getElementById("src-cat-asof");
      if (note && catalog.generated_at) { fill("src-cat-asof", ["Source names and licences as COP's catalog read them, ", when(catalog.generated_at), "."]); }
    }).catch(function () { /* the licence statements stay */ });
  }
  paintTimes();
})();
