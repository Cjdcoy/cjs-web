import { describe, expect, it } from "vitest";
import type { TopRun } from "../../lib/api";
import {
  buildRecentFeed,
  compareRunQuality,
  createRecentClock,
  dayLabel,
  describeGap,
  groupRecentRuns,
  mergeRefreshedPage,
  rankTier,
  runCentiseconds,
  standoutDays,
  toRecentRun,
  UNKNOWN_DAY,
  type RecentRun,
  type RecentSourceRuns,
} from "./recentModel";

let nextRunId = 1000;

function run(overrides: Partial<TopRun> = {}): TopRun {
  nextRunId += 1;
  return {
    rank: 0,
    player_id: 1,
    playername: "Runner",
    time_played: 60,
    time_played_string: "1:00.00",
    fps: "125",
    score: 0,
    mapname: "mp_alpha",
    cpid: 10,
    totalNr: 0,
    run_id: nextRunId,
    nadejumps: 0,
    load_count: 0,
    save_count: 0,
    ender: "",
    time_created: "2026-03-10T12:00:00Z",
    ...overrides,
  };
}

function jh(overrides: Partial<TopRun> = {}): RecentRun {
  return toRecentRun(run(overrides), "jh");
}

function source(overrides: Partial<RecentSourceRuns> = {}): RecentSourceRuns {
  return { source: "jh", runs: [], hasMore: false, pending: false, ...overrides };
}

function times(runs: readonly RecentRun[]): (string | undefined)[] {
  return runs.map(({ run: entry }) => entry.time_played_string);
}

describe("run time", () => {
  it("reads the precise time, not the truncated seconds", () => {
    expect(runCentiseconds(run({ time_played: 58, time_played_string: "0:58.20" }))).toBe(5820);
    expect(runCentiseconds(run({ time_played: 3723, time_played_string: "1:02:03.45" }))).toBe(
      372_345,
    );
  });

  it("falls back to whole seconds when the string is missing or malformed", () => {
    expect(runCentiseconds(run({ time_played: 61, time_played_string: undefined }))).toBe(6100);
    expect(runCentiseconds(run({ time_played: 61, time_played_string: "soon" }))).toBe(6100);
  });
});

describe("best run of a group", () => {
  it("ranks by nadejumps, then time, then loads", () => {
    const slowClean = jh({ nadejumps: 0, time_played_string: "2:00.00", load_count: 9 });
    const fastWithNade = jh({ nadejumps: 1, time_played_string: "1:00.00", load_count: 0 });
    const tiedFewerLoads = jh({ nadejumps: 0, time_played_string: "2:00.00", load_count: 3 });
    const faster = jh({ nadejumps: 0, time_played_string: "1:59.95", load_count: 50 });

    expect(compareRunQuality(slowClean, fastWithNade)).toBeLessThan(0);
    expect(compareRunQuality(tiedFewerLoads, slowClean)).toBeLessThan(0);
    expect(compareRunQuality(faster, tiedFewerLoads)).toBeLessThan(0);

    const [day] = groupRecentRuns([slowClean, fastWithNade, tiedFewerLoads, faster], "UTC");
    expect(day.groups).toHaveLength(1);
    expect(day.groups[0].best).toBe(faster);
  });

  it("separates runs that only differ past the whole second", () => {
    const first = jh({ time_played: 65, time_played_string: "1:05.00", load_count: 5 });
    const second = jh({ time_played: 65, time_played_string: "1:05.90", load_count: 0 });
    expect(compareRunQuality(first, second)).toBeLessThan(0);
  });

  it("picks the best of unranked runs and breaks a full tie by rank, then by who was first", () => {
    const later = jh({ time_created: "2026-03-10T13:00:00Z" });
    const earlier = jh({ time_created: "2026-03-10T12:00:00Z" });
    expect(groupRecentRuns([later, earlier], "UTC")[0].groups[0].best).toBe(earlier);

    const ranked = jh({ rank: 4, totalNr: 9, time_created: "2026-03-10T14:00:00Z" });
    expect(groupRecentRuns([later, earlier, ranked], "UTC")[0].groups[0].best).toBe(ranked);
  });

  it("lists every run newest first and describes how each fell short of the best", () => {
    const best = jh({ time_played_string: "1:53.15", time_created: "2026-03-10T14:14:00Z" });
    const second = jh({ time_played_string: "1:54.60", time_created: "2026-03-10T14:12:00Z" });
    const first = jh({ time_played_string: "3:25.45", time_created: "2026-03-10T14:10:00Z" });
    const moreLoads = jh({
      time_played_string: "1:53.15",
      load_count: 2,
      time_created: "2026-03-10T14:20:00Z",
    });
    const withNade = jh({
      time_played_string: "1:40.00",
      nadejumps: 1,
      time_created: "2026-03-10T14:16:00Z",
    });

    const [group] = groupRecentRuns([first, withNade, best, moreLoads, second], "UTC")[0].groups;
    expect(group.best).toBe(best);
    expect(group.runs).toEqual([moreLoads, withNade, best, second, first]);
    expect(group.latestAt).toBe(moreLoads.finishedAt);
    expect(group.runs.map((entry) => describeGap(entry, best))).toEqual([
      "2 more loads",
      "1 more nade",
      "Best run",
      "1.45 s slower",
      "1:32.30 slower",
    ]);
    expect(describeGap(jh({ time_played_string: "1:53.15" }), best)).toBe("Same result");
  });
});

