import { Crown } from "lucide-react";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { SegmentedControl } from "../../components/ui";
import { formatRunTime } from "./mapDetailModel";
import {
  createRecordChart,
  recordIndexAtX,
  recordStepPath,
  type RecordChartPoint,
  type RecordChartView,
  type RecordDateGroup,
} from "./recordChartLayout";
import {
  createRecordClock,
  describeLead,
  describeRecordChange,
  describeStanding,
  describeUnknownDate,
  formatRecordDate,
  formatRecordMoment,
  formatSpan,
  formatSpanCompact,
  formatTimeDelta,
  wonOffTime,
  type RecordClock,
  type RecordEntry,
  type RecordHistory,
  type RecordHolder,
  type RecordLead,
} from "./recordHistoryModel";

/** Above this many records the markers shrink so neighbours stay apart. */
const DENSE_RECORD_COUNT = 24;
/** How close, in pixels, the pointer must be to a marker to pick it over the standing record. */
const MARKER_REACH = 16;
/** Column counts the stylesheet sizes the by-record labels for; more columns carry no labels. */
const STEP_DENSITIES = [5, 9, 14, 24];

/** The by-date axis ticks are UTC midnights, so they are labelled in UTC. */
const utcClock = createRecordClock("UTC");

type HolderHighlight = number | "others" | null;

/**
 * The record as a step line: level while a record stands, a drop (or a rise, for a record won on
 * nade jumps or loads) where it is replaced. It is drawn one even step per record, or over
 * calendar time up to today; it opens by record when the dates would pile the markers up. Every
 * record is a focusable marker, and the ledger table carries the same data as text.
 */
