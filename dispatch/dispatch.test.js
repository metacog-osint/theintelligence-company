// Run with `node --test` in dispatch/. No network: fetch is replaced by a recorder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JOBS, LOOKS, CHECKS, adsbDayFile, sondeDayFile, exists, due, run, dispatch, withRetries } from "./dispatch.js";

const at = (min, hour = 3) => new Date(Date.UTC(2026, 10, 6, hour, min));

function recorder(status = 204, body = null) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    return {
      status,
      json: async () => {
        if (body === null) throw new Error("no body");
        return body;
      },
    };
  };
  return { calls, fetcher };
}

test("every job's minutes are whole 5-minute slots inside the hour", () => {
  for (const j of JOBS) {
    assert.ok(j.minutes.length > 0, j.repo);
    for (const m of j.minutes) assert.ok(Number.isInteger(m) && m >= 0 && m < 60 && m % 5 === 0, `${j.repo} ${m}`);
  }
});

test("every job's hours, when given, are UTC hours 0-23", () => {
  for (const j of JOBS.filter((j) => j.hours)) {
    assert.ok(j.hours.length > 0, j.repo);
    for (const h of j.hours) assert.ok(Number.isInteger(h) && h >= 0 && h < 24, `${j.repo} ${h}`);
  }
});

test("Elements and Cordon each run twice an hour, never in the same slot", () => {
  const slots = (repo) => JOBS.find((j) => j.repo === repo).minutes;
  assert.deepEqual(slots("metacog-osint/elements"), [5, 35]);
  assert.deepEqual(slots("metacog-osint/cordon"), [10, 40]);
});

