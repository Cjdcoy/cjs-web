import { encode } from "@msgpack/msgpack";
import { describe, expect, it, vi } from "vitest";

import {
  leaderboardFixture,
  mapPlayersPlaytimeFixture,
  mapsFixture,
  playerActivityFixture,
  playerEventsFixture,
  playerJumpScoresFixture,
  playerPerformanceFixture,
  playerPositionsFixture,
  playerRankFixture,
  playerRoutesFixture,
  playerSkinsFixture,
  playersFixture,
  rankLeaderboardFixture,
  recentRunsFixture,
  replayWatchAggregateFixture,
  replayViewCountsFixture,
  replayWatchRankingsFixture,
  replayWebViewAggregateFixture,
  replayWebViewSummaryFixture,
  topRunsFixture,
  trackerServersFixture,
} from "./__fixtures__/responses";
import { createJsonClient } from "./client";
import { createCjsApi } from "./endpoints";
import { UnsupportedCapabilityError } from "./errors";

describe("typed CJS API endpoints", () => {
  it("builds and normalizes every MVP endpoint", async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      urls.push(url.toString());
      return Response.json(responseFor(url.pathname));
    });
    const api = createCjsApi(
      createJsonClient({
        baseUrl: "https://example.test/proxy",
        fetch: fetchMock as typeof fetch,
        maxRetries: 0,
      }),
    );

    await expect(api.trackerServers({ source: "jh" })).resolves.toMatchObject({
      total_players: 1,
    });
    await expect(
      api.leaderboard({ source: "jh", kind: "speed-skill", fps: "125" }),
    ).resolves.toHaveLength(1);
    await expect(api.rankXpLeaderboard({ source: "j4l", limit: 2 })).resolves.toHaveLength(1);
    await expect(api.maps({ source: "jh" })).resolves.toHaveLength(1);
    await expect(
      api.mapTops({ source: "jh", checkpointId: "route / 1", fps: "125", limit: 2 }),
    ).resolves.toHaveLength(1);
    await expect(
      api.mapTopHistory({ source: "jh", checkpointId: 901, fps: "0" }),
    ).resolves.toHaveLength(1);
    await expect(
      api.mapPlayersPlaytime({ source: "j4l", mapId: 101, fps: "0", ender: "hard", limit: 50 }),
    ).resolves.toEqual([{ player_id: 501, player_name: "^2Runner", time_played: 7_440 }]);
    await expect(api.players({ source: "jh", sort: "last-seen" })).resolves.toHaveLength(1);
    await expect(
      api.searchPlayers({ source: "jh", name: "^1 Runner / ?", limit: 2 }),
    ).resolves.toHaveLength(1);
    await expect(api.playerPerformance({ source: "jh", playerId: 501 })).resolves.toMatchObject({
      best_rank: 1,
    });
    await expect(
      api.playerLeaderboardPositions({
        source: "jh",
        playerId: 501,
        fps: "125",
      }),
    ).resolves.toHaveLength(1);
    await expect(
      api.playerJumpScores({ source: "jh", playerId: 501, fps: "125" }),
    ).resolves.toMatchObject({
      map_scores: expect.arrayContaining([expect.objectContaining({ score: 1536 })]),
    });
    await expect(
      api.playerTops({ source: "jh", playerId: 501, fps: "125", limit: 2 }),
    ).resolves.toHaveLength(1);
    await expect(
      api.playerMapRuns({ source: "jh", playerId: 501, checkpointId: 901, fps: "125" }),
    ).resolves.toHaveLength(1);
    await expect(api.playerRoutes({ source: "jh", playerId: 501 })).resolves.toHaveLength(1);
    await expect(api.playerRank({ source: "j4l", playerId: 501 })).resolves.toMatchObject({
      level: 12,
    });
    await expect(
      api.playerActivitySummary({ source: "j4l", playerId: 501 }),
    ).resolves.toMatchObject({ jump_count: 2400 });
    await expect(api.playerEvents({ source: "j4l", playerId: 501 })).resolves.toMatchObject({
      weeks: [expect.objectContaining({ points: 431 })],
    });
    await expect(api.playerSkins({ source: "j4l", playerId: 501 })).resolves.toHaveLength(2);
    await expect(
      api.replayWatchAggregate({ source: "j4l", ownerPlayerId: 501 }),
    ).resolves.toMatchObject({ replay_count: 2, watch_count: 18 });
    await expect(
      api.replayWatchRankings({
        source: "j4l",
        mapId: 101,
        metric: "watch_count",
        limit: 5,
        offset: 0,
      }),
    ).resolves.toHaveLength(1);

    expect(urls).toEqual([
      "https://example.test/proxy/api/v1/tracker/servers?source=jh",
      "https://example.test/proxy/api/v1/leaderboard/speed-skill?source=jh&fps=125",
      "https://example.test/proxy/api/v1/leaderboard/rank-xp?source=j4l&limit=2",
      "https://example.test/proxy/api/v1/map/all?source=jh",
      "https://example.test/proxy/api/v1/map/tops?source=jh&fps=125&cpid=route+%2F+1&limit=2",
      "https://example.test/proxy/api/v1/map/top-history?source=jh&cpid=901&fps=0",
      "https://example.test/proxy/api/v1/map/players-playtime?source=j4l&mapid=101&fps=0&ender=hard&limit=50",
      "https://example.test/proxy/api/v1/player/all?source=jh&sort=last-seen",
      "https://example.test/proxy/api/v1/player/id-from-name?source=jh&name=%5E1+Runner+%2F+%3F&limit=2",
      "https://example.test/proxy/api/v1/player/performance-stats?source=jh&playerid=501",
      "https://example.test/proxy/api/v1/player/leaderboard-positions?source=jh&playerid=501&fps=125",
      "https://example.test/proxy/api/v1/player/jump-scores?source=jh&playerid=501&fps=125",
      "https://example.test/proxy/api/v1/player/tops?source=jh&playerid=501&fps=125&limit=2",
      "https://example.test/proxy/api/v1/player/map-runs?source=jh&playerid=501&cpid=901&fps=125",
      "https://example.test/proxy/api/v1/player/routes-completion?source=jh&playerid=501",
      "https://example.test/proxy/api/v1/player/rank?source=j4l&playerid=501",
      "https://example.test/proxy/api/v1/player/activity-summary?source=j4l&playerid=501",
      "https://example.test/proxy/api/v1/player/events?source=j4l&playerid=501",
      "https://example.test/proxy/api/v1/player/skins?source=j4l&playerid=501",
      "https://example.test/proxy/api/v1/replay/watch-aggregate?source=j4l&owner_playerid=501",
      "https://example.test/proxy/api/v1/replay/watch-rankings?source=j4l&metric=watch_count&mapid=101&limit=5&offset=0",
    ]);
  });

  it("pages recent runs with the requested filters", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(recentRunsFixture))
      .mockResolvedValueOnce(
        Response.json({ runs: (recentRunsFixture as { runs: unknown[] }).runs }),
      );
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await expect(api.recentRuns({ source: "jh", fps: "125", limit: 50 })).resolves.toMatchObject({
      nextCursor: "cursor-2",
      runs: [
        { rank: 1, totalNr: 5, player_id: 501, ender: null },
        { rank: 0, totalNr: 0, player_id: 502, ender: "checkpoint" },
      ],
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://example.test/api/v1/runs/recent?source=jh&fps=125&limit=50",
    );

    await expect(api.recentRuns({ source: "j4l", cursor: "cursor / 2" })).resolves.toMatchObject({
      nextCursor: null,
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://example.test/api/v1/runs/recent?source=j4l&cursor=cursor+%2F+2",
    );
  });

  it("reads the map record history identically from v2 JSON and positional MessagePack", async () => {
    const results: unknown[] = [];

    for (const format of ["json", "msgpack"] as const) {
      const requests: Array<{ accept: string | null; url: string }> = [];
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ accept: new Headers(init?.headers).get("Accept"), url: String(input) });
        return format === "msgpack"
          ? new Response(Uint8Array.from(encode(topHistoryRows.map(positionalRun))).buffer, {
              headers: { "Content-Type": "application/msgpack" },
            })
          : Response.json(topHistoryRows);
      });
      const api = createCjsApi(
        createJsonClient({
          baseUrl: "https://example.test",
          fetch: fetchMock as typeof fetch,
          format,
        }),
      );

      results.push(await api.mapTopHistory({ source: "jh", checkpointId: 4875, fps: "125" }));
      expect(requests).toEqual([
        {
          accept: format === "msgpack" ? "application/msgpack" : "application/json",
          url: "https://example.test/api/v2/map/top-history?source=jh&cpid=4875&fps=125",
        },
      ]);
    }

    expect(results[1]).toEqual(results[0]);
    expect(results[0]).toMatchObject([
      {
        rank: 1,
        totalNr: 3,
        player_id: 101,
        playername: "",
        ender: "",
        time_played: 123,
        time_played_string: "2:03.00",
        time_created: "2013-11-10T00:00:00+01:00",
        run_id: 1200,
      },
      { player_id: 102, playername: "^1Bra^7vo", nadejumps: 0, load_count: 3, fps: "125" },
      { player_id: 103, time_played_string: "1:10.10", run_id: 5120033, score: 0 },
    ]);
  });

  it("treats an empty or null record history as no records and keeps the HTTP status", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(new Response("404 page not found", { status: 404 }))
      .mockResolvedValueOnce(new Response("run history is syncing", { status: 503 }));
    const api = createCjsApi(
      createJsonClient({
        baseUrl: "https://example.test",
        fetch: fetchMock as typeof fetch,
        maxRetries: 0,
      }),
    );
    const request = () => api.mapTopHistory({ source: "j4l", checkpointId: 9, fps: "0" });

    await expect(request()).resolves.toEqual([]);
    await expect(request()).resolves.toEqual([]);
    await expect(request()).rejects.toMatchObject({ kind: "http", status: 404 });
    await expect(request()).rejects.toMatchObject({ kind: "http", status: 503 });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://example.test/api/v1/map/top-history?source=j4l&cpid=9&fps=0",
    );
  });

  it("composes owner and map replay filters in one request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(replayWatchRankingsFixture));
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await api.replayWatchRankings({
      source: "j4l",
      ownerPlayerId: 501,
      mapId: 101,
      metric: "unique_viewer_count",
      limit: 10,
      offset: 20,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://example.test/api/v1/replay/watch-rankings?source=j4l&metric=unique_viewer_count&owner_playerid=501&mapid=101&limit=10&offset=20",
    );
  });

  it("requests global replay watch rankings without an owner or map filter", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(replayWatchRankingsFixture));
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await api.replayWatchRankings({
      source: "j4l",
      metric: "last_watched_at",
      limit: 25,
      offset: 0,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://example.test/api/v1/replay/watch-rankings?source=j4l&metric=last_watched_at&limit=25&offset=0",
    );
  });

  it("rejects replay responses that do not match the requested scope", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          ...(replayWatchAggregateFixture as Record<string, unknown>),
          mapid: 999,
        }),
      )
      .mockResolvedValueOnce(Response.json(replayWatchRankingsFixture));
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await expect(api.replayWatchAggregate({ source: "j4l", mapId: 101 })).rejects.toMatchObject({
      kind: "invalid-response",
    });
    await expect(
      api.replayWatchRankings({
        source: "j4l",
        mapId: 999,
        metric: "watch_count",
      }),
    ).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("requests and validates the web replay-view endpoints", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(replayWebViewSummaryFixture))
      .mockResolvedValueOnce(Response.json(replayWebViewAggregateFixture))
      .mockResolvedValueOnce(Response.json(replayWatchRankingsFixture))
      .mockResolvedValueOnce(Response.json(replayViewCountsFixture));
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await expect(api.replayWebViewSummary({ source: "j4l", runId: 7001 })).resolves.toEqual({
      heat: {
        bucket_ms: 5_000,
        view_count: [1, 3, 3, 2],
        watch_ms: [5_000, 15_000, 16_000, 9_000],
      },
    });
    await expect(
      api.replayWebViewAggregate({ source: "j4l", ownerPlayerId: 501 }),
    ).resolves.toMatchObject({ watch_count: 18, unique_viewer_count: 11, avg_completion: 0.42 });
    await expect(
      api.replayWebViewRankings({ source: "j4l", mapId: 101, metric: "watch_count", limit: 1 }),
    ).resolves.toHaveLength(1);
    const counts = await api.replayViewCounts({ source: "j4l", runIds: [7001, 7002, 7001] });
    expect([...counts]).toEqual([
      [7001, { web: 1_234, in_game: 340 }],
      [7002, { web: 0, in_game: 0 }],
    ]);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://example.test/api/v1/replay/web-view-summary?source=j4l&run_id=7001",
      "https://example.test/api/v1/replay/web-view-aggregate?source=j4l&owner_playerid=501",
      "https://example.test/api/v1/replay/web-view-rankings?source=j4l&metric=watch_count&mapid=101&limit=1",
      "https://example.test/api/v1/replay/view-counts?source=j4l&run_ids=7001%2C7002",
    ]);
  });

  it("rejects invalid web replay-view arguments and responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ heat: { bucket_ms: 5_000, view_count: [1, 2], watch_ms: [1] } }),
      )
      .mockResolvedValueOnce(
        Response.json({ ...(replayWebViewAggregateFixture as object), avg_completion: 1.5 }),
      )
      .mockResolvedValueOnce(Response.json({ "7001": { web: "many", in_game: 0 } }));
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await expect(api.replayViewCounts({ source: "j4l", runIds: [] })).rejects.toMatchObject({
      kind: "invalid-argument",
    });
    await expect(
      api.replayViewCounts({ source: "j4l", runIds: Array.from({ length: 101 }, (_, i) => i + 1) }),
    ).rejects.toMatchObject({ kind: "invalid-argument" });
    await expect(api.replayWebViewSummary({ source: "j4l", runId: 0 })).rejects.toMatchObject({
      kind: "invalid-argument",
    });
    await expect(api.replayWebViewSummary({ source: "jh", runId: 1 })).rejects.toBeInstanceOf(
      UnsupportedCapabilityError,
    );
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(api.replayWebViewSummary({ source: "j4l", runId: 7001 })).rejects.toMatchObject({
      kind: "invalid-response",
    });
    await expect(
      api.replayWebViewAggregate({ source: "j4l", ownerPlayerId: 501 }),
    ).rejects.toMatchObject({ kind: "invalid-response" });
    await expect(api.replayViewCounts({ source: "j4l", runIds: [7001] })).rejects.toMatchObject({
      kind: "invalid-response",
    });
  });

  it("omits FPS for the howmany leaderboard because the API does not support it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(leaderboardFixture));
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await api.leaderboard({ source: "jh", kind: "howmany", fps: "125" });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://example.test/api/v1/leaderboard/howmany?source=jh",
    );
  });

  it("rejects J4L-only capabilities before fetch", async () => {
    const fetchMock = vi.fn();
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await expect(api.playerRank({ source: "jh", playerId: 501 })).rejects.toBeInstanceOf(
      UnsupportedCapabilityError,
    );
    await expect(api.playerActivitySummary({ source: "jh", playerId: 501 })).rejects.toBeInstanceOf(
      UnsupportedCapabilityError,
    );
    await expect(api.playerEvents({ source: "jh", playerId: 501 })).rejects.toBeInstanceOf(
      UnsupportedCapabilityError,
    );
    await expect(api.playerSkins({ source: "jh", playerId: 501 })).rejects.toBeInstanceOf(
      UnsupportedCapabilityError,
    );
    await expect(api.rankXpLeaderboard({ source: "jh" })).rejects.toBeInstanceOf(
      UnsupportedCapabilityError,
    );
    await expect(
      api.replayWatchAggregate({ source: "jh", ownerPlayerId: 501 }),
    ).rejects.toBeInstanceOf(UnsupportedCapabilityError);
    await expect(
      api.replayWatchRankings({ source: "jh", metric: "watch_count" }),
    ).rejects.toBeInstanceOf(UnsupportedCapabilityError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects invalid input before fetch", async () => {
    const fetchMock = vi.fn();
    const api = createCjsApi(
      createJsonClient({ baseUrl: "https://example.test", fetch: fetchMock as typeof fetch }),
    );

    await expect(api.searchPlayers({ source: "jh", name: "   " })).rejects.toMatchObject({
      kind: "invalid-argument",
    });
    await expect(api.playerTops({ source: "jh", playerId: -1, fps: "125" })).rejects.toMatchObject({
      kind: "invalid-argument",
    });
    await expect(
      api.playerMapRuns({ source: "jh", playerId: 501, checkpointId: "", fps: "125" }),
    ).rejects.toMatchObject({ kind: "invalid-argument" });
    await expect(
      api.mapTopHistory({ source: "jh", checkpointId: " ", fps: "125" }),
    ).rejects.toMatchObject({ kind: "invalid-argument" });
    await expect(
      // @ts-expect-error The API names mixed FPS "0"; the literal "mix" is a 400 there.
      api.mapTopHistory({ source: "jh", checkpointId: 901, fps: "mix" }),
    ).rejects.toMatchObject({ kind: "invalid-argument" });
    await expect(
      api.replayWatchAggregate({ source: "j4l", ownerPlayerId: 0 }),
    ).rejects.toMatchObject({ kind: "invalid-argument" });
    await expect(
      // @ts-expect-error The runtime boundary must also reject untyped aggregate callers without a scope.
      api.replayWatchAggregate({ source: "j4l" }),
    ).rejects.toMatchObject({ kind: "invalid-argument" });
    await expect(
      api.replayWatchRankings({
        source: "j4l",
        mapId: -1,
        metric: "watch_count",
      }),
    ).rejects.toMatchObject({ kind: "invalid-argument" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

function responseFor(pathname: string): unknown {
  if (pathname.endsWith("/tracker/servers")) return trackerServersFixture;
  if (pathname.endsWith("/leaderboard/rank-xp")) return rankLeaderboardFixture;
  if (pathname.includes("/leaderboard/")) return leaderboardFixture;
  if (pathname.endsWith("/map/all")) return mapsFixture;
  if (pathname.endsWith("/map/tops")) return topRunsFixture;
  if (pathname.endsWith("/map/top-history")) return topRunsFixture;
  if (pathname.endsWith("/map/players-playtime")) return mapPlayersPlaytimeFixture;
  if (pathname.endsWith("/player/all") || pathname.endsWith("/player/id-from-name")) {
    return playersFixture;
  }
  if (pathname.endsWith("/player/performance-stats")) return playerPerformanceFixture;
  if (pathname.endsWith("/player/leaderboard-positions")) return playerPositionsFixture;
  if (pathname.endsWith("/player/jump-scores")) return playerJumpScoresFixture;
  if (pathname.endsWith("/player/tops")) return topRunsFixture;
  if (pathname.endsWith("/player/map-runs")) return topRunsFixture;
  if (pathname.endsWith("/player/routes-completion")) return playerRoutesFixture;
  if (pathname.endsWith("/player/rank")) return playerRankFixture;
  if (pathname.endsWith("/player/activity-summary")) return playerActivityFixture;
  if (pathname.endsWith("/player/events")) return playerEventsFixture;
  if (pathname.endsWith("/player/skins")) return playerSkinsFixture;
  if (pathname.endsWith("/replay/watch-aggregate")) return replayWatchAggregateFixture;
  if (pathname.endsWith("/replay/watch-rankings")) return replayWatchRankingsFixture;
  throw new Error(`Unhandled fixture path: ${pathname}`);
}

/** The contract's sample: `source` omitted, `ender` empty, a placeholder date, a nameless player. */
const topHistoryRows = [
  {
    rank: 1,
    totalNr: 3,
    player_id: 101,
    playername: "",
    mapname: "mp_6jump",
    cpid: 4875,
    ender: "",
    nadejumps: 0,
    time_played_string: "2:03.00",
    time_played: 123,
    load_count: 14,
    save_count: 22,
    nade_throws: 0,
    time_created: "2013-11-10T00:00:00+01:00",
    run_id: 1200,
    fps: "125",
    type: "jump",
    score: 0,
  },
  {
    rank: 1,
    totalNr: 3,
    player_id: 102,
    playername: "^1Bra^7vo",
    mapname: "mp_6jump",
    cpid: 4875,
    ender: "",
    nadejumps: 0,
    time_played_string: "1:26.55",
    time_played: 86,
    load_count: 3,
    save_count: 9,
    nade_throws: 0,
    time_created: "2016-07-02T21:14:55+02:00",
    run_id: 88410,
    fps: "125",
    type: "jump",
    score: 0,
  },
  {
    rank: 1,
    totalNr: 3,
    player_id: 103,
    playername: "charlie",
    mapname: "mp_6jump",
    cpid: 4875,
    ender: "",
    nadejumps: 0,
    time_played_string: "1:10.10",
    time_played: 70,
    load_count: 0,
    save_count: 0,
    nade_throws: 0,
    time_created: "2024-02-18T17:45:09+01:00",
    run_id: 5120033,
    fps: "125",
    type: "jump",
    score: 0,
  },
];

/** The 19-field positional `PlayerRun` of the MessagePack encoding; field 0 is the source. */
function positionalRun(run: (typeof topHistoryRows)[number]): unknown[] {
  return [
    "",
    run.rank,
    run.totalNr,
    run.player_id,
    run.playername,
    run.mapname,
    run.cpid,
    run.ender,
    run.nadejumps,
    run.time_played_string,
    run.time_played,
    run.load_count,
    run.save_count,
    run.nade_throws,
    run.time_created,
    run.run_id,
    run.fps,
    run.type,
    run.score,
  ];
}
