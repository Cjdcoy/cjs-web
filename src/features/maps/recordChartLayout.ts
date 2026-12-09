import { formatDurationTick, niceDurationTicks } from "../../lib/runDuration";
import type { RecordEntry, RecordHistory } from "./recordHistoryModel";

const DAY_MS = 86_400_000;
/** Share of the plot height kept free below the fastest record, for the current record's label. */
const FLOOR_MARGIN = 0.18;
const MAX_DATE_TICKS = 6;
/** Date ticks keep clear of the axis ends, which carry the first date and "Today". */
const DATE_TICK_MARGIN = 0.08;
/** On a narrow chart a tick needs this much room after the first date, before "Today", and from its neighbour. */
const NARROW_TICK_START = 0.45;
const NARROW_TICK_END = 0.8;
const NARROW_TICK_GAP = 0.22;
/** By record, how far in the first marker sits, in columns. */
const EVEN_INSET = 0.2;

/** By-record date labels group by day while that makes at most this many groups, then by month, then by year. */
const MAX_DATE_GROUPS = 10;
/**
 * Share of the plot one label character takes, with the label's margin, on the narrowest chart
 * of each width the stylesheet tells apart: a phone, a tablet and a desktop.
 */
const LABEL_FITS = [
  { character: 0.031, margin: 0.05 },
  { character: 0.0135, margin: 0.03 },
  { character: 0.0085, margin: 0.02 },
] as const;

/**
 * How the chart spaces its records. `record` gives every record one even step, `close` does the
 * same over the faster times only, and `date` puts each record where it fell on the calendar.
 */
export type RecordChartView = "record" | "close" | "date";

/** Where a record sits in the plot, as fractions of its width (from the left) and height (from the top). */
export interface RecordChartPoint {
  record: RecordEntry;
  /** Where the record was set; by date, undated records are spread over the lead-in in sequence. */
  x: number;
  /** Where its level ends: the next record, or the right edge for the current one. */
  endX: number;
  y: number;
  /** The record's own slice of the axis: its reign by date, its column by record. */
  spanX: number;
  spanWidth: number;
  /** Slower than the close-up range, so drawn on the top edge. */
  clipped: boolean;
  /** Has no recorded date; by date it is drawn in the lead-in, where spacing is sequence and not time. */
  undated: boolean;
}

export type DateTickUnit = "year" | "month" | "day";

/** Consecutive records that share a date label on the by-record axis. */
export interface RecordDateGroup {
  /** The group's first record; its date, or what is known of it, is the label. */
  record: RecordEntry;
  /** How much of the date the label shows; `date` is a day with its year, `unknown` has no date. */
  unit: DateTickUnit | "date" | "unknown";
  x: number;
  width: number;
  align: "start" | "center" | "end";
  /**
   * The narrowest chart the label has room on: 0 a phone, 1 a tablet, 2 a desktop; 3 when it
   * fits nowhere and only the bracket is drawn.
   */
  fit: number;
}

export interface RecordChart {
  /** Records are evenly spaced, one step each, instead of placed by date. */
  even: boolean;
  points: RecordChartPoint[];
  /** Width of the stretch holding the leading records that have no date; 0 without any. */
  leadIn: number;
  timeTicks: { label: string; valueMs: number; y: number }[];
  /** By date only. `crowded` ticks would touch a neighbouring label on a narrow chart, which drops them. */
  dateTicks: { crowded: boolean; timestamp: number; unit: DateTickUnit; x: number }[];
  /** By record only. */
  dateGroups: RecordDateGroup[];
  /** Whether a close-up would show the later records better than the full range does. */
  closeUpAvailable: boolean;
  clippedCount: number;
}

/**
 * Lays the progression out as a step chart: finish times run upward and a record's level holds
 * until the next record. By date, time runs left to right up to `now` and the records without a
 * date come first, evenly spaced in a lead-in, because their order is known and their spacing is
 * not. By record, every record gets a column of the same width and its date becomes a label.
 */