describe("grouping", () => {
  it("keeps one group per player, route, FPS and source", () => {
    const days = groupRecentRuns(
      [
        jh({ time_played_string: "1:10.00" }),
        jh({ time_played_string: "1:05.00" }),
        jh({ cpid: 11, mapname: "mp_beta" }),
        jh({ player_id: 2, playername: "Other" }),
        jh({ fps: "250" }),
        toRecentRun(run(), "j4l"),
      ],
      "UTC",
    );

    expect(days).toHaveLength(1);
    expect(days[0].groups.map((group) => group.key).sort()).toEqual([
      "2026-03-10|j4l|1|10|125",
      "2026-03-10|jh|1|10|125",
      "2026-03-10|jh|1|10|250",
      "2026-03-10|jh|1|11|125",
      "2026-03-10|jh|2|10|125",
    ]);
    expect(days[0].groups.map((group) => group.runs.length).sort()).toEqual([1, 1, 1, 1, 2]);
    expect(days[0]).toMatchObject({ runCount: 6, playerCount: 3, mapCount: 2, recordCount: 0 });
  });

  it("counts the day's records", () => {
    const [day] = groupRecentRuns(
      [jh({ rank: 1, totalNr: 9 }), jh({ rank: 3, totalNr: 9, cpid: 11 }), jh({ cpid: 12 })],
      "UTC",
    );
    expect(day.recordCount).toBe(1);
    expect([1, 3, 10, 11, 0].map(rankTier)).toEqual([
      "record",
      "top10",
      "top10",
      undefined,
      undefined,
    ]);
  });

  it("keeps only the lines led by a top 10 run, with totals for what is left", () => {
    const days = groupRecentRuns(
      [
        jh({ rank: 1, totalNr: 9 }),
        jh({ time_played_string: "1:10.00" }),
        jh({ rank: 11, totalNr: 40, cpid: 11, mapname: "mp_beta", player_id: 2 }),
        jh({ cpid: 12, mapname: "mp_gamma", time_created: "2026-03-09T12:00:00Z" }),
      ],
      "UTC",
    );

    const standout = standoutDays(days);
    expect(standout.map((day) => day.key)).toEqual(["2026-03-10"]);
    expect(standout[0].groups).toEqual([days[0].groups.find(({ best }) => best.run.rank === 1)]);
    expect(standout[0]).toMatchObject({ runCount: 2, playerCount: 1, mapCount: 1, recordCount: 1 });
  });

  it("splits a session that straddles midnight in the viewer's zone", () => {
    const before = jh({ time_created: "2026-03-10T23:50:00+01:00" });
    const after = jh({ time_created: "2026-03-11T00:10:00+01:00" });

    const paris = groupRecentRuns([before, after], "Europe/Paris");
    expect(paris.map((day) => day.key)).toEqual(["2026-03-11", "2026-03-10"]);
    expect(paris.map((day) => day.groups[0].runs)).toEqual([[after], [before]]);

    // The same two runs fall on one day for a viewer in Hong Kong.
    const hongKong = groupRecentRuns([before, after], "Asia/Hong_Kong");
    expect(hongKong.map((day) => day.key)).toEqual(["2026-03-11"]);
    expect(hongKong[0].groups[0].runs).toEqual([after, before]);
  });

  it("uses each run's own offset across a daylight-saving change", () => {
    // Paris leaves winter time at 02:00 on 29 March 2026, so that day has 23 hours.
    const lastWinterRun = jh({ time_created: "2026-03-28T23:30:00+01:00" });
    const firstSummerRun = jh({ time_created: "2026-03-29T03:30:00+02:00" });
    const lateSummerRun = jh({ time_created: "2026-03-29T23:59:00+02:00" });
    const nextDay = jh({ time_created: "2026-03-30T00:00:00+02:00" });
    // 22:30 UTC is already the next day in Paris once summer time applies.
    const utcSource = toRecentRun(run({ time_created: "2026-03-29T22:30:00Z" }), "j4l");

    const days = groupRecentRuns(
      [lastWinterRun, firstSummerRun, lateSummerRun, nextDay, utcSource],
      "Europe/Paris",
    );
    expect(days.map((day) => [day.key, day.runCount])).toEqual([
      ["2026-03-30", 2],
      ["2026-03-29", 2],
      ["2026-03-28", 1],
    ]);
  });

  it("orders days and groups by their latest run and keeps undated runs last", () => {
    const days = groupRecentRuns(
      [
        jh({ cpid: 1, time_created: "2026-03-10T09:00:00Z" }),
        jh({ cpid: 2, time_created: "2026-03-10T08:00:00Z" }),
        // Slower, but it moves its group to the top of the day.
        jh({ cpid: 2, time_played_string: "9:00.00", time_created: "2026-03-10T10:00:00Z" }),
        jh({ cpid: 3, time_created: "2026-03-11T01:00:00Z" }),
        jh({ cpid: 4, time_created: undefined }),
      ],
      "UTC",
    );

    expect(days.map((day) => day.key)).toEqual(["2026-03-11", "2026-03-10", UNKNOWN_DAY]);
    expect(days[1].groups.map((group) => group.best.run.cpid)).toEqual([2, 1]);
    expect(days[1].groups[0].best.run.time_played_string).toBe("1:00.00");
  });

  it("keeps keys, order and existing rows stable when a later page adds to a group", () => {
    const pageOne = [
      jh({ cpid: 1, time_played_string: "1:10.00", time_created: "2026-03-10T12:00:00Z" }),
      jh({ cpid: 2, time_created: "2026-03-10T11:00:00Z" }),
    ];
    const pageTwo = [
      jh({ cpid: 1, time_played_string: "1:20.00", time_created: "2026-03-10T10:00:00Z" }),
      jh({ cpid: 1, time_played_string: "1:05.00", time_created: "2026-03-10T09:00:00Z" }),
      jh({ cpid: 3, time_created: "2026-03-09T20:00:00Z" }),
    ];

    const before = groupRecentRuns(pageOne, "UTC");
    const after = groupRecentRuns([...pageOne, ...pageTwo], "UTC");

    expect(after[0].groups.map((group) => group.key)).toEqual(
      before[0].groups.map((group) => group.key),
    );
    expect(times(before[0].groups[0].runs)).toEqual(["1:10.00"]);
    expect(after[0].groups[0].best.run.time_played_string).toBe("1:05.00");
    expect(times(after[0].groups[0].runs)).toEqual(["1:10.00", "1:20.00", "1:05.00"]);
    // The group keeps its place: older runs never change when it was last active.
    expect(after[0].groups[0].latestAt).toBe(before[0].groups[0].latestAt);
    expect(after.map((day) => day.key)).toEqual(["2026-03-10", "2026-03-09"]);
    // Grouping does not depend on the order runs arrive in.
    expect(groupRecentRuns([...pageTwo, ...pageOne].reverse(), "UTC")).toEqual(after);
  });
});

