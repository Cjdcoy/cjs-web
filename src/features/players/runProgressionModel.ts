import type { TopRun } from "../../lib/api";
import { parseRunDurationMs } from "../../lib/runDuration";

export { formatRunDurationMs, parseRunDurationMs } from "../../lib/runDuration";

export interface RunProgressPoint {
  isPersonalBest: boolean;
  personalBestGainMs: number | null;
  personalBestMs: number;
  previousFinishDeltaMs: number | null;
  run: TopRun;
  sequence: number;
  timeMs: number;
  timestamp: number | null;
}

export interface RunProgressSummary {
  bestTimeMs: number;
  biggestGainMs: number;
  firstTimeMs: number;
  improvementMs: number;
  improvementPercent: number;
  medianTimeMs: number;
  personalBestCount: number;
  runCount: number;
}

export interface RunProgression {
  points: RunProgressPoint[];
  summary: RunProgressSummary | null;
}

export function createRunProgression(runs: readonly TopRun[]): RunProgression {
  const chronologicalRuns = runs
    .map((run, originalIndex) => ({
      originalIndex,
      run,
      timeMs: parseRunDurationMs(run),
      timestamp: parseTimestamp(run.time_created),
    }))
    .filter((item) => item.timeMs !== null)
    .sort((left, right) => {
      const leftTimestamp = left.timestamp ?? Number.POSITIVE_INFINITY;
      const rightTimestamp = right.timestamp ?? Number.POSITIVE_INFINITY;
      return leftTimestamp - rightTimestamp || left.originalIndex - right.originalIndex;
    });

  let personalBestMs = Number.POSITIVE_INFINITY;
  let previousFinishMs: number | null = null;

  const points = chronologicalRuns.map<RunProgressPoint>((item, index) => {
    const timeMs = item.timeMs as number;
    const priorBestMs = personalBestMs;
    const isPersonalBest = timeMs < priorBestMs;
    const personalBestGainMs =
      isPersonalBest && Number.isFinite(priorBestMs) ? priorBestMs - timeMs : null;

    personalBestMs = Math.min(personalBestMs, timeMs);
    const point: RunProgressPoint = {
      isPersonalBest,
      personalBestGainMs,
      personalBestMs,
      previousFinishDeltaMs: previousFinishMs === null ? null : timeMs - previousFinishMs,
      run: item.run,
      sequence: index + 1,
      timeMs,
      timestamp: item.timestamp,
    };
    previousFinishMs = timeMs;
    return point;
  });

  if (points.length === 0) return { points, summary: null };

  const firstTimeMs = points[0]?.timeMs ?? 0;
  const bestTimeMs = Math.min(...points.map((point) => point.timeMs));
  const sortedTimes = points.map((point) => point.timeMs).sort((left, right) => left - right);
  const middle = Math.floor(sortedTimes.length / 2);
  const medianTimeMs =
    sortedTimes.length % 2 === 0
      ? ((sortedTimes[middle - 1] ?? 0) + (sortedTimes[middle] ?? 0)) / 2
      : (sortedTimes[middle] ?? 0);
  const improvementMs = Math.max(0, firstTimeMs - bestTimeMs);

  return {
    points,
    summary: {
      bestTimeMs,
      biggestGainMs: Math.max(...points.map((point) => point.personalBestGainMs ?? 0)),
      firstTimeMs,
      improvementMs,
      improvementPercent: firstTimeMs > 0 ? improvementMs / firstTimeMs : 0,
      medianTimeMs,
      personalBestCount: points.filter((point) => point.sequence > 1 && point.isPersonalBest)
        .length,
      runCount: points.length,
    },
  };
}

function parseTimestamp(value: string | undefined): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}