test("COP runs every two hours, at :20 on even UTC hours", () => {
  const cop = JOBS.find((j) => j.repo === "metacog-osint/cop");
  assert.equal(cop.workflow, "build.yml");
  assert.deepEqual(cop.minutes, [20]);
  assert.deepEqual(cop.hours, [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
});

test("COP's watchdog runs every three hours at :00, apart from COP's build", () => {
  const watch = JOBS.find((j) => j.repo === "metacog-osint/cop" && j.workflow === "watch.yml");
  assert.deepEqual(watch.minutes, [0]);
  assert.deepEqual(watch.hours, [1, 4, 7, 10, 13, 16, 19, 22]);
  assert.deepEqual(due(JOBS, at(0, 4)).map((j) => `${j.repo} ${j.workflow}`), ["metacog-osint/cop watch.yml"]);
  assert.deepEqual(due(JOBS, at(0, 6)).map((j) => j.workflow), ["swx.yml"]);   // 06:00 is Noisefloor's space weather file
  assert.deepEqual(due(JOBS, at(20, 4)).map((j) => j.workflow), ["build.yml"]);
});

test("Vis runs twice a day, at 09:45 and 21:45 UTC", () => {
  const vis = JOBS.find((j) => j.repo === "metacog-osint/vis");
  assert.equal(vis.workflow, "build.yml");
  assert.deepEqual(vis.minutes, [45]);
  assert.deepEqual(vis.hours, [9, 21]);
  assert.deepEqual(due(JOBS, at(45, 9)).map((j) => j.repo), ["metacog-osint/vis"]);
  assert.ok(!due(JOBS, at(45, 10)).some((j) => j.repo === "metacog-osint/vis"));
});

test("Headwind runs every six hours, at :50 past 03, 09, 15 and 21 UTC", () => {
  const hw = JOBS.find((j) => j.repo === "metacog-osint/headwind");
  assert.equal(hw.workflow, "update.yml");
  assert.equal(hw.ref, "main");
  assert.deepEqual(hw.minutes, [50]);
  assert.deepEqual(hw.hours, [3, 9, 15, 21]);
  assert.deepEqual(due(JOBS, at(50, 9)).map((j) => j.repo), ["metacog-osint/headwind"]);
  assert.deepEqual(due(JOBS, at(50, 14)).map((j) => j.workflow), ["due.yml"]);   // 14:50 is Verdict's due check since January 2027
});

test("Orbit runs every six hours, at :55 past 00, 06, 12 and 18 UTC", () => {
  const ob = JOBS.find((j) => j.repo === "metacog-osint/orbit");
  assert.equal(ob.workflow, "update.yml");
  assert.equal(ob.ref, "main");
  assert.deepEqual(ob.minutes, [55]);
  assert.deepEqual(ob.hours, [0, 6, 12, 18]);
  assert.deepEqual(due(JOBS, at(55, 6)).map((j) => j.repo), ["metacog-osint/orbit"]);
  assert.ok(!due(JOBS, at(55, 7)).some((j) => j.repo === "metacog-osint/orbit"));
});

test("Orbit's retired launch ledger is no longer started", () => {
  assert.deepEqual(JOBS.filter((j) => j.repo === "metacog-osint/orbit" && j.workflow === "ledger.yml"), []);
});

test("no two jobs ever start in the same 5-minute slot, unless one names the other in `beside`", () => {
  const seen = new Set();
  for (const j of JOBS.filter((j) => !j.beside)) {
    for (const h of j.hours || [...Array(24).keys()]) {
      for (const m of j.minutes) {
        const slot = `${h}:${m}`;
        assert.ok(!seen.has(slot), `${j.repo} shares ${slot}`);
        seen.add(slot);
      }
    }
  }
});

test("a job with `beside` only ever meets the job it names", () => {
  for (const j of JOBS.filter((j) => j.beside)) {
    for (const h of j.hours || [...Array(24).keys()]) {
      for (const m of j.minutes) {
        const others = due(JOBS, at(m, h)).filter((o) => o !== j).map((o) => o.repo);
        assert.deepEqual(others, [j.beside], `${j.repo} at ${h}:${m}`);
      }
    }
  }
});

test("FieldCast starts once every UTC hour, beside Elements", () => {
  const fc = JOBS.filter((j) => j.repo === "metacog-osint/fieldcast");
  assert.deepEqual(fc.map((j) => [j.workflow, j.ref, j.minutes, j.hours, j.beside]),
    [["build.yml", "main", [5], undefined, "metacog-osint/elements"]]);
});

test("due picks only the jobs for this minute", () => {
  assert.deepEqual(due(JOBS, at(5)).map((j) => j.repo), ["metacog-osint/elements", "metacog-osint/fieldcast"]);
  assert.deepEqual(due(JOBS, at(35)).map((j) => j.repo), ["metacog-osint/elements"]);
  assert.deepEqual(due(JOBS, at(40)).map((j) => j.repo), ["metacog-osint/cordon"]);
  assert.deepEqual(due(JOBS, at(0)), []);
  assert.deepEqual(due(JOBS, at(0, 21)), []);
});

test("Orbit's GEO region starts at 03:15 and 15:15 UTC, over two hours from Orbit's update runs", () => {
  const geo = JOBS.filter((j) => j.workflow === "geo.yml");
  assert.equal(geo.length, 1);
  assert.equal(geo[0].repo, "metacog-osint/orbit");
  assert.equal(geo[0].ref, "main");
  assert.deepEqual(due(JOBS, at(15, 3)).map((j) => j.workflow), ["geo.yml"]);
  assert.deepEqual(due(JOBS, at(15, 15)).map((j) => j.workflow), ["geo.yml"]);
  const up = JOBS.find((j) => j.repo === "metacog-osint/orbit" && j.workflow === "update.yml");
  for (const gh of geo[0].hours) {
    for (const uh of up.hours) {
      const gap = Math.abs((gh * 60 + geo[0].minutes[0]) - (uh * 60 + up.minutes[0]));
      assert.ok(Math.min(gap, 1440 - gap) > 120, `geo ${gh}h vs update ${uh}h`);
    }
  }
});

test("due respects a job's hours", () => {
  assert.deepEqual(due(JOBS, at(20, 4)).map((j) => j.repo), ["metacog-osint/cop"]);
  assert.deepEqual(due(JOBS, at(20, 0)).map((j) => j.repo), ["metacog-osint/cop"]);
  assert.deepEqual(due(JOBS, at(20, 3)).map((j) => j.workflow), ["sea.yml"]);
  assert.deepEqual(due(JOBS, at(20, 23)), []);
  // A job without hours still runs every hour.
  assert.deepEqual(due(JOBS, at(5, 23)).map((j) => j.repo), ["metacog-osint/elements", "metacog-osint/fieldcast"]);
});

test("COP is dispatched to its build workflow on main", async () => {
  const { calls, fetcher } = recorder(204);
  assert.deepEqual(await run({ DISPATCH_TOKEN: "t" }, at(20, 14), JOBS, fetcher), ["metacog-osint/cop"]);
  assert.equal(calls[0].url, "https://api.github.com/repos/metacog-osint/cop/actions/workflows/build.yml/dispatches");
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: "main" });
});

