import {
  ChartLine,
  ChartNoAxesCombined,
  Crown,
  Hourglass,
  ListChecks,
  RefreshCw,
} from "lucide-react";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { ReplayLink } from "../../components/ReplayLink";
import {
  Badge,
  Button,
  CodPlayerName,
  DataTable,
  ErrorState,
  Link,
  SegmentedControl,
  Skeleton,
  VisuallyHidden,
  type DataTableColumn,
} from "../../components/ui";
import type { TopRun } from "../../lib/api";
import { hasMapModels } from "../../lib/mapModels";
import { playerDetailPath, playerRouteRunsPath, type SourceId } from "../../lib/routing";
import { formatRunDurationMs } from "../../lib/runDuration";
import { formatRunTime } from "./mapDetailModel";
import { RecordHistoryChart } from "./RecordHistoryChart";
import {
  createRecordClock,
  createRecordHistory,
  describeLead,
  describeRecordChange,
  describeStanding,
  formatRecordDate,
  formatRecordMoment,
  formatRecordTimeOfDay,
  formatSpan,
  formatShare,
  formatTimeDelta,
  wonOffTime,
  type RecordClock,
  type RecordEntry,
  type RecordHistorySummary,
} from "./recordHistoryModel";
import type { RecordHistoryRequest } from "./useMapDetail";
import "./recordHistory.css";

/** Rows shown before "Show all": a long history must not bury the rest of the page. */
const COLLAPSED_ROW_COUNT = 12;
const numberFormatter = new Intl.NumberFormat();
const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The route's record progression: summary, step chart and ledger, for the page's route and FPS.
 * The page renders the heading and loads this lazily.
 */
export function MapRecordHistory({
  fpsLabel,
  locale,
  mapName,
  request,
  source,
  timeZone = browserTimeZone,
}: {
  fpsLabel: string;
  /** Dates are shown in the viewer's locale and time zone; both can be fixed for tests. */
  locale?: string;
  mapName: string;
  request: RecordHistoryRequest;
  source: SourceId;
  timeZone?: string;
}) {
  const scope = `${fpsLabel} on ${mapName}`;
  const clock = useMemo(() => createRecordClock(timeZone, locale), [locale, timeZone]);

  return (
    <>
      {request.status === "loading" && (
        <div className="cjs-record-history" role="status" aria-live="polite">
          <VisuallyHidden>Loading record history</VisuallyHidden>
          <div className="cjs-record-history__stats">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton height="4.5rem" key={index} />
            ))}
          </div>
          <Skeleton height="22rem" variant="card" />
          <Skeleton height="10rem" variant="card" />
        </div>
      )}
      {request.status === "error" && (
        <ErrorState
          title={`Record history could not be loaded for ${scope}`}
          description={request.error ?? "The record history request failed."}
          retryLabel="Retry record history"
          onRetry={request.reload}
        />
      )}
      {request.status === "syncing" && (
        <div className="cjs-record-history__notice" role="status">
          <Hourglass aria-hidden="true" size={18} />
          <p>
            Record history is still syncing for this data source. It will appear here once the run
            history has been read.
          </p>
          <Button onClick={request.reload} size="small" variant="secondary">
            <RefreshCw aria-hidden="true" size={14} />
            Check again
          </Button>
        </div>
      )}
      {(request.status === "idle" || (request.status === "success" && !request.runs?.length)) && (
        <p className="cjs-map-detail__note" role="status">
          No record has been set at {scope} yet.
        </p>
      )}
      {request.status === "success" && request.runs && request.runs.length > 0 && (
        <RecordHistory
          clock={clock}
          now={request.fetchedAt}
          runs={request.runs}
          scope={scope}
          source={source}
        />
      )}
    </>
  );
}

