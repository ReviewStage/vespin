import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const SCALES = ["1x", "3x"] as const;

const FLAG_CHANGE = 0.2;

const BASELINE_NIGHTS = 5;

const NIGHT_NOT_GOOD = ["failed.txt", "skipped.txt"] as const;

const BUDGETS = [
  { key: "kept_rows_s", words: "Kept rows drawn (s)" },
  { key: "screens_s", words: "Screens up (s)" },
  { key: "app_ready_s", words: "app:ready (s)" },
  { key: "tap_paint_p90_ms", words: "Tap → paint p90 (ms)" },
  { key: "tap_lag_median_ms", words: "tap:lag median (ms)" },
  { key: "tap_lag_max_ms", words: "tap:lag max (ms)", shownOnly: true },
  { key: "key_lag_median_ms", words: "key:lag median (ms)" },
  { key: "key_lag_max_ms", words: "key:lag max (ms)", shownOnly: true },
  { key: "menu_shown_median_ms", words: "menu:shown median (ms)" },
  { key: "longest_main_task_ms", words: "Longest main-thread task after first frame (ms)" },
  { key: "longest_js_hold_ms", words: "Longest JS hold after screens (ms)" },
  { key: "js_busy_max_percent", words: "JS busy, worst 30 s (%)" },
  { key: "js_busy_mean_percent", words: "JS busy, mean of 30 s windows (%)" },
  { key: "longest_record_us", words: "Longest mark record (µs)" },
] as const;

type BudgetKey = (typeof BUDGETS)[number]["key"];

type ScaleBudgets = { [Key in BudgetKey]: number | null };

type LaneBudgets = Record<(typeof SCALES)[number], ScaleBudgets>;

interface Hold {
  readonly ms: number;
  readonly at_ms?: number;
  readonly after?: string;
}

interface Marks {
  readonly tap_lag?: readonly number[];
  readonly tap_paint?: readonly number[];
  readonly key_lag?: readonly number[];
  readonly menu_shown?: readonly number[];
  readonly longest_record_us?: number;
  readonly longest_js_hold_ms?: number;
  readonly longest_js_holds?: readonly Hold[];
  readonly js_busy_percent?: readonly number[];
}

interface AppReady {
  readonly launch_ms?: number;
  readonly screens_ms?: number;
  readonly kept_rows_ms?: number;
}

function readJson<Written>(path: string): Written | undefined {
  // SAFETY: the files are the app's own, written as these shapes by the build the lane ran (`input-lag.ts`, `app-ready.ts`), or the rig's trace reading; a field missing reads as none below.
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Written) : undefined;
}

function percentile(values: readonly number[] | undefined, fraction: number): number | null {
  if (values === undefined || values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);

  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? null;
}

function max(values: readonly number[] | undefined): number | null {
  return values === undefined || values.length === 0 ? null : Math.max(...values);
}

