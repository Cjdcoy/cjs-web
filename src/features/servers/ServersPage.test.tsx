import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SourceProvider } from "../../lib/routing";
import { ServersPage, type ServersPageProps } from "./ServersPage";
import type { ServerLoader } from "./useLiveServers";

const serverPayload: unknown = {
  servers: [
    {
      domain: "cod2.example.invalid",
      ip: "203.0.113.10",
      port: 28_960,
      map: "mp_cjs_training",
      mapid: 101,
      game_type: "jump",
      players: [{ playername: "^2Runner", playerid: 501, ping: 42, admin: 0 }],
      player_count: 1,
      online: true,
    },
    {
      domain: "empty.example.invalid",
      ip: "203.0.113.11",
      port: 28_961,
      map: "mp_cjs_empty",
      mapid: 102,
      game_type: "jump",
      players: [],
      player_count: 0,
      online: false,
    },
  ],
  total_players: 1,
  online_servers: 1,
};

const emptyServerPayload: unknown = {
  servers: [],
  total_players: 0,
  online_servers: 0,
};

function loadJ4l(payload: unknown = serverPayload) {
  return vi.fn<ServerLoader>(async (source) => (source === "j4l" ? payload : emptyServerPayload));
}

/** Each tracker reports one populated and one empty server; JumpersHeaven's is the busiest. */
function loadBothSources() {
  return vi.fn<ServerLoader>(async (source) => ({
    servers:
      source === "j4l"
        ? [
            { domain: "empty.jump4life.invalid", map: "mp_a", player_count: 0, online: true },
            { domain: "quiet.jump4life.invalid", map: "mp_b", player_count: 1, online: true },
          ]
        : [
            { domain: "empty.jumpersheaven.invalid", map: "mp_c", player_count: 0, online: true },
            { domain: "busy.jumpersheaven.invalid", map: "mp_d", player_count: 3, online: true },
          ],
  }));
}

function headingNames(container: HTMLElement) {
  return within(container)
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
}

