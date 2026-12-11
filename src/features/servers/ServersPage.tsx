import { Check, Grid2X2, List, Pause, Plus, RefreshCw, TriangleAlert } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Button, EmptyState, ErrorState, IconButton, SegmentedControl } from "../../components/ui";
import {
  booleanQueryParam,
  defineQuerySchema,
  enumListQueryParam,
  enumQueryParam,
  useQueryState,
  type SourceId,
} from "../../lib/routing";
import { ServerCard } from "./ServerCard";
import {
  SERVER_GAMES,
  filterServers,
  sortServersByActivity,
  type ServerGame,
  type ServerViewModel,
} from "./serverModel";
import { useLiveServers, type LiveServersState, type ServerLoader } from "./useLiveServers";
import "./servers.css";

type ServerView = "grid" | "list";

interface SourcedServer extends ServerViewModel {
  readonly source: SourceId;
}

const serverQuerySchema = defineQuerySchema({
  game: enumListQueryParam(SERVER_GAMES, ["cod2"]),
  populated: booleanQueryParam(false),
  view: enumQueryParam(["grid", "list"] as const, "grid"),
});

const sourceNames: Readonly<Record<SourceId, string>> = {
  j4l: "Jump4Life",
  jh: "JumpersHeaven",
};

const updatedTimeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

export interface ServersPageProps {
  readonly loadServers?: ServerLoader;
  readonly pollIntervalMs?: number;
  readonly staleAfterMs?: number;
}

