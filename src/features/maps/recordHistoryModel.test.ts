import { describe, expect, it } from "vitest";
import type { TopRun } from "../../lib/api";
import { createRecordChart, recordIndexAtX, recordStepPath } from "./recordChartLayout";
import {
  createRecordClock,
  createRecordHistory as createHistory,
  describeLead,
  describeRecordChange,
  describeStanding as describeStandingAt,
  describeUnknownDate,
  formatRecordDate,
  formatRecordMoment,
  formatRecordTimeOfDay,
  formatShare,
  formatSpan,
  formatSpanCompact,
  formatTimeDelta,
  PLACEHOLDER_TIMESTAMP,
  type RecordEntry,
} from "./recordHistoryModel";
import { offersRecordHistory } from "./useMapDetail";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-06-01T00:00:00Z");
const PLACEHOLDER = "2013-11-10T00:00:00+01:00";
const UTC = createRecordClock("UTC", "en-US");

const createRecordHistory = (runs: readonly TopRun[], now: number, clock = UTC) =>
  createHistory(runs, now, clock);
const describeStanding = (entry: RecordEntry, next: RecordEntry | undefined) =>
  describeStandingAt(entry, next, UTC);

let nextRunId = 1;

/** A record row; `at` is an RFC 3339 instant, or null for a row the API sent no date for. */
function record(
  playerId: number,
  time: string,
  at: string | null,
  overrides: Partial<TopRun> = {},
): TopRun {
  nextRunId += 1;
  return {
    rank: 1,
    player_id: playerId,
    playername: `Player ${playerId}`,
    time_played: 0,
    time_played_string: time,
    fps: "125",
    score: 0,
    mapname: "mp_alpha",
    cpid: 101,
    load_count: 0,
    nadejumps: 0,
    run_id: nextRunId,
    ...(at === null ? {} : { time_created: at }),
    ...overrides,
  };
}

