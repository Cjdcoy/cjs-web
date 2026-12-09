import type { TopRun } from "../../lib/api";
import { parseApiDate } from "../../lib/format";
import type { SourceId } from "../../lib/routing";

/** One finished run with the values the feed sorts and compares by. */
export interface RecentRun {
  /** Stable across pages: a run id can finish more than one route. */
  key: string;
  run: TopRun;
  source: SourceId;
  /** Epoch milliseconds, or 0 when the API sent no usable finish date. */
  finishedAt: number;
  /** Run time from `time_played_string`; `time_played` is truncated to whole seconds. */
  centiseconds: number;
}

/** A player's runs on one route at one FPS during one day, led by the best of them. */
export interface RecentGroup {
  key: string;
  best: RecentRun;
  /** Every run of the group, the best one included, newest first. */
  runs: RecentRun[];
  /** When the newest run finished. Groups are ordered by it, so older pages never move one. */
  latestAt: number;
}

export interface RecentDay {
  /** `YYYY-MM-DD` in the viewer's time zone, or `unknown` for undated runs. */
  key: string;
  groups: RecentGroup[];
  runCount: number;
  playerCount: number;
  mapCount: number;
  /** Runs that are the current rank 1 of their board. */
  recordCount: number;
}

/** What one source has loaded so far. */
export interface RecentSourceRuns {
  source: SourceId;
  runs: readonly TopRun[];
  /** The source has an older page left to fetch. */
  hasMore: boolean;
  /** The source's first page has not settled yet. */
  pending: boolean;
}

export interface RecentFeed {
  days: RecentDay[];
  /**
   * The feed is complete back to this instant. Runs older than it are loaded for one source but
   * not yet for another, so they stay out until that source catches up. `null` once every source
   * is exhausted.
   */
  loadedBackTo: number | null;
  /** The sources whose next page moves `loadedBackTo` further back. */
  nextSources: SourceId[];
  runCount: number;
}

export const UNKNOWN_DAY = "unknown";

export type RankTier = "record" | "top10";

/** Rank 1 is the board's record; ranks 2 to 10 are its top 10. Unranked runs have rank 0. */
export function rankTier(rank: number): RankTier | undefined {
  if (rank === 1) return "record";
  return rank > 1 && rank <= 10 ? "top10" : undefined;
}

export function toRecentRun(run: TopRun, source: SourceId): RecentRun {
  const time = run.time_created ? parseApiDate(run.time_created).getTime() : Number.NaN;
  return {
    key: `${source}-${run.run_id ?? 0}-${run.cpid}`,
    run,
    source,
    finishedAt: Number.isNaN(time) ? 0 : time,
    centiseconds: runCentiseconds(run),
  };
}

/** `"1:02:03.45"`, `"6:19.15"` or `"58.20"` as centiseconds; whole seconds when unparseable. */
export function runCentiseconds(run: TopRun): number {
  const parts = run.time_played_string?.trim().split(":").map(Number) ?? [];
  if (parts.length === 0 || parts.length > 3 || parts.some((part) => !Number.isFinite(part))) {
    return Math.round(run.time_played * 100);
  }
  return Math.round(parts.reduce((total, part) => total * 60 + part, 0) * 100);
}

/**
 * Board order: fewest nadejumps, then fastest, then fewest loads. A tie goes to the run that
 * holds the player's current rank, then to the one finished first.
 */
export function compareRunQuality(left: RecentRun, right: RecentRun): number {
  return (
    (left.run.nadejumps ?? 0) - (right.run.nadejumps ?? 0) ||
    left.centiseconds - right.centiseconds ||
    (left.run.load_count ?? 0) - (right.run.load_count ?? 0) ||
    Number(right.run.rank > 0) - Number(left.run.rank > 0) ||
    left.finishedAt - right.finishedAt ||
    (left.run.run_id ?? 0) - (right.run.run_id ?? 0)
  );
}

function compareNewestFirst(left: RecentRun, right: RecentRun): number {
  return right.finishedAt - left.finishedAt || (right.run.run_id ?? 0) - (left.run.run_id ?? 0);
}

