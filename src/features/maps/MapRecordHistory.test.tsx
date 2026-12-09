import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type GameMap, type TopRun } from "../../lib/api";
import { SourceProvider, type SourceId } from "../../lib/routing";
import { MapDetailPage } from "./MapDetailPage";
import { MapRecordHistory } from "./MapRecordHistory";

const map: GameMap = {
  mapid: 1,
  mapname: "mp_alpha",
  cp_id: 101,
  author: "First Mapper",
  released: "2015-01-01T00:00:00Z",
  type: "jump",
  difficulty: {
    "125": { difficulty: 2, nb_tops: 15 },
    "333": { difficulty: 3.5, nb_tops: 6 },
  },
  individual_finish_count: 30,
  video: null,
};

// Three records by two holders, oldest first, as the API sends them.
const records: TopRun[] = [
  record({
    player_id: 7,
    playername: "^1First ^2Holder",
    run_id: 701,
    finish: "1:40.00",
    year: 2016,
  }),
  record({ player_id: 8, playername: "Second Holder", run_id: 801, finish: "1:38.75", year: 2019 }),
  record({
    player_id: 7,
    playername: "^1First ^2Holder",
    run_id: 702,
    finish: "1:30.00",
    year: 2022,
  }),
];

function renderMapDetail() {
  return render(
    <SourceProvider>
      <MapDetailPage mapId="1" />
    </SourceProvider>,
  );
}

function httpError(status: number): ApiError {
  return new ApiError({
    kind: "http",
    message: `API request failed (${status}) for /api/v1/map/top-history`,
    path: "/api/v1/map/top-history",
    status,
  });
}

const viewSwitch = () => screen.getByRole("radiogroup", { name: "Map records" });
const historyTab = () => within(viewSwitch()).queryByRole("radio", { name: "Record history" });
const chart = () =>
  screen.getByRole("group", { name: /^Record progression at 125 FPS on mp_alpha/ });
const marker = (sequence: number) =>
  within(chart()).getByRole("button", { name: new RegExp(`^Record ${sequence} of 3:`) });
const ledgerRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const ledgerPick = (row: HTMLElement) =>
  within(row).getByRole("button", { name: /pin on the chart$/ });

