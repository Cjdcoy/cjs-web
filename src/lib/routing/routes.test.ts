import { describe, expect, it } from "vitest";
import {
  getLegacyRedirect,
  mapDetailPath,
  mapViewerPath,
  matchRoute,
  playerDetailPath,
  playerRouteRunsPath,
  replayPath,
  routeDefinitions,
  type RouteLocation,
} from "./routes";

function location(pathname: string, search = "", hash = ""): RouteLocation {
  return { pathname, search, hash };
}

describe("route table", () => {
  it("publishes every application route", () => {
    expect(routeDefinitions.map(({ path }) => path)).toEqual([
      "/",
      "/leaderboards",
      "/recent",
      "/maps",
      "/maps/:mapId",
      "/maps/:mapId/3d",
      "/players",
      "/players/:playerId",
      "/replays/:runId",
      "/favorites",
      "/about",
      "*",
    ]);
  });

  it.each([
    ["/", "servers"],
    ["/leaderboards", "leaderboards"],
    ["/recent", "recent"],
    ["/maps", "maps"],
    ["/players/42", "player-detail"],
    ["/maps/42/3d", "map-viewer"],
    ["/replays/28591", "replay"],
    ["/favorites/", "favorites"],
    ["/about", "about"],
  ] as const)("matches a direct load of %s", (pathname, routeId) => {
    expect(matchRoute(pathname).id).toBe(routeId);
  });

  it("decodes detail parameters", () => {
    expect(matchRoute("/maps/mp%5Fjump")).toEqual({
      id: "map-detail",
      params: { mapId: "mp_jump" },
    });
  });

  it("returns the not-found route for an unknown path", () => {
    expect(matchRoute("/not-a-real-page")).toEqual({ id: "not-found", params: {} });
  });
});

describe("detail route links", () => {
  it("encodes map and player identifiers and query values", () => {
    expect(mapDetailPath("mp jump", { source: "j4l" })).toBe("/maps/mp%20jump?source=j4l");
    expect(mapDetailPath(19, { source: "jh", lookup: "cpid" })).toBe(
      "/maps/19?source=jh&lookup=cpid",
    );
    expect(playerDetailPath("12/3", "jh")).toBe("/players/12%2F3?source=jh");
    expect(playerRouteRunsPath(42, { checkpointId: 321, fps: "125", source: "jh" })).toBe(
      "/players/42?source=jh&view=progress&fps=125&map=321",
    );
    expect(mapViewerPath(19, "j4l")).toBe("/maps/19/3d?source=j4l");
    expect(replayPath(28591)).toBe("/replays/28591");
  });
});

describe("legacy route redirects", () => {
  it("replaces legacy map and player query routes", () => {
    expect(getLegacyRedirect(location("/map", "?mapid=73&source=j4l"))).toBe("/maps/73?source=j4l");
    expect(getLegacyRedirect(location("/player", "?playerid=91&source=jh", "#tops"))).toBe(
      "/players/91?source=jh#tops",
    );
  });

  it("keeps the legacy checkpoint lookup working", () => {
    expect(getLegacyRedirect(location("/map", "?source=jh&cpid=27"))).toBe(
      "/maps/27?source=jh&lookup=cpid",
    );
  });

  it("redirects incomplete legacy routes to their collection", () => {
    expect(getLegacyRedirect(location("/map", "?source=jh"))).toBe("/maps?source=jh");
    expect(getLegacyRedirect(location("/player"))).toBe("/players");
  });
});
