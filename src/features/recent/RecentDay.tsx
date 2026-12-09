import { ChevronRight, CornerDownRight, Hourglass, Trophy } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { Badge, CodPlayerName, Link, VisuallyHidden } from "../../components/ui";
import { ReplayLink } from "../../components/ReplayLink";
import type { TopRun } from "../../lib/api";
import { stripCodColorCodes } from "../../lib/codName";
import { hasMapModels } from "../../lib/mapModels";
import { mapDetailPath, playerDetailPath, sourceOptions } from "../../lib/routing";
import { formatRunTime } from "../maps/mapDetailModel";
import {
  describeGap,
  rankTier,
  type DayLabel,
  type RecentClock,
  type RecentDay,
  type RecentGroup,
  type RecentRun,
} from "./recentModel";

export interface RecentDaySectionProps {
  clock: RecentClock;
  day: RecentDay;
  expanded: ReadonlySet<string>;
  label: DayLabel;
  onToggle: (groupKey: string) => void;
  /** Older runs of this day are not loaded yet. */
  partial: boolean;
}

export function RecentDaySection({
  clock,
  day,
  expanded,
  label,
  onToggle,
  partial,
}: RecentDaySectionProps) {
  const headingId = `recent-day-${day.key}`;
  const showReplays = hasMapModels();

  return (
    <section className="cjs-recent__day" aria-labelledby={headingId}>
      <h2 id={headingId}>
        {label.title} {label.date && <small>{label.date}</small>}
      </h2>
      <p className="cjs-recent__day-stats">
        <span>
          <b>{day.runCount}</b> {day.runCount === 1 ? "run" : "runs"}
        </span>
        <span>
          <b>{day.playerCount}</b> {day.playerCount === 1 ? "player" : "players"}
        </span>
        <span>
          <b>{day.mapCount}</b> {day.mapCount === 1 ? "map" : "maps"}
        </span>
        {day.recordCount > 0 && (
          <span data-tone="record">
            <Trophy size={14} aria-hidden="true" />
            <b>{day.recordCount}</b> {day.recordCount === 1 ? "record" : "records"}
          </span>
        )}
        {partial && (
          <span data-tone="partial">
            <Hourglass size={14} aria-hidden="true" />
            Partial day
          </span>
        )}
      </p>

      <div className="cjs-data-table">
        <table className="cjs-table cjs-recent__table" aria-labelledby={headingId}>
          <thead>
            <tr>
              <th scope="col">Runs</th>
              <th scope="col">Player</th>
              <th scope="col">Map</th>
              <th scope="col">FPS</th>
              <th scope="col">Time</th>
              <th scope="col">Nades</th>
              <th scope="col">Rank</th>
              <th scope="col">Source</th>
              <th scope="col">Finished</th>
              {showReplays && (
                <th scope="col">
                  <VisuallyHidden>Replay</VisuallyHidden>
                </th>
              )}
            </tr>
          </thead>
          {day.groups.map((group) => (
            <GroupRows
              clock={clock}
              group={group}
              key={group.key}
              open={expanded.has(group.key)}
              onToggle={onToggle}
              showReplays={showReplays}
            />
          ))}
        </table>
      </div>
    </section>
  );
}

interface GroupRowsProps {
  clock: RecentClock;
  group: RecentGroup;
  open: boolean;
  onToggle: (groupKey: string) => void;
  showReplays: boolean;
}

