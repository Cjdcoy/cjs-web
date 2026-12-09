import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type RecentRunsPage, type TopRun } from "../../lib/api";
import { RecentPage } from "./RecentPage";

function run(overrides: Partial<TopRun> = {}): TopRun {
  return {
    rank: 0,
    player_id: 501,
    playername: "^2Runner",
    time_played: 113,
    time_played_string: "1:53.15",
    fps: "125",
    score: 0,
    mapname: "mp_cjs_training",
    cpid: 901,
    totalNr: 0,
    run_id: 7001,
    nadejumps: 0,
    load_count: 2,
    save_count: 44,
    ender: "",
    time_created: "2026-09-05T10:14:00Z",
    ...overrides,
  };
}

function page(runs: TopRun[], nextCursor: string | null = null): RecentRunsPage {
  return { runs, nextCursor };
}

/** One player grinding a route today, a second player on it, and an older run yesterday. */
const jhRuns = [
  run({ run_id: 7005, rank: 4, totalNr: 111 }),
  run({
    run_id: 7004,
    player_id: 502,
    playername: "^5Other",
    time_played_string: "2:30.00",
    time_created: "2026-09-05T10:13:00Z",
  }),
  run({ run_id: 7003, time_played_string: "1:54.60", time_created: "2026-09-05T10:12:00Z" }),
  run({ run_id: 7002, time_played_string: "1:56.60", time_created: "2026-09-05T10:10:00Z" }),
  run({
    run_id: 7001,
    cpid: 902,
    mapname: "mp_cjs_night",
    ender: "Hard",
    rank: 1,
    totalNr: 9,
    time_created: "2026-09-04T23:30:00+02:00",
  }),
];

const j4lRuns = [
  run({
    run_id: 8001,
    player_id: 601,
    playername: "^3Sprinter",
    cpid: 903,
    mapname: "j4l_newer",
    fps: "250",
    time_played_string: "0:58.20",
    time_created: "2026-09-05T11:00:00Z",
  }),
];

function mockSources(pages: { jh?: RecentRunsPage; j4l?: RecentRunsPage } = {}) {
  return vi
    .spyOn(api, "recentRuns")
    .mockImplementation(async ({ source }) =>
      source === "jh" ? (pages.jh ?? page(jhRuns)) : (pages.j4l ?? page(j4lRuns)),
    );
}

function renderPage() {
  return render(<RecentPage locale="en-GB" timeZone="UTC" />);
}

function bodyRows(table: HTMLElement): HTMLElement[] {
  return within(table).getAllByRole("row").slice(1);
}