test("a minute with nothing due makes no request, even without a token", async () => {
  const { calls, fetcher } = recorder();
  assert.deepEqual(await run({}, at(20, 23), JOBS, fetcher), []);
  assert.equal(calls.length, 0);
});

test("a due minute without the token fails loudly", async () => {
  const { calls, fetcher } = recorder();
  await assert.rejects(run({}, at(5), JOBS, fetcher), /DISPATCH_TOKEN is not set/);
  assert.equal(calls.length, 0);
});

test("dispatch posts to the workflow's dispatches endpoint with the ref", async () => {
  const { calls, fetcher } = recorder(204);
  const started = await run({ DISPATCH_TOKEN: "t0ken" }, at(35), JOBS, fetcher);
  assert.deepEqual(started, ["metacog-osint/elements"]);
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, "https://api.github.com/repos/metacog-osint/elements/actions/workflows/update.yml/dispatches");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer t0ken");
  assert.equal(init.headers.Accept, "application/vnd.github+json");
  assert.equal(init.headers["User-Agent"], "tic-dispatch");
  assert.deepEqual(JSON.parse(init.body), { ref: "main" });
});

test("a 200 with run details also counts as started", async () => {
  const { fetcher } = recorder(200, { workflow_run_id: 1 });
  await dispatch("t", JOBS[0], fetcher);
});

test("GitHub's error message is reported, the token never is", async () => {
  const { fetcher } = recorder(401, { message: "Bad credentials" });
  await assert.rejects(run({ DISPATCH_TOKEN: "s3cret" }, at(10), JOBS, fetcher), (e) => {
    assert.match(e.message, /metacog-osint\/cordon update\.yml: HTTP 401 \(Bad credentials\)/);
    assert.doesNotMatch(e.message, /s3cret/);
    return true;
  });
});

test("an error without a JSON body still names the status", async () => {
  const { fetcher } = recorder(502, null);
  await assert.rejects(dispatch("t", JOBS[0], fetcher), /^Error: HTTP 502$/);
});

test("one failing job doesn't stop another due at the same minute", async () => {
  const jobs = [
    { repo: "o/a", workflow: "x.yml", ref: "main", minutes: [5] },
    { repo: "o/b", workflow: "y.yml", ref: "main", minutes: [5] },
  ];
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    return { status: url.includes("/o/a/") ? 404 : 204, json: async () => ({ message: "Not Found" }) };
  };
  await assert.rejects(run({ DISPATCH_TOKEN: "t" }, at(5), jobs, fetcher), /o\/a x\.yml: HTTP 404 \(Not Found\)/);
  assert.equal(calls.length, 2);
});

test("Launch starts once every UTC hour, at :45, or :55 in Blackout's hours", () => {
  const la = JOBS.filter((j) => j.repo === "metacog-osint/launch");
  for (let h = 0; h < 24; h++) {
    const starts = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].filter((m) => due(la, at(m, h)).length > 0);
    assert.deepEqual(starts, [1, 5, 9, 13, 17, 21].includes(h) ? [55] : [45], `hour ${h}`);
  }
  assert.ok(la.every((j) => j.workflow === "update.yml" && j.ref === "main"));
});

test("Noisefloor's COSMIC-2 day job runs at :50 from 04 to 13 UTC, except Headwind's 09:50", () => {
  const nf = JOBS.find((j) => j.repo === "metacog-osint/noise-floor");
  assert.equal(nf.workflow, "cosmic2.yml");
  assert.equal(nf.ref, "main");
  assert.deepEqual(nf.minutes, [50]);
  assert.deepEqual(nf.hours, [4, 5, 6, 7, 8, 10, 11, 12, 13]);
  assert.deepEqual(due(JOBS, at(50, 4)).map((j) => j.repo), ["metacog-osint/noise-floor"]);
  assert.deepEqual(due(JOBS, at(50, 9)).map((j) => j.repo), ["metacog-osint/headwind"]);
  assert.deepEqual(due(JOBS, at(50, 14)).map((j) => j.workflow), ["due.yml"]);
});

