import { useCallback, useEffect, useRef, useState } from "react";
import { api, type TopRun } from "../../lib/api";
import { sourceOptions, type SourceId } from "../../lib/routing";
import { mergeRefreshedPage } from "./recentModel";

export const RECENT_SOURCES: readonly SourceId[] = sourceOptions.map(({ value }) => value);

/** The API's largest page: about a day of JumpersHeaven runs. */
const PAGE_SIZE = 100;

export interface RecentSourceState {
  runs: TopRun[];
  cursor: string | null;
  /** The first page, or the latest refresh of it, failed. Loaded runs stay listed. */
  error: string | null;
  /** The latest request for an older page failed. */
  moreError: string | null;
  /** False until the first page has succeeded or failed once. */
  settled: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  /** When the first page last loaded successfully. */
  loadedAt: number | null;
}

export type RecentSourceStates = Readonly<Record<SourceId, RecentSourceState>>;

export function useRecentRuns() {
  const [states, setStates] = useState<RecentSourceStates>(initialStates);
  const firstPageRequest = useRef<AbortController | null>(null);
  const olderPageRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    // An older page still in flight could land after a refresh that replaced the list.
    firstPageRequest.current?.abort();
    olderPageRequest.current?.abort();
    const controller = new AbortController();
    firstPageRequest.current = controller;

    for (const source of RECENT_SOURCES) {
      const update = (change: (state: RecentSourceState) => RecentSourceState) => {
        if (!controller.signal.aborted) {
          setStates((current) => ({ ...current, [source]: change(current[source]) }));
        }
      };

      update((state) => ({ ...state, refreshing: true, loadingMore: false }));
      api
        .recentRuns({ source, limit: PAGE_SIZE, signal: controller.signal })
        .then((page) =>
          update((state) => ({
            ...state,
            ...mergeRefreshedPage(state, page),
            error: null,
            moreError: null,
            settled: true,
            refreshing: false,
            loadedAt: Date.now(),
          })),
        )
        .catch((reason: unknown) =>
          update((state) => ({
            ...state,
            error: errorMessage(reason),
            settled: true,
            refreshing: false,
          })),
        );
    }
  }, []);

  useEffect(() => {
    refresh();
    return () => {
      firstPageRequest.current?.abort();
      olderPageRequest.current?.abort();
    };
  }, [refresh]);

  /** Requests the next older page of each given source that has one. */
  const loadMore = useCallback(
    (sources: readonly SourceId[]) => {
      const controller = new AbortController();
      olderPageRequest.current = controller;

      for (const source of sources) {
        const { cursor, loadingMore, refreshing } = states[source];
        if (!cursor || loadingMore || refreshing) continue;

        const update = (change: (state: RecentSourceState) => RecentSourceState) => {
          if (!controller.signal.aborted) {
            setStates((current) => ({ ...current, [source]: change(current[source]) }));
          }
        };

        update((state) => ({ ...state, moreError: null, loadingMore: true }));
        api
          .recentRuns({ source, cursor, limit: PAGE_SIZE, signal: controller.signal })
          .then((page) =>
            update((state) => ({
              ...state,
              cursor: page.nextCursor,
              loadingMore: false,
              runs: [...state.runs, ...page.runs],
            })),
          )
          .catch((reason: unknown) =>
            update((state) => ({
              ...state,
              moreError: errorMessage(reason),
              loadingMore: false,
            })),
          );
      }
    },
    [states],
  );

  return { loadMore, refresh, states };
}

function initialStates(): RecentSourceStates {
  return { j4l: initialSourceState(), jh: initialSourceState() };
}

function initialSourceState(): RecentSourceState {
  return {
    runs: [],
    cursor: null,
    error: null,
    moreError: null,
    settled: false,
    refreshing: true,
    loadingMore: false,
    loadedAt: null,
  };
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : "The recent runs request failed.";
}