describe("feed across sources", () => {
  const jhRuns = [
    run({ cpid: 1, time_created: "2026-03-10T12:00:00+01:00" }),
    run({ cpid: 2, time_created: "2026-03-10T09:00:00+01:00" }),
  ];
  const j4lRuns = [
    run({ cpid: 3, time_created: "2026-03-10T10:00:00Z" }),
    run({ cpid: 4, time_created: "2026-03-08T10:00:00Z" }),
    run({ cpid: 5, time_created: "2026-03-01T10:00:00Z" }),
  ];

  it("shows nothing until every source has settled", () => {
    const feed = buildRecentFeed(
      [source({ runs: jhRuns }), source({ source: "j4l", pending: true })],
      "UTC",
    );
    expect(feed).toMatchObject({ days: [], runCount: 0, nextSources: [] });
  });

  it("holds back runs older than what the slower source has loaded", () => {
    const feed = buildRecentFeed(
      [
        source({ runs: jhRuns, hasMore: true }),
        source({ source: "j4l", runs: j4lRuns, hasMore: true }),
      ],
      "UTC",
    );

    // JumpersHeaven is only loaded back to 08:00 UTC, so older Jump4Life runs wait.
    expect(feed.loadedBackTo).toBe(Date.parse("2026-03-10T08:00:00Z"));
    expect(feed.runCount).toBe(3);
    expect(feed.days.map((day) => day.key)).toEqual(["2026-03-10"]);
    expect(feed.days[0].groups.map((group) => group.best.run.cpid)).toEqual([1, 3, 2]);
    expect(feed.nextSources).toEqual(["jh"]);
  });

  it("only appends below what is shown when the source that is behind loads more", () => {
    const olderJh = [
      run({ cpid: 6, time_created: "2026-03-09T12:00:00+01:00" }),
      run({ cpid: 7, time_created: "2026-03-07T12:00:00+01:00" }),
    ];
    const before = buildRecentFeed(
      [
        source({ runs: jhRuns, hasMore: true }),
        source({ source: "j4l", runs: j4lRuns, hasMore: true }),
      ],
      "UTC",
    );
    const after = buildRecentFeed(
      [
        source({ runs: [...jhRuns, ...olderJh], hasMore: true }),
        source({ source: "j4l", runs: j4lRuns, hasMore: true }),
      ],
      "UTC",
    );

    expect(after.days[0]).toEqual(before.days[0]);
    expect(after.days.map((day) => day.key)).toEqual([
      "2026-03-10",
      "2026-03-09",
      "2026-03-08",
      "2026-03-07",
    ]);
    // Both sources now reach back to different instants; the newer of the two leads.
    expect(after.loadedBackTo).toBe(Date.parse("2026-03-07T11:00:00Z"));
    expect(after.nextSources).toEqual(["jh"]);
  });

  it("shows everything once a source is exhausted and stops asking it for more", () => {
    const feed = buildRecentFeed(
      [source({ runs: jhRuns }), source({ source: "j4l", runs: j4lRuns, hasMore: true })],
      "UTC",
    );
    expect(feed.runCount).toBe(5);
    expect(feed.loadedBackTo).toBe(Date.parse("2026-03-01T10:00:00Z"));
    expect(feed.nextSources).toEqual(["j4l"]);

    const done = buildRecentFeed(
      [source({ runs: jhRuns }), source({ source: "j4l", runs: j4lRuns })],
      "UTC",
    );
    expect(done).toMatchObject({ runCount: 5, loadedBackTo: null, nextSources: [] });
  });

  it("does not let a failed or empty source hide the other one", () => {
    const feed = buildRecentFeed(
      [source({ runs: [] }), source({ source: "j4l", runs: j4lRuns, hasMore: true })],
      "UTC",
    );
    expect(feed.runCount).toBe(3);
    expect(feed.nextSources).toEqual(["j4l"]);
  });

  it("lists a run once when pages overlap", () => {
    const feed = buildRecentFeed([source({ runs: [...jhRuns, jhRuns[1]] })], "UTC");
    expect(feed.runCount).toBe(2);
  });
});