test("Relief runs every six hours, at :00 past 02, 08, 14 and 20 UTC", () => {
  const r = JOBS.find((j) => j.repo === "metacog-osint/relief");
  assert.equal(r.workflow, "update.yml");
  assert.equal(r.ref, "main");
  assert.deepEqual(r.minutes, [0]);
  assert.deepEqual(r.hours, [2, 8, 14, 20]);
  assert.deepEqual(due(JOBS, at(0, 8)).map((j) => j.repo), ["metacog-osint/relief"]);
  assert.deepEqual(due(JOBS, at(0, 9)).map((j) => j.workflow), ["swx.yml"]);   // 09:00 is Noisefloor's space weather file
});

test("Noisefloor's ground ROTI day job runs at :30 from 09 to 13 UTC and at 16:30 and 22:30", () => {
  const gr = JOBS.find((j) => j.repo === "metacog-osint/noise-floor" && j.workflow === "ground-roti.yml");
  assert.equal(gr.ref, "main");
  assert.deepEqual(gr.minutes, [30]);
  assert.deepEqual(gr.hours, [9, 10, 11, 12, 13, 16, 22]);
  assert.deepEqual(due(JOBS, at(30, 9)).map((j) => j.workflow), ["ground-roti.yml"]);
  assert.deepEqual(due(JOBS, at(30, 8)).map((j) => j.repo), ["metacog-osint/undertow"]);
  assert.deepEqual(due(JOBS, at(30, 15)).map((j) => j.repo), []);
});

test("Noisefloor's ADS-B day job runs at :25 from 04 to 07 UTC", () => {
  const dj = JOBS.find((j) => j.repo === "metacog-osint/noise-floor" && j.workflow === "daily.yml");
  assert.equal(dj.ref, "main");
  assert.deepEqual(dj.minutes, [25]);
  assert.deepEqual(dj.hours, [4, 5, 6, 7]);
  assert.deepEqual(due(JOBS, at(25, 4)).map((j) => j.workflow), ["daily.yml"]);
  assert.ok(!due(JOBS, at(25, 8)).some((j) => j.workflow === "daily.yml"));
});

test("Verdict's calendar sync starts at 13:20 UTC and its due check at 14:50", () => {
  const sync = JOBS.find((j) => j.repo === "metacog-osint/verdict" && j.workflow === "calendar-sync.yml");
  const dueJob = JOBS.find((j) => j.repo === "metacog-osint/verdict" && j.workflow === "due.yml");
  assert.deepEqual([sync.ref, sync.minutes, sync.hours], ["main", [20], [13]]);
  assert.deepEqual([dueJob.ref, dueJob.minutes, dueJob.hours], ["main", [50], [14]]);
  assert.deepEqual(due(JOBS, at(20, 13)).map((j) => j.workflow), ["calendar-sync.yml"]);
  assert.deepEqual(due(JOBS, at(50, 14)).map((j) => j.workflow), ["due.yml"]);
});

test("Wake runs every six hours, at :55 past 04, 10, 16 and 22 UTC, an hour after Headwind", () => {
  const w = JOBS.find((j) => j.repo === "metacog-osint/wake");
  assert.equal(w.workflow, "update.yml");
  assert.equal(w.ref, "main");
  assert.deepEqual(w.minutes, [55]);
  assert.deepEqual(w.hours, [4, 10, 16, 22]);
  assert.deepEqual(due(JOBS, at(55, 4)).map((j) => j.repo), ["metacog-osint/wake"]);
  assert.deepEqual(due(JOBS, at(55, 22)).map((j) => j.repo), ["metacog-osint/wake"]);
  assert.ok(!due(JOBS, at(55, 3)).some((j) => j.repo === "metacog-osint/wake"));
  assert.ok(!due(JOBS, at(55, 5)).some((j) => j.repo === "metacog-osint/wake"));
  // Headwind's table is read an hour after Headwind starts.
  const hw = JOBS.find((j) => j.repo === "metacog-osint/headwind");
  for (const h of hw.hours) assert.ok(w.hours.includes((h + 1) % 24), `no Wake start an hour after Headwind at ${h}`);
});

