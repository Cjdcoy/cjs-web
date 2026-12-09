import type { TopRun } from "./api";

const TICK_STEPS_MS = [
  100, 250, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
  900_000, 1_800_000, 3_600_000,
];

/** A run's finish time in milliseconds, from its hundredths string when it has one. */
export function parseRunDurationMs(run: TopRun): number | null {
  const formatted = run.time_played_string?.trim();
  if (formatted) {
    const parts = formatted.split(":");
    if (
      parts.length >= 1 &&
      parts.length <= 3 &&
      parts.every((part) => /^\d+(?:\.\d+)?$/.test(part))
    ) {
      const values = parts.map(Number);
      const seconds = values.reduce((total, value) => total * 60 + value, 0);
      if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1_000);
    }
  }

  return Number.isFinite(run.time_played) && run.time_played >= 0
    ? Math.round(run.time_played * 1_000)
    : null;
}

/** How long something has lasted: "<1 h", "7 h", "12 days", "5 mo", "2y 4mo". */
export function formatSpan(milliseconds: number): string {
  const hours = Math.floor(milliseconds / 3_600_000);
  if (hours < 1) return "<1 h";
  if (hours < 48) return `${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days} days`;
  const years = Math.floor(days / 365.25);
  const months = Math.min(11, Math.floor((days - years * 365.25) / 30.44));
  if (years === 0) return `${months} mo`;
  return months === 0 ? `${years}y` : `${years}y ${months}mo`;
}

export function formatRunDurationMs(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return "Not available";

  const totalHundredths = Math.round(milliseconds / 10);
  const hundredths = totalHundredths % 100;
  const totalSeconds = Math.floor(totalHundredths / 100);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const suffix = `${String(seconds).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${suffix}`
    : `${minutes}:${suffix}`;
}

/** Round axis values covering a range of finish times, about `target` steps apart. */
export function niceDurationTicks(minimum: number, maximum: number, target = 4): number[] {
  const span = maximum - minimum;
  const fallbackStep = TICK_STEPS_MS.find((step) => step >= maximum * 0.05) ?? 1_000;
  const step =
    span <= 0
      ? fallbackStep
      : (TICK_STEPS_MS.find((candidate) => span / candidate <= target) ??
        (TICK_STEPS_MS.at(-1) ?? 3_600_000) * Math.ceil(span / (3_600_000 * target)));
  let start = Math.floor(minimum / step) * step;
  let end = Math.ceil(maximum / step) * step;
  if (start === end) {
    start = Math.max(0, start - step);
    end += step;
  }
  const ticks: number[] = [];
  for (let value = start; value <= end + step / 2; value += step) ticks.push(value);
  return ticks;
}

/** An axis label for a tick; whole-second steps drop the hundredths. */
export function formatDurationTick(valueMs: number, stepMs: number): string {
  const label = formatRunDurationMs(valueMs);
  return stepMs >= 1_000 && label.endsWith(".00") ? label.slice(0, -3) : label;
}
