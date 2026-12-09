import { describe, expect, it } from "vitest";
import type { GameMap } from "../../lib/api";
import { readQueryState, updateQuerySearch } from "../../lib/routing";
import {
  describeMapRecord,
  filterAndSortMaps,
  getAvailableRouteTypes,
  getMapDifficulty,
  mapDiscoveryQuerySchema,
  prepareMaps,
  type MapDiscoveryFilters,
} from "./mapDiscovery";

const maps: GameMap[] = [
  {
    mapid: 2,
    mapname: "mp_beta_10",
    cp_id: 202,
    author: "Mapper Two",
    released: "2026-02-01T00:00:00Z",
    type: "Surf",
    difficulty: { "125": { difficulty: 8, nb_tops: 2 } },
    individual_finish_count: 5,
    video: "https://example.invalid/video",
  },
  {
    mapid: 1,
    mapname: "mp_alpha",
    cp_id: 201,
    author: "Mapper One",
    released: "2025-02-01T00:00:00Z",
    type: "Jump",
    difficulty: { "125": { difficulty: 3, nb_tops: 12 } },
    individual_finish_count: 20,
    video: null,
  },
  {
    mapid: 3,
    mapname: "mp_beta_2",
    cp_id: 203,
    author: null,
    released: null,
    type: "Jump",
    difficulty: null,
  },
];

const defaultFilters: MapDiscoveryFilters = {
  q: "",
  route: "all",
  media: "all",
  fps: "125",
  sort: "released",
};

describe("map discovery state", () => {
  it("normalizes invalid URL values without discarding unrelated parameters", () => {
    const state = readQueryState(
      "?source=j4l&q=%20beta%20&fps=999&media=maybe&page=-4&view=grid",
      mapDiscoveryQuerySchema,
    );

    expect(state).toMatchObject({
      q: "beta",
      fps: "125",
      media: "all",
      page: 1,
      view: "grid",
      sort: "released",
    });

    expect(updateQuerySearch("?source=j4l&media=maybe", mapDiscoveryQuerySchema, state)).toBe(
      "?source=j4l&q=beta",
    );
  });

  it("combines search, route, media, FPS, and sort selections deterministically", () => {
    const prepared = prepareMaps(maps);
    const result = filterAndSortMaps(prepared, {
      ...defaultFilters,
      q: "mapper",
      route: "surf",
      media: "with-media",
      sort: "difficulty",
    });

    expect(result.map((item) => item.map.mapid)).toEqual([2]);
    expect(getAvailableRouteTypes(prepared)).toEqual(["jump", "surf"]);
  });

  it("sorts naturally with stable IDs and puts missing metadata last", () => {
    const prepared = prepareMaps(maps);

    expect(
      filterAndSortMaps(prepared, { ...defaultFilters, q: "beta", sort: "name" }).map(
        (item) => item.map.mapid,
      ),
    ).toEqual([3, 2]);
    expect(
      filterAndSortMaps(prepared, { ...defaultFilters, sort: "released" }).map(
        (item) => item.map.mapid,
      ),
    ).toEqual([2, 1, 3]);
    expect(
      filterAndSortMaps(prepared, {
        ...defaultFilters,
        route: "jump",
        sort: "released",
      }).map((item) => item.map.mapid),
    ).toEqual([1, 3]);
    expect(
      filterAndSortMaps(prepared, { ...defaultFilters, sort: "difficulty" }).map(
        (item) => item.map.mapid,
      ),
    ).toEqual([2, 1, 3]);
  });

  it("treats absent or non-finite FPS ratings as unrated", () => {
    expect(getMapDifficulty(maps[0], "333")).toBeNull();
    expect(
      getMapDifficulty(
        {
          ...maps[0],
          difficulty: { "125": { difficulty: Number.NaN, nb_tops: 0 } },
        },
        "125",
      ),
    ).toBeNull();
  });

  it("treats source-neutral catalog videos as media without an API video field", () => {
    const [prepared] = prepareMaps([{ ...maps[1], mapname: "mp_chilli", video: null }]);

    if (!prepared) throw new Error("Expected a prepared map.");
    expect(prepared.hasMedia).toBe(true);
    expect(filterAndSortMaps([prepared], { ...defaultFilters, media: "with-media" })).toHaveLength(
      1,
    );
  });
});

describe("longest-standing record", () => {
  const record = (time_created: string, playername = "^1Some^7one") => ({
    "125": { time_created, player_id: 7, playername },
  });
  const [beta10, alpha, beta2] = maps;
  const withRecords: GameMap[] = [
    { ...beta10, records: record("2024-06-01T12:00:00Z") },
    { ...alpha, records: record("2013-11-10T00:00:00+01:00") },
    // Finished, but not at the selected FPS.
    { ...beta2, records: { "250": { time_created: "2010-01-01T00:00:00Z", player_id: 9 } } },
    {
      ...beta2,
      mapid: 4,
      cp_id: 204,
      mapname: "mp_gamma",
      records: record("2020-01-01T00:00:00Z"),
    },
  ];

  it("sorts the oldest current record first and routes without one last", () => {
    const sorted = filterAndSortMaps(prepareMaps(withRecords), {
      ...defaultFilters,
      sort: "record",
    });
    expect(sorted.map((item) => item.map.mapname)).toEqual([
      "mp_alpha",
      "mp_gamma",
      "mp_beta_10",
      "mp_beta_2",
    ]);
  });

  it("describes how long a record has stood and who set it", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(describeMapRecord(withRecords[0], "125", now)).toEqual({
      label: "2y 6mo",
      detail: "Set Jun 1, 2024 by Someone",
    });
    // The JumpersHeaven placeholder date is a lower bound, not a day.
    expect(describeMapRecord(withRecords[1], "125", now)).toEqual({
      label: "13y 1mo+",
      detail: "Set in 2013 or earlier by Someone",
    });
    expect(describeMapRecord(withRecords[2], "125", now)).toBeNull();
  });
});