test("the ESA ionosphere capture starts once every UTC hour, in a slot no other job has", () => {
  const ism = JOBS.filter((j) => j.repo === "metacog-osint/noise-floor-data");
  assert.ok(ism.every((j) => j.workflow === "ism-hourly.yml" && j.ref === "main"));
  const odd = { 4: 15, 5: 15, 6: 15, 7: 30, 8: 15, 20: 15 };
  for (let h = 0; h < 24; h++) {
    const starts = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].filter((m) => due(ism, at(m, h)).length > 0);
    assert.deepEqual(starts, [odd[h] ?? 25], `hour ${h}`);
  }
});

test("Noisefloor's space weather file starts once in each of 20 UTC hours, never twice, in a slot no other job has", () => {
  const swx = JOBS.filter((j) => j.workflow === "swx.yml");
  assert.ok(swx.length && swx.every((j) => j.repo === "metacog-osint/noise-floor" && j.ref === "main"));
  const SLOTS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
  const full = [4, 10, 13, 14];   // every 5-minute slot in these hours is another job's
  const minute = { 3: 30, 5: 0, 6: 0, 7: 20, 8: 25, 9: 0, 11: 0, 12: 0, 15: 0, 20: 55, 21: 30 };   // :50 in the other hours
  const others = JOBS.filter((j) => j.workflow !== "swx.yml");
  const startTimes = [];
  for (let h = 0; h < 24; h++) {
    const starts = SLOTS.filter((m) => due(swx, at(m, h)).length > 0);
    assert.deepEqual(starts, full.includes(h) ? [] : [minute[h] ?? 50], `hour ${h}`);
    for (const m of starts) {
      assert.equal(due(JOBS, at(m, h)).length, 1, `hour ${h} shares its slot`);
      startTimes.push(h * 60 + m);
    }
    // An hour is left out only when it has no free slot at all.
    if (full.includes(h)) assert.ok(SLOTS.every((m) => due(others, at(m, h)).length > 0), `hour ${h} has a free slot`);
  }
  // Readers drop the file at three hours old, so no two starts in a row are further apart than that.
  const gaps = startTimes.map((t, i) => (startTimes[(i + 1) % startTimes.length] - t + 1440) % 1440);
  assert.equal(Math.max(...gaps), 180);                 // 12:00 to 15:00, across the two full hours
  assert.equal(gaps.filter((g) => g > 120).length, 1);  // every other pair is two hours apart or less
  assert.ok(Math.min(...gaps) >= 30);                   // and never back to back
});

// Retries and the Healthchecks report (17 Nov 2026, Workers Paid). No real waits: sleep is replaced.
const noSleep = { sleep: async () => {}, delays: [1, 2] };
const oneJob = [{ repo: "o/a", workflow: "x.yml", ref: "main", minutes: [5] }];

function sequence(statuses) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith("https://hc.example")) return { status: 200, json: async () => ({}) };
    const s = statuses[Math.min(calls.filter((c) => !c.url.startsWith("https://hc.example")).length - 1, statuses.length - 1)];
    if (s === "net") throw new TypeError("network down");
    return { status: s, json: async () => ({ message: "msg" }) };
  };
  return { calls, fetcher };
}

test("a 502 is retried and a later 204 counts as started", async () => {
  const { calls, fetcher } = sequence([502, 204]);
  const started = await run({ DISPATCH_TOKEN: "t" }, at(5), oneJob, fetcher, noSleep);
  assert.deepEqual(started, ["o/a"]);
  assert.equal(calls.length, 2);
});

test("a 429 is retried, and three failures report the tries", async () => {
  const { calls, fetcher } = sequence([429, 503, 500]);
  await assert.rejects(run({ DISPATCH_TOKEN: "t" }, at(5), oneJob, fetcher, noSleep), /o\/a x\.yml: HTTP 500 \(msg\) \(after 3 tries\)/);
  assert.equal(calls.length, 3);
});

test("a setup fault (401, 404, 422) is not retried", async () => {
  for (const s of [401, 404, 422]) {
    const { calls, fetcher } = sequence([s]);
    await assert.rejects(run({ DISPATCH_TOKEN: "t" }, at(5), oneJob, fetcher, noSleep));
    assert.equal(calls.length, 1, `status ${s}`);
  }
});

