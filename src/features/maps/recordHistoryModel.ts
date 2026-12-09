import { PLACEHOLDER_TIMESTAMP, type TopRun } from "../../lib/api";
import { stripCodColorCodes } from "../../lib/codName";
import { formatRunDurationMs, formatSpan, parseRunDurationMs } from "../../lib/runDuration";

export { formatSpan, PLACEHOLDER_TIMESTAMP };

/**
 * Holders drawn in their own colour; everyone else is neutral. Three, because no four chart hues
 * stay apart in every pairing for colour-blind readers, and any two holders can sit side by side.
 */
export const MAX_COLORED_HOLDERS = 3;

/** Dates in one time zone: the viewer's, as on the Recent page. Zone and locale are passed in for tests. */
export interface RecordClock {
  /** The calendar day of an instant, as `YYYY-MM-DD`. */
  dayKey(instant: number): string;
  /** The day, e.g. `Nov 10, 2026`. */
  date(instant: number): string;
  /** Time of day, e.g. `14:07`. */
  time(instant: number): string;
  /** An axis label: `Nov 10`, `Nov 2026` or `2026`. */
  short(instant: number, unit: "day" | "month" | "year"): string;
}

/**
 * Formats like the Recent page's clock (`createRecentClock`), which is not imported: that would
 * load the whole Recent model with the map page for a few formatters.
 */
export function createRecordClock(timeZone: string, locale?: string): RecordClock {
  const format = (options: Intl.DateTimeFormatOptions, tag = locale) =>
    new Intl.DateTimeFormat(tag, { ...options, timeZone });
  const date = format({ dateStyle: "medium" });
  const time = format({ timeStyle: "short" });
  const day = format({ day: "2-digit", month: "2-digit", year: "numeric" }, "en-US");
  const short = {
    day: format({ day: "numeric", month: "short" }),
    month: format({ month: "short", year: "numeric" }),
    year: format({ year: "numeric" }),
  };
  return {
    date: (instant) => date.format(instant),
    dayKey: (instant) => {
      const parts = day.formatToParts(instant);
      return (["year", "month", "day"] as const)
        .map((type) => parts.find((part) => part.type === type)?.value)
        .join("-");
    },
    short: (instant, unit) => short[unit].format(instant),
    time: (instant) => time.format(instant),
  };
}

/** What made a run the record: fewer nade jumps beat a faster time, which beats fewer loads. */
export type RecordReason = "first" | "nadejumps" | "time" | "loads" | "other";

export interface RecordHolder {
  playerId: number;
  /** Latest name the holder set a record under, with its colour codes; may be blank. */
  name: string;
  /** Plain name, or a fallback for a player the API has no name for. */
  label: string;
  /** False when the API sent no usable player id, so there is no profile to link. */
  hasProfile: boolean;
  recordCount: number;
  /** How many separate times the holder took the record from someone else (or set the first). */
  leadCount: number;
  /** Total measurable time as the record holder, over every lead. */
  ledMs: number;
  /** Colour slot from 0, or null for a neutral holder. */
  slot: number | null;
}

/**
 * One unbroken spell as the record holder: a record and the holder's own improvements on it,
 * until someone else takes it. Not the same as how long any one of those runs stood.
 */
export interface RecordLead {
  holder: RecordHolder;
  /** Oldest first; never empty. */
  records: RecordEntry[];
  /**
   * From its first record to the record that ended it (to `now` while it runs); null when
   * either end has no date.
   */
  durationMs: number | null;
  /** The holder still has the record. */
  isCurrent: boolean;
}

export interface RecordEntry {
  key: string;
  /** 1 for the oldest record. */
  sequence: number;
  run: TopRun;
  holder: RecordHolder;
  timeMs: number;
  /** When the record was set, or null when the API has no real date for it. */
  timestamp: number | null;
  /** For an undated record known to be at least this old, that instant. */
  setBefore: number | null;
  /** Position on the time axis: `timestamp`, or the nearest known instant for an undated record. */
  at: number;
  /** The viewer's calendar day it was set on, as `YYYY-MM-DD`; null without a real date. */
  dayKey: string | null;
  /** Another record was set on the same calendar day, so only the time of day tells them apart. */
  sharesDay: boolean;
  reason: RecordReason;
  /** Time against the previous record, negative when faster; null for the first record. */
  timeDeltaMs: number | null;
  /** `timeDeltaMs` as a fraction of the previous record's time. */
  timeDeltaRatio: number | null;
  nadeJumpsSaved: number;
  loadsSaved: number;
  /** When the next record replaced it; null while it is the current record. */
  endedAt: number | null;
  /**
   * How long this run stood before any run replaced it, the holder's own next one included (to
   * `now` for the current record); null when its start or end is unknown.
   */
  stoodMs: number | null;
  /** The holder's unbroken spell this record belongs to. */
  lead: RecordLead;
  isCurrent: boolean;
}