function mean(values: readonly number[] | undefined): number | null {
  if (values === undefined || values.length === 0) return null;

  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function seconds(ms: number | undefined): number | null {
  return ms === undefined ? null : Math.round(ms / 100) / 10;
}

function scaleBudgets(directory: string): ScaleBudgets {
  const ready = readJson<AppReady>(join(directory, "app-ready.json"));
  const marks = readJson<Marks>(join(directory, "marks.json"));
  const main = readJson<{ readonly longest_ms?: number }>(join(directory, "main-holds.json"));
  const busy = marks?.js_busy_percent;

  return {
    kept_rows_s: seconds(ready?.kept_rows_ms),
    screens_s: seconds(ready?.screens_ms),
    app_ready_s: seconds(ready?.launch_ms),
    tap_paint_p90_ms: percentile(marks?.tap_paint, 0.9),
    tap_lag_median_ms: percentile(marks?.tap_lag, 0.5),
    tap_lag_max_ms: max(marks?.tap_lag),
    key_lag_median_ms: percentile(marks?.key_lag, 0.5),
    key_lag_max_ms: max(marks?.key_lag),
    menu_shown_median_ms: percentile(marks?.menu_shown, 0.5),
    longest_main_task_ms: main?.longest_ms ?? null,
    longest_js_hold_ms: marks?.longest_js_hold_ms ?? null,
    js_busy_max_percent: max(busy),
    js_busy_mean_percent: mean(busy),
    longest_record_us: marks?.longest_record_us ?? null,
  };
}

function holdWords({ ms, at_ms, after }: Hold): string {
  const at = at_ms === undefined ? "at an unknown time" : `at ${(at_ms / 1000).toFixed(1)} s`;

  return `${ms} ms ${at}, after ${after ?? "no step"}`;
}

function holdsLines(laneDirectory: string): string {
  const lines = SCALES.flatMap((scale) => {
    const holds = readJson<Marks>(join(laneDirectory, scale, "marks.json"))?.longest_js_holds;

    return holds === undefined || holds.length === 0
      ? []
      : [`- ${scale}: ${holds.map(holdWords).join("; ")}`];
  });

  return lines.length === 0
    ? ""
    : `\nLongest JS holds after screens, by the last beat before each (since launch, up to 0.1 s early):\n${lines.join("\n")}\n`;
}

function laneBudgets(laneDirectory: string): LaneBudgets {
  // SAFETY: the entries are keyed by exactly the scales, each with its budgets; the cast restores what `Object.fromEntries` widens away.
  return Object.fromEntries(
    SCALES.map((scale) => [scale, scaleBudgets(join(laneDirectory, scale))]),
  ) as LaneBudgets;
}

function nightDirectory(path: string): string {
  return resolve(basename(path) === "budgets.json" ? dirname(path) : path);
}

function goodNights(laneDirectory: string, earlier: readonly string[]): readonly string[] {
  const lane = resolve(laneDirectory);

  return [...new Set(earlier.map(nightDirectory))]
    .filter(
      (night) =>
        night !== lane &&
        existsSync(join(night, "budgets.json")) &&
        NIGHT_NOT_GOOD.every((file) => !existsSync(join(night, file))),
    )
    .sort((left, right) => basename(left).localeCompare(basename(right)))
    .slice(-BASELINE_NIGHTS);
}

function baseline(nights: readonly LaneBudgets[]): LaneBudgets {
  // SAFETY: the entries are keyed by exactly the scales and budgets; the casts restore what `Object.fromEntries` widens away.
  return Object.fromEntries(
    SCALES.map((scale) => [
      scale,
      Object.fromEntries(
        BUDGETS.map(({ key }) => [
          key,
          percentile(
            nights.flatMap((night) => night[scale][key] ?? []),
            0.5,
          ),
        ]),
      ) as ScaleBudgets,
    ]),
  ) as LaneBudgets;
}

function flagged(now: number | null, before: number | null | undefined): boolean {
  if (now === null || before === null || before === undefined) return false;

  if (before === 0) return now !== 0;

  return Math.abs(now - before) > FLAG_CHANGE * Math.abs(before);
}

function cell(now: number | null, before: number | null | undefined, gates: boolean): string {
  if (now === null) return "–";
  const was = before === null || before === undefined ? "" : ` (was ${before})`;

  return gates && flagged(now, before) ? `**${now}**${was} ⚠` : `${now}${was}`;
}

function table(lane: LaneBudgets, nights: readonly string[]): string {
  const previous = nights.length === 0 ? undefined : baseline(nights.map(laneBudgets));
  const head = `| Budget | ${SCALES.join(" | ")} |\n| --- |${SCALES.map(() => " --- |").join("")}`;

  const rows = BUDGETS.map(
    (budget) =>
      `| ${budget.words} | ${SCALES.map((scale) => cell(lane[scale][budget.key], previous?.[scale][budget.key], !("shownOnly" in budget))).join(" | ")} |`,
  );

  const moved = SCALES.flatMap((scale) =>
    BUDGETS.flatMap((budget) =>
      !("shownOnly" in budget) && flagged(lane[scale][budget.key], previous?.[scale][budget.key])
        ? [`${budget.words} at ${scale}`]
        : [],
    ),
  );

  const percent = `${Math.round(FLAG_CHANGE * 100)}%`;
  const against = `the median of ${nights.length === 1 ? "1 good night" : `${nights.length} good nights`} (${nights.map((night) => basename(night)).join(", ")})`;

  const flags =
    previous === undefined
      ? "No good night before to compare with."
      : moved.length === 0
        ? `"was" is ${against}. Nothing moved more than ${percent}.`
        : `"was" is ${against}. Moved more than ${percent}: ${moved.join("; ")}.`;

  return `${head}\n${rows.join("\n")}\n\n${flags}\n`;
}

function main(): void {
  const [laneDirectory, ...earlier] = process.argv.slice(2);

  if (laneDirectory === undefined) {
    process.stderr.write(
      "usage: budgets.ts <lane directory> [<earlier night directory or its budgets.json>...]\n",
    );
    process.exit(2);
  }

  const missing = earlier.find((path) => !existsSync(path));

  if (missing !== undefined) {
    process.stderr.write(`no earlier night at ${missing}\n`);
    process.exit(2);
  }

  const lane = laneBudgets(laneDirectory);
  const written = `${table(lane, goodNights(laneDirectory, earlier))}${holdsLines(laneDirectory)}`;
  writeFileSync(join(laneDirectory, "budgets.json"), `${JSON.stringify(lane, null, 2)}\n`);
  writeFileSync(join(laneDirectory, "budgets.md"), written);
  process.stdout.write(written);
}

main();
