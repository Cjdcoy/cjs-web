import {
  Activity,
  ArrowLeft,
  BarChart3,
  CalendarClock,
  Clock3,
  ExternalLink,
  Gauge,
  Heart,
  ImageOff,
  Medal,
  RefreshCw,
  Route,
  Search,
  Shirt,
  Trophy,
} from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Page } from "../../components";
import { ReplayLink } from "../../components/ReplayLink";
import {
  Badge,
  Button,
  CodPlayerName,
  CountryFlag,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Link,
  Panel,
  RankEmblem,
  SegmentedControl,
  Select,
  SkeletonGroup,
  VisuallyHidden,
  type DataTableColumn,
  type SortOrder,
} from "../../components/ui";
import {
  FPS_VALUES,
  type Fps,
  type GameMap,
  type Player,
  type PlayerActivitySummary,
  type PlayerEvents,
  type PlayerEventSeason,
  type PlayerEventWeek,
  type PlayerJumpScores,
  type PlayerLeaderboardPosition,
  type PlayerPerformanceStats,
  type PlayerRankInfo,
  type PlayerRouteCompletion,
  type PlayerSkin,
  type Source,
  type SimpleTop,
  type TopRun,
} from "../../lib/api";
import { hasMapModels } from "../../lib/mapModels";
import { mapDetailPath, useQueryState, useSourceContext } from "../../lib/routing";
import { formatDate, timeAgo } from "../../lib/format";
import {
  createPlayerProfileIdentity,
  createPlayerRouteInventory,
  defaultBestRunOrder,
  filterPlayerRouteInventory,
  formatDistance,
  formatDuration,
  formatFpsList,
  formatProfileDecimal,
  formatProfileNumber,
  formatProfilePercent,
  formatRunTime,
  fpsLabel,
  getRunAchievement,
  hasProfileIdentity,
  playerBoardLabel,
  playerProfileQuerySchema,
  playerSourceLabel,
  ROUTE_FPS_VALUES,
  routeInventoryAtFps,
  sortBestRuns,
  summarizePlayerRouteInventory,
  type PlayerRouteInventoryItem,
  type PlayerProfileView,
  type BestRunSort,
  type RouteCompletionStatus,
  type RouteFps,
} from "./playerProfileModel";
import { usePlayerProfile, type PlayerProfileApi, type ProfileResource } from "./usePlayerProfile";
import { useFavoritePlayers } from "./useFavoritePlayers";
import { PlayerRunProgression } from "./PlayerRunProgression";
import "./playerProfile.css";

const ReplayAnalyticsPanel = lazy(async () => {
  const feature = await import("../replay");
  return { default: feature.ReplayAnalyticsPanel };
});

export interface PlayerDetailPageProps {
  apiClient?: PlayerProfileApi;
  playerId: string;
}

export function PlayerDetailPage({ apiClient, playerId }: PlayerDetailPageProps) {
  const parsedPlayerId = parsePlayerId(playerId);

  if (parsedPlayerId === null) {
    return (
      <Page active="/players" accent="teal">
        <div className="cjs-player-profile cjs-stack">
          <BackToPlayers />
          <ErrorState
            action={
              <Link href="/players" variant="standalone">
                Search players
              </Link>
            }
            description="The player number in this link is invalid. Open a profile from player search instead."
            title="Invalid player link"
          />
        </div>
      </Page>
    );
  }

  return <PlayerProfile apiClient={apiClient} playerId={parsedPlayerId} />;
}

