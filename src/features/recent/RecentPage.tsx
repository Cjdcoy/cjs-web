import { Activity, RefreshCw } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  SegmentedControl,
  Skeleton,
  VisuallyHidden,
} from "../../components/ui";
import {
  booleanQueryParam,
  defineQuerySchema,
  enumQueryParam,
  sourceOptions,
  useQueryState,
  type SourceId,
} from "../../lib/routing";
import { RecentDaySection } from "./RecentDay";
import {
  buildRecentFeed,
  countLabel,
  createRecentClock,
  dayLabel,
  standoutDays,
} from "./recentModel";
import { RECENT_SOURCES, useRecentRuns } from "./useRecentRuns";
import "./recent.css";

type SourceFilter = "all" | SourceId;

const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const recentQuerySchema = defineQuerySchema({
  source: enumQueryParam(["all", ...RECENT_SOURCES], "all"),
  top10: booleanQueryParam(false),
});

const sourceFilterOptions: { accessibleLabel: string; label: string; value: SourceFilter }[] = [
  { accessibleLabel: "All sources", label: "All", value: "all" },
  ...sourceOptions.map((option) => ({
    accessibleLabel: option.label,
    label: option.shortLabel,
    value: option.value,
  })),
];

const sourceNames = Object.fromEntries(
  sourceOptions.map((option) => [option.value, option.label]),
) as Record<SourceId, string>;

export interface RecentPageProps {
  /** Defaults to the browser's locale. */
  locale?: string;
  /** Days and times follow this zone. Defaults to the browser's. */
  timeZone?: string;
}