export function createRecordChart(
  history: RecordHistory,
  now: number,
  view: RecordChartView,
): RecordChart {
  const { records } = history;
  const count = records.length;
  const even = view !== "date";
  const firstDatedIndex = records.findIndex((record) => record.timestamp !== null);
  const undatedCount = firstDatedIndex < 0 ? count : firstDatedIndex;
  // By record, a record's column runs from its marker to the next one, so the strip cell and the
  // highlight sit under the level that record held. The inset keeps the first marker off the axis.
  const evenX = (index: number) => (index + EVEN_INSET) / (count + EVEN_INSET);
  const leadIn = even
    ? undatedCount === 0
      ? 0
      : evenX(undatedCount)
    : undatedCount === 0
      ? 0
      : Math.min(0.3, 0.06 + 0.03 * undatedCount);

  const start = records[0]?.at ?? now;
  const end = Math.max(now, records.at(-1)?.at ?? now, start + DAY_MS);
  const toX = (instant: number) => leadIn + (1 - leadIn) * ((instant - start) / (end - start));

  const times = records.map((record) => record.timeMs).sort((left, right) => left - right);
  const fastest = times[0] ?? 0;
  const slowest = times.at(-1) ?? 0;
  const closeUpCeiling = times[Math.floor(0.6 * (times.length - 1))] ?? slowest;
  const closeUpAvailable =
    count >= 6 && closeUpCeiling > fastest && slowest - fastest > 3 * (closeUpCeiling - fastest);
  const ceiling = view === "close" && closeUpAvailable ? closeUpCeiling : slowest;

  const tickValues = niceDurationTicks(fastest, ceiling);
  const step = (tickValues[1] ?? 0) - (tickValues[0] ?? 0);
  const lowest = tickValues[0] ?? fastest;
  const yMax = tickValues.at(-1) ?? ceiling;
  // Keep the fastest level off the bottom edge, with room below it for the end label.
  const yMin = Math.min(lowest, fastest - FLOOR_MARGIN * (yMax - lowest));
  const toY = (timeMs: number) => (yMax - Math.min(timeMs, yMax)) / Math.max(yMax - yMin, 1);

  const xs = records.map((record, index) =>
    even
      ? evenX(index)
      : index < undatedCount
        ? (leadIn * (index + 0.5)) / undatedCount
        : toX(record.at),
  );
  const points = records.map<RecordChartPoint>((record, index) => {
    const x = xs[index] ?? 0;
    const endX = xs[index + 1] ?? 1;
    return {
      clipped: record.timeMs > yMax,
      endX,
      record,
      spanWidth: endX - x,
      spanX: x,
      undated: even ? record.timestamp === null : index < undatedCount,
      x,
      y: toY(record.timeMs),
    };
  });

  let lastRoomyX = -1;
  const dateTicks = even
    ? []
    : createDateTicks(start, end)
        .map((tick) => ({ ...tick, x: toX(tick.timestamp) }))
        .filter((tick) => Math.min(tick.x - leadIn, 1 - tick.x) >= DATE_TICK_MARGIN)
        .map((tick) => {
          const crowded =
            tick.x < NARROW_TICK_START ||
            tick.x > NARROW_TICK_END ||
            tick.x - lastRoomyX < NARROW_TICK_GAP;
          if (!crowded) lastRoomyX = tick.x;
          return { ...tick, crowded };
        });

  return {
    clippedCount: points.filter((point) => point.clipped).length,
    closeUpAvailable,
    dateGroups: even ? createDateGroups(records, evenX) : [],
    dateTicks,
    even,
    leadIn,
    points,
    timeTicks: tickValues.map((valueMs) => ({
      label: formatDurationTick(valueMs, step),
      valueMs,
      y: toY(valueMs),
    })),
  };
}

/** The record a horizontal position belongs to: the last one set at or before it. */
export function recordIndexAtX(chart: RecordChart, x: number): number {
  let index = 0;
  chart.points.forEach((point, pointIndex) => {
    if (point.x <= x) index = pointIndex;
  });
  return index;
}

/**
 * The step for one record in a 0-100 box: down (or up) from the previous record's level at the
 * moment it was set, then level until it is replaced.
 */
export function recordStepPath(point: RecordChartPoint, previous: RecordChartPoint | undefined) {
  const x = round(point.x * 100);
  const y = round(point.y * 100);
  const endX = round(point.endX * 100);
  return previous ? `M${x},${round(previous.y * 100)}V${y}H${endX}` : `M${x},${y}H${endX}`;
}