describe("createRecordHistory", () => {
  it("measures each improvement and how long each record stood", () => {
    const history = createRecordHistory(
      [
        record(1, "1:40.00", "2020-01-01T00:00:00Z"),
        record(2, "1:38.75", "2020-01-11T00:00:00Z"),
        record(1, "1:30.00", "2021-01-11T00:00:00+01:00"),
      ],
      NOW,
    );
    const [first, second, third] = history.records;

    expect(history.records.map((entry) => entry.sequence)).toEqual([1, 2, 3]);
    expect(first).toMatchObject({ reason: "first", timeDeltaMs: null, timeDeltaRatio: null });
    expect(first?.stoodMs).toBe(10 * DAY);
    expect(first?.endedAt).toBe(Date.parse("2020-01-11T00:00:00Z"));
    expect(second).toMatchObject({ isCurrent: false, reason: "time", timeDeltaMs: -1_250 });
    expect(second?.timeDeltaRatio).toBeCloseTo(-0.0125, 6);
    // 2020 is a leap year, and the next record's offset moves it an hour earlier in UTC.
    expect(second?.stoodMs).toBe(366 * DAY - HOUR);
    expect(third).toMatchObject({ endedAt: null, isCurrent: true, timeDeltaMs: -8_750 });
    expect(third?.stoodMs).toBe(NOW - Date.parse("2021-01-10T23:00:00Z"));

    expect(history.summary).toMatchObject({
      holderCount: 2,
      recordCount: 3,
      timeChangeMs: -10_000,
      timeChangeRatio: -0.1,
    });
    expect(history.summary?.longestStanding).toBe(third);
    expect(history.summary?.biggestTimeGain).toBe(third);
    expect(history.holders.map((holder) => [holder.playerId, holder.recordCount])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    expect(history.holders[0]?.ledMs).toBe((first?.stoodMs ?? 0) + (third?.stoodMs ?? 0));
    expect(describeRecordChange(must(second))).toEqual({
      detail: "1.3% faster",
      headline: "−1.25s",
    });
    expect(describeStanding(must(first), second)).toBe("10 days");
    expect(describeStanding(must(third), undefined)).toMatch(/so far$/);
  });

  it("reads a single record as the first and the current one, standing to date", () => {
    const history = createRecordHistory([record(4, "0:59.99", "2026-05-31T12:00:00Z")], NOW);
    const [only] = history.records;

    expect(history.records).toHaveLength(1);
    expect(only).toMatchObject({ isCurrent: true, reason: "first", timeMs: 59_990 });
    expect(only?.stoodMs).toBe(12 * HOUR);
    expect(history.summary).toMatchObject({ holderCount: 1, recordCount: 1, timeChangeMs: 0 });
    expect(history.summary?.longestStanding).toBe(only);
    expect(history.summary?.biggestTimeGain).toBeNull();
    expect(history.holders[0]?.slot).toBe(0);
    expect(describeRecordChange(must(only))).toEqual({ detail: null, headline: "First record" });
  });

  it("keeps the array order for records set on the same day or at the same instant", () => {
    const history = createRecordHistory(
      [
        record(1, "2:00.00", "2016-01-07T10:00:00Z", { run_id: 900 }),
        record(2, "1:59.00", "2016-01-07T10:30:00Z", { run_id: 700 }),
        record(3, "1:58.00", "2016-01-07T10:30:00Z", { run_id: 650 }),
        record(1, "1:57.00", "2016-01-07T22:00:00Z", { run_id: 901 }),
      ],
      NOW,
    );

    expect(history.records.map((entry) => entry.key)).toEqual(["900", "700", "650", "901"]);
    expect(history.records.map((entry) => entry.stoodMs)).toEqual([
      HOUR / 2,
      0,
      11.5 * HOUR,
      NOW - Date.parse("2016-01-07T22:00:00Z"),
    ]);
    expect(describeStanding(must(history.records[1]), history.records[2])).toBe("<1 h");
    expect(history.summary?.longestStanding).toBe(history.records[3]);
  });

  it("treats the placeholder date, a missing date and an unreadable date as unknown", () => {
    const history = createRecordHistory(
      [
        record(1, "5:00.00", PLACEHOLDER),
        record(2, "4:00.00", PLACEHOLDER),
        record(3, "3:50.00", "2014-01-18T00:00:00+01:00"),
        record(4, "3:45.00", null),
        record(5, "3:40.00", "not a date"),
        record(6, "3:30.00", "2015-06-01T00:00:00Z"),
      ],
      NOW,
    );
    const [oldest, old, dated, undated, unreadable, current] = history.records;

    expect(history.records).toHaveLength(6);
    expect(history.skippedCount).toBe(0);
    expect([oldest, old].map((entry) => entry?.timestamp)).toEqual([null, null]);
    expect(oldest?.setBefore).toBe(PLACEHOLDER_TIMESTAMP);
    expect(describeUnknownDate(must(oldest))).toBe("2013 or earlier");
    expect(describeUnknownDate(must(undated))).toBe("Date unknown");
    expect(describeUnknownDate(must(unreadable))).toBe("Date unknown");
    expect(describeUnknownDate(must(dated))).toBeNull();

    // No reign is measured from, or up to, a record without a real date.
    expect([oldest, old, dated, undated, unreadable].map((entry) => entry?.stoodMs)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(describeStanding(must(oldest), old)).toBe("Unknown");
    expect(describeStanding(must(old), dated)).toMatch(/^Until .*2014/);
    expect(describeStanding(must(dated), undated)).toBe("Unknown");
    expect(history.summary?.longestStanding).toBe(current);
    // The axis position never runs backwards, so the chart can still draw them in sequence.
    const positions = history.records.map((entry) => entry.at);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
    expect(undated?.at).toBe(dated?.at);
  });

  it("re-orders a response that is not oldest first and drops rows without a finish time", () => {
    const history = createRecordHistory(
      [
        record(3, "1:10.00", "2024-03-01T00:00:00Z"),
        record(1, "1:30.00", "2022-03-01T00:00:00Z"),
        record(9, "", "2023-06-01T00:00:00Z", { time_played: Number.NaN }),
        record(2, "1:20.00", "2023-03-01T00:00:00Z"),
      ],
      NOW,
    );

    expect(history.records.map((entry) => entry.holder.playerId)).toEqual([1, 2, 3]);
    expect(history.records.map((entry) => entry.timeDeltaMs)).toEqual([null, -10_000, -10_000]);
    expect(history.skippedCount).toBe(1);
    expect(createRecordHistory([], NOW)).toMatchObject({ records: [], summary: null });
  });

  it("says what a record won on when its time is not faster", () => {
    const history = createRecordHistory(
      [
        record(1, "3:20.00", "2014-01-18T00:00:00Z", { nadejumps: 2, load_count: 7 }),
        record(2, "3:31.00", "2014-01-22T00:00:00Z", { nadejumps: 1, load_count: 2 }),
        record(3, "3:44.60", "2014-11-02T00:00:00Z", { nadejumps: 0, load_count: 4 }),
        record(2, "3:44.60", "2015-01-02T00:00:00Z", { nadejumps: 0, load_count: 1 }),
        record(4, "3:40.00", "2015-02-02T00:00:00Z", { nadejumps: 0, load_count: 1 }),
      ],
      NOW,
    );
    const [, fewerNades, fewerNadesAgain, fewerLoads, faster] = history.records;

    expect(history.records.map((entry) => entry.reason)).toEqual([
      "first",
      "nadejumps",
      "nadejumps",
      "loads",
      "time",
    ]);
    expect(fewerNades).toMatchObject({ nadeJumpsSaved: 1, timeDeltaMs: 11_000 });
    expect(describeRecordChange(must(fewerNades))).toEqual({
      detail: "11.00s slower",
      headline: "1 fewer nade jump",
    });
    expect(describeRecordChange(must(fewerNadesAgain)).detail).toBe("13.60s slower");
    expect(describeRecordChange(must(fewerLoads))).toEqual({
      detail: "same time",
      headline: "3 fewer loads",
    });
    expect(history.summary).toMatchObject({ nadeJumpsSaved: 2, timeChangeMs: 20_000 });
    expect(history.summary?.biggestTimeGain).toBe(faster);
  });

  it("colours the current holder and the longest-reigning others, in order of appearance", () => {
    const history = createRecordHistory(
      [
        record(1, "2:00.00", "2015-01-01T00:00:00Z"),
        record(2, "1:59.00", "2015-01-02T00:00:00Z", { playername: "" }),
        record(3, "1:58.00", "2019-01-02T00:00:00Z"),
        record(0, "1:57.00", "2019-01-03T00:00:00Z", { playername: "  " }),
        record(5, "1:56.00", "2023-01-03T00:00:00Z", { playername: "^1Red^7Runner" }),
        record(6, "1:55.00", "2026-05-30T00:00:00Z"),
      ],
      NOW,
    );
    const slots = Object.fromEntries(
      history.holders.map((holder) => [holder.playerId, holder.slot]),
    );

    // Holders 2 and 0 reigned longest (four years each); holder 6 holds the record today.
    expect(slots).toEqual({ 0: 1, 1: null, 2: 0, 3: null, 5: null, 6: 2 });
    expect(history.holders.map((holder) => holder.label)).toEqual([
      "Player 1",
      "Player #2",
      "Player 3",
      "Unknown player",
      "RedRunner",
      "Player 6",
    ]);
    expect(history.holders.map((holder) => holder.hasProfile)).toEqual([
      true,
      true,
      true,
      false,
      true,
      true,
    ]);
  });
});

describe("record leads", () => {
  // Holder 1 beats their own record twice, loses it for a day, takes it back and improves again.
  const history = createRecordHistory(
    [
      record(1, "2:00.00", "2020-01-01T00:00:00Z"),
      record(1, "1:58.00", "2020-03-01T00:00:00Z"),
      record(1, "1:57.00", "2020-12-31T00:00:00Z"),
      record(2, "1:56.00", "2021-01-01T00:00:00Z"),
      record(1, "1:55.00", "2021-01-02T00:00:00Z"),
      record(1, "1:54.00", "2026-05-01T00:00:00Z"),
    ],
    NOW,
  );
  const [first, second, third, fourth, fifth, sixth] = history.records;
  const [firstLead, rivalLead, currentLead] = history.leads;

  it("keeps how long a run stood apart from how long its holder led", () => {
    // No run of the first lead stood for a year, but the holder led for one.
    expect([first, second, third].map((entry) => entry?.stoodMs)).toEqual([
      60 * DAY,
      305 * DAY,
      DAY,
    ]);
    expect(firstLead?.records).toEqual([first, second, third]);
    expect(firstLead).toMatchObject({ durationMs: 366 * DAY, isCurrent: false });
    expect([first, second, third].every((entry) => entry?.lead === firstLead)).toBe(true);
    expect(describeLead(must(firstLead))).toBe("1y over 3 records");
    expect(describeStanding(must(second), third)).toBe("10 mo");
  });

  it("counts a holder who regains the record as two leads, and totals them per holder", () => {
    expect(history.leads).toHaveLength(3);
    expect(rivalLead).toMatchObject({ durationMs: DAY, isCurrent: false, records: [fourth] });
    expect(describeLead(must(rivalLead))).toBe("24 h");
    expect(currentLead?.records).toEqual([fifth, sixth]);
    expect(currentLead?.holder).toBe(firstLead?.holder);

    const [holder, rival] = history.holders;
    expect(holder).toMatchObject({ leadCount: 2, recordCount: 5 });
    expect(holder?.ledMs).toBe((firstLead?.durationMs ?? 0) + (currentLead?.durationMs ?? 0));
    expect(rival).toMatchObject({ leadCount: 1, ledMs: DAY, recordCount: 1 });
  });

  it("runs the current holder's lead to today, from the record that started it", () => {
    const leadStart = Date.parse("2021-01-02T00:00:00Z");
    expect(currentLead).toMatchObject({ durationMs: NOW - leadStart, isCurrent: true });
    expect(sixth?.stoodMs).toBe(31 * DAY);
    expect(describeLead(must(currentLead))).toBe("5y 4mo so far over 2 records");
    expect(describeStanding(must(sixth), undefined)).toBe("31 days so far");
  });

  it("names the run that stood longest and the longest lead separately", () => {
    // The fifth run stood for more than five years; its holder's lead is longer still.
    expect(history.summary?.longestStanding).toBe(fifth);
    expect(history.summary?.longestLead).toBe(currentLead);
    expect(fifth?.stoodMs).toBeLessThan(currentLead?.durationMs ?? 0);

    // A long lead made of short runs: the longest lead is not where the longest run is.
    const selfBeaten = createRecordHistory(
      [
        record(1, "2:00.00", "2022-01-01T00:00:00Z"),
        record(2, "1:59.00", "2023-06-01T00:00:00Z"),
        record(2, "1:58.00", "2024-06-01T00:00:00Z"),
        record(2, "1:57.00", "2025-06-01T00:00:00Z"),
        record(3, "1:56.00", "2026-05-01T00:00:00Z"),
      ],
      NOW,
    );
    expect(selfBeaten.summary?.longestStanding).toBe(selfBeaten.records[0]);
    expect(selfBeaten.summary?.longestLead).toBe(selfBeaten.leads[1]);
    expect(selfBeaten.leads[1]?.records).toHaveLength(3);
  });

  it("does not measure a lead whose start or end has no date, but still totals its dated runs", () => {
    const undated = createRecordHistory(
      [
        record(1, "5:00.00", PLACEHOLDER),
        record(1, "4:00.00", "2014-01-01T00:00:00Z"),
        record(2, "3:50.00", "2014-01-11T00:00:00Z"),
        record(3, "3:45.00", null),
        record(4, "3:40.00", "2015-01-01T00:00:00Z"),
      ],
      NOW,
    );

    expect(undated.leads.map((lead) => lead.durationMs)).toEqual([
      null,
      null,
      null,
      NOW - Date.parse("2015-01-01T00:00:00Z"),
    ]);
    expect(describeLead(must(undated.leads[0]))).toBe("2 records");
    expect(undated.holders[0]?.ledMs).toBe(10 * DAY);
    expect(undated.summary?.longestLead).toBe(undated.leads[3]);
  });
});

describe("record dates", () => {
  const runs = [
    record(1, "2:00.00", "2026-11-10T22:30:00Z"),
    record(2, "1:59.00", "2026-11-10T23:30:00Z"),
    record(1, "1:58.00", "2026-11-12T08:05:00Z"),
    record(1, "1:57.00", PLACEHOLDER),
  ];

  it("shows the time of day for records that share a calendar day in the viewer's zone", () => {
    const history = createRecordHistory(runs, NOW);
    const [undated, first, second, third] = history.records;

    expect(history.records.map((entry) => entry.sharesDay)).toEqual([false, true, true, false]);
    expect(formatRecordDate(must(first), UTC)).toBe("Nov 10, 2026");
    // The space before "PM" is a narrow no-break one in newer ICU data.
    expect(formatRecordTimeOfDay(must(first), UTC)).toMatch(/^10:30\sPM$/);
    expect(formatRecordMoment(must(second), UTC)).toMatch(/^Nov 10, 2026, 11:30\sPM$/);
    expect(formatRecordTimeOfDay(must(third), UTC)).toBeNull();
    expect(formatRecordMoment(must(third), UTC)).toBe("Nov 12, 2026");
    // The placeholder date never becomes a day or a time of day.
    expect(undated).toMatchObject({ dayKey: null, sharesDay: false });
    expect(formatRecordMoment(must(undated), UTC)).toBe("2013 or earlier");
  });

  it("splits the same instants differently in another time zone", () => {
    const tokyo = createRecordClock("Asia/Tokyo", "en-GB");
    const history = createRecordHistory(runs, NOW, tokyo);
    const [, first, second] = history.records;

    // 22:30 and 23:30 UTC are 07:30 and 08:30 the next morning in Tokyo.
    expect(history.records.map((entry) => entry.dayKey)).toEqual([
      null,
      "2026-11-11",
      "2026-11-11",
      "2026-11-12",
    ]);
    expect(formatRecordMoment(must(first), tokyo)).toBe("11 Nov 2026, 07:30");
    expect(formatRecordMoment(must(second), tokyo)).toBe("11 Nov 2026, 08:30");
    expect(tokyo.short(Date.parse("2026-11-10T22:30:00Z"), "day")).toBe("11 Nov");
  });
});

describe("offersRecordHistory", () => {
  const request = (
    status: Parameters<typeof offersRecordHistory>[1]["status"],
    routeExists: boolean | null,
    runs: TopRun[] | null = null,
  ) => ({ routeExists, runs, status });
  const rows = [record(1, "1:00.00", "2020-01-01T00:00:00Z")];

  it("is offered before the API has answered, so the view switch does not grow late", () => {
    expect(offersRecordHistory(false, request("loading", null))).toBe(true);
    expect(offersRecordHistory(false, request("error", null))).toBe(true);
  });

  it("stays hidden on a 404, and on later pages once the API has said it has no such route", () => {
    expect(offersRecordHistory(false, request("unavailable", false))).toBe(false);
    expect(offersRecordHistory(false, request("loading", false))).toBe(false);
    expect(offersRecordHistory(true, request("unavailable", false))).toBe(false);
    expect(offersRecordHistory(true, request("unavailable", true))).toBe(false);
  });

  it("offers the view once the route exists, except for a route nobody has finished", () => {
    expect(offersRecordHistory(false, request("success", true, rows))).toBe(true);
    expect(offersRecordHistory(false, request("syncing", true))).toBe(true);
    expect(offersRecordHistory(false, request("loading", true))).toBe(true);
    expect(offersRecordHistory(false, request("success", true, []))).toBe(false);
    expect(offersRecordHistory(false, request("idle", true))).toBe(false);
  });

  it("honours a link that asks for the view while the answer is pending or empty", () => {
    expect(offersRecordHistory(true, request("loading", null))).toBe(true);
    expect(offersRecordHistory(true, request("error", null))).toBe(true);
    expect(offersRecordHistory(true, request("success", true, []))).toBe(true);
  });
});

describe("record history formatting", () => {
  it("formats differences, shares and reigns without a locale", () => {
    expect(formatTimeDelta(-1_250)).toBe("1.25s");
    expect(formatTimeDelta(65_300)).toBe("1:05.30");
    expect(formatShare(-0.0004)).toBe("<0.1%");
    expect(formatShare(0.032)).toBe("3.2%");
    expect(formatShare(-0.34)).toBe("34%");
    expect(formatSpan(20 * 60_000)).toBe("<1 h");
    expect(
      [null, 20 * 60_000, 7 * HOUR, 12 * DAY, 160 * DAY, 800 * DAY].map(formatSpanCompact),
    ).toEqual(["?", "<1h", "7h", "12d", "5mo", "2y"]);
    expect(formatSpan(7 * HOUR)).toBe("7 h");
    expect(formatSpan(12 * DAY)).toBe("12 days");
    expect(formatSpan(160 * DAY)).toBe("5 mo");
    expect(formatSpan(731 * DAY)).toBe("2y");
    expect(formatSpan((365.25 * 2 + 125) * DAY)).toBe("2y 4mo");
  });
});

describe("createRecordChart", () => {
  it("draws one record as a level line from its date to today", () => {
    const history = createRecordHistory([record(1, "1:00.00", "2025-06-01T00:00:00Z")], NOW);
    const chart = createRecordChart(history, NOW, "date");
    const [point] = chart.points;

    expect(chart.points).toHaveLength(1);
    expect(point).toMatchObject({
      clipped: false,
      endX: 1,
      spanWidth: 1,
      spanX: 0,
      undated: false,
      x: 0,
    });
    expect(point?.y).toBeGreaterThan(0);
    expect(point?.y).toBeLessThan(1);
    expect(recordStepPath(must(point), undefined)).toMatch(/^M0,[\d.]+H100$/);
    expect(chart.leadIn).toBe(0);
    expect(chart.closeUpAvailable).toBe(false);
  });

  it("steps down at each record, up for a slower one, and holds level in between", () => {
    const history = createRecordHistory(
      [
        record(1, "2:00.00", "2016-01-07T10:00:00Z"),
        record(2, "1:50.00", "2016-01-07T10:00:00Z"),
        record(3, "1:55.00", "2021-01-07T00:00:00Z", { nadejumps: -1 }),
        record(1, "1:40.00", "2024-01-07T00:00:00Z", { nadejumps: -1 }),
      ],
      NOW,
    );
    const { points } = createRecordChart(history, NOW, "date");
    const [first, sameInstant, slower, last] = points;

    expect(history.records[2]?.reason).toBe("nadejumps");
    expect(sameInstant?.x).toBe(first?.x);
    expect(first?.endX).toBe(sameInstant?.x);
    expect(sameInstant?.y).toBeGreaterThan(first?.y ?? 1);
    // A slower record sits higher than the one it replaced.
    expect(slower?.y).toBeLessThan(sameInstant?.y ?? 0);
    expect(last?.endX).toBe(1);
    points.forEach((point, index) => {
      expect(point.x).toBeGreaterThanOrEqual(points[index - 1]?.x ?? 0);
      expect(point.endX).toBeGreaterThanOrEqual(point.x);
    });
    const path = recordStepPath(must(slower), sameInstant);
    expect(path.startsWith(`M${Math.round((slower?.x ?? 0) * 10_000) / 100},`)).toBe(true);
    expect(path).toMatch(/^M[\d.]+,[\d.]+V[\d.]+H[\d.]+$/);

    const chart = createRecordChart(history, NOW, "date");
    expect(recordIndexAtX(chart, 0)).toBe(1);
    expect(recordIndexAtX(chart, ((slower?.x ?? 0) + (last?.x ?? 0)) / 2)).toBe(2);
    expect(recordIndexAtX(chart, 1)).toBe(3);
  });

  it("spreads undated records over a lead-in ahead of the dated axis", () => {
    const history = createRecordHistory(
      [
        record(1, "5:00.00", PLACEHOLDER),
        record(2, "4:30.00", PLACEHOLDER),
        record(3, "4:00.00", PLACEHOLDER),
        record(4, "3:30.00", "2016-01-07T00:00:00Z"),
      ],
      NOW,
    );
    const chart = createRecordChart(history, NOW, "date");
    const undated = chart.points.filter((point) => point.undated);

    expect(chart.leadIn).toBeCloseTo(0.15, 6);
    expect(undated).toHaveLength(3);
    expect(undated.map((point) => point.x)).toEqual([0.025, 0.075, 0.125].map(closeTo));
    expect(chart.points[3]?.x).toBeGreaterThan(chart.leadIn);
    for (const tick of chart.dateTicks) {
      expect(tick.x).toBeGreaterThan(chart.leadIn);
      expect(tick.x).toBeLessThan(1);
    }
  });

  it("offers a close-up of the fast end of a long history and pins the rest to the top", () => {
    const times = ["6:00.00", "5:00.00", "4:00.00", "3:20.00", "3:15.00", "3:12.00", "3:11.00"];
    const history = createRecordHistory(
      times.map((time, index) => record(index + 1, time, `${2015 + index}-03-01T00:00:00Z`)),
      NOW,
    );
    const full = createRecordChart(history, NOW, "date");
    const close = createRecordChart(history, NOW, "close");

    expect(full.closeUpAvailable).toBe(true);
    expect(full.clippedCount).toBe(0);
    expect(close.clippedCount).toBeGreaterThan(0);
    expect(close.points.filter((point) => point.clipped).every((point) => point.y === 0)).toBe(
      true,
    );
    expect(close.points.at(-1)?.clipped).toBe(false);
    // The close-up spreads the last records further apart than the full range does.
    const spread = (points: typeof full.points) =>
      (points.at(-1)?.y ?? 0) - (points.at(-3)?.y ?? 0);
    expect(spread(close.points)).toBeGreaterThan(spread(full.points));

    // The close-up spaces the records evenly; only the by-date chart has calendar ticks.
    expect(close.even).toBe(true);
    expect(close.dateTicks).toEqual([]);
    expect(full.dateTicks.length).toBeGreaterThan(0);
    expect(full.dateTicks.length).toBeLessThanOrEqual(7);
    for (const tick of full.dateTicks) {
      expect(tick.unit).toBe("year");
      expect(tick.x).toBeGreaterThanOrEqual(0.08);
      expect(tick.x).toBeLessThanOrEqual(0.92);
    }
    for (const chart of [full, close]) {
      expect(chart.timeTicks.length).toBeGreaterThanOrEqual(2);
      for (const tick of chart.timeTicks) {
        expect(tick.y).toBeGreaterThanOrEqual(0);
        expect(tick.y).toBeLessThanOrEqual(1);
      }
    }
  });

  it("gives every record one even step by record, slower ones included", () => {
    const history = createRecordHistory(
      [
        record(1, "5:00.00", PLACEHOLDER),
        record(1, "2:00.00", "2016-01-07T10:00:00Z"),
        record(2, "1:50.00", "2016-01-07T10:20:00Z"),
        record(3, "1:55.00", "2016-01-07T11:00:00Z", { nadejumps: -1 }),
        record(1, "1:40.00", "2024-01-07T00:00:00Z", { nadejumps: -1 }),
      ],
      NOW,
    );
    const chart = createRecordChart(history, NOW, "record");
    const [undated, , faster, slower, last] = chart.points;

    expect(chart.even).toBe(true);
    // A column starts at its record's marker and ends at the next, after a 0.2-column inset.
    const column = 1 / 5.2;
    const starts = [0.2, 1.2, 2.2, 3.2, 4.2].map((columns) => closeTo(columns * column));
    expect(chart.points.map((point) => point.x)).toEqual(starts);
    expect(chart.points.map((point) => point.spanX)).toEqual(starts);
    expect(chart.points.map((point) => point.spanWidth)).toEqual(starts.map(() => closeTo(column)));
    expect(faster?.endX).toBe(slower?.x);
    expect(last?.endX).toBe(1);
    // The record that was slower than the one it replaced still steps up.
    expect(slower?.y).toBeLessThan(faster?.y ?? 0);
    // Only the record without a date is dashed, and the hatched stretch covers its column.
    expect(chart.points.map((point) => point.undated)).toEqual([true, false, false, false, false]);
    expect(undated?.record.setBefore).toBe(PLACEHOLDER_TIMESTAMP);
    expect(chart.leadIn).toBeCloseTo(1.2 * column, 6);
    expect(chart.clippedCount).toBe(0);

    // A position belongs to the record whose column it is in.
    expect(recordIndexAtX(chart, 0)).toBe(0);
    // 0.45 is inside the third record's column, which starts at its marker (2.2 of 5.2).
    expect(recordIndexAtX(chart, 0.45)).toBe(2);
    expect(recordIndexAtX(chart, 1)).toBe(4);

    // Records set on one day share one date label; the placeholder date keeps its own.
    expect(
      chart.dateGroups.map((group) => [group.unit, group.record.sequence, group.width]),
    ).toEqual([
      ["unknown", 1, closeTo(column)],
      ["date", 2, closeTo(3 * column)],
      ["date", 5, closeTo(column)],
    ]);
    expect(chart.dateGroups.map((group) => group.align)).toEqual(["start", "center", "end"]);
    expect(chart.dateGroups.every((group) => group.fit <= 2)).toBe(true);
  });

  it("labels a long history by month or by year, and the ends before the middle", () => {
    const monthly = createRecordHistory(
      Array.from({ length: 14 }, (_, index) =>
        record(
          index,
          `2:${String(59 - index).padStart(2, "0")}.00`,
          `2020-03-${String(2 * index + 1).padStart(2, "0")}T12:00:00Z`,
        ),
      ),
      NOW,
    );
    expect(createRecordChart(monthly, NOW, "record").dateGroups.map((group) => group.unit)).toEqual(
      ["month"],
    );

    const yearly = createRecordHistory(
      Array.from({ length: 36 }, (_, index) =>
        record(
          index,
          `2:${String(59 - index).padStart(2, "0")}.00`,
          `${2012 + Math.floor(index / 3)}-0${1 + (index % 3) * 3}-15T12:00:00Z`,
        ),
      ),
      NOW,
    );
    const groups = createRecordChart(yearly, NOW, "record").dateGroups;
    expect(groups).toHaveLength(12);
    expect(groups.every((group) => group.unit === "year")).toBe(true);
    // A phone has room for a few years only: the first and the last, then what fits between.
    expect(groups[0]?.fit).toBe(0);
    expect(groups.at(-1)?.fit).toBe(0);
    expect(groups.some((group) => group.fit > 0)).toBe(true);
    expect(groups.every((group) => group.fit <= 2)).toBe(true);
  });
});

function closeTo(value: number): number {
  return expect.closeTo(value, 6) as unknown as number;
}

/** A value the test expects to be there; fails the test instead of asserting non-null. */
function must<Value>(value: Value | null | undefined): Value {
  if (value === null || value === undefined) throw new Error("Expected a value");
  return value;
}