export function RecentPage({ locale, timeZone = browserTimeZone }: RecentPageProps) {
  const [filters, setFilters] = useQueryState(recentQuerySchema);
  const { loadMore, refresh, states } = useRecentRuns();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());

  const toggleGroup = useCallback((groupKey: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(groupKey)) next.add(groupKey);
      return next;
    });
  }, []);

  const sources = useMemo(
    () => (filters.source === "all" ? RECENT_SOURCES : [filters.source]),
    [filters.source],
  );
  const feed = useMemo(
    () =>
      buildRecentFeed(
        sources.map((source) => ({
          source,
          runs: states[source].runs,
          hasMore: states[source].cursor !== null,
          pending: !states[source].settled,
        })),
        timeZone,
      ),
    [sources, states, timeZone],
  );
  const clock = useMemo(() => createRecentClock(timeZone, locale), [locale, timeZone]);
  const days = useMemo(
    () => (filters.top10 ? standoutDays(feed.days) : feed.days),
    [feed.days, filters.top10],
  );

  const pending = sources.filter((source) => !states[source].settled);
  const loading = pending.length > 0;
  const refreshing = RECENT_SOURCES.some((source) => states[source].refreshing);
  const loadingMore = sources.some((source) => states[source].loadingMore);
  const failed = sources.filter((source) => states[source].error !== null);
  const failedMore = sources.filter((source) => states[source].moreError !== null);
  const unavailable = !loading && feed.runCount === 0 && failed.length === sources.length;
  const hasMore = feed.nextSources.length > 0;
  const todayKey = clock.dayKey(Date.now());
  const oldestDayKey = feed.days.at(-1)?.key;
  // The feed is as fresh as its least recently loaded source.
  const loadedAt = Math.min(...sources.map((source) => states[source].loadedAt ?? Infinity));
  const sourceError = (source: SourceId) => asSentence(states[source].error ?? "");

  const status = loading
    ? "Loading recent runs"
    : refreshing
      ? "Refreshing recent runs"
      : loadingMore
        ? "Loading earlier runs"
        : `Showing ${countLabel(feed.runCount, "run")} from ${countLabel(feed.days.length, "day")}`;

  return (
    <section className="cjs-recent cjs-stack" aria-labelledby="recent-title">
      <header className="cjs-page-heading">
        <div className="cjs-page-heading__eyebrow">
          <Activity size={18} aria-hidden="true" />
          <span>Latest activity</span>
        </div>
        <h1 id="recent-title">Recent updates</h1>
        <p className="cjs-page-heading__description">
          Finished runs on JumpersHeaven and Jump4Life, day by day. A player&apos;s runs on one
          route share a line that shows the best of them.
        </p>
      </header>

      <div className="cjs-recent__toolbar" role="group" aria-label="Feed controls">
        <div className="cjs-recent__filters">
          <SegmentedControl<SourceFilter>
            ariaLabel="Data source"
            value={filters.source}
            onChange={(source) => setFilters({ source })}
            options={sourceFilterOptions}
          />
          <label className="cjs-recent__toggle">
            <input
              type="checkbox"
              checked={filters.top10}
              onChange={(event) => setFilters({ top10: event.currentTarget.checked })}
            />
            <span>Top 10 only</span>
          </label>
        </div>
        <div className="cjs-recent__status">
          <p>
            Times in {clock.zone}
            {loading ? (
              <> · Loading {pending.map((source) => sourceNames[source]).join(" and ")}</>
            ) : (
              Number.isFinite(loadedAt) && <> · Updated {clock.time(loadedAt)}</>
            )}
          </p>
          <IconButton
            label={refreshing ? "Refreshing" : "Refresh"}
            variant="ghost"
            size="small"
            onClick={refresh}
            isLoading={refreshing}
          >
            <RefreshCw size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <VisuallyHidden role="status">{status}</VisuallyHidden>

      {failed.map(
        (source) =>
          !unavailable && (
            <div className="cjs-recent__notice" role="alert" key={source}>
              <span>
                {states[source].runs.length > 0
                  ? `${sourceNames[source]} could not be refreshed: ${sourceError(source)} Its runs loaded earlier are still listed.`
                  : `${sourceNames[source]} is unavailable: ${sourceError(source)} The remaining updates are still listed.`}
              </span>
              <Button variant="ghost" size="small" onClick={refresh}>
                Try again
              </Button>
            </div>
          ),
      )}

      {loading && <FeedSkeleton />}

      {unavailable && (
        <ErrorState
          title="Recent updates unavailable"
          description={failed
            .map((source) => `${sourceNames[source]} is unavailable: ${sourceError(source)}`)
            .join(" ")}
          action={
            <Button variant="secondary" onClick={refresh}>
              Try again
            </Button>
          }
        />
      )}

      {!loading && !unavailable && days.length === 0 && (
        <EmptyState
          title={filters.top10 ? "No top 10 runs loaded" : "No recent updates"}
          description={
            filters.top10
              ? "None of the loaded runs holds a top 10 rank. Load earlier runs or show every run."
              : `${sources.map((source) => sourceNames[source]).join(" and ")} returned no finished runs yet.`
          }
          action={
            filters.top10 && (
              <Button variant="secondary" onClick={() => setFilters({ top10: false })}>
                Show every run
              </Button>
            )
          }
        />
      )}

      {days.map((day) => (
        <RecentDaySection
          clock={clock}
          day={day}
          expanded={expanded}
          key={day.key}
          label={dayLabel(day.key, todayKey, locale)}
          onToggle={toggleGroup}
          partial={hasMore && day.key === oldestDayKey}
        />
      ))}

      {!loading && hasMore && (
        <footer className="cjs-recent__more">
          {feed.loadedBackTo !== null && oldestDayKey !== undefined && (
            <p>
              Runs before {clock.time(feed.loadedBackTo)} on{" "}
              {dayLabel(oldestDayKey, todayKey, locale).date} are not loaded yet, so lines from that
              day can still gain runs.
            </p>
          )}
          {failedMore.map((source) => (
            <p role="alert" key={source}>
              Earlier {sourceNames[source]} runs could not be loaded:{" "}
              {asSentence(states[source].moreError ?? "")}
            </p>
          ))}
          <Button
            variant="secondary"
            isLoading={loadingMore}
            disabled={refreshing}
            onClick={() => loadMore(feed.nextSources)}
          >
            Load earlier runs
          </Button>
        </footer>
      )}
    </section>
  );
}

/** API error messages do not all end in a full stop; the notices append a sentence to them. */
function asSentence(message: string): string {
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

function FeedSkeleton() {
  return (
    <div className="cjs-recent__day" aria-hidden="true">
      <h2>
        <Skeleton width="12rem" />
      </h2>
      <div className="cjs-data-table cjs-recent__skeleton">
        {Array.from({ length: 12 }, (_, index) => (
          <Skeleton key={index} height="1.25rem" />
        ))}
      </div>
    </div>
  );
}