export interface RecordHistorySummary {
  recordCount: number;
  holderCount: number;
  first: RecordEntry;
  current: RecordEntry;
  /** Current time against the first record's, negative when faster. */
  timeChangeMs: number;
  timeChangeRatio: number;
  /** Nade jumps the current record uses fewer than the first. */
  nadeJumpsSaved: number;
  /** The single run that stood longest, or null when no run's time as the record can be measured. */
  longestStanding: RecordEntry | null;
  /** The longest unbroken spell one holder had the record, or null when none can be measured. */
  longestLead: RecordLead | null;
  /** The record that cut the most time off its predecessor, or null when none was faster. */
  biggestTimeGain: RecordEntry | null;
}

export interface RecordHistory {
  /** Oldest first. */
  records: RecordEntry[];
  /** In order of first record. */
  holders: RecordHolder[];
  /** Oldest first. */
  leads: RecordLead[];
  summary: RecordHistorySummary | null;
  /** Rows dropped because their finish time could not be read. */
  skippedCount: number;
}

/**
 * Turns the API's record rows into a progression. The array order is the sequence (the server
 * breaks same-instant ties), but rows are re-sorted by parsed date first so a response in another
 * order still reads oldest to newest; a row without a date stays behind its predecessor.
 */
export function createRecordHistory(
  runs: readonly TopRun[],
  now: number,
  clock: RecordClock,
): RecordHistory {
  let inheritedInstant = Number.NEGATIVE_INFINITY;
  const rows = runs
    .map((run, index) => {
      const parsed = run.time_created ? Date.parse(run.time_created) : Number.NaN;
      const instant = Number.isFinite(parsed) ? parsed : null;
      if (instant !== null) inheritedInstant = instant;
      return { index, instant, order: instant ?? inheritedInstant, run };
    })
    .sort((left, right) => left.order - right.order || left.index - right.index)
    .flatMap((row) => {
      const timeMs = parseRunDurationMs(row.run);
      return timeMs === null ? [] : [{ ...row, timeMs }];
    });

  const holdersById = new Map<number, RecordHolder>();
  const records: RecordEntry[] = [];
  const leads: RecordLead[] = [];
  let lastAt = Number.NEGATIVE_INFINITY;

  for (const row of rows) {
    const { run, timeMs } = row;
    const dated = row.instant !== null && row.instant !== PLACEHOLDER_TIMESTAMP;
    const previous = records.at(-1);
    const at = Math.max(lastAt, row.instant ?? lastAt);
    lastAt = at;

    let holder = holdersById.get(run.player_id);
    if (!holder) {
      holder = {
        hasProfile: Number.isSafeInteger(run.player_id) && run.player_id > 0,
        label: "",
        leadCount: 0,
        ledMs: 0,
        name: "",
        playerId: run.player_id,
        recordCount: 0,
        slot: null,
      };
      holdersById.set(run.player_id, holder);
    }
    holder.recordCount += 1;
    if (run.playername.trim()) holder.name = run.playername;
    let lead = leads.at(-1);
    if (!lead || lead.holder !== holder) {
      lead = { durationMs: null, holder, isCurrent: false, records: [] };
      leads.push(lead);
      holder.leadCount += 1;
    }

    const nadeJumpsSaved = previous ? (previous.run.nadejumps ?? 0) - (run.nadejumps ?? 0) : 0;
    const loadsSaved = previous ? (previous.run.load_count ?? 0) - (run.load_count ?? 0) : 0;
    const timeDeltaMs = previous ? timeMs - previous.timeMs : null;

    const record: RecordEntry = {
      at,
      dayKey: dated && row.instant !== null ? clock.dayKey(row.instant) : null,
      endedAt: null,
      holder,
      isCurrent: false,
      key: String(run.run_id ?? `row-${row.index}`),
      lead,
      loadsSaved: Math.max(0, loadsSaved),
      nadeJumpsSaved: Math.max(0, nadeJumpsSaved),
      reason:
        timeDeltaMs === null
          ? "first"
          : nadeJumpsSaved > 0
            ? "nadejumps"
            : timeDeltaMs < 0
              ? "time"
              : timeDeltaMs === 0 && loadsSaved > 0
                ? "loads"
                : "other",
      stoodMs: null,
      run,
      sequence: records.length + 1,
      setBefore: row.instant === PLACEHOLDER_TIMESTAMP ? PLACEHOLDER_TIMESTAMP : null,
      sharesDay: false,
      timeDeltaMs,
      timeDeltaRatio:
        timeDeltaMs !== null && previous && previous.timeMs > 0
          ? timeDeltaMs / previous.timeMs
          : null,
      timeMs,
      timestamp: dated ? row.instant : null,
    };
    records.push(record);
    lead.records.push(record);
  }

  // Undated rows ahead of every date sit on the first known instant, or on today without one.
  const firstKnownAt = records.find((record) => Number.isFinite(record.at))?.at ?? now;
  records.forEach((record, index) => {
    if (!Number.isFinite(record.at)) record.at = firstKnownAt;
    const next = records[index + 1];
    // Same-day records are neighbours, since the records are in date order.
    record.sharesDay =
      record.dayKey !== null &&
      (record.dayKey === records[index - 1]?.dayKey || record.dayKey === next?.dayKey);
    record.isCurrent = next === undefined;
    record.endedAt = next ? next.at : null;
    // A reign needs a real start and a real end: the next record's own date, or today.
    record.stoodMs = measureSpan(record, next, now);
  });
  leads.forEach((lead, index) => {
    const first = lead.records[0];
    lead.isCurrent = index === leads.length - 1;
    lead.durationMs = first ? measureSpan(first, leads[index + 1]?.records[0], now) : null;
    // A lead that cannot be measured whole still counts the runs in it that can.
    lead.holder.ledMs +=
      lead.durationMs ?? lead.records.reduce((total, record) => total + (record.stoodMs ?? 0), 0);
  });

  const holders = [...holdersById.values()];
  for (const holder of holders) {
    // The stripper answers "Unknown player" for a blank name; a known id says more than that.
    holder.label =
      (holder.name.trim() && stripCodColorCodes(holder.name).trim()) ||
      (holder.hasProfile ? `Player #${holder.playerId}` : "Unknown player");
  }
  const first = records[0];
  const current = records.at(-1);
  if (!first || !current) {
    return { holders, leads, records, skippedCount: runs.length, summary: null };
  }

  // The current holder always gets a colour; the longest-reigning others take the rest.
  [...holders]
    .sort(
      (left, right) =>
        Number(right === current.holder) - Number(left === current.holder) ||
        right.ledMs - left.ledMs ||
        right.recordCount - left.recordCount,
    )
    .slice(0, MAX_COLORED_HOLDERS)
    .sort((left, right) => holders.indexOf(left) - holders.indexOf(right))
    .forEach((holder, slot) => {
      holder.slot = slot;
    });

  const longestStanding = records.reduce<RecordEntry | null>(
    (best, record) => ((record.stoodMs ?? 0) > (best?.stoodMs ?? 0) ? record : best),
    null,
  );
  const longestLead = leads.reduce<RecordLead | null>(
    (best, lead) => ((lead.durationMs ?? 0) > (best?.durationMs ?? 0) ? lead : best),
    null,
  );
  const biggestTimeGain = records.reduce<RecordEntry | null>(
    (best, record) => ((record.timeDeltaMs ?? 0) < (best?.timeDeltaMs ?? 0) ? record : best),
    null,
  );
  const timeChangeMs = current.timeMs - first.timeMs;

  return {
    holders,
    leads,
    records,
    skippedCount: runs.length - records.length,
    summary: {
      biggestTimeGain,
      current,
      first,
      holderCount: holders.length,
      longestLead,
      longestStanding,
      nadeJumpsSaved: (first.run.nadejumps ?? 0) - (current.run.nadejumps ?? 0),
      recordCount: records.length,
      timeChangeMs,
      timeChangeRatio: first.timeMs > 0 ? timeChangeMs / first.timeMs : 0,
    },
  };
}