export function ServersPage({ loadServers, pollIntervalMs, staleAfterMs }: ServersPageProps = {}) {
  const [filters, setFilters] = useQueryState(serverQuerySchema);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const emptyHeadingId = useId();
  const j4lState = useLiveServers("j4l", {
    autoRefresh,
    loadServers,
    pollIntervalMs,
    staleAfterMs,
  });
  const jhState = useLiveServers("jh", {
    autoRefresh,
    loadServers,
    pollIntervalMs,
    staleAfterMs,
  });
  const j4lServers = j4lState.data?.servers;
  const jhServers = jhState.data?.servers;
  const showsCod2 = filters.game.includes("cod2");
  // With more than one game listed, every card names its own.
  const showsBothGames = filters.game.length > 1;
  const gameLabel = filters.game.map((game) => game.toUpperCase()).join(" or ");
  // Every server of the selected games from both trackers: COD2 first, then busiest first,
  // Jump4Life ahead of JumpersHeaven on ties.
  const gameServers = useMemo(() => {
    const sourced = (
      source: SourceId,
      games: readonly ServerGame[],
      servers: readonly ServerViewModel[] = [],
    ) =>
      filterServers(servers, false, games).map((server): SourcedServer => ({
        ...server,
        source,
      }));
    return sortServersByActivity([
      // Jump4Life only tracks Call of Duty 2.
      ...(showsCod2 ? sourced("j4l", ["cod2"], j4lServers) : []),
      ...sourced("jh", filters.game, jhServers),
    ]);
  }, [filters.game, showsCod2, j4lServers, jhServers]);
  const populatedServers = gameServers.filter((server) => server.playerCount > 0);
  const emptyServers = filters.populated
    ? []
    : gameServers.filter((server) => server.playerCount === 0);
  const matchingServers = populatedServers.length + emptyServers.length;
  const playersOnline = populatedServers.reduce((total, server) => total + server.playerCount, 0);

  const sourceStates = [
    { source: "j4l", state: j4lState },
    { source: "jh", state: jhState },
  ] as const;
  const visibleSourceStates: ReadonlyArray<(typeof sourceStates)[number]> = showsCod2
    ? sourceStates
    : sourceStates.filter(({ source }) => source === "jh");
  // A source still on its first request holds skeleton cards among the results.
  const loadingSourceCount = visibleSourceStates.filter(
    ({ state }) => !state.data && state.initialLoading,
  ).length;
  const states = sourceStates.map(({ state }) => state);
  const dashboards = states.flatMap(({ data }) => (data ? [data] : []));
  const hasData = dashboards.length > 0;
  const initialLoading = !hasData && states.some((state) => state.initialLoading);
  const failed = !hasData && states.every((state) => !state.initialLoading && state.error !== null);
  const refreshing = states.some((state) => state.refreshing);
  const stale = states.some((state) => state.stale);
  const updatedTimes = states.flatMap(({ lastUpdatedAt }) =>
    lastUpdatedAt === null ? [] : [lastUpdatedAt],
  );
  const lastUpdatedAt = updatedTimes.length > 0 ? Math.min(...updatedTimes) : null;
  const reportingServers = dashboards.reduce((total, data) => total + data.servers.length, 0);
  const omittedServerCount = dashboards.reduce((total, data) => total + data.omittedServerCount, 0);
  const failedDescription = sourceStates
    .flatMap(({ source, state }) => (state.error ? [`${sourceNames[source]}: ${state.error}`] : []))
    .join(" ");
  const refresh = () => {
    j4lState.refresh();
    jhState.refresh();
  };

  return (
    <div className="servers-page">
      <h1 className="cjs-visually-hidden">Live servers</h1>

      <section className="servers-toolbar" aria-label="Server display controls">
        <div className="servers-toolbar__group">
          {/* Any mix of games; the last one selected stays on. Each game keeps its colour
              here and on the card tags, which name the game once both are shown. */}
          <div
            className="cjs-segmented-control servers-game-filter"
            role="group"
            aria-label="Game versions"
          >
            {SERVER_GAMES.map((game) => {
              const selected = filters.game.includes(game);
              return (
                <button
                  key={game}
                  type="button"
                  className="cjs-segmented-control__option servers-game-filter__option"
                  data-game={game}
                  aria-pressed={selected}
                  onClick={() =>
                    setFilters(({ game: games }) => ({
                      game: selected
                        ? games.length > 1
                          ? games.filter((other) => other !== game)
                          : games
                        : [...games, game],
                    }))
                  }
                >
                  {selected ? (
                    <Check size={15} strokeWidth={2.5} aria-hidden="true" />
                  ) : (
                    <Plus size={15} aria-hidden="true" />
                  )}
                  {game.toUpperCase()}
                </button>
              );
            })}
          </div>
          <label className="servers-toggle">
            <input
              type="checkbox"
              checked={filters.populated}
              onChange={(event) => setFilters({ populated: event.currentTarget.checked })}
            />
            <span>Populated only</span>
          </label>
        </div>

        <ServerStatus
          // A tracker still on its first request would make the counts read too low.
          summary={
            hasData && loadingSourceCount === 0
              ? formatLiveSummary(playersOnline, populatedServers.length, gameServers.length)
              : null
          }
          failed={failed}
          lastUpdatedAt={lastUpdatedAt}
          paused={hasData && !autoRefresh}
          stale={stale}
        />

        <div className="servers-toolbar__group">
          <label className="servers-toggle">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(event) => setAutoRefresh(event.currentTarget.checked)}
            />
            <span>Auto-refresh</span>
          </label>
          <SegmentedControl<ServerView>
            ariaLabel="Server layout"
            className="servers-view-switch"
            value={filters.view}
            onChange={(view) => setFilters({ view })}
            options={[
              {
                accessibleLabel: "Grid view",
                label: <Grid2X2 size={17} aria-hidden="true" />,
                value: "grid",
              },
              {
                accessibleLabel: "List view",
                label: <List size={17} aria-hidden="true" />,
                value: "list",
              },
            ]}
          />
          <IconButton
            label={refreshing ? "Refreshing" : "Refresh"}
            variant="ghost"
            size="small"
            onClick={refresh}
            isLoading={refreshing}
            disabled={initialLoading}
          >
            <RefreshCw size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </section>

      {initialLoading && (
        <div className="servers-results">
          <div className="servers-grid" data-view={filters.view}>
            <ServerSkeletons count={filters.view === "list" ? 6 : 3} />
          </div>
          {filters.view === "grid" && !filters.populated && (
            <div className="servers-grid" data-density="compact">
              <ServerSkeletons count={3} />
            </div>
          )}
        </div>
      )}

      {failed && (
        <ErrorState
          className="servers-page__state"
          title="Live servers are unavailable"
          description={failedDescription}
          retryLabel="Retry server feeds"
          onRetry={refresh}
        />
      )}

      {hasData && (
        <>
          {omittedServerCount > 0 && (
            <div className="servers-page__notice" data-tone="warning" role="status">
              <span>
                {omittedServerCount === 1
                  ? "One incomplete server entry could not be shown."
                  : `${omittedServerCount} incomplete server entries could not be shown.`}
              </span>
            </div>
          )}

          {visibleSourceStates.map(({ source, state }) => (
            <ServerSourceNotice key={source} source={source} state={state} />
          ))}

          {matchingServers + loadingSourceCount > 0 ? (
            <div
              className="servers-results"
              role="group"
              data-view={filters.view}
              aria-label={`${matchingServers} matching live ${matchingServers === 1 ? "server" : "servers"}`}
            >
              {filters.view === "list" ? (
                <div className="servers-grid" data-view="list">
                  {/* Each row names its own parts, so the column labels are for the eye only. */}
                  <div className="servers-list-head" aria-hidden="true">
                    <span>Server</span>
                    <span>Map</span>
                    <span>Players</span>
                  </div>
                  {[...populatedServers, ...emptyServers].map((server) => (
                    <ServerCard
                      layout="row"
                      server={server}
                      source={server.source}
                      showGame={showsBothGames}
                      key={`${server.source}:${server.id}`}
                    />
                  ))}
                  <ServerSkeletons count={loadingSourceCount * 2} />
                </div>
              ) : (
                <>
                  {populatedServers.length + loadingSourceCount > 0 ? (
                    <div className="servers-grid" data-view="grid">
                      {populatedServers.map((server) => (
                        <ServerCard
                          server={server}
                          source={server.source}
                          showGame={showsBothGames}
                          key={`${server.source}:${server.id}`}
                        />
                      ))}
                      <ServerSkeletons count={loadingSourceCount * 2} />
                    </div>
                  ) : (
                    <p className="servers-results__quiet">Nobody is playing right now.</p>
                  )}
                  {emptyServers.length > 0 && (
                    <section className="servers-results__empty" aria-labelledby={emptyHeadingId}>
                      <h2 id={emptyHeadingId}>
                        Empty servers <span>{emptyServers.length}</span>
                      </h2>
                      <div className="servers-grid" data-density="compact">
                        {emptyServers.map((server) => (
                          <ServerCard
                            layout="tile"
                            server={server}
                            source={server.source}
                            showGame={showsBothGames}
                            key={`${server.source}:${server.id}`}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          ) : reportingServers === 0 ? (
            <EmptyState
              className="servers-page__state"
              title="No servers are reporting"
              description="Neither tracker is reporting any live servers right now."
              action={
                <Button variant="secondary" onClick={refresh}>
                  Refresh server feeds
                </Button>
              }
            />
          ) : (
            <EmptyState
              className="servers-page__state"
              title={
                filters.populated ? `No populated ${gameLabel} servers` : `No ${gameLabel} servers`
              }
              description={
                filters.populated
                  ? "No players are connected to matching servers. Show all servers to keep browsing."
                  : `No ${gameLabel} servers are currently reporting.`
              }
              action={
                filters.populated ? (
                  <Button variant="secondary" onClick={() => setFilters({ populated: false })}>
                    Show all servers
                  </Button>
                ) : (
                  // Reached only when every reporting server is of an unselected game.
                  <Button variant="secondary" onClick={() => setFilters({ game: SERVER_GAMES })}>
                    Show all games
                  </Button>
                )
              }
            />
          )}
        </>
      )}
    </div>
  );
}

function formatLiveSummary(players: number, activeServers: number, servers: number): string {
  if (servers === 0) return "No servers reporting";

  const serverLabel = `${servers} ${servers === 1 ? "server" : "servers"}`;
  if (players === 0) return `No players on ${serverLabel}`;
  return `${players} ${players === 1 ? "player" : "players"} on ${activeServers} of ${serverLabel}`;
}

/** A failed source warns in place; the other source's servers stay usable. */
function ServerSourceNotice({ source, state }: { source: SourceId; state: LiveServersState }) {
  if (!state.error || (!state.data && state.initialLoading)) return null;

  return (
    <div className="servers-page__notice" data-tone="warning" role="alert">
      {state.data ? (
        <div>
          <strong>{sourceNames[source]} refresh failed.</strong>
          <span>{state.error} Showing the last successful update.</span>
        </div>
      ) : (
        <div>
          <strong>{sourceNames[source]} is unavailable.</strong>
          <span>{state.error}</span>
        </div>
      )}
      <Button variant="ghost" size="small" onClick={state.refresh}>
        {state.data ? "Try again" : `Retry ${sourceNames[source]}`}
      </Button>
    </div>
  );
}

/**
 * Only the live region's text is announced, so it holds what changes rarely:
 * the summary and the stale and paused flags. The update time sits outside it
 * as an absolute clock time, which stays true however long the page is left
 * open and does not announce itself on every poll.
 */
function ServerStatus({
  failed,
  lastUpdatedAt,
  paused,
  stale,
  summary,
}: {
  failed: boolean;
  lastUpdatedAt: number | null;
  paused: boolean;
  stale: boolean;
  summary: string | null;
}) {
  const state =
    failed || stale ? "warning" : paused ? "paused" : summary === null ? "loading" : "live";

  return (
    <div className="servers-status" data-state={state}>
      <p role="status" aria-live="polite">
        {state === "warning" ? (
          <TriangleAlert size={15} aria-hidden="true" />
        ) : state === "paused" ? (
          <Pause size={15} aria-hidden="true" />
        ) : (
          <span className="servers-status__dot" aria-hidden="true" />
        )}
        <span className="servers-status__summary">
          {summary ?? (failed ? "The live server request failed." : "Loading live server data.")}
        </span>
        {stale && <span className="servers-status__warning">Data may be stale</span>}
        {paused && <span>Auto-refresh paused</span>}
      </p>
      {summary !== null && lastUpdatedAt !== null && (
        <time dateTime={new Date(lastUpdatedAt).toISOString()}>
          Updated {updatedTimeFormat.format(lastUpdatedAt)}
        </time>
      )}
    </div>
  );
}

function ServerSkeletons({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => (
    <div
      className="servers-card-skeleton cjs-skeleton"
      data-variant="card"
      aria-hidden="true"
      key={`skeleton:${index}`}
    />
  ));
}