/** The calendar day of an instant in `timeZone`, as `YYYY-MM-DD`. */
export function dayKeyFormatter(timeZone: string): (instant: number) => string {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (instant) => {
    const parts = format.formatToParts(instant);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((candidate) => candidate.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  };
}

/**
 * Groups runs by day, source, player, route and FPS. A pure function of the runs it is given: a
 * later page can add runs to a group or a day, but never changes a group's key, so expanded
 * groups and their place on the page survive it.
 */
export function groupRecentRuns(runs: readonly RecentRun[], timeZone: string): RecentDay[] {
  const dayKeyOf = dayKeyFormatter(timeZone);
  const days = new Map<string, Map<string, RecentRun[]>>();

  for (const run of runs) {
    const dayKey = run.finishedAt > 0 ? dayKeyOf(run.finishedAt) : UNKNOWN_DAY;
    const groupKey = `${dayKey}|${run.source}|${run.run.player_id}|${run.run.cpid}|${run.run.fps}`;
    const groups = days.get(dayKey) ?? new Map<string, RecentRun[]>();
    days.set(dayKey, groups);
    const members = groups.get(groupKey) ?? [];
    groups.set(groupKey, members);
    members.push(run);
  }

  return [...days]
    .map(([key, groups]) =>
      toDay(
        key,
        [...groups]
          .map(([groupKey, groupRuns]) => toGroup(groupKey, groupRuns))
          .sort((left, right) => right.latestAt - left.latestAt || (left.key < right.key ? -1 : 1)),
      ),
    )
    .sort((left, right) => dayOrder(right.key) - dayOrder(left.key));
}

/** Days reduced to the groups led by a top 10 run, with totals that count what is left. */
export function standoutDays(days: readonly RecentDay[]): RecentDay[] {
  return days
    .map(({ groups, key }) =>
      toDay(
        key,
        groups.filter(({ best }) => rankTier(best.run.rank) !== undefined),
      ),
    )
    .filter((day) => day.groups.length > 0);
}

function toDay(key: string, groups: RecentGroup[]): RecentDay {
  const members = groups.flatMap(({ runs }) => runs);
  return {
    key,
    groups,
    runCount: members.length,
    playerCount: new Set(members.map(({ run, source }) => `${source}|${run.player_id}`)).size,
    mapCount: new Set(members.map(({ run }) => run.mapname)).size,
    recordCount: members.filter(({ run }) => run.rank === 1).length,
  };
}

function toGroup(key: string, runs: readonly RecentRun[]): RecentGroup {
  const newestFirst = [...runs].sort(compareNewestFirst);
  return {
    key,
    best: runs.reduce((leader, run) => (compareRunQuality(run, leader) < 0 ? run : leader)),
    runs: newestFirst,
    latestAt: newestFirst[0].finishedAt,
  };
}

function dayOrder(key: string): number {
  return key === UNKNOWN_DAY ? 0 : Number(key.replaceAll("-", ""));
}

/**
 * Merges what each source has loaded into one feed.
 *
 * Sources page separately and at very different rates (JumpersHeaven fills a page in about a day,
 * Jump4Life in weeks), so the feed only shows the stretch every source has covered: everything
 * back to the newest of the sources' oldest loaded runs. Older runs wait until the source that is
 * behind catches up, which is also the only source the next page is requested from. That keeps a
 * later page from splicing rows into the middle of what is already on screen. Run ids follow run
 * starts, not finishes, so a long run can still land above the cut; that is rare and unavoidable.
 */
export function buildRecentFeed(
  sources: readonly RecentSourceRuns[],
  timeZone: string,
): RecentFeed {
  const seen = new Set<string>();
  const loaded = sources.map(({ runs, source }) =>
    runs
      .map((run) => toRecentRun(run, source))
      .filter((run) => {
        if (seen.has(run.key)) return false;
        seen.add(run.key);
        return true;
      }),
  );
  const reach = sources.map(({ hasMore, pending }, index) => {
    if (pending) return Number.POSITIVE_INFINITY;
    if (!hasMore) return Number.NEGATIVE_INFINITY;
    return Math.min(Number.POSITIVE_INFINITY, ...loaded[index].map((run) => run.finishedAt));
  });
  const cut = Math.max(Number.NEGATIVE_INFINITY, ...reach);
  const visible = loaded.flat().filter((run) => run.finishedAt >= cut);

  return {
    days: groupRecentRuns(visible, timeZone),
    loadedBackTo: Number.isFinite(cut) ? cut : null,
    nextSources: sources
      .filter(({ hasMore, pending }, index) => hasMore && !pending && reach[index] >= cut)
      .map(({ source }) => source),
    runCount: visible.length,
  };
}

/**
 * A refreshed first page on top of what a source had already loaded. When the fresh page reaches
 * the loaded runs, the older pages and their cursor are kept so a refresh does not throw away
 * what the viewer loaded; when it does not (more than a page of new runs), the fresh page
 * replaces everything rather than leave a hole.
 */
export function mergeRefreshedPage(
  loaded: { runs: readonly TopRun[]; cursor: string | null },
  fresh: { runs: readonly TopRun[]; nextCursor: string | null },
): { runs: TopRun[]; cursor: string | null } {
  const oldestFreshId = Math.min(...fresh.runs.map((run) => run.run_id ?? 0));
  const newestLoadedId = Math.max(...loaded.runs.map((run) => run.run_id ?? 0));
  if (fresh.nextCursor === null || !(oldestFreshId > 0) || oldestFreshId > newestLoadedId) {
    return { runs: [...fresh.runs], cursor: fresh.nextCursor };
  }

  const freshKeys = new Set(fresh.runs.map((run) => `${run.run_id}-${run.cpid}`));
  return {
    runs: [
      ...fresh.runs,
      // Runs inside the fresh page's id range that it no longer lists were removed upstream.
      ...loaded.runs.filter(
        (run) => (run.run_id ?? 0) <= oldestFreshId && !freshKeys.has(`${run.run_id}-${run.cpid}`),
      ),
    ],
    cursor: loaded.cursor,
  };
}

/** How a run fell short of the group's best, by the first board criterion that differs. */
export function describeGap(run: RecentRun, best: RecentRun): string {
  if (run === best) return "Best run";
  const nadejumps = (run.run.nadejumps ?? 0) - (best.run.nadejumps ?? 0);
  if (nadejumps !== 0) return `${nadejumps} more ${nadejumps === 1 ? "nade" : "nades"}`;
  const centiseconds = run.centiseconds - best.centiseconds;
  if (centiseconds !== 0) return `${formatCentiseconds(centiseconds)} slower`;
  const loads = (run.run.load_count ?? 0) - (best.run.load_count ?? 0);
  return loads === 0 ? "Same result" : `${loads} more ${loads === 1 ? "load" : "loads"}`;
}

function formatCentiseconds(value: number): string {
  const minutes = Math.floor(value / 6000);
  const seconds = ((value % 6000) / 100).toFixed(2);
  return minutes > 0 ? `${minutes}:${seconds.padStart(5, "0")}` : `${seconds} s`;
}

export function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export interface DayLabel {
  /** "Today", "Yesterday", or the weekday. */
  title: string;
  /** The calendar date, with the year only when it is not the current one. */
  date: string;
}

export function dayLabel(dayKey: string, todayKey: string, locale?: string): DayLabel {
  if (dayKey === UNKNOWN_DAY) return { title: "Date unavailable", date: "" };

  const [year, month, day] = dayKey.split("-").map(Number);
  const [thisYear, thisMonth, today] = todayKey.split("-").map(Number);
  // Calendar arithmetic on the key itself, so a 23- or 25-hour day cannot shift it.
  const daysAgo = Math.round(
    (Date.UTC(thisYear, thisMonth - 1, today) - Date.UTC(year, month - 1, day)) / 86_400_000,
  );
  const date = new Date(Date.UTC(year, month - 1, day));
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(date);
  const relative = daysAgo === 0 ? "Today" : daysAgo === 1 ? "Yesterday" : null;

  return {
    title: relative ?? format({ weekday: "long" }),
    date: format({
      weekday: relative ? "long" : undefined,
      day: "numeric",
      month: "long",
      year: year === thisYear ? undefined : "numeric",
    }),
  };
}

/** Formats instants in the viewer's time zone. The zone and locale are passed in for tests. */
export interface RecentClock {
  dayKey(instant: number): string;
  /** Time of day, e.g. `14:07`. */
  time(instant: number): string;
  /** Full date and time, for tooltips. */
  full(instant: number): string;
  /** Short zone name, e.g. `GMT+8`. */
  zone: string;
}

export function createRecentClock(
  timeZone: string,
  locale?: string,
  now = Date.now(),
): RecentClock {
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone });
  const full = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone,
  });
  const zone = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName");

  return {
    dayKey: dayKeyFormatter(timeZone),
    time: (instant) => time.format(instant),
    full: (instant) => full.format(instant),
    zone: zone?.value ?? timeZone,
  };
}
