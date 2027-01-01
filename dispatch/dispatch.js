// The dispatch logic for tic-dispatch (worker.js is the Cloudflare entry point). Plain JavaScript with no Cloudflare
// imports, so `node --test` can run it.
//
// GitHub starts scheduled runs on this account only every 4 to 9 hours, whatever the cron says (measured on eight
// repos, 4-5 Nov 2026). So tic-dispatch starts each workflow in JOBS itself, through GitHub's workflow_dispatch API.
//
// The clock: tic-dispatch's own cron, every 5 minutes, since 14 Nov 2026. From 5 to 14 Nov it borrowed PropertyCast's
// trigger Worker's clock through a service binding, because the free plan's 5 cron triggers were all in use. The
// account is on Workers Paid since 17 Nov 2026 (250 cron triggers, scheduled runs up to 15 minutes).
//
// To add a workflow: give it a `workflow_dispatch:` trigger, add a line to JOBS, add its repo to the token's
// repository access, and push. Minutes are UTC and must be multiples of 5, the clock's step. `hours` is optional:
// without it a job runs every hour; with it, only in those UTC hours. Each job has its slots to itself. When no slot is
// free, a short job may name the one job it starts beside in `beside`; a test checks that it meets no other.
//
// LOOKS and CHECKS, below JOBS, are for output that can be late at its source: a look starts a workflow only while the
// day's file isn't published yet, and a check reports to Healthchecks when the file is still missing.

const EVEN_HOURS = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];