/**
 * The time from a dated record to the record that ended its spell, or to `now` without one; null
 * when either end has no real date.
 */
function measureSpan(
  from: RecordEntry,
  until: RecordEntry | undefined,
  now: number,
): number | null {
  if (from.timestamp === null || (until && until.timestamp === null)) return null;
  return Math.max(0, (until ? until.at : Math.max(now, from.at)) - from.timestamp);
}

/** A time difference: "1.25s" under a minute, "1:05.30" above. */
export function formatTimeDelta(milliseconds: number): string {
  const magnitude = Math.abs(milliseconds);
  return magnitude < 60_000 ? `${(magnitude / 1_000).toFixed(2)}s` : formatRunDurationMs(magnitude);
}

/** A share of the previous time: "0.3%", "14%", or "<0.1%". */
export function formatShare(ratio: number): string {
  const percent = Math.abs(ratio) * 100;
  if (percent > 0 && percent < 0.1) return "<0.1%";
  return `${percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`;
}

/** A reign short enough for a chart column: "<1h", "7h", "12d", "5mo", "2y"; "?" when unknown. */
export function formatSpanCompact(milliseconds: number | null): string {
  if (milliseconds === null) return "?";
  const hours = Math.floor(milliseconds / 3_600_000);
  if (hours < 1) return "<1h";
  if (hours < 48) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days}d`;
  return days < 365 ? `${Math.floor(days / 30.44)}mo` : `${Math.floor(days / 365.25)}y`;
}

/** The time against the previous record in words: "1.25s faster", "3.40s slower", "same time". */
export function describeTimeDelta(timeDeltaMs: number): string {
  if (timeDeltaMs === 0) return "same time";
  return `${formatTimeDelta(timeDeltaMs)} ${timeDeltaMs < 0 ? "faster" : "slower"}`;
}

/**
 * What a record improved on, as a headline and an optional qualifier. A record with fewer nade
 * jumps or loads says so, since its time may be slower than the one it replaced.
 */
export function describeRecordChange(record: RecordEntry): {
  headline: string;
  detail: string | null;
} {
  const { loadsSaved, nadeJumpsSaved, reason, timeDeltaMs, timeDeltaRatio } = record;
  if (reason === "first" || timeDeltaMs === null) return { detail: null, headline: "First record" };
  if (reason === "time") {
    return {
      detail: timeDeltaRatio === null ? null : `${formatShare(timeDeltaRatio)} faster`,
      headline: `−${formatTimeDelta(timeDeltaMs)}`,
    };
  }
  return {
    detail: describeTimeDelta(timeDeltaMs),
    headline:
      reason === "nadejumps"
        ? `${nadeJumpsSaved} fewer nade ${nadeJumpsSaved === 1 ? "jump" : "jumps"}`
        : reason === "loads"
          ? `${loadsSaved} fewer ${loadsSaved === 1 ? "load" : "loads"}`
          : "New record",
  };
}

/** Whether a record was taken on nade jumps or loads, so its time may not be faster. */
export function wonOffTime(record: RecordEntry): boolean {
  return record.reason !== "first" && record.reason !== "time";
}

/** "2013 or earlier" for a placeholder date, "Date unknown" without one; null for a real date. */
export function describeUnknownDate(record: RecordEntry): string | null {
  return record.timestamp === null ? unknownDate(record) : null;
}

function unknownDate(record: RecordEntry): string {
  return record.setBefore === null
    ? "Date unknown"
    : `${new Date(record.setBefore).getUTCFullYear()} or earlier`;
}

/** The day a record was set, or what is known about it when the API has no real date. */
export function formatRecordDate(record: RecordEntry, clock: RecordClock): string {
  return record.timestamp === null ? unknownDate(record) : clock.date(record.timestamp);
}

/** The time of day of a record that shares its calendar day with another one; null otherwise. */
export function formatRecordTimeOfDay(record: RecordEntry, clock: RecordClock): string | null {
  return record.sharesDay && record.timestamp !== null ? clock.time(record.timestamp) : null;
}

/** The day, with the time of day where the day alone does not tell two records apart. */
export function formatRecordMoment(record: RecordEntry, clock: RecordClock): string {
  const time = formatRecordTimeOfDay(record, clock);
  return time ? `${formatRecordDate(record, clock)}, ${time}` : formatRecordDate(record, clock);
}

/**
 * A holder's unbroken spell in words: "25 days over 3 records", "10 days so far over 2 records",
 * "14 days" for a single record, or just the records when its length cannot be measured.
 */
export function describeLead(lead: RecordLead): string {
  const count = lead.records.length;
  const records = count === 1 ? "1 record" : `${count} records`;
  if (lead.durationMs === null) return records;
  const span = `${formatSpan(lead.durationMs)}${lead.isCurrent ? " so far" : ""}`;
  return count === 1 ? span : `${span} over ${records}`;
}

/** How long a record stood, or what can be said when its start or end has no date. */
export function describeStanding(
  record: RecordEntry,
  next: RecordEntry | undefined,
  clock: RecordClock,
): string {
  if (record.stoodMs !== null) {
    return record.isCurrent ? `${formatSpan(record.stoodMs)} so far` : formatSpan(record.stoodMs);
  }
  if (record.isCurrent) return "Still standing";
  return next && next.timestamp !== null ? `Until ${formatRecordDate(next, clock)}` : "Unknown";
}