export function RecordHistoryChart({
  activeKey,
  clock,
  history,
  label,
  now,
  onActiveChange,
  onSelect,
  selectedKey,
}: {
  /** The record under the pointer or focus, here or in the ledger. */
  activeKey: string | null;
  clock: RecordClock;
  history: RecordHistory;
  label: string;
  now: number;
  onActiveChange: (key: string | null) => void;
  onSelect: (key: string | null) => void;
  selectedKey: string | null;
}) {
  const helpId = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const [wantedView, setChosenView] = useState<RecordChartView>("date");
  const [highlight, setHighlight] = useState<HolderHighlight>(null);
  const chart = useMemo(
    () => createRecordChart(history, now, wantedView),
    [history, now, wantedView],
  );
  // A close-up chosen on another FPS may not exist on this one.
  const view = wantedView === "close" && !chart.closeUpAvailable ? "record" : wantedView;
  const { even, points } = chart;
  const { holders, summary } = history;
  const coloredHolders = holders.filter((holder) => holder.slot !== null);
  const otherHolderCount = holders.length - coloredHolders.length;
  const shown = points.find((point) => point.record.key === (activeKey ?? selectedKey)) ?? null;
  const current = points.at(-1);
  const tabStopKey = selectedKey ?? current?.record.key;
  const hasOtherReasons = points.some(({ record }) => wonOffTime(record));
  const hasUndated = points.some((point) => point.undated);
  // Neither "longest" says anything until there is something to compare it with.
  const longestStanding = points.length > 2 ? summary?.longestStanding : undefined;
  const longestLead = history.leads.length > 1 ? summary?.longestLead : undefined;
  const longestLeadFrom = points.find((point) => point.record === longestLead?.records[0]);
  const longestLeadTo = points.find((point) => point.record === longestLead?.records.at(-1));
  const longestLeadWidth =
    longestLeadFrom && longestLeadTo
      ? longestLeadTo.spanX + longestLeadTo.spanWidth - longestLeadFrom.spanX
      : 0;
  const isDimmed = (holder: RecordHolder) =>
    highlight !== null &&
    (highlight === "others" ? holder.slot !== null : holder.playerId !== highlight);

  // Markers take no pointer events, so overlapping ones can be told apart: the pointer picks the
  // nearest marker within reach, else the record whose column or reign it is over. A marker is
  // only ever the event target when the keyboard activates it.
  const recordKeyAt = (event: MouseEvent<HTMLDivElement>) => {
    const marker =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-record]") : null;
    if (marker?.dataset.record) return marker.dataset.record;
    const bounds = plotRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width === 0) return null;
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    let nearest = recordIndexAtX(chart, x / bounds.width);
    let reach = MARKER_REACH;
    points.forEach((point, index) => {
      const distance = Math.hypot(point.x * bounds.width - x, point.y * bounds.height - y);
      if (distance <= reach) {
        nearest = index;
        reach = distance;
      }
    });
    return points[nearest]?.record.key ?? null;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const markers = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-record]"),
    );
    const index = markers.findIndex((marker) => marker === event.target);
    if (index < 0) return;
    if (event.key === "Escape") {
      onSelect(null);
      return;
    }
    const target =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? index + 1
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? markers.length - 1
              : null;
    if (target === null) return;
    event.preventDefault();
    markers[Math.min(markers.length - 1, Math.max(0, target))]?.focus();
  };

  return (
    <div
      className="cjs-record-chart"
      data-dense={points.length > DENSE_RECORD_COUNT || undefined}
      data-steps={even ? STEP_DENSITIES.find((density) => points.length <= density) : undefined}
    >
      <div className="cjs-record-chart__legend">
        <ul aria-label="Record holders">
          {coloredHolders.map((holder) => (
            <li key={holder.playerId}>
              <button
                type="button"
                aria-pressed={highlight === holder.playerId}
                data-holder={holder.slot ?? undefined}
                onClick={() =>
                  setHighlight((value) => (value === holder.playerId ? null : holder.playerId))
                }
              >
                <i aria-hidden="true" />
                {/* Plain, so the series colour is the only colour the chip carries. */}
                <b>{holder.label}</b>
                <span>{holderTally(holder)}</span>
              </button>
            </li>
          ))}
          {otherHolderCount > 0 && (
            <li>
              <button
                type="button"
                aria-pressed={highlight === "others"}
                data-holder=""
                onClick={() => setHighlight((value) => (value === "others" ? null : "others"))}
              >
                <i aria-hidden="true" />
                <b>
                  {otherHolderCount === 1 ? "1 other holder" : `${otherHolderCount} other holders`}
                </b>
              </button>
            </li>
          )}
        </ul>
        {points.length > 1 && (
          <SegmentedControl
            ariaLabel="Chart view"
            onChange={setChosenView}
            options={[
              { label: "By record", value: "record" as const },
              ...(chart.closeUpAvailable ? [{ label: "Close-up", value: "close" as const }] : []),
              { label: "By date", value: "date" as const },
            ]}
            value={view}
          />
        )}
      </div>

      {/* The record under the pointer or focus is read out here, in the help text's place, so
          nothing covers the chart. Both share one cell: the taller sets the height, so the plot
          below never moves. */}
      <div className="cjs-record-chart__info">
        {shown && (
          <ChartReadout
            clock={clock}
            count={points.length}
            longestLead={longestLead}
            longestStanding={longestStanding}
            next={points[shown.record.sequence]}
            point={shown}
            summary={summary}
          />
        )}
        <p className="cjs-record-chart__help" data-covered={shown ? "" : undefined} id={helpId}>
          {even
            ? "One even step per record, oldest on the left; lower is faster. The strip shows how long each run stood as the record, joined where one holder kept the lead."
            : "Lower is faster. The line stays level while a record stands and steps where it is beaten. The strip shows who led, one bar per unbroken lead."}
          {hasOtherReasons &&
            " Hollow markers took the record with fewer nade jumps or loads, not a faster time."}
          {hasUndated &&
            (even
              ? " Dashed steps have no recorded date."
              : " Dashed steps have no recorded date and are shown in order.")}
          {chart.clippedCount > 0 &&
            ` ${chart.clippedCount} slower ${chart.clippedCount === 1 ? "record sits" : "records sit"} on the top edge.`}
          <span className="cjs-visually-hidden">
            {" "}
            Use the arrow keys to move between records and Enter to pin one. The record ledger below
            lists the same data as a table.
          </span>
        </p>
      </div>

      <div
        className="cjs-record-chart__frame"
        data-even={even || undefined}
        role="group"
        aria-label={label}
        aria-describedby={helpId}
      >
        <div className="cjs-record-chart__times" aria-hidden="true">
          {chart.timeTicks.map((tick) => (
            <span key={tick.valueMs} style={position({ y: tick.y })}>
              {tick.label}
            </span>
          ))}
        </div>

        <div
          className="cjs-record-chart__stage"
          role="presentation"
          onClick={(event) => {
            const key = recordKeyAt(event);
            if (key) onSelect(key === selectedKey ? null : key);
          }}
          onKeyDown={handleKeyDown}
          onPointerLeave={() => onActiveChange(null)}
          onPointerMove={(event) => onActiveChange(recordKeyAt(event))}
        >
          <div className="cjs-record-chart__plot" ref={plotRef}>
            {chart.leadIn > 0 && (
              <span
                className="cjs-record-chart__lead-in"
                style={{ width: `${chart.leadIn * 100}%` }}
              />
            )}
            {chart.timeTicks.map((tick) => (
              <span
                className="cjs-record-chart__grid-line"
                key={tick.valueMs}
                style={position({ y: tick.y })}
              />
            ))}
            {shown && (
              <span
                className="cjs-record-chart__band"
                data-holder={shown.record.holder.slot ?? ""}
                style={position({ width: shown.spanWidth, x: shown.spanX })}
              />
            )}
            <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
              {points.map((point, index) => (
                <path
                  d={recordStepPath(point, points[index - 1])}
                  data-dashed={point.undated || undefined}
                  data-dim={isDimmed(point.record.holder) || undefined}
                  data-holder={point.record.holder.slot ?? ""}
                  key={point.record.key}
                />
              ))}
            </svg>
            <ChartNotes
              even={even}
              history={history}
              longestStanding={longestStanding}
              points={points}
            />
            {points.map((point) => {
              const { record } = point;
              return (
                <button
                  aria-label={markerLabel(record, history.records, clock)}
                  aria-pressed={record.key === selectedKey}
                  className="cjs-record-chart__marker"
                  data-active={point === shown || undefined}
                  data-clipped={point.clipped || undefined}
                  data-current={record.isCurrent || undefined}
                  data-dim={isDimmed(record.holder) || undefined}
                  data-holder={record.holder.slot ?? ""}
                  data-hollow={wonOffTime(record) || undefined}
                  data-record={record.key}
                  key={record.key}
                  onBlur={() => onActiveChange(null)}
                  onFocus={() => onActiveChange(record.key)}
                  style={position(point)}
                  tabIndex={record.key === tabStopKey ? 0 : -1}
                  type="button"
                />
              );
            })}
          </div>

          <span className="cjs-record-chart__strip-label" aria-hidden="true">
            {even ? "Stood" : "Lead"}
          </span>
          <div className="cjs-record-chart__strip" aria-hidden="true">
            {points.map((point) => (
              <span
                data-active={point === shown || undefined}
                data-dashed={point.undated || undefined}
                data-dim={isDimmed(point.record.holder) || undefined}
                data-holder={point.record.holder.slot ?? ""}
                data-lead-end={point.record === point.record.lead.records.at(-1) || undefined}
                data-lead-start={point.record === point.record.lead.records[0] || undefined}
                data-longest={point.record === longestStanding || undefined}
                key={point.record.key}
                style={position({ width: point.spanWidth, x: point.spanX })}
              >
                {even && (
                  <b>
                    {formatSpanCompact(point.record.stoodMs)}
                    {point.record.isCurrent && point.record.stoodMs !== null && "+"}
                  </b>
                )}
              </span>
            ))}
          </div>
          {longestLead && longestLeadFrom && longestLeadWidth >= 0.2 && (
            <span
              aria-hidden="true"
              className="cjs-record-chart__lead-note"
              data-current={longestLead.isCurrent || undefined}
              data-holder={longestLead.holder.slot ?? ""}
              style={position({ width: longestLeadWidth, x: longestLeadFrom.spanX })}
            >
              <span>
                <Crown size={12} />
                Longest lead · {formatSpan(longestLead.durationMs ?? 0)}
                {longestLead.isCurrent && " so far"}
              </span>
            </span>
          )}
        </div>

        {even ? (
          <div className="cjs-record-chart__dates" aria-hidden="true">
            {chart.dateGroups.map((group) => (
              <span
                data-align={group.align}
                data-fit={group.fit}
                data-group=""
                key={group.record.key}
                style={position({ width: group.width, x: group.x })}
              >
                {group.fit < 3 && <span>{dateGroupLabel(group, clock)}</span>}
              </span>
            ))}
          </div>
        ) : (
          <div className="cjs-record-chart__dates" aria-hidden="true">
            <span data-edge="start">{points[0] && formatRecordDate(points[0].record, clock)}</span>
            {chart.dateTicks.map((tick) => (
              <span
                data-crowded={tick.crowded || undefined}
                data-tick=""
                key={tick.timestamp}
                style={position({ x: tick.x })}
              >
                {utcClock.short(tick.timestamp, tick.unit)}
              </span>
            ))}
            <span data-edge="end">Today</span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Direct labels for what the chart is read for: the current record, the biggest drop and, by
 * date, the run that stood longest (by record the strip marks it). By record there is room to
 * label every step with its time; everything else is on hover.
 */
function ChartNotes({
  even,
  history,
  longestStanding,
  points,
}: {
  even: boolean;
  history: RecordHistory;
  longestStanding: RecordEntry | null | undefined;
  points: readonly RecordChartPoint[];
}) {
  const { summary } = history;
  if (!summary) return null;
  const pointOf = (key: string | undefined) => points.find((point) => point.record.key === key);
  const current = pointOf(summary.current.key);
  const longest = pointOf(longestStanding?.key);
  const drop = pointOf(summary.biggestTimeGain?.key);
  const beforeDrop = drop ? points[drop.record.sequence - 2] : undefined;
  // By record the right of a drop holds the step's own label; by date the left of a late one does.
  const dropOnLeft = even || (drop?.x ?? 0) > 0.7;
  const showsDrop =
    drop &&
    beforeDrop &&
    (even || !drop.undated) &&
    !beforeDrop.clipped &&
    beforeDrop.y < drop.y - 0.12 &&
    !(!even && dropOnLeft && beforeDrop === longest);

  return (
    <>
      {even &&
        points.map(
          (point) =>
            point !== current &&
            !point.clipped && (
              <span
                className="cjs-record-chart__note"
                data-kind="step"
                key={point.record.key}
                style={position(point)}
              >
                {formatRunTime(point.record.run)}
              </span>
            ),
        )}
      {showsDrop && (
        <span
          className="cjs-record-chart__note"
          data-kind="drop"
          data-side={dropOnLeft ? "start" : "end"}
          style={position({ x: drop.x, y: (drop.y + beforeDrop.y) / 2 })}
        >
          −{formatTimeDelta(drop.record.timeDeltaMs ?? 0)}
        </span>
      )}
      {!even &&
        longest &&
        longest !== current &&
        !longest.clipped &&
        longest.endX - longest.x >= 0.22 && (
          <span
            className="cjs-record-chart__note"
            data-kind="reign"
            style={position({ x: (longest.x + longest.endX) / 2, y: longest.y })}
          >
            Stood longest · {formatSpan(longest.record.stoodMs ?? 0)}
          </span>
        )}
      {current && (
        <span className="cjs-record-chart__note" data-kind="current" style={position(current)}>
          <strong>{formatRunTime(current.record.run)}</strong>{" "}
          {!even && longest === current ? "current · stood longest" : "current"}
        </span>
      )}
    </>
  );
}

function ChartReadout({
  clock,
  count,
  longestLead,
  longestStanding,
  next,
  point,
  summary,
}: {
  clock: RecordClock;
  count: number;
  longestLead: RecordLead | null | undefined;
  longestStanding: RecordEntry | null | undefined;
  next: RecordChartPoint | undefined;
  point: RecordChartPoint;
  summary: RecordHistory["summary"];
}) {
  const { record } = point;
  const change = describeRecordChange(record);
  return (
    <p aria-hidden="true" className="cjs-record-chart__readout">
      <strong>{formatRunTime(record.run)}</strong>
      <span data-holder={record.holder.slot ?? ""}>
        <i />
        {record.holder.label}
      </span>
      <span>
        Record {record.sequence} of {count} · {formatRecordMoment(record, clock)}
      </span>
      <span>
        {change.headline}
        {change.detail && ` · ${change.detail}`}
        {count > 2 && record === summary?.biggestTimeGain && " · biggest drop"}
      </span>
      <span>
        Stood: {describeStanding(record, next?.record, clock)}
        {record === longestStanding && " · stood longest"}
      </span>
      {(record.lead.records.length > 1 || record.lead === longestLead) && (
        <span>
          Holder&apos;s lead: {describeLead(record.lead)}
          {record.lead === longestLead && " · longest lead"}
        </span>
      )}
    </p>
  );
}

/** Everything the readout shows for a record, as the marker's accessible name. */
function markerLabel(
  record: RecordEntry,
  records: readonly RecordEntry[],
  clock: RecordClock,
): string {
  const change = describeRecordChange(record);
  return [
    `Record ${record.sequence} of ${records.length}: ${record.holder.label}, ${formatRunTime(record.run)}, ${formatRecordMoment(record, clock)}.`,
    `${change.headline}${change.detail ? `, ${change.detail}` : ""}.`,
    `Stood: ${describeStanding(record, records[record.sequence], clock)}.`,
    ...(record.lead.records.length > 1 ? [`Holder's lead: ${describeLead(record.lead)}.`] : []),
  ].join(" ");
}

function dateGroupLabel(group: RecordDateGroup, clock: RecordClock): string {
  const { record, unit } = group;
  if (record.timestamp === null || unit === "unknown") return describeUnknownDate(record) ?? "";
  return unit === "date" ? clock.date(record.timestamp) : clock.short(record.timestamp, unit);
}

function holderTally(holder: RecordHolder): string {
  const records = holder.recordCount === 1 ? "1 record" : `${holder.recordCount} records`;
  if (holder.ledMs <= 0) return records;
  const leads = holder.leadCount > 1 ? ` over ${holder.leadCount} leads` : "";
  return `${records} · led ${formatSpan(holder.ledMs)}${leads}`;
}

/** Plot fractions as the percentages the stylesheet positions with. */
function position(at: { width?: number; x?: number; y?: number }): CSSProperties {
  return {
    ...(at.x !== undefined && { "--cjs-record-x": `${at.x * 100}%` }),
    ...(at.y !== undefined && { "--cjs-record-y": `${at.y * 100}%` }),
    ...(at.width !== undefined && { "--cjs-record-width": `${at.width * 100}%` }),
  } as CSSProperties;
}
