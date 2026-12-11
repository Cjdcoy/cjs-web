import { describe, expect, it } from "vitest";
import {
  filterServers,
  InvalidServerDashboardError,
  normalizeServerDashboard,
  pingQuality,
  sortServersByActivity,
} from "./serverModel";

describe("server dashboard normalizer", () => {
  it("normalizes partial servers and computes omitted summary values", () => {
    const dashboard = normalizeServerDashboard({
      servers: [
        {
          domain: "cod2.example.invalid",
          ip: "203.0.113.10",
          port: 28_960,
          map: "mp_training",
          mapid: 101,
          game_type: "classic_jump",
          players: null,
          online: true,
        },
      ],
    });

    expect(dashboard).toMatchObject({
      omittedServerCount: 0,
      onlineServers: 1,
      totalPlayers: 0,
    });
    expect(dashboard.servers[0]).toMatchObject({
      connectionAddress: "cod2.example.invalid:28960",
      game: "cod2",
      mapName: "mp_training",
      playerCount: 0,
      players: null,
    });
  });

  it("drops unusable entries and safely normalizes malformed optional fields", () => {
    const dashboard = normalizeServerDashboard({
      servers: [
        null,
        {},
        {
          domain: "https://not-a-host.invalid/path",
          ip: "not a host",
          port: 70_000,
          map: "mp_partial",
          mapid: -1,
          game_type: 42,
          players: [
            null,
            { playername: "^2Runner", playerid: 7, ping: 38, admin: 5 },
            { playername: "Ghost", playerid: 0, ping: 12, admin: -1 },
          ],
          player_count: "two",
          online: "yes",
        },
      ],
      online_servers: -3,
      total_players: "many",
    });

    expect(dashboard.omittedServerCount).toBe(2);
    expect(dashboard.totalPlayers).toBe(2);
    expect(dashboard.onlineServers).toBe(0);
    expect(dashboard.servers[0]).toMatchObject({
      connectionAddress: null,
      game: "cod2",
      mapId: null,
      online: false,
      playerCount: 2,
      players: [
        { admin: 5, id: 7, name: "^2Runner", ping: 38 },
        { admin: 0, id: null, name: "Ghost", ping: 12 },
      ],
      port: null,
    });
  });

  it("rejects a malformed root payload with safe context", () => {
    expect(() => normalizeServerDashboard({ servers: "unavailable" })).toThrow(
      InvalidServerDashboardError,
    );
  });

  it("filters only servers that currently report players", () => {
    const dashboard = normalizeServerDashboard({
      servers: [
        { domain: "empty.invalid", map: "mp_empty", player_count: 0, game_type: "COD2" },
        { domain: "busy.invalid", map: "mp_busy", player_count: 3, game_type: "COD2" },
        { domain: "cod4.invalid", map: "mp_cod4", player_count: 2, game_type: "COD4" },
      ],
    });

    expect(filterServers(dashboard.servers, false)).toHaveLength(2);
    expect(filterServers(dashboard.servers, true).map((server) => server.domain)).toEqual([
      "busy.invalid",
    ]);
    expect(
      filterServers(dashboard.servers, false, ["cod4"]).map((server) => server.domain),
    ).toEqual(["cod4.invalid"]);
  });
});

describe("server activity ordering", () => {
  it("puts COD2 first, then the busiest servers, and keeps the feed order between ties", () => {
    const servers = [
      { id: "empty-a", game: "cod2", playerCount: 0 },
      { id: "cod4-busiest", game: "cod4", playerCount: 9 },
      { id: "busy", game: "cod2", playerCount: 3 },
      { id: "cod4-empty", game: "cod4", playerCount: 0 },
      { id: "empty-b", game: "cod2", playerCount: 0 },
      { id: "busiest", game: "cod2", playerCount: 7 },
      { id: "busy-later", game: "cod2", playerCount: 3 },
    ] as const;

    expect(sortServersByActivity(servers).map(({ id }) => id)).toEqual([
      "busiest",
      "busy",
      "busy-later",
      "empty-a",
      "empty-b",
      "cod4-busiest",
      "cod4-empty",
    ]);
    expect(servers[0]?.id).toBe("empty-a");
  });

  it("grades pings", () => {
    expect([45, 99, 100, 199, 200, 999].map(pingQuality)).toEqual([
      "good",
      "good",
      "fair",
      "fair",
      "poor",
      "poor",
    ]);
  });
});