describe("refreshing the first page", () => {
  const loaded = {
    runs: [run({ run_id: 50 }), run({ run_id: 40 }), run({ run_id: 30 }), run({ run_id: 20 })],
    cursor: "after-20",
  };

  it("puts new runs on top and keeps the older pages and their cursor", () => {
    const merged = mergeRefreshedPage(loaded, {
      runs: [run({ run_id: 70 }), run({ run_id: 60 }), run({ run_id: 50, rank: 3 })],
      nextCursor: "after-50",
    });
    expect(merged.runs.map((entry) => entry.run_id)).toEqual([70, 60, 50, 40, 30, 20]);
    expect(merged.runs[2].rank).toBe(3);
    expect(merged.cursor).toBe("after-20");
  });

  it("drops loaded runs the fresh page no longer lists", () => {
    const merged = mergeRefreshedPage(loaded, {
      runs: [run({ run_id: 50 }), run({ run_id: 30 })],
      nextCursor: "after-30",
    });
    expect(merged.runs.map((entry) => entry.run_id)).toEqual([50, 30, 20]);
  });

  it("starts over when the fresh page does not reach the loaded runs", () => {
    const fresh = { runs: [run({ run_id: 90 }), run({ run_id: 80 })], nextCursor: "after-80" };
    expect(mergeRefreshedPage(loaded, fresh)).toEqual({ runs: fresh.runs, cursor: "after-80" });
    expect(mergeRefreshedPage({ runs: [], cursor: null }, fresh).cursor).toBe("after-80");
    expect(mergeRefreshedPage(loaded, { runs: [], nextCursor: null })).toEqual({
      runs: [],
      cursor: null,
    });
  });
});