describe("ServersPage", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders compact controls, server data, links, and only valid connection actions", async () => {
    const user = userEvent.setup();
    const clipboardSpy = vi.spyOn(navigator.clipboard, "writeText");
    const loader = loadJ4l();
    const { container } = renderPage({ loadServers: loader });

    const pageHeading = screen.getByRole("heading", { level: 1, name: "Live servers" });
    expect(pageHeading).toHaveClass("cjs-visually-hidden");
    expect(container.querySelector(".cjs-page-heading")).not.toBeInTheDocument();
    expect(screen.queryByText("Live activity")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/current JumpersHeaven and Jump4Life servers/i),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Loading live server data.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "cod2.example.invalid" })).toBeVisible();
    expect(screen.getByRole("link", { name: "mp_cjs_training" })).toHaveAttribute(
      "href",
      "/maps/101?source=j4l&lookup=cpid",
    );
    expect(screen.getByText("Runner")).toBeVisible();
    expect(screen.getByRole("link", { name: "Runner" })).toHaveAttribute(
      "href",
      "/players/501?source=j4l",
    );
    expect(container.querySelector('[data-cod-color="2"]')).toHaveTextContent("Runner");
    expect(container.querySelector(".servers-page__hero")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Live server summary")).not.toBeInTheDocument();
    expect(screen.queryByText("COD2 live data")).not.toBeInTheDocument();
    expect(screen.queryByText(/Current server, map, and player activity/)).not.toBeInTheDocument();
    const addressControls = screen.getAllByRole("button", { name: /^Copy / });
    expect(addressControls).toHaveLength(2);
    expect(screen.getByRole("group", { name: "Game versions" })).toBeVisible();
    expect(loader).toHaveBeenCalledWith("j4l", expect.any(AbortSignal));
    expect(loader).toHaveBeenCalledWith("jh", expect.any(AbortSignal));
    expect(screen.queryByText("Server address")).not.toBeInTheDocument();
    expect(screen.queryByText("Current map")).not.toBeInTheDocument();
    expect(screen.queryByText("Connected players")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Players/ })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Players" })).toBeVisible();
    // Only the populated server shows a count over its map art.
    const playerCounts = container.querySelectorAll(".server-card__count");
    expect(playerCounts).toHaveLength(1);
    expect(playerCounts[0]).toHaveTextContent("1 player online");
    expect(playerCounts[0]?.closest(".server-card__map")).not.toBeNull();
    expect(screen.getByRole("img", { name: "Server online" })).toHaveAttribute(
      "data-tooltip",
      "Online",
    );
    expect(screen.getByRole("img", { name: "Server offline" })).toHaveAttribute(
      "data-tooltip",
      "Offline",
    );
    expect(screen.getByRole("img", { name: "Server online" })).not.toHaveAttribute("title");
    expect(screen.getByText("cod2.example.invalid:28960")).toBeVisible();
    await user.click(addressControls[0]);
    expect(clipboardSpy).toHaveBeenCalledWith("cod2.example.invalid:28960");
    expect(addressControls[0]).toHaveAccessibleName("cod2.example.invalid:28960 copied");
    expect(addressControls[0]).toHaveAttribute("title", "Copied");
    expect(addressControls[0]).toHaveTextContent("cod2.example.invalid:28960");
    expect(screen.queryByText("Mode", { selector: "dt" })).not.toBeInTheDocument();

    const mapImage = container.querySelector<HTMLImageElement>(".server-card__visual-image");
    expect(mapImage).toHaveAttribute("src", "/maps/cards/mp_cjs_training.avif");
    expect(mapImage).toHaveAttribute(
      "srcset",
      "/maps/thumbs/mp_cjs_training.avif 480w, /maps/cards/mp_cjs_training.avif 960w",
    );
    expect(mapImage).toHaveAttribute("sizes", "(max-width: 48rem) 100vw, 33vw");
    fireEvent.error(mapImage as HTMLImageElement);
    expect(
      container.querySelector('[src="/maps/cards/mp_cjs_training.avif"]'),
    ).not.toBeInTheDocument();
  });

  it("keeps partial data usable and announces omitted malformed entries", async () => {
    const loader = loadJ4l({
      servers: [
        null,
        {
          domain: "partial.example.invalid",
          ip: "203.0.113.12",
          port: 28_960,
          map: "mp_partial",
          mapid: 103,
          game_type: "classic_jump",
          players: null,
          online: true,
        },
      ],
    });
    renderPage({ loadServers: loader });

    const partial = await screen.findByRole("heading", { name: "partial.example.invalid" });
    // No roster and no count: it is listed with the empty servers.
    expect(screen.getByRole("region", { name: "Empty servers 1" })).toContainElement(partial);
    expect(screen.getByText("One incomplete server entry could not be shown.")).toBeVisible();
    expect(screen.queryByText("Classic Jump")).not.toBeInTheDocument();
  });

  it("renders a deliberate empty state", async () => {
    renderPage({
      loadServers: vi.fn(async () => emptyServerPayload),
    });

    expect(await screen.findByRole("heading", { name: "No servers are reporting" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Refresh server feeds" })).toBeEnabled();
  });

  it("holds the loading state for a slow response", async () => {
    const j4lDeferred = createDeferred<unknown>();
    const jhDeferred = createDeferred<unknown>();
    renderPage({
      loadServers: vi.fn((source) => (source === "j4l" ? j4lDeferred.promise : jhDeferred.promise)),
    });

    expect(screen.getByText("Loading live server data.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "cod2.example.invalid" })).not.toBeInTheDocument();

    j4lDeferred.resolve(serverPayload);
    expect(await screen.findByRole("heading", { name: "cod2.example.invalid" })).toBeVisible();
    // One tracker alone would undercount, so the summary waits for the other.
    expect(screen.getByText("Loading live server data.")).toBeVisible();

    jhDeferred.resolve(emptyServerPayload);
    expect(await screen.findByText("1 player on 1 of 2 servers")).toBeVisible();
  });

  it("aborts its pending request when the view unmounts", async () => {
    const requestSignals: AbortSignal[] = [];
    const loader: ServerLoader = (_source, signal) => {
      requestSignals.push(signal);
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      });
    };
    const view = renderPage({ loadServers: loader });

    await waitFor(() => expect(requestSignals).toHaveLength(2));
    view.unmount();

    expect(requestSignals[0]?.aborted).toBe(true);
    expect(requestSignals[1]?.aborted).toBe(true);
  });

  it("shows a safe error and retries a failed initial request", async () => {
    const attempts: Record<"j4l" | "jh", number> = { j4l: 0, jh: 0 };
    const loader = vi.fn<ServerLoader>(async (source) => {
      attempts[source] += 1;
      if (attempts[source] === 1) throw new Error("sensitive upstream detail");
      return source === "j4l" ? serverPayload : emptyServerPayload;
    });
    const user = userEvent.setup();
    renderPage({ loadServers: loader });

    expect(
      await screen.findByRole("heading", { name: "Live servers are unavailable" }),
    ).toBeVisible();
    expect(screen.queryByText("sensitive upstream detail")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry server feeds" }));
    expect(await screen.findByRole("heading", { name: "cod2.example.invalid" })).toBeVisible();
    expect(loader).toHaveBeenCalledTimes(4);
  });

  it("keeps successful data visible when a refresh fails", async () => {
    const attempts: Record<"j4l" | "jh", number> = { j4l: 0, jh: 0 };
    const loader = vi.fn<ServerLoader>(async (source) => {
      attempts[source] += 1;
      if (attempts[source] > 1) throw new Error("offline");
      return source === "j4l" ? serverPayload : emptyServerPayload;
    });
    const user = userEvent.setup();
    renderPage({ loadServers: loader });

    expect(await screen.findByRole("heading", { name: "cod2.example.invalid" })).toBeVisible();
    const refreshButton = screen.getByRole("button", { name: "Refresh" });
    expect(refreshButton).toHaveAttribute("title", "Refresh");
    expect(refreshButton).toHaveAttribute("data-variant", "ghost");
    expect(refreshButton).toHaveTextContent("");
    await user.click(refreshButton);

    expect(await screen.findByText("Jump4Life refresh failed.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "cod2.example.invalid" })).toBeVisible();
    expect(screen.getByText(/Data may be stale/)).toBeVisible();
  });

  it("round-trips filters and layout through the URL", async () => {
    const user = userEvent.setup();
    renderPage({ loadServers: loadJ4l() });

    expect(await screen.findByRole("heading", { name: "empty.example.invalid" })).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Populated only" }));

    expect(
      screen.queryByRole("heading", { name: "empty.example.invalid" }),
    ).not.toBeInTheDocument();
    expect(window.location.search).toContain("populated=1");

    await user.click(screen.getByRole("radio", { name: "List view" }));
    expect(window.location.search).toContain("view=list");
    expect(screen.getByLabelText("1 matching live server")).toHaveAttribute("data-view", "list");
  });

  it("warns about one unavailable source and retries it in place", async () => {
    let jhAttempts = 0;
    const loader = vi.fn<ServerLoader>(async (source) => {
      if (source === "jh" && ++jhAttempts === 1) throw new Error("offline");
      return {
        servers: [
          {
            domain: source === "j4l" ? "visible-j4l.invalid" : "visible-jh.invalid",
            map: source === "j4l" ? "mp_j4l" : "mp_jh",
            player_count: 0,
            online: true,
          },
        ],
      };
    });
    const user = userEvent.setup();
    renderPage({ loadServers: loader });

    expect(await screen.findByRole("heading", { name: "visible-j4l.invalid" })).toBeVisible();
    expect(await screen.findByText("JumpersHeaven is unavailable.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Jump4Life" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry JumpersHeaven" }));
    expect(await screen.findByRole("heading", { name: "visible-jh.invalid" })).toBeVisible();
    expect(screen.queryByText("JumpersHeaven is unavailable.")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "visible-j4l.invalid" })).toBeVisible();
  });

  it("shows admin levels only for linked admins", async () => {
    const { container } = renderPage({
      loadServers: loadJ4l({
        servers: [
          {
            domain: "admins.example.invalid",
            map: "mp_admins",
            players: [
              { playername: "Boss", playerid: 601, ping: 30, admin: 5 },
              { playername: "Guest", playerid: 0, ping: 40, admin: 3 },
              { playername: "Regular", playerid: 602, ping: 50, admin: 0 },
            ],
            player_count: 3,
            online: true,
          },
        ],
      }),
    });

    const boss = (await screen.findByRole("link", { name: "Boss" })).closest("li");
    const badge = boss?.querySelector(".server-card__admin");
    // Only the visually hidden prefix adds words; sighted users see just the number.
    expect(badge).toHaveTextContent(/^Admin level 5$/);
    expect(badge?.querySelector(".cjs-visually-hidden")).toHaveTextContent("Admin level");
    expect(badge).toHaveAttribute("title", "Admin level 5");
    expect(screen.getByText("Guest").closest("li")).not.toHaveTextContent(/Admin/);
    expect(screen.getByRole("link", { name: "Regular" }).closest("li")).not.toHaveTextContent(
      /Admin/,
    );
    expect(container.querySelectorAll(".server-card__admin")).toHaveLength(1);
  });

  it("tiers admin levels so 90 and above stand apart from 60-89 and the rest", async () => {
    const levels = [20, 59, 60, 89, 90, 101];
    const { container } = renderPage({
      loadServers: loadJ4l({
        servers: [
          {
            domain: "tiers.example.invalid",
            map: "mp_tiers",
            players: levels.map((admin, index) => ({
              playername: `Admin${admin}`,
              playerid: 700 + index,
              ping: 30,
              admin,
            })),
            player_count: levels.length,
            online: true,
          },
        ],
      }),
    });

    await screen.findByRole("link", { name: "Admin20" });
    const tiers = [...container.querySelectorAll(".server-card__admin")].map((badge) =>
      badge.getAttribute("data-tier"),
    );
    expect(tiers).toEqual(["low", "low", "mid", "mid", "top", "top"]);
  });

  it("adds JumpersHeaven COD4 servers through URL-backed game toggles", async () => {
    const loader = vi.fn<ServerLoader>(async (source) => ({
      servers:
        source === "jh"
          ? [
              {
                domain: "cod2.jumpersheaven.invalid",
                map: "mp_jh_cod2",
                game_type: "COD2",
                player_count: 1,
              },
              {
                domain: "cod4.jumpersheaven.invalid",
                map: "mp_jh_cod4",
                mapid: 404,
                game_type: "COD4",
                player_count: 2,
              },
            ]
          : [
              {
                domain: "cod2.jump4life.invalid",
                map: "mp_j4l_cod2",
                game_type: "COD2",
                player_count: 1,
              },
              {
                domain: "cod4.jump4life.invalid",
                map: "mp_j4l_cod4",
                game_type: "COD4",
                player_count: 1,
              },
            ],
    }));
    const user = userEvent.setup();
    const { container } = renderPage({ loadServers: loader });
    const cod2 = screen.getByRole("button", { name: "COD2" });
    const cod4 = screen.getByRole("button", { name: "COD4" });

    expect(
      await screen.findByRole("heading", { name: "cod2.jumpersheaven.invalid" }),
    ).toBeVisible();
    expect(cod2).toHaveAttribute("aria-pressed", "true");
    expect(cod4).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.queryByRole("heading", { name: "cod4.jumpersheaven.invalid" }),
    ).not.toBeInTheDocument();

    await user.click(cod4);
    // COD2 stays first although the COD4 server is busier; Jump4Life wins the COD2 tie.
    expect(headingNames(screen.getByLabelText("3 matching live servers"))).toEqual([
      "cod2.jump4life.invalid",
      "cod2.jumpersheaven.invalid",
      "cod4.jumpersheaven.invalid",
    ]);
    expect(window.location.search).toBe("?game=cod2+cod4");
    // Once the games mix, every card names its own.
    expect(
      [...container.querySelectorAll(".server-card__game")].map((tag) => tag.textContent),
    ).toEqual(["COD2", "COD2", "COD4"]);

    await user.click(cod2);
    expect(cod2).toHaveAttribute("aria-pressed", "false");
    expect(headingNames(screen.getByLabelText("1 matching live server"))).toEqual([
      "cod4.jumpersheaven.invalid",
    ]);
    expect(screen.queryByRole("link", { name: "mp_jh_cod4" })).not.toBeInTheDocument();
    expect(window.location.search).toBe("?game=cod4");
    expect(container.querySelector(".server-card__game")).not.toBeInTheDocument();

    // The last selected game stays on.
    await user.click(cod4);
    expect(cod4).toHaveAttribute("aria-pressed", "true");
    expect(window.location.search).toBe("?game=cod4");
  });

  it("puts COD2 servers before COD4 in both the populated and empty groups", async () => {
    window.history.replaceState(null, "", "/?game=cod4,cod2&view=list");
    renderPage({
      loadServers: vi.fn<ServerLoader>(async (source) => ({
        servers:
          source === "j4l"
            ? [
                { domain: "empty2.j4l.invalid", map: "mp_a", player_count: 0, game_type: "COD2" },
                { domain: "busy2.j4l.invalid", map: "mp_b", player_count: 2, game_type: "COD2" },
              ]
            : [
                { domain: "empty4.jh.invalid", map: "mp_c", player_count: 0, game_type: "COD4" },
                { domain: "busy4.jh.invalid", map: "mp_d", player_count: 9, game_type: "COD4" },
                { domain: "empty2.jh.invalid", map: "mp_e", player_count: 0, game_type: "COD2" },
                { domain: "busy2.jh.invalid", map: "mp_f", player_count: 2, game_type: "COD2" },
                { domain: "quiet4.jh.invalid", map: "mp_g", player_count: 1, game_type: "COD4" },
              ],
      })),
    });

    expect(headingNames(await screen.findByLabelText("7 matching live servers"))).toEqual([
      "busy2.j4l.invalid",
      "busy2.jh.invalid",
      "busy4.jh.invalid",
      "quiet4.jh.invalid",
      "empty2.j4l.invalid",
      "empty2.jh.invalid",
      "empty4.jh.invalid",
    ]);
  });

  it("falls back to COD2 for an invalid game URL", async () => {
    window.history.replaceState(null, "", "/?game=unsupported");
    renderPage({ loadServers: loadJ4l() });

    expect(await screen.findByRole("heading", { name: "cod2.example.invalid" })).toBeVisible();
    expect(screen.getByRole("button", { name: "COD2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "COD4" })).toHaveAttribute("aria-pressed", "false");
  });

  it("orders servers by activity across both sources and groups the empty ones", async () => {
    renderPage({ loadServers: loadBothSources() });

    const results = await screen.findByLabelText("4 matching live servers");
    const emptyGroup = within(results).getByRole("region", { name: "Empty servers 2" });
    expect(headingNames(emptyGroup)).toEqual([
      "Empty servers 2",
      "empty.jump4life.invalid",
      "empty.jumpersheaven.invalid",
    ]);
    // The busiest server leads whichever tracker reported it; ties keep Jump4Life first.
    expect(headingNames(results).slice(0, 2)).toEqual([
      "busy.jumpersheaven.invalid",
      "quiet.jump4life.invalid",
    ]);
    expect(emptyGroup.querySelector(".servers-grid")).toHaveAttribute("data-density", "compact");
    expect(
      screen.getByRole("heading", { name: "busy.jumpersheaven.invalid" }).closest(".servers-grid"),
    ).toHaveAttribute("data-view", "grid");
    expect(screen.getByText("4 players on 2 of 4 servers")).toBeVisible();
  });

  it("keeps one activity-ordered list in list view and hides the empty group when filtered", async () => {
    window.history.replaceState(null, "", "/?view=list");
    const user = userEvent.setup();
    renderPage({ loadServers: loadBothSources() });

    const results = await screen.findByLabelText("4 matching live servers");
    expect(headingNames(results)).toEqual([
      "busy.jumpersheaven.invalid",
      "quiet.jump4life.invalid",
      "empty.jump4life.invalid",
      "empty.jumpersheaven.invalid",
    ]);
    expect(results.querySelectorAll(".servers-grid")).toHaveLength(1);
    expect(results.querySelectorAll('.server-card[data-layout="row"]')).toHaveLength(4);
    // The column labels are for the eye: every row already names its own parts.
    const columnLabels = results.querySelector(".servers-list-head");
    expect(columnLabels).toHaveTextContent("ServerMapPlayers");
    expect(columnLabels).toHaveAttribute("aria-hidden", "true");

    await user.click(screen.getByRole("radio", { name: "Grid view" }));
    await user.click(screen.getByRole("checkbox", { name: "Populated only" }));
    expect(headingNames(screen.getByLabelText("2 matching live servers"))).toEqual([
      "busy.jumpersheaven.invalid",
      "quiet.jump4life.invalid",
    ]);
    // The summary describes the game, not the filtered view.
    expect(screen.getByText("4 players on 2 of 4 servers")).toBeVisible();
  });

  it("notes that nobody is playing and still lists the empty servers", async () => {
    const user = userEvent.setup();
    renderPage({
      loadServers: loadJ4l({
        servers: [
          { domain: "idle.example.invalid", map: "mp_idle", player_count: 0, online: true },
        ],
      }),
    });

    expect(await screen.findByText("Nobody is playing right now.")).toBeVisible();
    expect(screen.getByText("No players on 1 server")).toBeVisible();
    expect(
      within(screen.getByRole("region", { name: "Empty servers 1" })).getByRole("heading", {
        name: "idle.example.invalid",
      }),
    ).toBeVisible();

    await user.click(screen.getByRole("checkbox", { name: "Populated only" }));
    expect(screen.getByRole("heading", { name: "No populated COD2 servers" })).toBeVisible();
    expect(screen.queryByText("Nobody is playing right now.")).not.toBeInTheDocument();
  });

  it("shows when data was updated, and flags paused and stale data without a relative time", async () => {
    vi.useFakeTimers();
    const loadedAt = new Date(2026, 0, 2, 14, 32, 10);
    vi.setSystemTime(loadedAt);
    const { container } = renderPage({ loadServers: loadJ4l() });
    await act(async () => {
      await Promise.resolve();
    });

    const status = container.querySelector(".servers-status");
    const updated = `Updated ${new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(loadedAt)}`;
    expect(status).toHaveAttribute("data-state", "live");
    expect(within(status as HTMLElement).getByRole("status")).toHaveTextContent(
      /^1 player on 1 of 2 servers$/,
    );
    expect(status?.querySelector("time")).toHaveTextContent(updated);
    expect(status?.querySelector("time")).toHaveAttribute("datetime", loadedAt.toISOString());

    fireEvent.click(screen.getByRole("checkbox", { name: "Auto-refresh" }));
    expect(status).toHaveAttribute("data-state", "paused");
    expect(screen.getByText("Auto-refresh paused")).toBeVisible();

    act(() => vi.advanceTimersByTime(5 * 60_000));
    expect(status).toHaveAttribute("data-state", "warning");
    expect(screen.getByText("Data may be stale")).toBeVisible();
    expect(screen.getByText("Auto-refresh paused")).toBeVisible();
    // Minutes later the time still names the moment of the last update.
    expect(status?.querySelector("time")).toHaveTextContent(updated);
  });

  it("leaves the status region untouched by a poll that changes nothing", async () => {
    vi.useFakeTimers();
    const loader = loadJ4l();
    renderPage({ loadServers: loader, pollIntervalMs: 1_000 });
    await act(async () => {
      await Promise.resolve();
    });

    const liveRegion = screen.getByText("1 player on 1 of 2 servers").closest('[role="status"]');
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe(liveRegion as Element, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });

    await act(async () => {
      vi.advanceTimersByTime(1_000);
      await Promise.resolve();
    });
    expect(loader).toHaveBeenCalledTimes(4);
    expect([...mutations, ...observer.takeRecords()]).toEqual([]);
    observer.disconnect();
  });

  it("loads both sources, renders Jump4Life first, and keeps map links source-correct", async () => {
    const loader = vi.fn<ServerLoader>(async (source) => ({
      servers: [
        {
          domain: source === "j4l" ? "fr.jump4life.org" : "hk.jumpersheaven.com",
          ip: source === "j4l" ? "203.0.113.20" : "203.0.113.21",
          port: 28_960,
          map: source === "j4l" ? "mp_j4l" : "mp_jh",
          mapid: source === "j4l" ? 201 : 202,
          players: [],
          player_count: 0,
          online: true,
        },
      ],
      total_players: 0,
      online_servers: 1,
    }));
    renderPage({ loadServers: loader });

    expect(await screen.findByRole("heading", { name: "fr.jump4life.org" })).toBeVisible();
    expect(loader).toHaveBeenCalledWith("j4l", expect.any(AbortSignal));
    expect(loader).toHaveBeenCalledWith("jh", expect.any(AbortSignal));
    expect(screen.getByRole("link", { name: "mp_j4l" })).toHaveAttribute(
      "href",
      "/maps/201?source=j4l&lookup=cpid",
    );
    expect(screen.getByRole("link", { name: "mp_jh" })).toHaveAttribute(
      "href",
      "/maps/202?source=jh&lookup=cpid",
    );
    // One merged list with no per-source sections, Jump4Life first.
    expect(headingNames(screen.getByLabelText("2 matching live servers"))).toEqual([
      "Empty servers 2",
      "fr.jump4life.org",
      "hk.jumpersheaven.com",
    ]);
    expect(
      screen.queryByRole("heading", { name: /Jump4Life|JumpersHeaven/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("France").querySelector("img")).toHaveAttribute(
      "src",
      "/country-flags/fr.svg",
    );
    expect(screen.getByLabelText("Hong Kong").querySelector("img")).toHaveAttribute(
      "src",
      "/country-flags/hk.svg",
    );
  });

  it("does not expose a copy action when an address is invalid", async () => {
    renderPage({
      loadServers: loadJ4l({
        servers: [
          {
            domain: "invalid address",
            ip: "also invalid",
            port: 70_000,
            map: "mp_partial",
            player_count: 0,
          },
        ],
      }),
    });

    expect(await screen.findByText("Connection address unavailable")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Copy / })).not.toBeInTheDocument();
  });

  it("turns malformed transport data into an error state instead of crashing", async () => {
    renderPage({ loadServers: vi.fn(async () => ({ servers: "malformed" })) });

    expect(
      await screen.findByRole("heading", { name: "Live servers are unavailable" }),
    ).toBeVisible();
    expect(screen.getByText(/could not understand/)).toBeVisible();
  });

  it("pauses polling while hidden and refreshes after becoming visible", async () => {
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = "hidden";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const loader = vi.fn(async () => serverPayload);
    renderPage({ loadServers: loader, pollIntervalMs: 1_000 });

    await act(async () => {
      await Promise.resolve();
    });
    expect(loader).toHaveBeenCalledTimes(2);

    act(() => vi.advanceTimersByTime(2_000));
    expect(loader).toHaveBeenCalledTimes(2);

    visibility = "visible";
    fireEvent(document, new Event("visibilitychange"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(loader).toHaveBeenCalledTimes(4);
  });

  it("has no automated accessibility violations in the successful state", async () => {
    const { container } = renderPage({ loadServers: loadJ4l() });
    expect(await screen.findByRole("heading", { name: "cod2.example.invalid" })).toBeVisible();

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});

function renderPage(props: ServersPageProps = {}) {
  return render(
    <SourceProvider>
      <ServersPage {...props} />
    </SourceProvider>,
  );
}

function createDeferred<Value>() {
  let resolvePromise!: (value: Value) => void;
  let rejectPromise!: (reason?: unknown) => void;
  const promise = new Promise<Value>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  return { promise, reject: rejectPromise, resolve: resolvePromise };
}