function PlayerProfile({
  apiClient,
  playerId,
}: {
  apiClient?: PlayerProfileApi;
  playerId: number;
}) {
  const { source } = useSourceContext();
  const [query, setQueryState] = useQueryState(playerProfileQuerySchema);
  // Weekly events exist only in J4L; elsewhere view=events shows the overview.
  const queryState =
    query.view === "events" && source !== "j4l" ? { ...query, view: "overview" as const } : query;
  const resources = usePlayerProfile({
    apiClient,
    fps: queryState.fps,
    mapId: queryState.map,
    playerId,
    source,
    view: queryState.view,
  });
  const identity = createPlayerProfileIdentity(playerId, {
    directory: resources.directory.data,
    performance: resources.performance.data,
    positions: resources.positions.data,
    rank: resources.rank.data,
    routes: resources.routes.data,
    scores: resources.scores.data,
  });
  const { favoriteIds, toggleFavorite } = useFavoritePlayers(source);
  const isFavorite = favoriteIds.has(playerId);
  const supportedResources =
    queryState.view === "runs"
      ? [resources.scores]
      : queryState.view === "progress"
        ? [resources.scores, ...(queryState.map > 0 ? [resources.mapRuns] : [])]
        : queryState.view === "routes"
          ? [resources.routes, resources.maps]
          : queryState.view === "events"
            ? [resources.events]
            : [
                resources.performance,
                resources.positions,
                // JH, and skins before its J4L tables exist, are "unsupported".
                ...[resources.rank, resources.activity, resources.skins].filter(
                  (resource) => resource.status !== "unsupported",
                ),
              ];
  const isSettling = [resources.directory, ...supportedResources].some(
    (resource) => resource.status === "loading" || resource.status === "refreshing",
  );
  const errorCount = supportedResources.filter((resource) => resource.status === "error").length;
  const allFailed = supportedResources.every(
    (resource) => resource.status === "error" && resource.data === null,
  );
  const viewHandlesAllFailures = queryState.view === "progress";
  const unavailable =
    !isSettling && !hasProfileIdentity(identity) && resources.performance.error?.status === 404;
  const favoritePlayer = useMemo<Player>(
    () => ({
      admin: resources.performance.data?.admin_level,
      banned: resources.performance.data?.is_banned ? 1 : 0,
      country: identity.country ?? undefined,
      donated: resources.performance.data?.is_donator ? 1 : 0,
      last_seen: identity.lastSeen ?? undefined,
      player_id: playerId,
      playername: identity.name,
    }),
    [identity.country, identity.lastSeen, identity.name, playerId, resources.performance.data],
  );

  return (
    <Page active="/players" accent="teal">
      <div className="cjs-player-profile cjs-stack">
        <BackToPlayers />

        <header className="cjs-player-profile__hero">
          <div className="cjs-player-profile__hero-top">
            <div className="cjs-player-profile__identity">
              <CountryFlag
                className="cjs-player-profile__avatar"
                code={identity.countryCode}
                label={identity.country || identity.region || "Country not provided"}
                size="large"
              />
              <div>
                <p className="cjs-player-profile__eyebrow">
                  Player #{playerId} · {playerSourceLabel(source)}
                </p>
                <h1 id="player-profile-title">
                  <CodPlayerName value={identity.name} />
                </h1>
                <p className="cjs-player-profile__meta">
                  <span className="cjs-player-profile__country">
                    {identity.country || identity.region || "Country not provided"}
                  </span>
                  <span className="cjs-player-profile__meta-separator" aria-hidden="true">
                    ·
                  </span>
                  <span title={identity.lastSeen ? formatDate(identity.lastSeen) : undefined}>
                    {identity.lastSeen
                      ? `Last seen ${timeAgo(identity.lastSeen)}`
                      : "Last seen unknown"}
                  </span>
                </p>
                <ProfileAccountDetails performance={resources.performance.data} />
              </div>
            </div>
            <div className="cjs-player-profile__hero-actions">
              <Link
                className="cjs-player-profile__cross-source"
                href={`/players?source=${source === "jh" ? "j4l" : "jh"}`}
                variant="standalone"
              >
                Find this player in {playerSourceLabel(source === "jh" ? "j4l" : "jh")}
              </Link>
              <IconButton
                label={isSettling ? "Refreshing profile" : "Refresh profile"}
                isLoading={isSettling}
                onClick={resources.reload}
                variant="ghost"
              >
                <RefreshCw aria-hidden="true" size={17} />
              </IconButton>
              <IconButton
                className="cjs-player-profile__favorite"
                label={`${isFavorite ? "Remove" : "Add"} ${identity.name} ${isFavorite ? "from" : "to"} favorites`}
                aria-pressed={isFavorite}
                onClick={() => toggleFavorite(favoritePlayer)}
                variant={isFavorite ? "ghost" : "secondary"}
              >
                <Heart aria-hidden="true" fill={isFavorite ? "currentColor" : "none"} size={19} />
              </IconButton>
            </div>
          </div>
          <HeroStats
            performance={resources.performance}
            positions={resources.positions}
            rank={resources.rank}
            source={source}
          />
        </header>

        <ProfileNavigation
          fps={queryState.fps}
          mapId={queryState.map}
          playerId={playerId}
          source={source}
          view={queryState.view}
        />

        {queryState.view === "runs" && (
          <Panel
            className="cjs-player-profile__controls"
            padding="small"
            variant="strong"
            aria-label="Best run filters"
          >
            <PlayerFpsFilter
              ariaLabel="Best runs FPS"
              fps={queryState.fps}
              onChange={(fps) => setQueryState({ fps })}
            />
          </Panel>
        )}

        {errorCount > 0 && !allFailed && !unavailable && (
          <div className="cjs-player-profile__partial-error" role="alert">
            <strong>Some profile data is unavailable.</strong>
            <span>
              {errorCount} {errorCount === 1 ? "section failed" : "sections failed"}; successful
              sections remain usable.
            </span>
          </div>
        )}

        {unavailable && (
          <ErrorState
            action={
              <Link href={`/players?source=${source}`} variant="standalone">
                Search {playerSourceLabel(source)} players
              </Link>
            }
            description={`Player #${playerId} was not found in ${playerSourceLabel(source)}. The account may have been removed or may exist in the other source.`}
            title="Player unavailable"
          />
        )}

        {!unavailable && allFailed && !isSettling && !viewHandlesAllFailures && (
          <ErrorState
            description="None of the profile endpoints could be reached. Retry without changing the selected source or filters."
            onRetry={resources.reload}
            title="Profile unavailable"
          />
        )}

        {!unavailable && (!allFailed || viewHandlesAllFailures) && (
          <div className="cjs-player-profile__sections" data-view={queryState.view}>
            {queryState.view === "overview" && (
              <>
                <div className="cjs-player-profile__overview-grid">
                  <div className="cjs-player-profile__overview-column cjs-player-profile__overview-column--summary">
                    <PositionSection
                      fps={queryState.fps}
                      onFpsChange={(fps) => setQueryState({ fps })}
                      resource={resources.positions}
                      source={source}
                      onRetry={resources.reload}
                    />
                    <RecordsSection
                      href={profileViewHref(playerId, source, "runs", queryState.fps, 0)}
                      resource={resources.performance}
                      onRetry={resources.reload}
                    />
                    {resources.skins.status !== "unsupported" && (
                      <SkinsSection resource={resources.skins} onRetry={resources.reload} />
                    )}
                    <Suspense
                      fallback={
                        <div className="cjs-player-profile__replay-loading" aria-hidden="true">
                          <SkeletonGroup />
                        </div>
                      }
                    >
                      <ReplayAnalyticsPanel
                        apiClient={apiClient}
                        scope={{ ownerPlayerId: playerId }}
                        source={source}
                      />
                    </Suspense>
                  </div>
                  <div className="cjs-player-profile__overview-column cjs-player-profile__overview-column--recent">
                    {source === "j4l" && (
                      <ActivitySection resource={resources.activity} onRetry={resources.reload} />
                    )}
                    <RecentActivitySection
                      performance={resources.performance}
                      source={source}
                      onRetry={resources.reload}
                    />
                  </div>
                </div>
              </>
            )}
            {queryState.view === "runs" && (
              <BestRunsSection
                fps={queryState.fps}
                order={queryState.order}
                scores={resources.scores}
                sort={queryState.sort}
                onSortChange={(next) => setQueryState(next)}
                source={source}
                tops={resources.tops}
                onRetry={resources.reload}
              />
            )}
            {queryState.view === "progress" && (
              <PlayerRunProgression
                fps={queryState.fps}
                fpsFilter={
                  <PlayerFpsFilter
                    ariaLabel="Run analytics FPS"
                    fps={queryState.fps}
                    onChange={(fps) => setQueryState({ fps })}
                  />
                }
                mapId={queryState.map}
                onMapChange={(map) => setQueryState({ map })}
                onRetry={resources.reload}
                runs={resources.mapRuns}
                tops={resources.tops}
              />
            )}
            {queryState.view === "events" && (
              <WeeklyEventsSection resource={resources.events} onRetry={resources.reload} />
            )}
            {queryState.view === "routes" && (
              <RouteCompletionSection
                fps={queryState.rfps}
                maps={resources.maps}
                onClearFilters={() => setQueryState({ q: "", rfps: "all", status: "all" })}
                onFpsChange={(rfps) => setQueryState({ rfps })}
                onQueryChange={(query) => setQueryState({ q: query })}
                resource={resources.routes}
                source={source}
                query={queryState.q}
                status={queryState.status}
                onStatusChange={(status) => setQueryState({ status })}
                onRetry={resources.reload}
              />
            )}
          </div>
        )}
      </div>
    </Page>
  );
}

function PlayerFpsFilter({
  ariaLabel,
  fps,
  onChange,
}: {
  ariaLabel: string;
  fps: Fps;
  onChange: (fps: Fps) => void;
}) {
  return (
    <fieldset className="cjs-player-profile__fps-filter">
      <legend>FPS</legend>
      <SegmentedControl
        ariaLabel={ariaLabel}
        className="cjs-player-profile__fps-options"
        onChange={onChange}
        options={FPS_VALUES.map((value) => ({
          accessibleLabel: fpsLabel(value),
          label: value === "0" ? "Mix" : value,
          value,
        }))}
        value={fps}
      />
    </fieldset>
  );
}