describe("RecentPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-05T12:00:00Z"));
    window.history.replaceState(null, "", "/recent");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("divides the feed by day and shows one line per player, route and FPS", async () => {
    const recentRuns = mockSources();
    const { container } = renderPage();

    const today = await screen.findByRole("table", { name: "Today Saturday 5 September" });
    const yesterday = screen.getByRole("table", { name: "Yesterday Friday 4 September" });
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Today Saturday 5 September", "Yesterday Friday 4 September"]);

    // Newest activity first; the three Runner runs share the line of the best one.
    const rows = bodyRows(today);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByRole("link", { name: "Sprinter" })).toHaveAttribute(
      "href",
      "/players/601?source=j4l",
    );
    expect(within(rows[0]).getByRole("link", { name: "j4l_newer" })).toHaveAttribute(
      "href",
      "/maps/903?source=j4l&lookup=cpid",
    );
    expect(within(rows[0]).getByText("J4L")).toBeVisible();
    expect(within(rows[0]).getByText("No current rank")).toBeInTheDocument();
    expect(within(rows[0]).queryByRole("button")).not.toBeInTheDocument();

    expect(within(rows[1]).getByRole("link", { name: "Runner" })).toHaveAttribute(
      "href",
      "/players/501?source=jh",
    );
    expect(within(rows[1]).getByRole("cell", { name: "1:53.15" })).toBeVisible();
    expect(within(rows[1]).getByRole("cell", { name: "Top 10, rank 4 of 111" })).toBeVisible();
    expect(within(rows[1]).getByText("JH")).toBeVisible();
    expect(
      within(rows[1]).getByRole("button", { name: "3 runs by Runner on mp_cjs_training" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(within(rows[2]).getByRole("link", { name: "Other" })).toBeVisible();

    const [night] = bodyRows(yesterday);
    expect(within(night).getByRole("cell", { name: "World record, rank 1 of 9" })).toBeVisible();
    expect(within(night).getByRole("link", { name: "mp_cjs_night" })).toHaveAttribute(
      "href",
      "/maps/902?source=jh&lookup=cpid",
    );
    expect(within(night).getByText("Hard")).toBeVisible();
    expect(within(night).getByText("21:30")).toHaveAttribute(
      "dateTime",
      "2026-09-04T21:30:00.000Z",
    );

    expect(screen.getByText(/Times in UTC · Updated 12:00/)).toBeVisible();
    expect(recentRuns).toHaveBeenCalledTimes(2);
    expect((await axe.run(container)).violations).toEqual([]);
  });

  it("expands a line to every run behind it and collapses it again", async () => {
    mockSources();
    const user = userEvent.setup();
    const { container } = renderPage();

    const today = await screen.findByRole("table", { name: /^Today/ });
    const toggle = within(today).getByRole("button", { name: /^3 runs by Runner/ });
    const controlled = toggle.getAttribute("aria-controls")?.split(" ") ?? [];
    expect(controlled).toHaveLength(3);
    controlled.forEach((id) => expect(document.getElementById(id)).not.toBeVisible());

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    controlled.forEach((id) => expect(document.getElementById(id)).toBeVisible());
    // Newest first, the best run marked in its place among the others.
    const rows = bodyRows(today);
    expect(rows).toHaveLength(6);
    expect(
      within(rows[2]).getByRole("rowheader", { name: "Runner on mp_cjs_training: Best run" }),
    ).toBeVisible();
    expect(within(rows[2]).getByRole("cell", { name: "1:53.15" })).toBeVisible();
    expect(
      within(rows[3]).getByRole("rowheader", {
        name: "Runner on mp_cjs_training: 1.45 s slower",
      }),
    ).toBeVisible();
    expect(within(rows[3]).getByRole("cell", { name: "1:54.60" })).toBeVisible();
    expect(within(rows[4]).getByRole("rowheader", { name: /: 3\.45 s slower$/ })).toBe(
      document.getElementById(controlled[2])?.querySelector("th"),
    );
    expect((await axe.run(container)).violations).toEqual([]);

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(bodyRows(today)).toHaveLength(3);
  });

  it("toggles from the keyboard and from a click anywhere else on the line", async () => {
    mockSources();
    const user = userEvent.setup();
    renderPage();

    const today = await screen.findByRole("table", { name: /^Today/ });
    const toggle = within(today).getByRole("button", { name: /^3 runs by Runner/ });

    toggle.focus();
    await user.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(within(today).getByRole("cell", { name: "1:53.15" }));
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.click(within(today).getByRole("cell", { name: "Top 10, rank 4 of 111" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    // A line without other runs has nothing to open.
    await user.click(within(today).getByRole("cell", { name: "2:30.00" }));
    expect(bodyRows(today)).toHaveLength(3);
  });

  it("follows the links inside a line instead of toggling it", async () => {
    mockSources();
    const user = userEvent.setup();
    renderPage();

    const today = await screen.findByRole("table", { name: /^Today/ });
    const toggle = within(today).getByRole("button", { name: /^3 runs by Runner/ });

    await user.click(within(today).getByRole("link", { name: "Runner" }));
    expect(`${window.location.pathname}${window.location.search}`).toBe("/players/501?source=jh");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(within(today).getAllByRole("link", { name: "mp_cjs_training" })[0]);
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      "/maps/901?source=jh&lookup=cpid",
    );
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("asks only the source that is behind for more and keeps expanded lines open", async () => {
    const recentRuns = vi
      .spyOn(api, "recentRuns")
      .mockImplementation(async ({ cursor, source }) => {
        if (cursor === "j4l-2") return page([]);
        if (cursor === "jh-2") {
          return page([
            run({
              run_id: 6999,
              time_played_string: "1:52.00",
              time_created: "2026-09-05T09:59:00Z",
            }),
            run({
              run_id: 6998,
              cpid: 904,
              mapname: "jh_older",
              time_created: "2026-09-03T09:00:00Z",
            }),
          ]);
        }
        // Jump4Life reaches further back than JumpersHeaven's first page does.
        return source === "jh"
          ? page(jhRuns.slice(0, 4), "jh-2")
          : page(
              [
                ...j4lRuns,
                run({
                  run_id: 8000,
                  cpid: 905,
                  mapname: "j4l_held_back",
                  time_created: "2026-09-04T08:00:00Z",
                }),
              ],
              "j4l-2",
            );
      });
    const user = userEvent.setup();
    renderPage();

    const today = await screen.findByRole("table", { name: /^Today/ });
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "j4l_held_back" })).not.toBeInTheDocument();
    expect(screen.getByText("Partial day")).toBeVisible();
    expect(
      screen.getByText(/Runs before 10:10 on Saturday 5 September are not loaded yet/),
    ).toBeVisible();

    const toggle = within(today).getByRole("button", { name: /^3 runs by Runner/ });
    await user.click(toggle);
    const rowsBefore = bodyRows(today);

    await user.click(screen.getByRole("button", { name: "Load earlier runs" }));

    expect(await screen.findByRole("link", { name: "j4l_held_back" })).toBeVisible();
    expect(recentRuns).toHaveBeenCalledTimes(3);
    expect(recentRuns).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "jh-2", source: "jh" }),
    );

    // The open line is the same element, still open, with the newly loaded run inside it.
    const sameToggle = within(today).getByRole("button", { name: /^4 runs by Runner/ });
    expect(sameToggle).toBe(toggle);
    expect(sameToggle).toHaveAttribute("aria-expanded", "true");
    const rowsAfter = bodyRows(today);
    expect(rowsAfter).toHaveLength(rowsBefore.length + 1);
    expect(rowsAfter.slice(0, 2)).toEqual(rowsBefore.slice(0, 2));
    expect(within(rowsAfter[1]).getByRole("cell", { name: "1:52.00" })).toBeVisible();
    expect(within(today).getByRole("rowheader", { name: /: 1\.15 s slower$/ })).toBeVisible();

    // JumpersHeaven is exhausted, so the next page comes from Jump4Life. Until it arrives, the
    // older JumpersHeaven run stays out: Jump4Life may still have runs that belong above it.
    expect(screen.queryByRole("link", { name: "jh_older" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load earlier runs" }));

    expect(await screen.findByRole("heading", { name: "Thursday 3 September" })).toBeVisible();
    expect(recentRuns).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "j4l-2", source: "j4l" }),
    );
    expect(screen.queryByRole("button", { name: "Load earlier runs" })).not.toBeInTheDocument();
    expect(screen.queryByText("Partial day")).not.toBeInTheDocument();
    expect(sameToggle).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps the healthy source visible when the other one fails", async () => {
    vi.spyOn(api, "recentRuns").mockImplementation(async ({ source }) => {
      if (source === "j4l") throw new Error("The cache is warming up.");
      return page(jhRuns);
    });
    renderPage();

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("Jump4Life is unavailable: The cache is warming up.");
    expect(notice).not.toHaveTextContent("JumpersHeaven");
    expect(bodyRows(screen.getByRole("table", { name: /^Today/ }))).toHaveLength(2);
    expect(
      screen.queryByRole("heading", { name: "Recent updates unavailable" }),
    ).not.toBeInTheDocument();
  });

  it("shows a full error state only when both sources fail", async () => {
    const recentRuns = vi
      .spyOn(api, "recentRuns")
      .mockRejectedValueOnce(new Error("jh is down."))
      .mockRejectedValueOnce(new Error("j4l is down."))
      .mockResolvedValue(page([]));
    const user = userEvent.setup();
    renderPage();

    const heading = await screen.findByRole("heading", { name: "Recent updates unavailable" });
    expect(heading).toBeVisible();
    expect(screen.getByText(/JumpersHeaven is unavailable: jh is down\./)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "No recent updates" })).toBeVisible();
    expect(recentRuns).toHaveBeenCalledTimes(4);
  });

  it("keeps the list on screen while refreshing and when a refresh fails", async () => {
    const recentRuns = mockSources();
    const user = userEvent.setup();
    renderPage();

    const today = await screen.findByRole("table", { name: /^Today/ });
    await user.click(within(today).getByRole("button", { name: /^3 runs by Runner/ }));

    let resolveJh: (value: RecentRunsPage) => void = () => {};
    recentRuns.mockImplementation(({ source }) =>
      source === "jh"
        ? new Promise<RecentRunsPage>((resolve) => {
            resolveJh = resolve;
          })
        : Promise.reject(new Error("Timed out.")),
    );
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Jump4Life could not be refreshed: Timed out. Its runs loaded earlier are still listed.",
    );
    expect(screen.getByRole("button", { name: "Refreshing" })).toBeDisabled();
    expect(bodyRows(today)).toHaveLength(6);
    expect(within(today).getByRole("link", { name: "j4l_newer" })).toBeVisible();

    resolveJh(
      page([
        run({ run_id: 7006, time_played_string: "1:50.00", time_created: "2026-09-05T11:30:00Z" }),
        ...jhRuns,
      ]),
    );

    // The new best run takes over the open line; nothing else was dropped.
    const toggle = await within(today).findByRole("button", { name: /^4 runs by Runner/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(bodyRows(today)[0]).getByRole("cell", { name: "1:50.00" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
  });

  it("reports a failed older page and lets the viewer retry it", async () => {
    const recentRuns = vi
      .spyOn(api, "recentRuns")
      .mockImplementation(async ({ cursor, source }) => {
        if (cursor) throw new Error("Rate limited.");
        return source === "jh" ? page(jhRuns, "jh-2") : page(j4lRuns);
      });
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("table", { name: /^Today/ });
    await user.click(screen.getByRole("button", { name: "Load earlier runs" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Earlier JumpersHeaven runs could not be loaded: Rate limited.",
    );
    expect(screen.getAllByRole("table")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Load earlier runs" }));
    await waitFor(() => expect(recentRuns).toHaveBeenCalledTimes(4));
  });

  it("filters by source and by top 10 through the URL", async () => {
    mockSources();
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/recent?source=jh");
    renderPage();

    const today = await screen.findByRole("table", { name: /^Today/ });
    expect(screen.getByRole("radio", { name: "JumpersHeaven" })).toBeChecked();
    expect(within(today).queryByRole("link", { name: "Sprinter" })).not.toBeInTheDocument();
    expect(bodyRows(today)).toHaveLength(2);

    await user.click(screen.getByRole("checkbox", { name: "Top 10 only" }));
    expect(window.location.search).toBe("?source=jh&top10=1");
    expect(bodyRows(today)).toHaveLength(1);
    expect(within(today).getByRole("link", { name: "Runner" })).toBeVisible();

    await user.click(screen.getByRole("radio", { name: "Jump4Life" }));
    expect(window.location.search).toBe("?source=j4l&top10=1");
    expect(await screen.findByRole("heading", { name: "No top 10 runs loaded" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Show every run" }));
    expect(window.location.search).toBe("?source=j4l");
    expect(screen.getByRole("link", { name: "Sprinter" })).toBeVisible();
  });
});