export const JOBS = [
  // Every 30 minutes, five minutes apart so the two don't start together.
  { repo: "metacog-osint/elements", workflow: "update.yml", ref: "main", minutes: [5, 35] },
  { repo: "metacog-osint/cordon", workflow: "update.yml", ref: "main", minutes: [10, 40] },
  // FieldCast every hour (29 Dec 2026): its page marks a reading older than 90 minutes as stale, and its own cron (:23)
  // fired only every 3 to 11 hours. 13 UTC hours have no free slot, so it starts beside Elements' :05 run. A build takes
  // one to three minutes and reads two CelesTrak index pages and one NOAA file. In build.yml a start
  // that meets a running one waits its turn. Public repo, so its minutes are free. Its own cron is the fallback.
  { repo: "metacog-osint/fieldcast", workflow: "build.yml", ref: "main", minutes: [5], beside: "metacog-osint/elements" },
  // COP every two hours. Its own "every two hours" cron fired only every 7 to 14 hours (5-6 Nov 2026). COP's repo is
  // private, so each run spends Actions minutes: 12 runs a day is about 600 of the free 2,000 a month.
  { repo: "metacog-osint/cop", workflow: "build.yml", ref: "main", minutes: [20], hours: EVEN_HOURS },
  // Vis twice a day, after the 00Z and 12Z ensembles reach Open-Meteo, at about 10:10-10:35 and 22:10-22:30 UTC
  // (10:50 and 23:00 UTC). Its own cron (11:13 and 23:13) is the fallback; its gate skips a scheduled run within
  // 6 hours of a successful build.
  { repo: "metacog-osint/vis", workflow: "build.yml", ref: "main", minutes: [50], hours: [10] },
  { repo: "metacog-osint/vis", workflow: "build.yml", ref: "main", minutes: [0], hours: [23] },
  // Vis's climate cache once a day: each run fills a few forecast points for the location pop-up, so a missed day
  // delays them all. 14:55 UTC is free at that hour (14:10, the workflow's own cron and fallback, is Cordon's).
  // The workflow resumes from its cache, so a second start only fills a few more points.
  { repo: "metacog-osint/vis", workflow: "climate.yml", ref: "main", minutes: [55], hours: [14] },
  // Blackout every four hours (12 Nov 2026). Private repo: 6 one-job runs a day is about 180 Actions minutes a month.
  // Its own cron (every 6 h) is the fallback. :45 at 01, 05, 13 and 17; at 09 and 21, :15 and :20.
  { repo: "metacog-osint/blackout", workflow: "update.yml", ref: "main", minutes: [45], hours: [1, 5, 13, 17] },
  { repo: "metacog-osint/blackout", workflow: "update.yml", ref: "main", minutes: [15], hours: [9] },
  { repo: "metacog-osint/blackout", workflow: "update.yml", ref: "main", minutes: [20], hours: [21] },
  // Headwind every six hours (13 Nov 2026): its sources change daily at most. Private repo: 4 one-job runs a day.
  // Its own cron (every 6 h) is the fallback.
  { repo: "metacog-osint/headwind", workflow: "update.yml", ref: "main", minutes: [50], hours: [3, 9, 15, 21] },
  // Orbit every six hours (13 Nov 2026). GCAT republishes about once a day at no fixed time (headers seen 00:21 and
  // 10:18 UTC), so a run reads an update within six hours. Its own cron (:41 every 6 h) is the fallback.
  { repo: "metacog-osint/orbit", workflow: "update.yml", ref: "main", minutes: [55], hours: [0, 6, 12, 18] },
  // Orbit's satellite catalog once a day (17 Nov 2026, approved). Space-Track's use policy allows the SATCAT read
  // once per UTC date, after 17:00 UTC, and GitHub's own crons (17:23, 19:23, 21:23) fire hours late, so a start that
  // slips past midnight UTC loses the day. 17:30 UTC: 17:35 is Elements' slot. catalog.yml's own guard (stcat.due)
  // allows one read per UTC date, so later starts that day are no-ops. Public repo, so its minutes are free.
  { repo: "metacog-osint/orbit", workflow: "catalog.yml", ref: "main", minutes: [30], hours: [17] },
  // Orbit's GEO region twice a day (16 Nov 2026, GEO move step 2): one Space-Track gp query for every object near
  // GEO, on the account Orbit's update run and Noisefloor's daily run also use (gp at most once an hour). 03:15 and
  // 15:15 UTC sit over two hours from Orbit's update starts (:55 past 00, 06, 12, 18), and geo.yml skips while
  // either of the others made a gp query within the hour, or when today's file was pulled under an hour ago, so its
  // own cron (03:17, 15:17) ends in about a minute after a dispatched run. Public repo, so its minutes are free.
  { repo: "metacog-osint/orbit", workflow: "geo.yml", ref: "main", minutes: [15], hours: [3, 15] },
  // Launch every hour, for new notices and Launch Library 2's flown launches: :45 every hour but Blackout's (01, 05,
  // 09, 13, 17, 21 UTC), where it starts at :55. It reads GCAT launches from Orbit's published snapshot, which changes
  // every six hours. Public repo, so its minutes are free. Its own cron is the fallback.
  { repo: "metacog-osint/launch", workflow: "update.yml", ref: "main", minutes: [45],
    hours: [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15, 16, 18, 19, 20, 22, 23] },
  { repo: "metacog-osint/launch", workflow: "update.yml", ref: "main", minutes: [55], hours: [1, 5, 9, 13, 17, 21] },
  // Undertow every six hours (14 Nov 2026): its publishers disclose monthly to yearly, so four runs a day is plenty.
  // Private repo: 4 one-job runs of under a minute a day. Its own cron (:41 every 6 h) is the fallback.
  { repo: "metacog-osint/undertow", workflow: "update.yml", ref: "main", minutes: [30], hours: [2, 8, 14, 20] },
  // Relief every six hours (15 Nov 2026): IFRC GO appeals and WHO Disease Outbreak News change daily at most. Public repo,
  // so its minutes are free. :00 at 02, 08, 14 and 20 UTC shares no slot with the others. Its own cron is the fallback.
  { repo: "metacog-osint/relief", workflow: "update.yml", ref: "main", minutes: [0], hours: [2, 8, 14, 20] },
  // COP's suite watchdog every three hours (14 Nov 2026): it fails, and GitHub mails the owner, when COP's build or
  // a program has stopped. On its own cron it would fire only every 7 to 14 hours. Private repo: 8 runs a day of
  // well under a minute is about 240 Actions minutes a month. It reads the public snapshot, so it is kept off COP's
  // build slot (:20) and sits 40 minutes after it on the hours they share.
  { repo: "metacog-osint/cop", workflow: "watch.yml", ref: "main", minutes: [0], hours: [1, 4, 7, 10, 13, 16, 19, 22] },
  // Noisefloor's COSMIC-2 day job (15 Nov 2026, approved): UCAR posts the day's archive at about 04:35 UTC and the
  // day's limb S4 file is due by 14:00 UTC, so :50 from 04 to 13 UTC, skipping 09:50 (Headwind's slot) and 10:50 (Vis's). Public repo,
  // so its minutes are free. Its own crons are the fallback; its gate skips a day already published, so extra starts
  // end in about a minute.
  { repo: "metacog-osint/noise-floor", workflow: "cosmic2.yml", ref: "main", minutes: [50], hours: [4, 5, 6, 7, 8, 11, 12, 13] },
  // Noisefloor's ground ROTI day job: BKG lists most IGS station files for day D by about 09:10 UTC on D+1 (one batch
  // came at 12:45 on 14 Nov 2026) and the day file is due by 14:00 UTC. From 09:00 the job publishes what is in, and a
  // later start remakes a day when a missing station turns up, so :30 from 09 to 13 UTC, then 16:30 and 22:30 for
  // stations that post a day or two late. Public repo, so its minutes are free. Its own crons are the fallback; its
  // gate ends a start in about a minute when nothing new is posted.
  { repo: "metacog-osint/noise-floor", workflow: "ground-roti.yml", ref: "main", minutes: [30], hours: [9, 10, 11, 12, 13, 16, 22] },
  // Noisefloor's ADS-B day job (17 Nov 2026, approved): adsb.lol posts day D at about 03:30 UTC on D+1, and GitHub's own
  // crons (05:40, 12:40) fired at 12-14 UTC, so the day landed at 12:02-14:28 UTC on 1-16 Nov. :25 from 04 to 07
  // UTC (no minute was free in all of 04-09 when it was set) lands it in the early morning; a start with no new day
  // exits in a few minutes. Its CelesTrak and Space-Track steps run only on its own crons, so these hourly starts
  // don't repeat them. Public repo, so its minutes are free. A day that posts later is picked up by LOOKS.
  { repo: "metacog-osint/noise-floor", workflow: "daily.yml", ref: "main", minutes: [25], hours: [4, 5, 6, 7] },
  // Verdict's two daily jobs (17 Nov 2026). Its own crons (13:40, 14:15 UTC) fired 18:28 to 23:26 UTC on 8-16 Nov, so
  // the "forecasts due" reminder meant for 8:15 AM CST arrived mid-afternoon. The calendar sync goes first, at 13:20
  // (after Cordon's 13:10 run), the due check at 14:50. It was at 14:15 until January 2027, when it changed places with
  // Noisefloor's Sea capture (below). Public repo, so free. Each has a gate job that skips a scheduled run within 12
  // hours of a successful one (Verdict 7210d45).
  { repo: "metacog-osint/verdict", workflow: "calendar-sync.yml", ref: "main", minutes: [20], hours: [13] },
  { repo: "metacog-osint/verdict", workflow: "due.yml", ref: "main", minutes: [50], hours: [14] },
  // The ESA ionosphere nowcast capture, once an hour (17 Nov 2026). ESA keeps only the current nowcast, and the GitHub
  // cron's gaps of 6 to 10 hours (15-17 Nov) lost the hours between; the PC task that also captures it runs only
  // while the PC is on. :25 every hour but 04-07 (Noisefloor's ADS-B day job) and 08 and 20: :15 at 04, 05, 06,
  // 08 and 20, :30 at 07. The script skips an hour it already holds, so a repeat start ends in under a minute and
  // needs no gate. Public repo, so its minutes are free. Its own cron (:11, :41) is the fallback.
  { repo: "metacog-osint/noise-floor-data", workflow: "ism-hourly.yml", ref: "main", minutes: [25],
    hours: [0, 1, 2, 3, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23] },
  { repo: "metacog-osint/noise-floor-data", workflow: "ism-hourly.yml", ref: "main", minutes: [15], hours: [4, 5, 6, 8, 20] },
  { repo: "metacog-osint/noise-floor-data", workflow: "ism-hourly.yml", ref: "main", minutes: [30], hours: [7] },
  // Wake every six hours (25 Nov 2026, ideas#258): its own cron (17 */6) fired every 10 to 14.6 hours from 21 Nov. :55
  // at 04, 10, 16 and 22 UTC is the only minute free in all four of those hours; it also lands an hour after
  // Headwind's start (:50 at 03, 09, 15, 21), whose ship table Wake reads, and 4 hours clear of its own fallback cron.
  // Private repo: 4 runs a day of about a minute each (billed rounded up per run), so about 160 Actions minutes a
  // month. update.yml has a concurrency group, so a start that meets a push or the fallback run waits its turn.
  { repo: "metacog-osint/wake", workflow: "update.yml", ref: "main", minutes: [55], hours: [4, 10, 16, 22] },
  // Noisefloor's Sea capture once an hour (7 Dec 2026, ideas#733): each run records about 10 minutes of the open AIS
  // feeds, and GitHub's own cron (:07) started it once in its first four days. No minute is free in every hour, so
  // :15 in most hours and a free slot in the rest: :20 at 03, 05, 09 and 15, :30 at 04 and 06, :55 at 08, :50 at 20.
  // 14 UTC has no free slot. Until January 2027 the capture started at 14:50 there. It now starts at 14:15, where
  // Verdict's due check was, so that its sample is published by about 14:26, before a weekday reader at 14:35.
  // sea.yml's concurrency group queues a start that meets a running capture. Public repo, so its minutes are free.
  // Its own cron is the fallback.
  { repo: "metacog-osint/noise-floor", workflow: "sea.yml", ref: "main", minutes: [15],
    hours: [0, 1, 2, 7, 10, 11, 12, 13, 14, 16, 17, 18, 19, 21, 22, 23] },
  { repo: "metacog-osint/noise-floor", workflow: "sea.yml", ref: "main", minutes: [20], hours: [3, 5, 9, 15] },
  { repo: "metacog-osint/noise-floor", workflow: "sea.yml", ref: "main", minutes: [30], hours: [4, 6] },
  { repo: "metacog-osint/noise-floor", workflow: "sea.yml", ref: "main", minutes: [55], hours: [8] },
  { repo: "metacog-osint/noise-floor", workflow: "sea.yml", ref: "main", minutes: [50], hours: [20] },
  // Noisefloor's current space weather file (swx.yml, contract nf-swx/1): each start rebuilds and redeploys the site
  // with a fresh read of NOAA SWPC, and readers treat a file older than three hours as "no current reading". swx.yml
  // has no cron of its own, so these starts are its only clock. One start in each of 20 UTC hours: no minute is free
  // in every hour, and 04, 10, 13 and 14 UTC have all twelve slots taken, so they get none. :50 from 16 to 19 and
  // from 22 to 02, :00 at 05, 06, 09, 11, 12 and 15, :30 at 03 and 21, :20 at 07, :25 at 08, :55 at 20 (the only free slot in 06,
  // 12, 16, 20 and 22 is the one used). Starts are 35 to 120 minutes apart, except 12:00 to 15:00: the file reaches
  // three hours old for a few minutes after 15:00 unless another Noisefloor deploy lands in between.
  // swx.yml's concurrency group queues a start that meets a running one. Public repo, so its minutes are free.
  { repo: "metacog-osint/noise-floor", workflow: "swx.yml", ref: "main", minutes: [50],
    hours: [0, 1, 2, 16, 17, 18, 19, 22, 23] },
  { repo: "metacog-osint/noise-floor", workflow: "swx.yml", ref: "main", minutes: [0], hours: [5, 6, 9, 11, 12, 15] },
  { repo: "metacog-osint/noise-floor", workflow: "swx.yml", ref: "main", minutes: [30], hours: [3, 21] },
  { repo: "metacog-osint/noise-floor", workflow: "swx.yml", ref: "main", minutes: [20], hours: [7] },
  { repo: "metacog-osint/noise-floor", workflow: "swx.yml", ref: "main", minutes: [25], hours: [8] },
  { repo: "metacog-osint/noise-floor", workflow: "swx.yml", ref: "main", minutes: [55], hours: [20] },
  // Noisefloor's radiosonde day (sonde.yml, ideas#1164, 18 Dec 2026): a start with no days given makes yesterday whole
  // (its 18Z flights launched after the PNT/SATCOM-SA daily's 1500Z cutoff, which the next daily's period holds) and,
  // from 13:30 UTC, today's file, partial. Its own crons (06:40, 09:40, 13:50, 14:20) fired at 13:21-19:06 UTC on 17-18
  // Dec, so today's file landed at 15:58, after pntsa's 15:05 cutoff. 11:20 makes yesterday whole after the adsb.lol
  // day's spoofing clusters are usually out; today's file is a look, below. Its gate ends a start with nothing to make
  // in seconds. Public repo, so its minutes are free. Its own crons are the fallback.
  { repo: "metacog-osint/noise-floor", workflow: "sonde.yml", ref: "main", minutes: [20], hours: [11] },
  // Noisefloor's provisional same-day reading (nowcast.yml, 29 Dec 2026): every four hours. No slot is free at 04, 08, 12
  // or 16 UTC, so it starts at :55 of the hour before, and the workflow waits for the hour before it reads. A run makes
  // about 61 requests to adsb.lol's API and the key allows 500 a day, so more than eight runs a day would be cut off.
  // Public repo, so its minutes are free. The workflow has no cron of its own.
  { repo: "metacog-osint/noise-floor", workflow: "nowcast.yml", ref: "main", minutes: [55], hours: [3, 7, 11, 15, 19, 23] },
];