describe("day labels and clock", () => {
  it("names today and yesterday and dates the rest", () => {
    expect(dayLabel("2026-03-10", "2026-03-10", "en-GB")).toEqual({
      title: "Today",
      date: "Tuesday 10 March",
    });
    expect(dayLabel("2026-03-09", "2026-03-10", "en-GB")).toEqual({
      title: "Yesterday",
      date: "Monday 9 March",
    });
    expect(dayLabel("2026-03-08", "2026-03-10", "en-GB")).toEqual({
      title: "Sunday",
      date: "8 March",
    });
    expect(dayLabel("2025-12-31", "2026-01-01", "en-GB").title).toBe("Yesterday");
    expect(dayLabel("2025-12-25", "2026-01-01", "en-US")).toEqual({
      title: "Thursday",
      date: "December 25, 2025",
    });
    expect(dayLabel(UNKNOWN_DAY, "2026-03-10", "en-GB").title).toBe("Date unavailable");
  });

  it("calls the day after a daylight-saving change yesterday, not two days ago", () => {
    expect(dayLabel("2026-03-29", "2026-03-30", "en-GB").title).toBe("Yesterday");
    expect(dayLabel("2026-10-25", "2026-10-26", "en-GB").title).toBe("Yesterday");
  });

  it("formats in the given zone and locale, not the machine's", () => {
    const instant = Date.parse("2026-03-10T23:30:00Z");
    const tokyo = createRecentClock("Asia/Tokyo", "en-GB", instant);
    expect(tokyo.dayKey(instant)).toBe("2026-03-11");
    expect(tokyo.time(instant)).toBe("08:30");
    expect(tokyo.zone).toBe("GMT+9");

    const newYork = createRecentClock("America/New_York", "en-US", instant);
    expect(newYork.dayKey(instant)).toBe("2026-03-10");
    expect(newYork.time(instant)).toMatch(/^7:30\sPM$/);
    expect(newYork.zone).toBe("EDT");
  });
});