describe("map record history", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, "maps").mockResolvedValue([map]);
    vi.spyOn(api, "mapTops").mockResolvedValue([must(records[2])]);
    vi.spyOn(api, "replayWatchAggregate").mockRejectedValue(new Error("not under test"));
    vi.spyOn(api, "replayWatchRankings").mockResolvedValue([]);
    window.history.replaceState(null, "", "/maps/1?view=history");
  });

  it("charts and lists the route's records for the page's route and FPS", async () => {
    const historyRequest = vi.spyOn(api, "mapTopHistory").mockResolvedValue(records);

    renderMapDetail();

    expect(
      await screen.findByRole("heading", { name: "Record history at 125 FPS", level: 2 }),
    ).toBeVisible();
    await waitFor(() =>
      expect(historyRequest).toHaveBeenCalledWith({
        source: "jh",
        checkpointId: 101,
        fps: "125",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(await screen.findByRole("heading", { name: "Record progression" })).toBeVisible();
    expect(chart()).toHaveAccessibleName(
      "Record progression at 125 FPS on mp_alpha: 3 records by 2 holders",
    );
    expect(chart()).toHaveAccessibleDescription(/The record ledger below lists the same data/);
    expect(within(chart()).getAllByRole("button")).toHaveLength(3);
    expect(marker(2)).toHaveAccessibleName(
      /Second Holder, 1:38\.75, .*2019.*−1\.25s, 1\.3% faster\. Stood: 3y\.$/,
    );
    expect(marker(1)).toHaveAccessibleName(
      /First Holder, 1:40\.00, .*2016.*First record\. Stood: 2y 11mo\.$/,
    );

    // Four tiles; the longest and the biggest are marked on the chart and the ledger instead.
    const summary = screen.getByLabelText("Record history summary");
    expect(
      within(summary)
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toEqual(["Current record", "This run has stood", "Records", "Total improvement"]);
    expect(within(summary).getByText("Current record").nextElementSibling).toHaveTextContent(
      "1:30.00",
    );
    expect(within(summary).getByText("Records").nextElementSibling).toHaveTextContent(
      /^32 holders, first/,
    );
    expect(within(summary).getByText("Total improvement").nextElementSibling).toHaveTextContent(
      "−10.00s10% off 1:40.00",
    );

    // Newest first by default, each holder linked to their profile.
    const rows = ledgerRows();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(/2022.*First Holder.*1:30\.00.*−8\.75s.*so far.*Current/);
    expect(rows[2]).toHaveTextContent(/2016.*First Holder.*1:40\.00.*First record/);
    expect(within(must(rows[1])).getByRole("link", { name: "Second Holder" })).toHaveAttribute(
      "href",
      "/players/8?source=jh",
    );
    // Each record links to its holder's runs on this route; JumpersHeaven has no replays.
    expect(
      within(must(rows[1])).getByRole("link", {
        name: "All runs by Second Holder at 125 FPS on mp_alpha",
      }),
    ).toHaveAttribute("href", "/players/8?source=jh&view=progress&fps=125&map=101");
    expect(screen.queryByRole("link", { name: /replay/i })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("table"))
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["#", "Date", "Holder", "Time", "Change", "Nades", "Stood for", "Runs"]);

    const user = userEvent.setup();
    await user.click(
      within(screen.getByRole("radiogroup", { name: "Ledger order" })).getByRole("radio", {
        name: "Oldest first",
      }),
    );
    expect(ledgerRows()[0]).toHaveTextContent(/2016.*First record/);
  });

  it("pins a record from the chart or the ledger and keeps the two in step", async () => {
    vi.spyOn(api, "mapTopHistory").mockResolvedValue(records);
    const user = userEvent.setup();
    renderMapDetail();
    await screen.findByRole("heading", { name: "Record progression" });

    // Only one marker is a tab stop; the arrow keys reach the others.
    expect(marker(3)).toHaveAttribute("tabindex", "0");
    expect(marker(1)).toHaveAttribute("tabindex", "-1");
    act(() => marker(3).focus());
    await user.keyboard("{ArrowLeft}");
    expect(marker(2)).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(marker(2)).toHaveAttribute("aria-pressed", "true");
    expect(marker(3)).toHaveAttribute("aria-pressed", "false");
    expect(ledgerPick(must(ledgerRows()[1]))).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/^Record 2 of 3 pinned: Second Holder, 1:38\.75/)).toBeInTheDocument();

    await user.click(ledgerPick(must(ledgerRows()[2])));
    expect(marker(1)).toHaveAttribute("aria-pressed", "true");
    expect(marker(2)).toHaveAttribute("aria-pressed", "false");
    expect(marker(1)).toHaveAttribute("tabindex", "0");

    await user.keyboard("{Home}");
    act(() => marker(1).focus());
    await user.keyboard("{Escape}");
    expect(marker(1)).toHaveAttribute("aria-pressed", "false");
    expect(ledgerPick(must(ledgerRows()[2]))).toHaveAttribute("aria-pressed", "false");
  });

  it("pins a record from anywhere on its ledger row, but not from a link in it", async () => {
    vi.spyOn(api, "mapTopHistory").mockResolvedValue(records);
    const user = userEvent.setup();
    renderMapDetail();
    await screen.findByRole("heading", { name: "Record progression" });

    const row = must(ledgerRows()[1]);
    await user.click(within(row).getByText("1:38.75"));
    expect(ledgerPick(row)).toHaveAttribute("aria-pressed", "true");
    expect(marker(2)).toHaveAttribute("aria-pressed", "true");

    await user.click(within(row).getByText("1:38.75"));
    expect(ledgerPick(row)).toHaveAttribute("aria-pressed", "false");
  });

  it("spaces records by date when they are far apart, and evenly on request", async () => {
    vi.spyOn(api, "mapTopHistory").mockResolvedValue(records);
    const user = userEvent.setup();
    renderMapDetail();
    await screen.findByRole("heading", { name: "Record progression" });

    const views = screen.getByRole("radiogroup", { name: "Chart view" });
    // Three records are too few for a close-up.
    expect(within(views).getAllByRole("radio")).toHaveLength(2);
    expect(within(views).getByRole("radio", { name: "By date" })).toBeChecked();
    expect(chart()).toHaveAccessibleDescription(/^Lower is faster\. The line stays level/);
    expect(within(chart()).getByText("Today")).toBeInTheDocument();

    await user.click(within(views).getByRole("radio", { name: "By record" }));

    expect(chart()).toHaveAccessibleDescription(/^One even step per record/);
    expect(within(chart()).queryByText("Today")).not.toBeInTheDocument();
    // The same markers, now a third of the plot apart, with the pin kept.
    expect(within(chart()).getAllByRole("button")).toHaveLength(3);
    expect(marker(1).style.getPropertyValue("--cjs-record-x")).toBe("6.25%");
    expect(marker(2).style.getPropertyValue("--cjs-record-x")).toMatch(/^37\.(5|49)/);
  });

  it("highlights one holder from the legend without relying on colour alone", async () => {
    vi.spyOn(api, "mapTopHistory").mockResolvedValue(records);
    const user = userEvent.setup();
    renderMapDetail();
    await screen.findByRole("heading", { name: "Record progression" });

    const legend = screen.getByRole("list", { name: "Record holders" });
    const second = within(legend).getByRole("button", {
      name: /Second Holder\s*1 record · led 3y$/,
    });
    // The first holder lost the record and took it back: two leads, totalled.
    expect(
      within(legend).getByRole("button", {
        name: /First Holder\s*2 records · led .* over 2 leads$/,
      }),
    ).toBeVisible();
    await user.click(second);

    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(marker(2)).not.toHaveAttribute("data-dim");
    expect(marker(1)).toHaveAttribute("data-dim");
    expect(marker(3)).toHaveAttribute("data-dim");
  });

  it("adds the view to the page once the API answers for the route", async () => {
    vi.spyOn(api, "mapTopHistory").mockResolvedValue(records);
    window.history.replaceState(null, "", "/maps/1");
    const user = userEvent.setup();
    renderMapDetail();

    expect(await screen.findByRole("heading", { name: "Top runs at 125 FPS" })).toBeVisible();
    await waitFor(() => expect(historyTab()).toBeInTheDocument());
    await user.click(must(historyTab()));

    expect(await screen.findByRole("heading", { name: "Record progression" })).toBeVisible();
    expect(window.location.search).toContain("view=history");
  });

  it("stays out of sight where the API has no record history route", async () => {
    const historyRequest = vi.spyOn(api, "mapTopHistory").mockRejectedValue(httpError(404));

    renderMapDetail();

    expect(await screen.findByRole("heading", { name: "Top runs at 125 FPS" })).toBeVisible();
    await waitFor(() => expect(historyRequest).toHaveBeenCalled());
    expect(await screen.findByRole("link", { name: "First Holder" })).toBeVisible();
    expect(historyTab()).not.toBeInTheDocument();
    expect(within(viewSwitch()).getAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByText(/record history/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says so quietly when nobody has finished the route, and offers no tab for it", async () => {
    vi.spyOn(api, "mapTopHistory").mockResolvedValue([]);

    const view = renderMapDetail();

    expect(
      await screen.findByText("No record has been set at 125 FPS on mp_alpha yet."),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Record progression" })).not.toBeInTheDocument();

    view.unmount();
    window.history.replaceState(null, "", "/maps/1");
    renderMapDetail();
    expect(await screen.findByRole("link", { name: "First Holder" })).toBeVisible();
    expect(historyTab()).not.toBeInTheDocument();
  });

  it("shows a syncing note on 503 and loads the history when asked again", async () => {
    const historyRequest = vi
      .spyOn(api, "mapTopHistory")
      .mockRejectedValueOnce(httpError(503))
      .mockResolvedValueOnce(records);
    const user = userEvent.setup();

    renderMapDetail();

    expect(await screen.findByText(/Record history is still syncing/)).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(historyTab()).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check again" }));

    expect(await screen.findByRole("heading", { name: "Record progression" })).toBeVisible();
    expect(screen.queryByText(/still syncing/)).not.toBeInTheDocument();
    expect(historyRequest).toHaveBeenCalledTimes(2);
  });

  it("reports a failed request and retries it", async () => {
    const historyRequest = vi
      .spyOn(api, "mapTopHistory")
      .mockRejectedValueOnce(httpError(500))
      .mockResolvedValueOnce(records);
    const user = userEvent.setup();

    renderMapDetail();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Record history could not be loaded for 125 FPS on mp_alpha");
    expect(alert).toHaveTextContent("API request failed (500) for /api/v1/map/top-history");
    await user.click(screen.getByRole("button", { name: "Retry record history" }));

    expect(await screen.findByRole("heading", { name: "Record progression" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(historyRequest).toHaveBeenCalledTimes(2);
  });

  it("aborts the request when the FPS changes and never shows its late answer", async () => {
    const firstAnswer = deferred<TopRun[]>();
    let firstSignal: AbortSignal | undefined;
    const fresh = record({ fps: "333", player_id: 9, playername: "Fresh Holder", run_id: 901 });
    const historyRequest = vi
      .spyOn(api, "mapTopHistory")
      .mockImplementationOnce(({ signal }) => {
        firstSignal = signal;
        return firstAnswer.promise;
      })
      .mockResolvedValueOnce([fresh]);
    const user = userEvent.setup();

    renderMapDetail();
    await waitFor(() => expect(firstSignal).toBeDefined());
    expect(screen.getByText("Loading record history")).toBeInTheDocument();
    await user.click(
      within(screen.getByRole("radiogroup", { name: "Top runs FPS" })).getByRole("radio", {
        name: "333",
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Record history at 333 FPS", level: 2 }),
    ).toBeVisible();
    expect(await screen.findByRole("table")).toBeVisible();
    expect(within(must(ledgerRows()[0])).getByRole("link", { name: "Fresh Holder" })).toBeVisible();
    expect(firstSignal?.aborted).toBe(true);
    expect(historyRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({ checkpointId: 101, fps: "333", source: "jh" }),
    );

    await act(async () => firstAnswer.resolve(records));

    expect(screen.queryByRole("link", { name: "Second Holder" })).not.toBeInTheDocument();
    expect(ledgerRows()).toHaveLength(1);
    expect(within(must(ledgerRows()[0])).getByRole("link", { name: "Fresh Holder" })).toBeVisible();
  });

  it("aborts the request when the page goes away", async () => {
    let signal: AbortSignal | undefined;
    vi.spyOn(api, "mapTopHistory").mockImplementation((options) => {
      signal = options.signal;
      return new Promise<TopRun[]>(() => undefined);
    });

    const view = renderMapDetail();
    await waitFor(() => expect(signal).toBeDefined());
    view.unmount();

    expect(signal?.aborted).toBe(true);
  });
});

describe("map record history ledger", () => {
  const NOW = Date.parse("2026-12-09T12:00:00Z");
  // A release day: three records in three hours, then one holder beating their own record.
  const releaseDay: TopRun[] = [
    record({
      player_id: 7,
      playername: "Opener",
      run_id: 1,
      finish: "9:00.00",
      at: "2026-11-10T09:05:00Z",
      nadejumps: 1,
    }),
    record({
      player_id: 8,
      playername: "^2Chaser",
      run_id: 2,
      finish: "8:00.00",
      at: "2026-11-10T10:40:00Z",
      nadejumps: 1,
    }),
    record({
      player_id: 8,
      playername: "^2Chaser",
      run_id: 3,
      finish: "7:00.00",
      at: "2026-11-10T11:55:00Z",
      nadejumps: 1,
    }),
    record({
      player_id: 8,
      playername: "^2Chaser",
      run_id: 4,
      finish: "7:30.00",
      at: "2026-11-20T08:00:00Z",
    }),
    record({
      player_id: 7,
      playername: "Opener",
      run_id: 5,
      finish: "7:20.00",
      at: "2026-12-05T12:00:00Z",
    }),
  ];

  function renderHistory(runs: TopRun[], source: SourceId = "jh") {
    return render(
      <MapRecordHistory
        fpsLabel="125 FPS"
        locale="en-GB"
        mapName="mp_alpha"
        request={{
          error: null,
          fetchedAt: NOW,
          reload: () => undefined,
          routeExists: true,
          runs,
          status: "success",
        }}
        source={source}
        timeZone="UTC"
      />,
    );
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("tells same-day records apart by the time of day and shows nade jumps, not loads", () => {
    renderHistory(releaseDay);

    const rows = ledgerRows();
    // Newest first. Only the three records of 10 Nov carry a time of day.
    expect(rows.map((row) => within(row).getAllByRole("cell")[1]?.textContent)).toEqual([
      "5 Dec 2026",
      "20 Nov 2026",
      "10 Nov 202611:55",
      "10 Nov 202610:40",
      "10 Nov 202609:05",
    ]);
    expect(rows.map((row) => within(row).getAllByRole("cell")[5]?.textContent)).toEqual([
      "0 nades",
      "0 nades",
      "1 nade",
      "1 nade",
      "1 nade",
    ]);
    expect(screen.queryByRole("columnheader", { name: "Loads" })).not.toBeInTheDocument();
    // A slower record says what it won on.
    expect(rows[1]).toHaveTextContent("1 fewer nade jump30.00s slower");
    expect(
      within(chart()).getByRole("button", {
        name: /^Record 3 of 5: Chaser, 7:00\.00, 10 Nov 2026, 11:55\./,
      }),
    ).toBeInTheDocument();
  });

  it("opens by date and groups one day's records under one label by record", async () => {
    const user = userEvent.setup();
    renderHistory(releaseDay);

    const views = screen.getByRole("radiogroup", { name: "Chart view" });
    expect(within(views).getByRole("radio", { name: "By date" })).toBeChecked();
    await user.click(within(views).getByRole("radio", { name: "By record" }));
    // One bracket for the three records of the first day, labelled once.
    expect(within(chart()).getAllByText("10 Nov")).toHaveLength(1);
    expect(within(chart()).getByText("5 Dec")).toBeInTheDocument();
  });

  it("reads one holder's consecutive records as a single lead, apart from how long a run stood", () => {
    renderHistory(releaseDay);

    const rows = ledgerRows();
    const pick = (row: number) => ledgerPick(must(rows[row]));
    // Chaser's three records are joined on the rail, and the newest of them names the lead.
    expect(pick(1)).toHaveAttribute("data-join-down");
    expect(pick(1)).not.toHaveAttribute("data-join-up");
    expect(pick(2)).toHaveAttribute("data-join-up");
    expect(pick(2)).toHaveAttribute("data-join-down");
    expect(pick(3)).toHaveAttribute("data-join-up");
    expect(pick(3)).not.toHaveAttribute("data-join-down");
    expect(pick(0)).not.toHaveAttribute("data-join-down");
    expect(pick(4)).not.toHaveAttribute("data-join-up");

    // The run of 20 Nov stood longest (15 days); the lead it belongs to lasted 25.
    expect(rows[1]).toHaveTextContent("Longest lead: 25 days over 3 records");
    expect(rows[1]).toHaveTextContent("15 daysStood longest");
    expect(rows[2]).not.toHaveTextContent(/lead/i);
    expect(rows[3]).not.toHaveTextContent(/lead/i);
    expect(screen.getAllByText("Stood longest")).toHaveLength(1);
    expect(within(screen.getByRole("table")).getAllByText(/Longest lead/)).toHaveLength(1);

    // The legend totals each holder's leads: Opener led twice.
    const legend = screen.getByRole("list", { name: "Record holders" });
    expect(
      within(legend).getByRole("button", { name: /Opener\s*2 records · led 4 days over 2 leads$/ }),
    ).toBeVisible();
    expect(
      within(legend).getByRole("button", { name: /Chaser\s*3 records · led 25 days$/ }),
    ).toBeVisible();
    expect(
      within(chart()).getByRole("button", {
        name: /^Record 4 of 5: .*Stood: 15 days\. Holder's lead: 25 days over 3 records\.$/,
      }),
    ).toBeInTheDocument();
  });

  it("says how long the current run has stood and, when it differs, how long its holder has led", () => {
    const view = renderHistory(releaseDay);
    const summary = () => screen.getByLabelText("Record history summary");

    expect(within(summary()).getByText("This run has stood").nextElementSibling).toHaveTextContent(
      "4 dayssince 5 Dec 2026",
    );
    expect(summary()).not.toHaveTextContent("Holder has led");

    // Without the last record, the current run is the third of its holder's lead.
    view.unmount();
    renderHistory(releaseDay.slice(0, 4));
    expect(within(summary()).getByText("This run has stood").nextElementSibling).toHaveTextContent(
      "19 dayssince 20 Nov 2026",
    );
    expect(within(summary()).getByText("Current record").nextElementSibling).toHaveTextContent(
      "Holder has led 29 days, since 10 Nov 2026",
    );
    expect(ledgerRows()[0]).toHaveTextContent("Longest lead: 29 days so far over 3 records");
  });

  it("links a Jump4Life record to its replay when replays can be shown", () => {
    vi.stubEnv("VITE_MAP_MODEL_BASE_URL", "https://models.example");
    renderHistory(releaseDay, "j4l");

    const row = must(ledgerRows()[0]);
    expect(
      within(row).getByRole("link", { name: "Watch Opener's record replay, 7:20.00" }),
    ).toHaveAttribute("href", "/replays/5");
    expect(
      within(row).getByRole("link", { name: "All runs by Opener at 125 FPS on mp_alpha" }),
    ).toHaveAttribute("href", "/players/7?source=j4l&view=progress&fps=125&map=101");
    expect(screen.getAllByRole("link", { name: /record replay/ })).toHaveLength(5);
  });
});

function record({
  at,
  finish = "1:20.00",
  year = 2024,
  ...overrides
}: Partial<TopRun> & { at?: string; finish?: string; year?: number }): TopRun {
  return {
    rank: 1,
    player_id: 1,
    playername: "Runner",
    time_played: 0,
    time_played_string: finish,
    fps: "125",
    score: 0,
    mapname: "mp_alpha",
    cpid: 101,
    load_count: 0,
    nadejumps: 0,
    // Mid-month at noon UTC, so the day and year read the same in every timezone.
    time_created: at ?? `${year}-06-15T12:00:00Z`,
    ...overrides,
  };
}

function deferred<Value>() {
  let resolvePromise: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

/** A value the test expects to be there; fails the test instead of asserting non-null. */
function must<Value>(value: Value | null | undefined): Value {
  if (value === null || value === undefined) throw new Error("Expected a value");
  return value;
}