test("withRetries waits the given delays between tries", async () => {
  const waits = [];
  let n = 0;
  const fn = async () => {
    n++;
    if (n < 3) throw Object.assign(new Error("busy"), { retryable: true });
  };
  assert.equal(await withRetries(fn, async (ms) => waits.push(ms), [15, 60]), 3);
  assert.deepEqual(waits, [15, 60]);
});

test("a network error from fetch itself is not retried by dispatch, so it fails once", async () => {
  // fetch throwing (DNS, reset) has no status; it is treated as a failure, reported, and left to the next slot's
  // fallback cron, because a retry can't tell whether GitHub already accepted the start.
  const { calls, fetcher } = sequence(["net"]);
  await assert.rejects(run({ DISPATCH_TOKEN: "t" }, at(5), oneJob, fetcher, noSleep), /network down/);
  assert.equal(calls.length, 1);
});

test("every tick pings Healthchecks when HC_PING_URL is set, even with nothing due", async () => {
  const { calls, fetcher } = sequence([204]);
  await run({ HC_PING_URL: "https://hc.example/ping/abc" }, at(0, 3), [], fetcher, noSleep);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://hc.example/ping/abc");
  assert.match(calls[0].init.body, /0 due, all started/);
});

test("a failed start pings /fail with the failure, never the token", async () => {
  const { calls, fetcher } = sequence([404]);
  await assert.rejects(run({ DISPATCH_TOKEN: "s3cret", HC_PING_URL: "https://hc.example/ping/abc/" }, at(5), oneJob, fetcher, noSleep));
  const ping = calls.find((c) => c.url.startsWith("https://hc.example"));
  assert.equal(ping.url, "https://hc.example/ping/abc/fail");
  assert.match(ping.init.body, /1 of 1 failed to start:\no\/a x\.yml: HTTP 404/);
  assert.doesNotMatch(ping.init.body, /s3cret/);
});

test("a missing token on a due minute is reported to Healthchecks and still thrown", async () => {
  const { calls, fetcher } = sequence([204]);
  await assert.rejects(run({ HC_PING_URL: "https://hc.example/p" }, at(5), oneJob, fetcher, noSleep), /DISPATCH_TOKEN is not set/);
  assert.equal(calls[0].url, "https://hc.example/p/fail");
});

test("a Healthchecks outage never fails the tick", async () => {
  const fetcher = async (url) => {
    if (url.startsWith("https://hc.example")) throw new TypeError("hc down");
    return { status: 204, json: async () => ({}) };
  };
  assert.deepEqual(await run({ DISPATCH_TOKEN: "t", HC_PING_URL: "https://hc.example/p" }, at(5), oneJob, fetcher, noSleep), ["o/a"]);
});

test("Vis's climate run starts once a day, alone at 14:55 UTC", () => {
  assert.deepEqual(due(JOBS, at(55, 14)).map((j) => `${j.repo} ${j.workflow}`), ["metacog-osint/vis climate.yml"]);
  assert.equal(JOBS.filter((j) => j.workflow === "climate.yml").length, 1);
});

test("Noisefloor's Sea capture starts once in every UTC hour", () => {
  for (let h = 0; h < 24; h++) {
    const starts = [];
    for (let m = 0; m < 60; m += 5) {
      if (due(JOBS, at(m, h)).some((j) => j.workflow === "sea.yml")) starts.push(m);
    }
    assert.equal(starts.length, 1, `hour ${h}: ${starts}`);
    assert.equal(due(JOBS, at(starts[0], h)).length, 1, `hour ${h} shares its slot`);
  }
  // At 14 UTC it starts at :15 (at :50 until January 2027). A capture takes about 11 minutes and ends by about 14:26.
  assert.deepEqual(due(JOBS, at(15, 14)).map((j) => j.workflow), ["sea.yml"]);
});