function ProfileAccountDetails({ performance }: { performance: PlayerPerformanceStats | null }) {
  if (
    !performance ||
    (!performance.is_donator && performance.admin_level <= 0 && !performance.is_banned)
  ) {
    return null;
  }

  return (
    <ul className="cjs-player-profile__account-details" aria-label="Account details">
      {performance.is_donator && <li data-tone="success">Supporter</li>}
      {performance.admin_level > 0 && (
        <li>Administrator · Level {formatProfileNumber(performance.admin_level)}</li>
      )}
      {performance.is_banned && <li data-tone="danger">Banned</li>}
    </ul>
  );
}

function BackToPlayers() {
  return (
    <Link className="cjs-player-profile__back" href="/players" variant="muted">
      <ArrowLeft aria-hidden="true" size={16} />
      Back to players
    </Link>
  );
}

function ProfileNavigation({
  fps,
  mapId,
  playerId,
  source,
  view,
}: {
  fps: (typeof FPS_VALUES)[number];
  mapId: number;
  playerId: number;
  source: Source;
  view: PlayerProfileView;
}) {
  const views: ReadonlyArray<{ label: string; value: PlayerProfileView }> = [
    { label: "Overview", value: "overview" },
    { label: "Best runs", value: "runs" },
    { label: "Run analytics", value: "progress" },
    { label: "Route completion", value: "routes" },
    ...(source === "j4l" ? [{ label: "Weekly Cup", value: "events" } as const] : []),
  ];
  const navRef = useRef<HTMLElement>(null);

  // On phones the strip scrolls sideways; keep the active tab visible without moving the page.
  useEffect(() => {
    navRef.current
      ?.querySelector("[data-active]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view]);

  return (
    <nav ref={navRef} className="cjs-player-profile__tabs" aria-label="Player profile sections">
      {views.map((option) => (
        <a
          key={option.value}
          className="cjs-player-profile__tab"
          data-active={view === option.value || undefined}
          href={profileViewHref(playerId, source, option.value, fps, mapId)}
          aria-current={view === option.value ? "page" : undefined}
        >
          {option.label}
        </a>
      ))}
    </nav>
  );
}

function RecentActivitySection({
  onRetry,
  performance,
  source,
}: {
  onRetry: () => void;
  performance: ProfileResource<PlayerPerformanceStats>;
  source: Source;
}) {
  return (
    <ProfileSection
      className="cjs-player-profile__section--recent"
      description="Newest standing records first; some may be years old."
      icon={<CalendarClock size={19} />}
      id="player-recent-activity"
      title="Last records"
    >
      <ResourceState resource={performance} label="last records" onRetry={onRetry}>
        {(data) => (
          <div className="cjs-player-profile__recent">
            <div
              aria-label={`${formatProfileNumber(data.recent_tops.length)} last records`}
              className="cjs-player-profile__recent-scroll"
              role="region"
            >
              <RecentRuns runs={data.recent_tops} source={source} />
            </div>
            {data.oldest_top && <OldestRecord run={data.oldest_top} source={source} />}
          </div>
        )}
      </ResourceState>
    </ProfileSection>
  );
}

function OldestRecord({ run, source }: { run: SimpleTop; source: Source }) {
  return (
    <div className="cjs-player-profile__oldest-record">
      <div>
        <span>Oldest standing record</span>
        <Link href={mapDetailPath(run.cpid, { lookup: "cpid", source })}>{run.map_name}</Link>
      </div>
      <div>
        <RunRank rank={run.rank} />
        <Badge>{fpsLabel(run.fps)}</Badge>
        <span>{run.finish_date ? formatDate(run.finish_date) : "Date not provided"}</span>
      </div>
    </div>
  );
}

function RecentRuns({ runs, source }: { runs: readonly SimpleTop[]; source: Source }) {
  if (runs.length === 0) {
    return (
      <p className="cjs-player-profile__recent-empty">
        No recent leaderboard records yet. This is expected for new players and players without a
        ranked run.
      </p>
    );
  }

  return (
    <ul className="cjs-player-profile__recent-list" aria-label="Recent personal records">
      {runs.map((run) => (
        <li key={run.runid}>
          <div>
            <Link href={mapDetailPath(run.cpid, { lookup: "cpid", source })}>{run.map_name}</Link>
            <span>{run.finish_date ? formatDate(run.finish_date) : "Date not provided"}</span>
          </div>
          <div>
            <RunRank rank={run.rank} />
            <Badge>{fpsLabel(run.fps)}</Badge>
          </div>
        </li>
      ))}
    </ul>
  );
}

function RunRank({ rank }: { rank: number }) {
  const achievement = getRunAchievement(rank);

  if (!achievement) return <strong>#{rank}</strong>;

  return (
    <span
      className="cjs-player-profile__rank-achievement"
      data-achievement={achievement.tier}
      title={`${achievement.label} achievement`}
      aria-label={`Rank ${rank}, ${achievement.label}`}
    >
      <strong>#{rank}</strong>
    </span>
  );
}

function profileViewHref(
  playerId: number,
  source: Source,
  view: PlayerProfileView,
  fps: (typeof FPS_VALUES)[number],
  mapId: number,
): string {
  const search = new URLSearchParams({ fps, source, view });
  if (mapId > 0) search.set("map", String(mapId));
  return `/players/${playerId}?${search.toString()}`;
}

function HeroStats({
  performance,
  positions,
  rank,
  source,
}: {
  performance: ProfileResource<PlayerPerformanceStats>;
  positions: ProfileResource<PlayerLeaderboardPosition[]>;
  rank: ProfileResource<PlayerRankInfo>;
  source: Source;
}) {
  const stats = performance.data;

  if (!stats) {
    if (performance.status !== "loading") return null;
    return (
      <div className="cjs-player-profile__hero-stats" aria-hidden="true">
        <SkeletonGroup count={1} />
      </div>
    );
  }

  const best = positions.data?.reduce<PlayerLeaderboardPosition | null>(
    (current, position) => (current === null || position.rank < current.rank ? position : current),
    null,
  );
  const records = FPS_VALUES.reduce((total, fps) => total + (stats.nb_tops_per_fps[fps] ?? 0), 0);
  const rankInfo = source === "j4l" ? rank.data : null;
  const rankProgress = rankInfo
    ? rankInfo.maxed || rankInfo.xp_for_level <= 0
      ? 100
      : Math.min(100, Math.max(0, (rankInfo.xp_into_level / rankInfo.xp_for_level) * 100))
    : 0;

  return (
    <dl className="cjs-player-profile__hero-stats" aria-label="Player highlights">
      <HeroStat
        detail={`${formatProfileNumber(stats.total_maps_completed)} routes completed`}
        label="Route completion"
        progress={stats.maps_completed_ratio * 100}
        value={formatProfilePercent(stats.maps_completed_ratio)}
      />
      <HeroStat
        detail={`Top-10 placements ${formatProfileNumber(stats.top10_count)} · #1 placements ${formatProfileNumber(stats.top1_count)}`}
        label="Best board"
        value={
          best ? (
            <>
              <RunRank rank={best.rank} />{" "}
              <span className="cjs-player-profile__hero-board">
                {playerBoardLabel(best.leaderboard_type)}
              </span>
            </>
          ) : stats.best_rank === null ? (
            "Not ranked yet"
          ) : (
            `#${formatProfileNumber(stats.best_rank)}`
          )
        }
      />
      <HeroStat
        detail={
          stats.best_fps && stats.average_rank !== null
            ? `Best at ${fpsLabel(stats.best_fps)} · avg placement ${formatProfileDecimal(stats.average_rank)}`
            : "No ranked records yet"
        }
        label="Records"
        value={formatProfileNumber(records)}
      />
      {rankInfo && (
        <HeroStat
          emblem={
            <RankEmblem
              level={rankInfo.level}
              prestige={rankInfo.prestige}
              size="large"
              label={`${rankInfo.title || "Rank"}, level ${rankInfo.level_display || rankInfo.level}`}
            />
          }
          detail={`${rankInfo.title || "No title"} · ${
            rankInfo.maxed
              ? "Maximum level"
              : `${formatProfileNumber(rankInfo.xp_to_next)} XP to next`
          }`}
          label="Jump4Life rank"
          progress={rankProgress}
          tone="secondary"
          value={
            <>
              {rankInfo.prestige > 0 && (
                <small>Prestige {formatProfileNumber(rankInfo.prestige)} </small>
              )}
              Lv {rankInfo.level_display || rankInfo.level}
            </>
          }
        />
      )}
    </dl>
  );
}

function HeroStat({
  detail,
  emblem,
  label,
  progress,
  tone,
  value,
}: {
  detail: string;
  emblem?: ReactNode;
  label: string;
  progress?: number;
  tone?: "secondary";
  value: ReactNode;
}) {
  return (
    <div className="cjs-player-profile__hero-stat" data-tone={tone}>
      <dt>{label}</dt>
      <dd>
        <span className="cjs-player-profile__hero-value">
          {emblem}
          <strong>{value}</strong>
        </span>
        <span className="cjs-player-profile__hero-detail">{detail}</span>
        {progress !== undefined && <Meter value={progress} />}
      </dd>
    </div>
  );
}

function Meter({ value }: { value: number }) {
  return (
    <span className="cjs-player-profile__meter" aria-hidden="true">
      <span style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </span>
  );
}

function RecordsSection({
  href,
  onRetry,
  resource,
}: {
  href: string;
  onRetry: () => void;
  resource: ProfileResource<PlayerPerformanceStats>;
}) {
  return (
    <ProfileSection
      actions={
        <Link href={href} variant="standalone">
          All best runs
        </Link>
      }
      className="cjs-player-profile__section--records"
      description="Standing records this player holds at each frame rate."
      icon={<BarChart3 size={19} />}
      id="player-records"
      title="Records by FPS"
    >
      <ResourceState resource={resource} label="records by FPS" onRetry={onRetry}>
        {(performance) => {
          const counts = performance.nb_tops_per_fps;
          const max = Math.max(0, ...FPS_VALUES.map((fps) => counts[fps] ?? 0));
          return (
            <dl className="cjs-player-profile__fps-bars" aria-label="Record counts by FPS">
              {FPS_VALUES.map((fps) => {
                const count = counts[fps] ?? 0;
                return (
                  <div key={fps}>
                    <dt>{fps === "0" ? "Mix" : fps}</dt>
                    <dd>
                      <Meter value={max > 0 ? (count / max) * 100 : 0} />
                      <strong>{formatProfileNumber(count)}</strong>
                    </dd>
                  </div>
                );
              })}
            </dl>
          );
        }}
      </ResourceState>
    </ProfileSection>
  );
}

function leaderboardHref(position: PlayerLeaderboardPosition, source: Source): string {
  const search = new URLSearchParams({ source });
  if (position.leaderboard_type === "howmany") {
    search.set("board", "howmany");
  } else {
    search.set("board", `${position.leaderboard_type}-skill`);
    search.set("fps", position.fps);
  }
  return `/leaderboards?${search.toString()}`;
}

function PositionSection({
  fps,
  onFpsChange,
  onRetry,
  resource,
  source,
}: {
  fps: Fps;
  onFpsChange: (fps: Fps) => void;
  onRetry: () => void;
  resource: ProfileResource<PlayerLeaderboardPosition[]>;
  source: Source;
}) {
  return (
    <ProfileSection
      actions={
        <SegmentedControl
          ariaLabel="Leaderboard FPS"
          className="cjs-player-profile__fps-chips"
          onChange={onFpsChange}
          options={FPS_VALUES.map((value) => ({
            accessibleLabel: fpsLabel(value),
            label: value === "0" ? "Mix" : value,
            value,
          }))}
          value={fps}
        />
      }
      className="cjs-player-profile__section--position"
      description="Official placements on every published board."
      icon={<Medal size={19} />}
      id="player-position"
      title="Leaderboard positions"
    >
      <ResourceState resource={resource} label="leaderboard position" onRetry={onRetry}>
        {(positions) =>
          positions.length ? (
            <ul
              className="cjs-player-profile__board-grid"
              aria-label={`Leaderboard positions at ${fpsLabel(fps)}`}
            >
              {positions.map((position) => (
                <li key={`${position.leaderboard_type}-${position.fps}`}>
                  <span className="cjs-player-profile__board-label">
                    {playerBoardLabel(position.leaderboard_type)}
                  </span>
                  <span className="cjs-player-profile__board-rank">
                    <RunRank rank={position.rank} />
                  </span>
                  <span className="cjs-player-profile__board-meta">
                    Rating {formatProfileDecimal(position.rating)} · Score{" "}
                    {formatProfileNumber(position.score)}
                  </span>
                  <Link href={leaderboardHref(position, source)} variant="standalone">
                    View board
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              description="The leaderboard hasn't learned this player's name yet. A few more runs should get its attention."
              title="Not on the board… yet"
            />
          )
        }
      </ResourceState>
    </ProfileSection>
  );
}

function BestRunsSection({
  fps,
  onRetry,
  onSortChange,
  order,
  scores,
  sort,
  source,
  tops,
}: {
  fps: (typeof FPS_VALUES)[number];
  onRetry: () => void;
  onSortChange: (next: { sort: BestRunSort; order: SortOrder }) => void;
  order: SortOrder;
  scores: ProfileResource<PlayerJumpScores>;
  sort: BestRunSort;
  source: Source;
  tops: ProfileResource<TopRun[]>;
}) {
  const changeSort = (key: string) => {
    const next = key as BestRunSort;
    onSortChange({
      sort: next,
      order: next === sort ? (order === "asc" ? "desc" : "asc") : defaultBestRunOrder(next),
    });
  };
  const skillPoints = useMemo(
    () =>
      new Map(
        scores.status === "success"
          ? scores.data?.map_scores.map((score) => [score.map_id, score.score] as const)
          : undefined,
      ),
    [scores.data, scores.status],
  );
  const maxScore = Math.max(0, ...skillPoints.values());
  const columns = useMemo<readonly DataTableColumn<TopRun>[]>(
    () => [
      {
        id: "rank",
        header: "Rank",
        sortKey: "rank",
        cell: (run) => (
          <>
            <RunRank rank={run.rank} />
            {run.totalNr === undefined ? null : ` / ${run.totalNr}`}
          </>
        ),
      },
      {
        id: "map",
        header: "Map",
        priority: "primary",
        cell: (run) => (
          <Link href={mapDetailPath(run.cpid, { lookup: "cpid", source })}>{run.mapname}</Link>
        ),
      },
      {
        id: "time",
        header: "Time",
        align: "end",
        cell: (run) => formatRunTime(run),
      },
      {
        id: "nade-jumps",
        header: "Nade jumps",
        align: "end",
        cell: (run) => formatProfileNumber(run.nadejumps),
      },
      {
        id: "loads",
        header: "Loads",
        align: "end",
        cell: (run) => formatProfileNumber(run.load_count),
      },
      {
        id: "skill-points",
        header: "Skill points",
        align: "end",
        sortKey: "points",
        defaultOrder: "desc",
        cell: (run) => {
          const score = skillPoints.get(run.cpid);
          if (score === undefined) return null;
          return (
            <span className="cjs-player-profile__points">
              <Meter value={maxScore > 0 ? (score / maxScore) * 100 : 0} />
              <strong>{formatProfileNumber(score)}</strong>
            </span>
          );
        },
      },
      {
        id: "date",
        header: "Date",
        sortKey: "date",
        defaultOrder: "desc",
        cell: (run) => (run.time_created ? formatDate(run.time_created) : "—"),
      },
      ...(source === "j4l" && hasMapModels()
        ? [
            {
              id: "replay",
              header: "Replay",
              align: "end" as const,
              cell: (run: TopRun) => (
                <ReplayLink
                  label={`Watch replay of ${run.mapname} in ${formatRunTime(run)}`}
                  runId={run.run_id}
                  source={source}
                />
              ),
            },
          ]
        : []),
    ],
    [maxScore, skillPoints, source],
  );

  return (
    <ProfileSection
      className="cjs-player-profile__section--wide"
      description={`Every ${fpsLabel(fps)} personal best this player holds, ordered by ${sort === "rank" ? "rank" : sort === "points" ? "skill points" : "date"}.`}
      icon={<Trophy size={19} />}
      id="player-top-runs"
      title="Best runs"
    >
      <ResourceState resource={tops} label="best runs" onRetry={onRetry}>
        {(runs) =>
          runs.length ? (
            <div className="cjs-player-profile__best-runs">
              {scores.data && skillPoints.size > 0 && (
                <dl className="cjs-player-profile__stat-grid cjs-player-profile__skill-summary">
                  <ProfileStat label="Jump-skill rank" value={`#${scores.data.rank}`} />
                  <ProfileStat
                    label="Total skill points"
                    value={formatProfileNumber(scores.data.score)}
                  />
                  <ProfileStat label="Scoring maps" value={formatProfileNumber(skillPoints.size)} />
                </dl>
              )}
              <div className="cjs-data-table__mobile-sort" aria-label="Best runs sorting">
                <Select
                  label="Sort best runs"
                  value={sort}
                  onChange={(event) => {
                    const next = event.target.value as BestRunSort;
                    onSortChange({
                      sort: next,
                      order: next === sort ? order : defaultBestRunOrder(next),
                    });
                  }}
                >
                  <option value="rank">Rank</option>
                  <option value="points">Points</option>
                  <option value="date">Date</option>
                </Select>
                <Select
                  label="Sort direction"
                  value={order}
                  onChange={(event) =>
                    onSortChange({ sort, order: event.target.value as SortOrder })
                  }
                >
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </Select>
              </div>
              <DataTable
                caption={`Personal bests at ${fpsLabel(fps)}`}
                columns={columns}
                getRowKey={(run) => run.run_id ?? run.cpid}
                rows={sortBestRuns(runs, sort, order)}
                sort={{ key: sort, order, onSort: changeSort }}
              />
            </div>
          ) : (
            <EmptyState
              description={`This player has no recorded ${fpsLabel(fps)} personal bests yet. New runs will appear here.`}
              title="No ranked runs yet"
            />
          )
        }
      </ResourceState>
    </ProfileSection>
  );
}

function RouteCompletionSection({
  fps,
  maps,
  onClearFilters,
  onFpsChange,
  onQueryChange,
  onRetry,
  onStatusChange,
  query,
  resource,
  source,
  status,
}: {
  fps: RouteFps;
  maps: ProfileResource<GameMap[]>;
  onClearFilters: () => void;
  onFpsChange: (fps: RouteFps) => void;
  onQueryChange: (query: string) => void;
  onRetry: () => void;
  onStatusChange: (status: RouteCompletionStatus) => void;
  query: string;
  resource: ProfileResource<PlayerRouteCompletion[]>;
  source: Source;
  status: RouteCompletionStatus;
}) {
  const [visibleLimit, setVisibleLimit] = useState(100);
  const allFpsInventory = useMemo(
    () => createPlayerRouteInventory(maps.data ?? [], resource.data ?? []),
    [maps.data, resource.data],
  );
  const inventory = useMemo(
    () => routeInventoryAtFps(allFpsInventory, fps),
    [allFpsInventory, fps],
  );
  const summary = useMemo(() => summarizePlayerRouteInventory(inventory), [inventory]);
  // The API counts finishes per route across every FPS, so this total ignores the FPS filter.
  const totalFinishes = useMemo(
    () => summarizePlayerRouteInventory(allFpsInventory).totalFinishes,
    [allFpsInventory],
  );
  const fpsFiltered = fps !== "all";
  const catalogAvailable = maps.data !== null;
  const effectiveStatus = !catalogAvailable && status === "remaining" ? "all" : status;
  const filtersActive = query !== "" || effectiveStatus !== "all" || fpsFiltered;
  const filteredRoutes = useMemo(
    () => filterPlayerRouteInventory(inventory, { query, status: effectiveStatus }),
    [effectiveStatus, inventory, query],
  );
  const visibleRoutes = filteredRoutes.slice(0, visibleLimit);
  const completionPercent = summary.completionRate * 100;
  const completedWithHistory = summary.completed + summary.archivedCompleted;
  const completionLabel = fpsFiltered
    ? `Published completion at ${fpsLabel(fps)}`
    : "Published completion";

  useEffect(() => {
    setVisibleLimit(100);
  }, [effectiveStatus, inventory, query, source]);

  const columns = useMemo<readonly DataTableColumn<PlayerRouteInventoryItem>[]>(
    () => [
      {
        id: "map",
        header: "Map",
        priority: "primary",
        cell: (route) => (
          <span className="cjs-player-profile__route-map">
            <Link href={mapDetailPath(route.mapId, { source })}>{route.mapName}</Link>
            {catalogAvailable && !route.published && <Badge>Historical</Badge>}
          </span>
        ),
      },
      {
        id: "fps",
        header: "Finished at",
        cell: (route) =>
          route.completed ? (
            formatFpsList(route.fpsList)
          ) : route.fpsList.length > 0 ? (
            // Remaining at the filtered FPS, but finished at another.
            <span className="cjs-player-profile__route-pending">
              Not yet (only {formatFpsList(route.fpsList)})
            </span>
          ) : (
            <span className="cjs-player-profile__route-pending">Not yet</span>
          ),
      },
      {
        id: "finishes",
        header: fpsFiltered ? "Finishes (all FPS)" : "Finishes",
        align: "end",
        cell: (route) => formatProfileNumber(route.totalFinishes),
      },
      {
        id: "type",
        header: "Route type",
        cell: (route) => (route.routeType ? sentenceCase(route.routeType) : "Not provided"),
      },
    ],
    [catalogAvailable, fpsFiltered, source],
  );

  return (
    <ProfileSection
      className="cjs-player-profile__section--wide"
      description="Completed and remaining maps across this source's published route catalog."
      icon={<Route size={19} />}
      id="player-routes"
      title="Route completion"
    >
      {resource.status === "loading" && resource.data === null ? (
        <div className="cjs-player-profile__resource-state">
          <SkeletonGroup count={4} label="Loading route completion" />
        </div>
      ) : resource.error && resource.data === null ? (
        <div className="cjs-player-profile__resource-state">
          <ErrorState
            description={resource.error.message}
            onRetry={onRetry}
            title="Route completion unavailable"
          />
        </div>
      ) : maps.status === "loading" && maps.data === null ? (
        <div className="cjs-player-profile__resource-state">
          <SkeletonGroup count={4} label="Loading route inventory" />
        </div>
      ) : (
        <div className="cjs-player-profile__resource-content">
          {(resource.status === "refreshing" || maps.status === "refreshing") && (
            <p className="cjs-player-profile__resource-status" role="status" aria-live="polite">
              Refreshing route inventory…
            </p>
          )}
          {resource.error && (
            <div className="cjs-player-profile__resource-error" role="alert">
              <span>
                Completion refresh failed: {resource.error.message} Previous completion data is
                still shown.
              </span>
              <Button onClick={onRetry} size="small" variant="ghost">
                Try again
              </Button>
            </div>
          )}
          {maps.error && (
            <div className="cjs-player-profile__resource-error" role="alert">
              <span>
                Map catalog {maps.data === null ? "could not be loaded" : "refresh failed"}:{" "}
                {maps.error.message}
                {maps.data === null
                  ? " Completed routes remain available, but remaining and total counts are unavailable."
                  : " The previous catalog is still shown."}
              </span>
              <Button onClick={onRetry} size="small" variant="ghost">
                Try again
              </Button>
            </div>
          )}

          <div className="cjs-player-profile__route-dashboard">
            <dl
              className="cjs-player-profile__stat-grid cjs-player-profile__route-summary"
              aria-label="Route completion summary"
            >
              <ProfileStat label="Completed" value={formatProfileNumber(completedWithHistory)} />
              <ProfileStat
                label="Remaining"
                value={catalogAvailable ? formatProfileNumber(summary.remaining) : "Unavailable"}
              />
              <ProfileStat
                label="Published routes"
                value={catalogAvailable ? formatProfileNumber(summary.total) : "Unavailable"}
              />
              <ProfileStat
                label={fpsFiltered ? "Total finishes (all FPS)" : "Total finishes"}
                value={formatProfileNumber(totalFinishes)}
              />
            </dl>
            {catalogAvailable && summary.total > 0 && (
              <div className="cjs-player-profile__progress cjs-player-profile__route-progress">
                <div>
                  <span>{completionLabel}</span>
                  <strong>{formatProfilePercent(summary.completionRate)}</strong>
                </div>
                <progress
                  aria-label={`${formatProfilePercent(summary.completionRate)} of published routes completed${fpsFiltered ? ` at ${fpsLabel(fps)}` : ""}`}
                  max="100"
                  value={completionPercent}
                >
                  {formatProfilePercent(summary.completionRate)}
                </progress>
              </div>
            )}
            {catalogAvailable && summary.archivedCompleted > 0 && (
              <p
                className="cjs-player-profile__resource-status cjs-player-profile__route-history-note"
                role="note"
              >
                {formatProfileNumber(summary.archivedCompleted)} historical{" "}
                {summary.archivedCompleted === 1 ? "completion is" : "completions are"} included in
                the completed count and results, but excluded from the current published-route
                progress.
              </p>
            )}
          </div>

          <div className="cjs-player-profile__route-filters">
            <Input
              containerClassName="cjs-player-profile__route-search"
              label="Search routes"
              leading={<Search size={16} />}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Map name"
              type="search"
              value={query}
            />
            <fieldset className="cjs-player-profile__fps-filter cjs-player-profile__route-status-filter">
              <legend>Completion status</legend>
              <SegmentedControl<RouteCompletionStatus>
                ariaLabel="Route completion status"
                className="cjs-player-profile__fps-options"
                onChange={onStatusChange}
                options={[
                  {
                    accessibleLabel: `All ${inventory.length} available routes`,
                    label: `All ${inventory.length}`,
                    value: "all",
                  },
                  {
                    accessibleLabel: `${completedWithHistory} completed routes`,
                    label: `Completed ${completedWithHistory}`,
                    value: "completed",
                  },
                  {
                    accessibleLabel: catalogAvailable
                      ? `${summary.remaining} remaining routes`
                      : "Remaining routes unavailable",
                    disabled: !catalogAvailable,
                    label: `Remaining ${catalogAvailable ? summary.remaining : "—"}`,
                    value: "remaining",
                  },
                ]}
                value={effectiveStatus}
              />
            </fieldset>
            <fieldset className="cjs-player-profile__fps-filter cjs-player-profile__route-fps-filter">
              <legend>Finished at</legend>
              <SegmentedControl<RouteFps>
                ariaLabel="Route completion FPS"
                className="cjs-player-profile__fps-options"
                onChange={onFpsChange}
                options={ROUTE_FPS_VALUES.map((value) => ({
                  accessibleLabel: value === "all" ? "Any FPS" : fpsLabel(value),
                  label: value === "all" ? "Any" : value === "0" ? "Mix" : value,
                  value,
                }))}
                value={fps}
              />
            </fieldset>
          </div>

          <div className="cjs-player-profile__route-results-header">
            <p aria-live="polite" role="status">
              Showing <strong>{formatProfileNumber(visibleRoutes.length)}</strong> of{" "}
              <strong>{formatProfileNumber(filteredRoutes.length)}</strong> matching routes
            </p>
            {filtersActive && (
              <Button onClick={onClearFilters} size="small" variant="ghost">
                Clear filters
              </Button>
            )}
          </div>

          {visibleRoutes.length > 0 ? (
            <DataTable
              caption="Route completion inventory"
              columns={columns}
              getRowKey={(route) => route.routeId}
              rows={visibleRoutes}
            />
          ) : (
            <EmptyState
              action={
                filtersActive ? (
                  <Button onClick={onClearFilters} variant="secondary">
                    Clear route filters
                  </Button>
                ) : undefined
              }
              description={
                filtersActive
                  ? "Try another map name, completion status or FPS."
                  : "This source returned no maps for the route inventory."
              }
              title={filtersActive ? "No routes match these filters" : "No routes available"}
            />
          )}
          {visibleRoutes.length < filteredRoutes.length && (
            <div className="cjs-player-profile__route-load-more">
              <Button onClick={() => setVisibleLimit((limit) => limit + 100)} variant="secondary">
                Show more routes
              </Button>
              <p>
                {formatProfileNumber(visibleRoutes.length)} of{" "}
                {formatProfileNumber(filteredRoutes.length)} matching routes shown
              </p>
            </div>
          )}
        </div>
      )}
    </ProfileSection>
  );
}

function ActivitySection({
  onRetry,
  resource,
}: {
  onRetry: () => void;
  resource: ProfileResource<PlayerActivitySummary>;
}) {
  return (
    <ProfileSection
      className="cjs-player-profile__section--activity"
      description="Playing, spectating, and AFK time, plus movement totals."
      icon={<Activity size={19} />}
      id="player-activity"
      title="Time on Jump4Life"
    >
      <ResourceState resource={resource} label="lifetime activity" onRetry={onRetry}>
        {(activity) => (
          <div className="cjs-player-profile__activity">
            <TimeSplit activity={activity} />
            <dl className="cjs-player-profile__activity-highlights">
              <ProfileStat label="Jumps" value={formatProfileNumber(activity.jump_count)} />
              <ProfileStat label="Loads" value={formatProfileNumber(activity.load_count)} />
              <ProfileStat label="Saves" value={formatProfileNumber(activity.save_count)} />
              <ProfileStat label="Nade jumps" value={formatProfileNumber(activity.nadejumps)} />
            </dl>
            <details className="cjs-player-profile__activity-details">
              <summary>All tracking totals</summary>
              <dl
                className="cjs-player-profile__tracking-grid"
                aria-label="Activity tracking range"
              >
                <ProfileStat
                  label="First tracked"
                  value={activity.first_activity_at ? formatDate(activity.first_activity_at) : "—"}
                />
                <ProfileStat
                  label="Last tracked"
                  value={activity.last_activity_at ? formatDate(activity.last_activity_at) : "—"}
                />
                <ProfileStat label="Updated" value={formatDate(activity.updated_at)} />
              </dl>
              <dl className="cjs-player-profile__activity-grid">
                <ActivityStat
                  icon={<Clock3 />}
                  label="Playing"
                  value={formatDuration(activity.playing_ms)}
                />
                <ActivityStat
                  icon={<Gauge />}
                  label="Run attempts"
                  value={formatDuration(activity.run_attempt_ms)}
                />
                <ActivityStat
                  icon={<Gauge />}
                  label="Run time"
                  value={formatDuration(activity.runtime_ms)}
                />
                <ActivityStat
                  icon={<Activity />}
                  label="Spectating"
                  value={formatDuration(activity.spectating_ms)}
                />
                <ActivityStat
                  icon={<Clock3 />}
                  label="AFK"
                  value={formatDuration(activity.afk_ms)}
                />
                <ActivityStat
                  icon={<Clock3 />}
                  label="Playing AFK"
                  value={formatDuration(activity.playing_afk_ms)}
                />
                <ActivityStat
                  icon={<Clock3 />}
                  label="Spectating AFK"
                  value={formatDuration(activity.spectating_afk_ms)}
                />
                <ActivityStat
                  icon={<Route />}
                  label="Nade throws"
                  value={formatProfileNumber(activity.nadethrows)}
                />
                <ActivityStat
                  icon={<Route />}
                  label="Distance"
                  value={formatDistance(activity.distance_travelled)}
                />
              </dl>
            </details>
          </div>
        )}
      </ResourceState>
    </ProfileSection>
  );
}

const J4L_EVENTS_URL = "https://jump4life.org/events";

const SEASON_STATUS_LABELS: Record<string, string> = {
  active: "In progress",
  finished: "Finished",
};

const EVENT_SEASON_COLUMNS: readonly DataTableColumn<PlayerEventSeason>[] = [
  {
    id: "season",
    header: "Season",
    priority: "primary",
    cell: (season) => `Season ${season.season_id}`,
  },
  { id: "fps", header: "FPS", cell: (season) => season.fps },
  {
    id: "rank",
    header: "Rank",
    cell: (season) => eventRank(season.rank, season.participants),
  },
  {
    id: "points",
    header: "Points",
    align: "end",
    cell: (season) => formatProfileNumber(season.points),
  },
  {
    id: "wins",
    header: "Weekly wins",
    align: "end",
    cell: (season) => formatProfileNumber(season.weekly_wins),
  },
  {
    id: "status",
    header: "Status",
    cell: (season) => (
      <Badge tone={season.status === "active" ? "information" : "neutral"}>
        {SEASON_STATUS_LABELS[season.status] ?? sentenceCase(season.status)}
      </Badge>
    ),
  },
];

const EVENT_WEEK_COLUMNS: readonly DataTableColumn<PlayerEventWeek>[] = [
  {
    id: "week",
    header: "Week",
    priority: "primary",
    cell: (week) => `Week ${week.week_no} · Season ${week.season_id}`,
  },
  { id: "fps", header: "FPS", cell: (week) => week.fps },
  {
    id: "rank",
    header: "Rank",
    cell: (week) => eventRank(week.rank, week.participants),
  },
  {
    id: "points",
    header: "Points",
    align: "end",
    cell: (week) => formatProfileNumber(week.points),
  },
  {
    id: "maps",
    header: "Maps finished",
    align: "end",
    cell: (week) => formatProfileNumber(week.maps_finished),
  },
];

const SKIN_CATEGORIES = [
  ["outfit", "Outfits"],
  ["hat", "Hats"],
  ["cape", "Capes"],
  ["weapon", "Weapons"],
] as const;

const SKIN_SOURCE_LABELS: Record<string, string> = {
  buy: "Bought in the shop",
  member: "Member",
  prestige: "Prestige",
  donator: "Donator",
  free: "Free",
  allroutes: "Secret",
};

const SKIN_COLUMNS: readonly DataTableColumn<PlayerSkin>[] = [
  {
    id: "preview",
    header: "Preview",
    cell: (skin) =>
      skin.image ? (
        <img className="cjs-player-profile__skin-preview" src={skin.image} alt="" loading="lazy" />
      ) : (
        <span className="cjs-player-profile__skin-preview" aria-hidden="true">
          <ImageOff size={18} />
        </span>
      ),
  },
  {
    id: "name",
    header: "Skin",
    priority: "primary",
    cell: (skin) => (
      <span className="cjs-player-profile__skin-name">
        {skin.display_name}
        {skin.active && <Badge tone="success">Equipped</Badge>}
      </span>
    ),
  },
  {
    id: "source",
    header: "Unlocked by",
    cell: (skin) => SKIN_SOURCE_LABELS[skin.source] ?? sentenceCase(skin.source),
  },
];

function WeeklyEventsSection({
  onRetry,
  resource,
}: {
  onRetry: () => void;
  resource: ProfileResource<PlayerEvents>;
}) {
  return (
    <ProfileSection
      actions={
        <Link href={J4L_EVENTS_URL} target="_blank" rel="noreferrer" variant="standalone">
          All Weekly Cup results
          <ExternalLink aria-hidden="true" size={14} />
          <VisuallyHidden> (opens in a new tab)</VisuallyHidden>
        </Link>
      }
      className="cjs-player-profile__section--events"
      description="Season placements and finished weeks of the Jump4Life Weekly Cup."
      icon={<Trophy size={19} />}
      id="player-events"
      title="Weekly Cup"
    >
      {resource.status === "unsupported" ? (
        // 503: the J4L weekly-event tables are not migrated yet.
        <EmptyState
          description="Results appear here once the Jump4Life Weekly Cup goes live."
          title="The Weekly Cup is not available yet"
        />
      ) : (
        <ResourceState resource={resource} label="Weekly Cup results" onRetry={onRetry}>
          {(events) =>
            events.weeks.length || events.seasons.length ? (
              <div className="cjs-player-profile__table-stack">
                <DataTable
                  caption="Season placements"
                  captionVisible
                  columns={EVENT_SEASON_COLUMNS}
                  emptyMessage="No season placements yet."
                  getRowKey={(season) => `${season.season_id}-${season.fps}`}
                  rows={events.seasons}
                />
                <DataTable
                  caption="Weeks"
                  captionVisible
                  columns={EVENT_WEEK_COLUMNS}
                  emptyMessage="No finished weeks yet."
                  getRowKey={(week) => `${week.event_id}-${week.fps}`}
                  rows={events.weeks}
                />
              </div>
            ) : (
              <EmptyState
                description="This player has not placed in a finished Weekly Cup week yet. Results appear once a week closes."
                title="No Weekly Cup results yet"
              />
            )
          }
        </ResourceState>
      )}
    </ProfileSection>
  );
}

function eventRank(rank: number, participants: number): string {
  return `#${rank} of ${formatProfileNumber(participants)}`;
}

function SkinsSection({
  onRetry,
  resource,
}: {
  onRetry: () => void;
  resource: ProfileResource<PlayerSkin[]>;
}) {
  return (
    <ProfileSection
      className="cjs-player-profile__section--skins"
      description="Unlocked cosmetics; equipped ones are worn in game."
      icon={<Shirt size={19} />}
      id="player-skins"
      title="Skins"
    >
      <ResourceState resource={resource} label="skins" onRetry={onRetry}>
        {(skins) => {
          const groups = SKIN_CATEGORIES.map(([category, caption]) => ({
            caption,
            rows: skins.filter((skin) => skin.category === category),
          })).filter((group) => group.rows.length);
          return groups.length ? (
            <div className="cjs-player-profile__table-stack">
              {groups.map(({ caption, rows }) => (
                <DataTable
                  key={caption}
                  caption={caption}
                  captionVisible
                  columns={SKIN_COLUMNS}
                  getRowKey={(skin) => skin.skin_id}
                  rows={rows}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              description="This player has not unlocked any skins yet."
              title="No skins unlocked yet"
            />
          );
        }}
      </ResourceState>
    </ProfileSection>
  );
}

function TimeSplit({ activity }: { activity: PlayerActivitySummary }) {
  const segments = [
    { key: "playing", label: "Playing", ms: activity.playing_ms },
    { key: "spectating", label: "Spectating", ms: activity.spectating_ms },
    { key: "afk", label: "AFK", ms: activity.afk_ms },
  ];
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.ms), 0);

  if (total <= 0) return null;

  return (
    <div className="cjs-player-profile__time-split">
      <div className="cjs-player-profile__time-split-bar" aria-hidden="true">
        {segments.map((segment) => (
          <span
            key={segment.key}
            data-segment={segment.key}
            style={{ width: `${(Math.max(0, segment.ms) / total) * 100}%` }}
          />
        ))}
      </div>
      <dl className="cjs-player-profile__time-split-legend" aria-label="Time split">
        {segments.map((segment) => (
          <div key={segment.key} data-segment={segment.key}>
            <dt>{segment.label}</dt>
            <dd>{formatDuration(segment.ms)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ProfileSection({
  actions,
  children,
  className,
  description,
  icon,
  id,
  title,
}: {
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  description: string;
  icon: ReactNode;
  id: string;
  title: string;
}) {
  return (
    <section
      className={["cjs-player-profile__section", className].filter(Boolean).join(" ")}
      aria-labelledby={`${id}-title`}
    >
      <Panel className="cjs-player-profile__section-panel" padding="none">
        <header className="cjs-player-profile__section-header">
          <span aria-hidden="true">{icon}</span>
          <div>
            <h2 id={`${id}-title`}>{title}</h2>
            <p>{description}</p>
          </div>
          {actions && <div className="cjs-player-profile__section-actions">{actions}</div>}
        </header>
        {children}
      </Panel>
    </section>
  );
}

function ResourceState<Data>({
  children,
  label,
  onRetry,
  resource,
}: {
  children: (data: Data) => ReactNode;
  label: string;
  onRetry: () => void;
  resource: ProfileResource<Data>;
}) {
  if (resource.status === "loading" && resource.data === null) {
    return (
      <div className="cjs-player-profile__resource-state">
        <SkeletonGroup count={4} label={`Loading ${label}`} />
      </div>
    );
  }

  if (resource.error && resource.data === null) {
    return (
      <div className="cjs-player-profile__resource-state">
        <ErrorState
          description={resource.error.message}
          onRetry={onRetry}
          title={`${sentenceCase(label)} unavailable`}
        />
      </div>
    );
  }

  return (
    <div className="cjs-player-profile__resource-content">
      {resource.status === "refreshing" && (
        <p className="cjs-player-profile__resource-status" role="status" aria-live="polite">
          Refreshing {label}…
        </p>
      )}
      {resource.error && (
        <div className="cjs-player-profile__resource-error" role="alert">
          <span>Refresh failed: {resource.error.message} Previous data is still shown.</span>
          <Button onClick={onRetry} size="small" variant="ghost">
            Try again
          </Button>
        </div>
      )}
      {resource.data !== null && children(resource.data)}
    </div>
  );
}

function ProfileStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function ActivityStat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div>
      <dt>
        <span aria-hidden="true">{icon}</span>
        {label}
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

function parsePlayerId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const playerId = Number(value);
  return Number.isSafeInteger(playerId) && playerId > 0 ? playerId : null;
}

function sentenceCase(value: string): string {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
}