function RecordHistory({
  clock,
  now,
  runs,
  scope,
  source,
}: {
  clock: RecordClock;
  now: number;
  runs: readonly TopRun[];
  scope: string;
  source: SourceId;
}) {
  const history = useMemo(() => createRecordHistory(runs, now, clock), [clock, now, runs]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [newestFirst, setNewestFirst] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const { records, summary } = history;

  if (!summary) {
    return (
      <p className="cjs-map-detail__note" role="status">
        The recorded runs at {scope} have no readable finish time.
      </p>
    );
  }

  const ordered = newestFirst ? [...records].reverse() : records;
  const collapsed = ordered.slice(0, COLLAPSED_ROW_COUNT);
  // A record pinned on the chart must be in the table, so pinning one past the fold opens it.
  const showsAll =
    expanded || (selectedKey !== null && !collapsed.some((record) => record.key === selectedKey));
  const selected = records.find((record) => record.key === selectedKey);
  const togglePin = (key: string) => setSelectedKey((value) => (value === key ? null : key));
  // Neither "longest" nor "biggest" says anything until there is something to compare it with.
  const marksExtremes = records.length > 2;
  const longestLead = history.leads.length > 1 ? summary.longestLead : null;
  const rows = showsAll ? ordered : collapsed;
  // Neighbouring rows of one lead are joined on the rail, and the first of them names the lead.
  const rowIndex = new Map(rows.map((record, index) => [record.key, index]));
  const joins = (record: RecordEntry, offset: -1 | 1) =>
    rows[(rowIndex.get(record.key) ?? 0) + offset]?.lead === record.lead;
  const showsReplays = source === "j4l" && hasMapModels();
  const holderName = (record: RecordEntry) => <HolderName record={record} source={source} />;

  // The pin button is the keyboard control; the row is a larger pointer target for it.
  const pinFromRow = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element) || event.target.closest("a, button")) return;
    if (window.getSelection()?.toString()) return;
    const key = rowRecordKey(event.target);
    if (key) togglePin(key);
  };

  const columns: DataTableColumn<RecordEntry>[] = [
    {
      id: "record",
      header: "#",
      cardLabel: "Record",
      cell: (record) => (
        <button
          aria-pressed={record.key === selectedKey}
          className="cjs-record-history__pick"
          data-active={record.key === activeKey || undefined}
          data-holder={record.holder.slot ?? ""}
          data-hollow={wonOffTime(record) || undefined}
          data-join-down={joins(record, 1) || undefined}
          data-join-up={joins(record, -1) || undefined}
          data-record={record.key}
          onClick={() => togglePin(record.key)}
          title="Pin on the chart"
          type="button"
        >
          <i aria-hidden="true" />
          <VisuallyHidden>Record </VisuallyHidden>
          <span>{record.sequence}</span>
          <VisuallyHidden>, pin on the chart</VisuallyHidden>
        </button>
      ),
    },
    {
      id: "date",
      header: "Date",
      priority: "primary",
      cell: (record) => {
        const timeOfDay = formatRecordTimeOfDay(record, clock);
        return (
          <span className="cjs-record-history__date">
            {formatRecordDate(record, clock)}
            {timeOfDay && <small>{timeOfDay}</small>}
          </span>
        );
      },
    },
    {
      id: "holder",
      header: "Holder",
      priority: "primary",
      cell: (record) => {
        const { lead } = record;
        const namesLead = !joins(record, -1) && (lead.records.length > 1 || lead === longestLead);
        return (
          <span className="cjs-record-history__holder">
            {holderName(record)}
            {namesLead && (
              <small data-longest={lead === longestLead || undefined}>
                {lead === longestLead && <Crown aria-hidden="true" size={12} />}
                {lead === longestLead ? "Longest lead: " : "Lead: "}
                {describeLead(lead)}
              </small>
            )}
          </span>
        );
      },
    },
    {
      id: "time",
      header: "Time",
      align: "end",
      cell: (record) => <strong>{formatRunTime(record.run)}</strong>,
    },
    {
      id: "change",
      header: "Change",
      cell: (record) => {
        const change = describeRecordChange(record);
        return (
          <span className="cjs-record-history__facts" data-reason={record.reason}>
            {change.headline}
            {change.detail && <small>{change.detail}</small>}
            {record === summary.biggestTimeGain && marksExtremes && <Badge>Biggest drop</Badge>}
          </span>
        );
      },
    },
    {
      id: "nadejumps",
      header: "Nades",
      align: "end",
      cell: (record) => {
        const nadeJumps = record.run.nadejumps ?? 0;
        return (
          <>
            {numberFormatter.format(nadeJumps)}
            <span className="cjs-record-history__compact">
              {" "}
              {nadeJumps === 1 ? "nade" : "nades"}
            </span>
          </>
        );
      },
    },
    {
      id: "stood",
      header: "Stood for",
      cell: (record) => (
        <span className="cjs-record-history__facts">
          <Hourglass aria-hidden="true" className="cjs-record-history__compact" size={12} />
          {describeStanding(record, records[record.sequence], clock)}
          {record.isCurrent && <Badge tone="success">Current</Badge>}
          {record === summary.longestStanding && marksExtremes && <Badge>Stood longest</Badge>}
        </span>
      ),
    },
    ...(showsReplays || records.some((record) => record.holder.hasProfile)
      ? [
          {
            id: "links",
            header: "Runs",
            cell: (record: RecordEntry) => (
              <span className="cjs-record-history__links">
                <ReplayLink
                  label={`Watch ${record.holder.label}'s record replay, ${formatRunTime(record.run)}`}
                  runId={record.run.run_id}
                  source={source}
                />
                {record.holder.hasProfile && (
                  <Link
                    aria-label={`All runs by ${record.holder.label} at ${scope}`}
                    href={playerRouteRunsPath(record.holder.playerId, {
                      checkpointId: record.run.cpid,
                      fps: record.run.fps,
                      source,
                    })}
                    title={`Every run ${record.holder.label} finished here`}
                    variant="standalone"
                  >
                    <ChartLine aria-hidden="true" size={14} />
                    <span>All runs</span>
                  </Link>
                )}
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="cjs-record-history">
      <RecordSummary clock={clock} holderName={holderName} summary={summary} />

      <section
        className="cjs-record-history__block cjs-record-history__block--panel"
        aria-labelledby="map-record-chart-heading"
      >
        <BlockHeading icon={<ChartNoAxesCombined size={19} />} id="map-record-chart-heading">
          Record progression
        </BlockHeading>
        <RecordHistoryChart
          activeKey={activeKey}
          clock={clock}
          history={history}
          label={`Record progression at ${scope}: ${plural(summary.recordCount, "record")} by ${plural(summary.holderCount, "holder")}`}
          now={now}
          onActiveChange={setActiveKey}
          onSelect={setSelectedKey}
          selectedKey={selectedKey}
        />
      </section>

      <section className="cjs-record-history__block" aria-labelledby="map-record-ledger-heading">
        <div className="cjs-record-history__ledger-heading">
          <BlockHeading
            icon={<ListChecks size={19} />}
            id="map-record-ledger-heading"
            note="Every record on this route; the text alternative to the chart."
          >
            Record ledger
          </BlockHeading>
          {records.length > 1 && (
            <SegmentedControl
              ariaLabel="Ledger order"
              onChange={(value) => setNewestFirst(value === "newest")}
              options={[
                { label: "Newest first", value: "newest" },
                { label: "Oldest first", value: "oldest" },
              ]}
              value={newestFirst ? "newest" : "oldest"}
            />
          )}
        </div>
        <div
          className="cjs-record-history__ledger"
          data-nades={records.some((record) => (record.run.nadejumps ?? 0) > 0) || undefined}
          onClick={pinFromRow}
          onPointerLeave={() => setActiveKey(null)}
          onPointerOver={(event) => setActiveKey(rowRecordKey(event.target))}
          role="presentation"
        >
          <DataTable
            caption={`Records at ${scope}, ${newestFirst ? "newest" : "oldest"} first`}
            columns={columns}
            getRowKey={(record) => record.key}
            getRowLabel={(record) =>
              `Record ${record.sequence}, ${record.holder.label}, ${formatRunTime(record.run)}`
            }
            rows={rows}
          />
        </div>
        {ordered.length > COLLAPSED_ROW_COUNT && (
          <Button
            aria-expanded={showsAll}
            className="cjs-record-history__more"
            onClick={() => {
              setExpanded(!showsAll);
              if (showsAll) setSelectedKey(null);
            }}
            size="small"
            variant="secondary"
          >
            {showsAll
              ? `Show the first ${COLLAPSED_ROW_COUNT}`
              : `Show all ${ordered.length} records`}
          </Button>
        )}
        {history.skippedCount > 0 && (
          <p className="cjs-map-detail__note">
            {plural(history.skippedCount, "run")} without a readable finish time{" "}
            {history.skippedCount === 1 ? "is" : "are"} not shown.
          </p>
        )}
      </section>

      <VisuallyHidden aria-live="polite">
        {selected &&
          `Record ${selected.sequence} of ${records.length} pinned: ${selected.holder.label}, ${formatRunTime(selected.run)}, ${formatRecordMoment(selected, clock)}.`}
      </VisuallyHidden>
    </div>
  );
}

/**
 * Four tiles. The run that stood longest, the longest lead and the biggest improvement are marked
 * on the chart and the ledger instead.
 */
function RecordSummary({
  clock,
  holderName,
  summary,
}: {
  clock: RecordClock;
  holderName: (record: RecordEntry) => ReactNode;
  summary: RecordHistorySummary;
}) {
  const { current, first, nadeJumpsSaved, timeChangeMs } = summary;
  const { lead } = current;
  // The holder's lead is older than the current run when they last beat their own record.
  const leadStart = lead.records.length > 1 ? lead.records[0] : undefined;
  const fewerNadeJumps = nadeJumpsSaved > 0 ? `${plural(nadeJumpsSaved, "fewer nade jump")}` : "";

  return (
    <dl className="cjs-record-history__stats" aria-label="Record history summary">
      <Stat hero label="Current record" value={formatRunTime(current.run)}>
        by {holderName(current)}
        {leadStart && lead.durationMs !== null && (
          <span>
            Holder has led {formatSpan(lead.durationMs)}, since {formatRecordDate(leadStart, clock)}
          </span>
        )}
      </Stat>
      <Stat
        label="This run has stood"
        value={current.stoodMs === null ? "Unknown" : formatSpan(current.stoodMs)}
      >
        {current.timestamp === null ? "set " : "since "}
        {formatRecordDate(current, clock)}
      </Stat>
      <Stat label="Records" value={numberFormatter.format(summary.recordCount)}>
        {plural(summary.holderCount, "holder")}, first {formatRecordDate(first, clock)}
      </Stat>
      {summary.recordCount > 1 &&
        (timeChangeMs < 0 ? (
          <Stat label="Total improvement" value={`−${formatTimeDelta(timeChangeMs)}`}>
            {formatShare(summary.timeChangeRatio)} off {formatRunDurationMs(first.timeMs)}
            {fewerNadeJumps && `, ${fewerNadeJumps}`}
          </Stat>
        ) : (
          <Stat
            label="Time against the first record"
            value={timeChangeMs === 0 ? "Same time" : `+${formatTimeDelta(timeChangeMs)}`}
          >
            {fewerNadeJumps ? `with ${fewerNadeJumps}` : "won on loads, not on time"}
          </Stat>
        ))}
    </dl>
  );
}

function Stat({
  children,
  hero,
  label,
  value,
}: {
  children: ReactNode;
  hero?: boolean;
  label: string;
  value: string;
}) {
  return (
    <div data-hero={hero || undefined}>
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        <span>{children}</span>
      </dd>
    </div>
  );
}

function BlockHeading({
  children,
  icon,
  id,
  note,
}: {
  children: ReactNode;
  icon: ReactNode;
  id: string;
  note?: string;
}) {
  return (
    <div className="cjs-record-history__heading">
      <span aria-hidden="true">{icon}</span>
      <div>
        <h3 id={id}>{children}</h3>
        {note && <p>{note}</p>}
      </div>
    </div>
  );
}

/** The holder as a profile link, or as plain text when the API sent no usable player id. */
function HolderName({ record, source }: { record: RecordEntry; source: SourceId }) {
  const { holder, run } = record;
  const name = <CodPlayerName value={run.playername.trim() ? run.playername : holder.label} />;
  return holder.hasProfile ? (
    <Link href={playerDetailPath(holder.playerId, source)} variant="player">
      {name}
    </Link>
  ) : (
    name
  );
}

/** The record of the ledger row an event came from. */
function rowRecordKey(target: EventTarget): string | null {
  if (!(target instanceof Element)) return null;
  return target.closest("tr")?.querySelector<HTMLElement>("[data-record]")?.dataset.record ?? null;
}

function plural(count: number, noun: string): string {
  return `${numberFormatter.format(count)} ${noun}${count === 1 ? "" : "s"}`;
}