test("Noisefloor's nowcast starts every four hours at :55, in a slot nothing else has, and within its key's daily limit", () => {
  const nc = JOBS.filter((j) => j.workflow === "nowcast.yml");
  assert.equal(nc.length, 1);
  assert.equal(nc[0].repo, "metacog-osint/noise-floor");
  assert.deepEqual(nc[0].minutes, [55]);
  assert.deepEqual(nc[0].hours, [3, 7, 11, 15, 19, 23]);
  for (const h of nc[0].hours) {
    assert.equal(due([...JOBS, ...LOOKS, ...CHECKS], at(55, h)).length, 1, `${h}:55 is shared`);
  }
  assert.ok(nc[0].hours.length * 61 <= 500, "more requests than the key allows in a day");
});

// Looks and checks for a late adsb.lol day.
const DAY = (d) => `https://github.com/metacog-osint/noise-floor/releases/download/pnt-data-${d.slice(0, 7)}/${d}.map.json`;

// Answers the file's address with `file` (a status, a list of statuses for successive asks, or "net"), and everything
// else with 204.
function world(file) {
  const calls = [];
  const statuses = [].concat(file);
  let asked = 0;
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    if (!url.includes("/releases/download/")) return { status: 204, json: async () => ({}) };
    const s = statuses[Math.min(asked++, statuses.length - 1)];
    if (s === "net") throw new TypeError("network down");
    return { status: s };
  };
  const started = () => calls.filter((c) => c.url.endsWith("/dispatches"));
  const pings = () => calls.filter((c) => c.url.startsWith("https://hc.example"));
  return { calls, fetcher, started, pings };
}
const env = { DISPATCH_TOKEN: "t", HC_PING_URL: "https://hc.example/p" };

test("the file watched is yesterday's UTC day in its month's release", () => {
  assert.equal(adsbDayFile(new Date("2026-12-14T08:25:00Z")), DAY("2026-12-13"));
  assert.equal(adsbDayFile(new Date("2027-01-01T16:55:00Z")), DAY("2026-12-31"));
});

test("looks for a late day run at :25 from 08 to 16 UTC, and also at 14:00 and 15:00", () => {
  const daily = LOOKS.filter((l) => l.workflow === "daily.yml");
  assert.ok(daily.every((l) => l.repo === "metacog-osint/noise-floor" && l.ref === "main" && l.file === adsbDayFile));
  const times = (list) => {
    const out = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += 5) if (due(list, at(m, h)).some((j) => j.workflow === "daily.yml")) out.push(`${h}:${m}`);
    }
    return out;
  };
  assert.deepEqual(times(JOBS), ["4:25", "5:25", "6:25", "7:25"]);
  assert.deepEqual(times(daily),
    ["8:25", "9:25", "10:25", "11:25", "12:25", "13:25", "14:0", "14:25", "15:0", "15:25", "16:25"]);
});

test("today's radiosonde file: looks at 14:15 and 14:25, and a check at 14:30", () => {
  const sonde = LOOKS.filter((l) => l.workflow === "sonde.yml");
  assert.equal(sonde.length, 1);
  assert.equal(sonde[0].repo, "metacog-osint/noise-floor");
  const slots = [];
  for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m += 5) if (due(sonde, at(m, h)).length) slots.push(`${h}:${m}`);
  assert.deepEqual(slots, ["14:15", "14:25"]);
  const check = CHECKS.find((c) => c.file === sondeDayFile);
  assert.deepEqual([check.minutes, check.hours], [[30], [14]]);
  assert.equal(sondeDayFile(new Date("2026-12-18T14:15:00Z")),
    "https://github.com/metacog-osint/noise-floor/releases/download/sonde-data/2026-12-18.sonde.json");
  // yesterday is made whole in the morning, as a job
  const job = JOBS.filter((j) => j.workflow === "sonde.yml");
  assert.deepEqual(job.map((j) => [j.minutes, j.hours]), [[[20], [11]]]);
});

test("a sonde look starts the sonde job only while today's file is missing", async () => {
  const missing = world(404);
  await run(env, at(15, 14), [], missing.fetcher);
  assert.equal(missing.calls[0].url, sondeDayFile(at(15, 14)));
  assert.equal(missing.started().filter((c) => c.url.includes("/noise-floor/actions/workflows/sonde.yml/")).length, 1);
  const there = world(302);
  await run(env, at(25, 14), [], there.fetcher);
  assert.equal(there.started().length, 0);
});