/**
 * Date labels for evenly spaced records: neighbours set on the same day share one label under a
 * bracket, which is how five records on one day read as that. A history with too many days for
 * that groups by month, then by year; the exact date stays in the tooltip and the ledger.
 */
function createDateGroups(
  records: readonly RecordEntry[],
  evenX: (index: number) => number,
): RecordDateGroup[] {
  const keyLengths = { day: 10, month: 7, year: 4 } as const;
  const keyOf = (record: RecordEntry, unit: DateTickUnit) =>
    record.dayKey === null
      ? `unknown-${record.setBefore}`
      : record.dayKey.slice(0, keyLengths[unit]);
  const runsOf = (unit: DateTickUnit) => {
    const runs: { from: number; size: number }[] = [];
    records.forEach((record, index) => {
      const previous = records[index - 1];
      const run = runs.at(-1);
      if (run && previous && keyOf(previous, unit) === keyOf(record, unit)) run.size += 1;
      else runs.push({ from: index, size: 1 });
    });
    return runs;
  };

  const unit =
    (["day", "month"] as const).find((candidate) => runsOf(candidate).length <= MAX_DATE_GROUPS) ??
    "year";
  const dayKeys = records.flatMap((record) => record.dayKey ?? []);
  const spansYears = dayKeys[0]?.slice(0, 4) !== dayKeys.at(-1)?.slice(0, 4);
  const labelUnit = unit === "day" && spansYears ? "date" : unit;
  const labelLengths = { date: 12, day: 6, month: 8, unknown: 15, year: 4 } as const;

  const groups = runsOf(unit).flatMap<RecordDateGroup>((run) => {
    const record = records[run.from];
    if (!record) return [];
    return {
      align: "center",
      fit: LABEL_FITS.length,
      record,
      unit: record.dayKey === null ? "unknown" : labelUnit,
      width: evenX(run.from + run.size) - evenX(run.from),
      x: evenX(run.from),
    };
  });

  // The ends are labelled first, so a history always shows where it starts and where it stands.
  const byPriority = [...new Set([0, groups.length - 1, ...groups.keys()])];
  const extent = (group: RecordDateGroup, size: (typeof LABEL_FITS)[number]) => {
    const need = labelLengths[group.unit] * size.character + size.margin;
    const from =
      group.align === "start"
        ? group.x
        : group.align === "end"
          ? group.x + group.width - need
          : group.x + (group.width - need) / 2;
    return { from, to: from + need };
  };
  for (const group of groups) {
    const { from, to } = extent(group, LABEL_FITS[0]);
    group.align = from < 0 ? "start" : to > 1 ? "end" : "center";
  }
  // A label that fits a narrow chart keeps its place on a wider one, where more join it.
  LABEL_FITS.forEach((size, fit) => {
    const placed = groups.filter((group) => group.fit < fit).map((group) => extent(group, size));
    for (const index of byPriority) {
      const group = groups[index];
      if (!group || group.fit < fit) continue;
      const span = extent(group, size);
      if (placed.some((other) => span.from < other.to && other.from < span.to)) continue;
      placed.push(span);
      group.fit = fit;
    }
  });
  return groups;
}

/** At most six calendar ticks in UTC: years for a long history, then months, then days. */
function createDateTicks(start: number, end: number): { timestamp: number; unit: DateTickUnit }[] {
  const span = end - start;
  const first = new Date(start);
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth();
  const unit: DateTickUnit = span >= 730 * DAY_MS ? "year" : span >= 60 * DAY_MS ? "month" : "day";
  const count =
    unit === "year"
      ? span / (365.25 * DAY_MS)
      : unit === "month"
        ? span / (30.44 * DAY_MS)
        : span / DAY_MS;
  const stride = Math.max(1, Math.ceil(count / MAX_DATE_TICKS));
  const ticks: { timestamp: number; unit: DateTickUnit }[] = [];

  for (let index = 1; ticks.length <= MAX_DATE_TICKS + 1; index += 1) {
    const timestamp =
      unit === "year"
        ? Date.UTC(year + index * stride, 0, 1)
        : unit === "month"
          ? Date.UTC(year, month + index * stride, 1)
          : Date.UTC(year, month, first.getUTCDate() + index * stride);
    if (timestamp > end) break;
    ticks.push({ timestamp, unit });
  }
  return ticks;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