function GroupRows({ clock, group, onToggle, open, showReplays }: GroupRowsProps) {
  const { best, runs } = group;
  const { run, source } = best;
  const expandable = runs.length > 1;
  const playerName = stripCodColorCodes(run.playername);
  const route = run.ender ? `${run.mapname} (${run.ender})` : run.mapname;

  // The disclosure button is the keyboard control; the row is a larger pointer target for it.
  const toggleFromRow = (event: MouseEvent<HTMLTableRowElement>) => {
    if (event.target instanceof Element && event.target.closest("a, button")) return;
    if (window.getSelection()?.toString()) return;
    onToggle(group.key);
  };

  return (
    <tbody className="cjs-recent__group" data-open={open || undefined}>
      <tr
        className="cjs-recent__lead"
        data-expandable={expandable || undefined}
        data-tier={rankTier(run.rank)}
        onClick={expandable ? toggleFromRow : undefined}
      >
        <td className="cjs-recent__runs">
          {expandable && (
            <button
              type="button"
              className="cjs-recent__disclosure"
              aria-expanded={open}
              aria-controls={runs.map(rowId).join(" ")}
              onClick={() => onToggle(group.key)}
            >
              <ChevronRight size={14} aria-hidden="true" />
              <span>
                {runs.length} <span>runs</span>
              </span>{" "}
              <VisuallyHidden>
                by {playerName} on {route}
              </VisuallyHidden>
            </button>
          )}
        </td>
        {/* A long player or map name is cut with an ellipsis in the table; the title holds all of it. */}
        <th scope="row" className="cjs-recent__player" title={playerName}>
          <Link href={playerDetailPath(run.player_id, source)} variant="player">
            <CodPlayerName value={run.playername} />
          </Link>
        </th>
        <td className="cjs-recent__map" title={route}>
          <Link href={mapDetailPath(run.cpid, { lookup: "cpid", source })}>{run.mapname}</Link>
          {run.ender && (
            <>
              {" "}
              <span className="cjs-recent__route">{run.ender}</span>
            </>
          )}
        </td>
        <RunCells
          clock={clock}
          entry={best}
          finishedAt={group.latestAt}
          rank={<Rank run={run} />}
          latestOf={expandable ? runs.length : undefined}
          showReplays={showReplays}
        />
      </tr>

      {expandable &&
        runs.map((entry) => (
          <tr
            className="cjs-recent__child"
            data-best={entry === best || undefined}
            id={rowId(entry)}
            hidden={!open}
            key={entry.key}
          >
            <td className="cjs-recent__runs">
              <CornerDownRight size={14} aria-hidden="true" />
            </td>
            <th scope="row" colSpan={2} className="cjs-recent__note">
              <VisuallyHidden>
                {playerName} on {route}:
              </VisuallyHidden>{" "}
              {describeGap(entry, best)}
            </th>
            <RunCells
              clock={clock}
              entry={entry}
              finishedAt={entry.finishedAt}
              showReplays={showReplays}
            />
          </tr>
        ))}
    </tbody>
  );
}

function RunCells({
  clock,
  entry,
  finishedAt,
  latestOf,
  rank,
  showReplays,
}: {
  clock: RecentClock;
  entry: RecentRun;
  /** A group's line shows when its newest run finished, which is what the feed is ordered by. */
  finishedAt: number;
  /** Set on a group's line: how many runs `finishedAt` is the latest of. */
  latestOf?: number;
  /** The group's line shows its rank; the runs behind it leave the column empty. */
  rank?: ReactNode;
  showReplays: boolean;
}) {
  const { run, source } = entry;
  const time = formatRunTime(run);

  return (
    <>
      <FpsCell run={run} />
      <td className="cjs-recent__time">{time}</td>
      <td className="cjs-recent__count">
        <span className="cjs-recent__unit">Nades</span> {run.nadejumps ?? 0}
      </td>
      <td className="cjs-recent__rank">{rank}</td>
      <td className="cjs-recent__source">
        <Badge title={sourceLabels[source].label}>{sourceLabels[source].shortLabel}</Badge>
      </td>
      <td className="cjs-recent__when">
        {finishedAt > 0 ? (
          <>
            {latestOf && <VisuallyHidden>Latest of {latestOf} runs:</VisuallyHidden>}{" "}
            <time
              dateTime={new Date(finishedAt).toISOString()}
              title={`${latestOf ? `Latest of ${latestOf} runs: ` : ""}${clock.full(finishedAt)}`}
            >
              {clock.time(finishedAt)}
            </time>
          </>
        ) : (
          "Unknown"
        )}
      </td>
      {showReplays && (
        <td className="cjs-recent__replay">
          <ReplayLink
            label={`Watch replay of ${run.mapname} in ${time}`}
            runId={run.run_id}
            source={source}
          />
        </td>
      )}
    </>
  );
}

function FpsCell({ run }: { run: TopRun }) {
  return (
    <td className="cjs-recent__fps">
      {run.fps === "0" ? (
        "Mix"
      ) : (
        <>
          {run.fps} <span className="cjs-recent__unit">FPS</span>
        </>
      )}
    </td>
  );
}

function Rank({ run }: { run: TopRun }) {
  if (run.rank <= 0) {
    return (
      <span className="cjs-recent__rank-chip" title="Not this player's current best">
        <span aria-hidden="true">—</span>
        <VisuallyHidden>No current rank</VisuallyHidden>
      </span>
    );
  }

  const tier = rankTier(run.rank);
  return (
    <>
      <span className="cjs-recent__rank-chip" data-tier={tier}>
        {tier && (
          <VisuallyHidden>
            {tier === "record" ? "World record, rank" : "Top 10, rank"}
          </VisuallyHidden>
        )}{" "}
        {run.rank}
      </span>{" "}
      <span className="cjs-recent__rank-total">of {run.totalNr ?? 0}</span>
    </>
  );
}

function rowId(run: RecentRun): string {
  return `recent-run-${run.key}`;
}

const sourceLabels = Object.fromEntries(
  sourceOptions.map((option) => [option.value, option]),
) as Record<RecentRun["source"], (typeof sourceOptions)[number]>;