test("today's radiosonde file still missing at 14:30 is reported", async () => {
  const w = world(404);
  await assert.rejects(run(env, at(30, 14), [], w.fetcher, noSleep), /radiosonde day .*not published: .*sonde-data\/2026-11-0\d\.sonde\.json/);
  assert.equal(w.started().length, 0);
  assert.equal(w.pings()[0].url, "https://hc.example/p/fail");
});

test("a look starts nothing when the day is published, and leaves the other jobs in its minute alone", async () => {
  const w = world(302);
  const started = await run(env, at(25, 8), JOBS, w.fetcher);
  assert.deepEqual(started, ["metacog-osint/noise-floor"]);   // the space weather file, not a second daily run
  assert.equal(w.started().length, 1);
  const head = w.calls[0];
  assert.equal(head.url, DAY("2026-11-05"));
  assert.equal(head.init.method, "HEAD");
  assert.equal(head.init.redirect, "manual");
  assert.equal(head.init.headers.Authorization, undefined);
  assert.equal(w.pings()[0].url, "https://hc.example/p");
});

test("a look starts the daily job when the day is missing", async () => {
  const w = world(404);
  const started = await run(env, at(25, 14), JOBS, w.fetcher);
  assert.ok(started.includes("metacog-osint/noise-floor"));
  assert.equal(w.started().filter((c) => c.url.includes("/noise-floor/actions/workflows/daily.yml/")).length, 1);
  assert.equal(w.pings()[0].url, "https://hc.example/p");   // a day that is only late so far is no alarm
});

test("a look starts the daily job when there is no clear answer", async () => {
  for (const s of [429, 503, "net"]) {
    const w = world(s);
    assert.ok((await run(env, at(25, 12), JOBS, w.fetcher)).includes("metacog-osint/noise-floor"), `${s}`);
  }
});

test("a look with the day missing still needs the token", async () => {
  const w = world(404);
  await assert.rejects(run({}, at(25, 11), [], w.fetcher), /DISPATCH_TOKEN is not set/);
  assert.equal(w.started().length, 0);
});

test("exists reads 200 and 302 as there, 404 as missing, and anything else as no answer", async () => {
  const answer = (status) => async () => ({ status });
  assert.equal(await exists("u", answer(200)), true);
  assert.equal(await exists("u", answer(302)), true);
  assert.equal(await exists("u", answer(404)), false);
  await assert.rejects(exists("u", answer(500)), (e) => e.retryable === true && /HTTP 500/.test(e.message));
  await assert.rejects(exists("u", answer(403)), (e) => e.retryable === false);
});

test("the adsb.lol check is at 16:55, half an hour after the last look", () => {
  const adsb = CHECKS.filter((c) => c.file === adsbDayFile);
  assert.equal(adsb.length, 1);
  assert.deepEqual([adsb[0].minutes, adsb[0].hours], [[55], [16]]);
  assert.equal(Math.max(...LOOKS.find((l) => l.workflow === "daily.yml").hours), 16);
});

test("a day still missing at 16:55 is reported to Healthchecks and thrown, with nothing started", async () => {
  const w = world(404);
  await assert.rejects(run(env, at(55, 16), [], w.fetcher, noSleep), /adsb\.lol day: not published: .*2026-11-05\.map\.json/);
  assert.equal(w.started().length, 0);
  assert.equal(w.pings()[0].url, "https://hc.example/p/fail");
  assert.match(w.pings()[0].init.body, /overdue:\nmetacog-osint\/noise-floor adsb\.lol day: not published/);
  assert.doesNotMatch(w.pings()[0].init.body, /failed to start/);
});

test("a day published by 16:55 is no alarm", async () => {
  const w = world(302);
  assert.deepEqual(await run(env, at(55, 16), [], w.fetcher, noSleep), []);
  assert.equal(w.pings()[0].url, "https://hc.example/p");
});

test("the check retries a busy answer and reports one it never gets", async () => {
  const ok = world([502, 302]);
  await run(env, at(55, 16), [], ok.fetcher, noSleep);
  assert.equal(ok.pings()[0].url, "https://hc.example/p");
  const down = world(503);
  await assert.rejects(run(env, at(55, 16), [], down.fetcher, noSleep), /could not be checked \(HTTP 503 \(after 3 tries\)\)/);
  assert.equal(down.pings()[0].url, "https://hc.example/p/fail");
});