// The file that marks yesterday's (UTC) adsb.lol day as published: daily.yml uploads <day>.map.json to the month's
// release last, and keeps it off while a part of the day is missing. A public download address, so asking needs no
// token and isn't counted against the API's rate limit.
export function adsbDayFile(when) {
  const day = new Date(when.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return `https://github.com/metacog-osint/noise-floor/releases/download/pnt-data-${day.slice(0, 7)}/${day}.map.json`;
}

// Today's (UTC) radiosonde file: sonde.yml makes it, partial, from 13:30 UTC, and a weekday reader takes it at about
// 14:35. Only its absence matters here: a partial file made after 13:30 is today's last until the next morning.
export function sondeDayFile(when) {
  return `https://github.com/metacog-osint/noise-floor/releases/download/sonde-data/${when.toISOString().slice(0, 10)}.sonde.json`;
}

// Looks: hourly from 08 to 16 UTC, for a day adsb.lol posts after the JOBS starts above (it has come as late as 15:27).
// Nothing is started once `file` is there, so on most days these start nothing; that is why they may share a minute
// with a job (no minute is free in every one of these hours).
export const LOOKS = [
  { repo: "metacog-osint/noise-floor", workflow: "daily.yml", ref: "main", minutes: [25],
    hours: [8, 9, 10, 11, 12, 13, 14, 15, 16], file: adsbDayFile },
  // Two more looks, at 14:00 and 15:00, so that 13:25 to 15:25 has one about every half hour: 13:25, 14:00, 14:25,
  // 15:00 and 15:25. Until January 2027 they were at 15:00 and 15:35. A day's build took 9 to 26 minutes in December
  // 2026 (36 once), so a day found at 14:00 is usually published before a weekday reader at 14:35, and a day found at
  // 14:25 is not.
  { repo: "metacog-osint/noise-floor", workflow: "daily.yml", ref: "main", minutes: [0], hours: [14, 15], file: adsbDayFile },
  // Today's radiosonde file for a weekday reader at 14:35 (ideas#1164). 14:15 leaves the 12Z flights (launched about
  // 11:30) time to land: a flight heard in the last 20 minutes is left out as still in the air. A run takes about two
  // minutes (18 and 35 in its first days, 16 and 17 Dec 2026), so 14:25 is the second try that still lands before the
  // reader. It was at 14:40 until January 2027. sonde.yml's concurrency group makes a second start wait for a slow
  // first run, and that start then ends in seconds. 13 and 14 UTC have no free job slot.
  { repo: "metacog-osint/noise-floor", workflow: "sonde.yml", ref: "main", minutes: [15, 25], hours: [14],
    file: sondeDayFile },
];

// Checks: nothing is started. At 16:55, half an hour after the last look (a day takes about 25 minutes to process), a
// file still missing is reported to Healthchecks, like a failed start. At 14:30, five minutes after the second look
// and five before a weekday reader, today's radiosonde file still missing is reported the same way. That check was at
// 14:55 until January 2027.
export const CHECKS = [
  { name: "metacog-osint/noise-floor adsb.lol day", minutes: [55], hours: [16], file: adsbDayFile },
  { name: "metacog-osint/noise-floor radiosonde day (today, due by 14:30)", minutes: [30], hours: [14],
    file: sondeDayFile },
];

// Is the file there? true for a 200 or GitHub's redirect to the download, false for a 404. Throws, saying why, when
// the answer is neither.
export async function exists(url, fetcher) {
  const r = await fetcher(url, {
    method: "HEAD",
    redirect: "manual",
    headers: { "User-Agent": "tic-dispatch" },
    signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 200 || r.status === 302) return true;
  if (r.status === 404) return false;
  const e = new Error(`HTTP ${r.status}`);
  e.retryable = r.status === 429 || r.status >= 500;
  throw e;
}

// The jobs due at this minute. The caller passes the cron's slot time, not when it woke, so a late start still
// matches.
export function due(jobs, when) {
  const m = when.getUTCMinutes();
  const h = when.getUTCHours();
  return jobs.filter((j) => j.minutes.includes(m) && (!j.hours || j.hours.includes(h)));
}

// Waits before the second and third tries of a start that failed in a way that can pass: GitHub busy (5xx), rate
// limited (429) or the network. Scheduled runs may take up to 15 minutes on Workers Paid (17 Nov 2026), so a minute's
// wait is safe. A refusal that names a setup fault (401 bad token, 404 no such workflow or no access, 422 no
// workflow_dispatch trigger) is not retried: the same request would fail the same way.
export const RETRY_DELAYS_MS = [15_000, 60_000];

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Start every due job, and every due look whose file is missing; then run the due checks and report the tick to
// Healthchecks.io when HC_PING_URL is set. One failure doesn't stop the others; any failure or missing file is thrown
// at the end, so it shows as an error in tic-dispatch's metrics and logs.
//
// The report: every tick pings the check, with or without jobs due, so the check also goes red when the clock itself
// stops (a dead-man). A tick where a start failed after its retries pings /fail with the failures, so Healthchecks
// emails the owner at once rather than nothing at all (the 15 Nov suite review: Vis's starts failed for four days unseen).
// A failed ping never fails the tick.
export async function run(env, when, jobs = JOBS, fetcher = (...a) => fetch(...a),
  { sleep = sleepMs, delays = RETRY_DELAYS_MS, looks = LOOKS, checks = CHECKS } = {}) {
  const list = due(jobs, when);
  for (const look of due(looks, when)) {
    const url = look.file(when);
    let there = false;
    try {
      there = await exists(url, fetcher);
    } catch (e) {
      // No clear answer: start it. A run with nothing new ends on its own.
      console.log(`could not check ${url}: ${e && e.message}`);
    }
    if (there) console.log(`not started ${look.repo} ${look.workflow}: already published`);
    else list.push(look);
  }
  const failed = [];
  const overdue = [];
  if (list.length) {
    if (!env.DISPATCH_TOKEN) {
      failed.push("DISPATCH_TOKEN is not set");
    } else {
      const results = await Promise.allSettled(list.map((j) => withRetries(() => dispatch(env.DISPATCH_TOKEN, j, fetcher), sleep, delays)));
      results.forEach((r, i) => {
        const name = `${list[i].repo} ${list[i].workflow}`;
        if (r.status === "fulfilled") console.log(`started ${name}${r.value > 1 ? ` (try ${r.value})` : ""}`);
        else failed.push(`${name}: ${r.reason && r.reason.message}`);
      });
    }
  }
  for (const check of due(checks, when)) {
    const url = check.file(when);
    try {
      let there;
      await withRetries(async () => { there = await exists(url, fetcher); }, sleep, delays);
      if (!there) overdue.push(`${check.name}: not published: ${url}`);
    } catch (e) {
      overdue.push(`${check.name}: could not be checked (${e && e.message}): ${url}`);
    }
  }
  await report(env.HC_PING_URL, when, list.length, failed, fetcher, overdue);
  if (failed.length || overdue.length) throw new Error([...failed, ...overdue].join("; "));
  return list.map((j) => j.repo);
}

// Try fn, then once after each delay while the error is retryable. Resolves with the try that worked (1, 2 or 3).
export async function withRetries(fn, sleep = sleepMs, delays = RETRY_DELAYS_MS) {
  for (let tryNo = 1; ; tryNo++) {
    try {
      await fn();
      return tryNo;
    } catch (e) {
      if (!e.retryable || tryNo > delays.length) {
        if (tryNo > 1) e.message += ` (after ${tryNo} tries)`;
        throw e;
      }
      await sleep(delays[tryNo - 1]);
    }
  }
}

// Ping Healthchecks.io: the check's address on success, /fail with the failures and missing files in the body
// otherwise. The address is a secret (it lets anyone ping the check), so it is never logged.
export async function report(url, when, due, failed, fetcher, overdue = []) {
  if (!url) return;
  const ok = !failed.length && !overdue.length;
  const parts = [];
  if (failed.length) parts.push(`${failed.length} of ${due} failed to start:\n${failed.join("\n")}`);
  if (overdue.length) parts.push(`overdue:\n${overdue.join("\n")}`);
  const body = `${when.toISOString()} ${ok ? `${due} due, all started` : parts.join("\n")}`;
  try {
    await fetcher(ok ? url : `${url.replace(/\/+$/, "")}/fail`, { method: "POST", body, headers: { "User-Agent": "tic-dispatch" } });
  } catch (e) {
    console.log(`Healthchecks ping failed: ${e && e.message}`);
  }
}

export async function dispatch(token, job, fetcher) {
  const r = await fetcher(`https://api.github.com/repos/${job.repo}/actions/workflows/${job.workflow}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "tic-dispatch",
    },
    body: JSON.stringify({ ref: job.ref }),
  });
  // 204 is the usual answer; 200 if GitHub returns the run's details.
  if (r.status === 204 || r.status === 200) return;
  // GitHub's error message says what's wrong ("Bad credentials", no workflow_dispatch trigger) and never echoes the
  // token.
  let why = "";
  try {
    why = String((await r.json()).message || "").slice(0, 160);
  } catch {
    // no JSON body
  }
  const e = new Error(`HTTP ${r.status}${why ? ` (${why})` : ""}`);
  e.retryable = r.status === 429 || r.status >= 500;
  throw e;
}
