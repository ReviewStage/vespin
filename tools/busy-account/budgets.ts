import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const SCALES = ["1x", "3x"] as const;

const AGENT_LANE = "agent";

const AGENT_FAILED = "run-failed.txt";

const FLAG_CHANGE = 0.2;

const BASELINE_NIGHTS = 5;

const NIGHT_NOT_GOOD = ["failed.txt", "skipped.txt"] as const;

const ONE_FRAME_MS = 16;

const GATE = { CHANGE: "change", HIGHEST: "highest", NONE: "none" } as const;

const MOVE = { ROSE: "rose", FELL: "fell" } as const;

const BUDGETS = [
  { key: "kept_rows_s", words: "Kept rows drawn (s)", gate: GATE.CHANGE },
  { key: "screens_s", words: "Screens up (s)", gate: GATE.CHANGE },
  { key: "app_ready_s", words: "app:ready (s)", gate: GATE.CHANGE },
  { key: "tap_paint_p90_ms", words: "Tap → paint p90 (ms)", gate: GATE.CHANGE },
  { key: "tap_lag_median_ms", words: "tap:lag median (ms)", gate: GATE.CHANGE },
  { key: "tap_lag_max_ms", words: "tap:lag max (ms)", gate: GATE.NONE },
  { key: "key_lag_median_ms", words: "key:lag median (ms)", gate: GATE.CHANGE },
  { key: "key_lag_max_ms", words: "key:lag max (ms)", gate: GATE.NONE },
  {
    key: "key_lag_agent_median_ms",
    words: "key:lag median, agent over Home (ms)",
    gate: GATE.CHANGE,
    agent: true,
  },
  {
    key: "key_lag_agent_max_ms",
    words: "key:lag max, agent over Home (ms)",
    gate: GATE.NONE,
    agent: true,
  },
  { key: "menu_shown_median_ms", words: "menu:shown median (ms)", gate: GATE.CHANGE },
  {
    key: "longest_main_task_ms",
    words: "Longest main-thread task after first frame (ms)",
    gate: GATE.HIGHEST,
  },
  { key: "longest_js_hold_ms", words: "Longest JS hold after screens (ms)", gate: GATE.HIGHEST },
  {
    key: "longest_js_hold_typing_agent_ms",
    words: "Longest JS hold while typing, agent over Home (ms)",
    gate: GATE.HIGHEST,
    agent: true,
  },
  { key: "js_busy_max_percent", words: "JS busy, worst 30 s (%)", gate: GATE.CHANGE },
  { key: "js_busy_mean_percent", words: "JS busy, mean of 30 s windows (%)", gate: GATE.CHANGE },
  { key: "longest_record_us", words: "Longest mark record (µs)", gate: GATE.HIGHEST },
] as const;

type Budget = (typeof BUDGETS)[number];

type BudgetKey = Budget["key"];

type Scale = (typeof SCALES)[number];

type ScaleBudgets = { [Key in BudgetKey]: number | null };

type LaneBudgets = Record<Scale, ScaleBudgets>;

interface Before {
  readonly median: number;
  readonly highest: number;
}

type LaneBaseline = Record<(typeof SCALES)[number], { [Key in BudgetKey]: Before | null }>;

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
  readonly longest_js_hold_typing_ms?: number;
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

function readAgentMarks(path: string): Marks | undefined {
  try {
    return readJson<Marks>(path);
  } catch {
    process.stderr.write(`warning: unreadable agent marks at ${path}; its rows are left out\n`);

    return undefined;
  }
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

function agentFailed(laneDirectory: string, scale: Scale): boolean {
  return existsSync(join(laneDirectory, AGENT_LANE, scale, AGENT_FAILED));
}

function scaleBudgets(laneDirectory: string, scale: Scale): ScaleBudgets {
  const directory = join(laneDirectory, scale);
  const ready = readJson<AppReady>(join(directory, "app-ready.json"));
  const marks = readJson<Marks>(join(directory, "marks.json"));
  const main = readJson<{ readonly longest_ms?: number }>(join(directory, "main-holds.json"));
  const busy = marks?.js_busy_percent;

  const agent = agentFailed(laneDirectory, scale)
    ? undefined
    : readAgentMarks(join(laneDirectory, AGENT_LANE, scale, "marks.json"));

  return {
    kept_rows_s: seconds(ready?.kept_rows_ms),
    screens_s: seconds(ready?.screens_ms),
    app_ready_s: seconds(ready?.launch_ms),
    tap_paint_p90_ms: percentile(marks?.tap_paint, 0.9),
    tap_lag_median_ms: percentile(marks?.tap_lag, 0.5),
    tap_lag_max_ms: max(marks?.tap_lag),
    key_lag_median_ms: percentile(marks?.key_lag, 0.5),
    key_lag_max_ms: max(marks?.key_lag),
    key_lag_agent_median_ms: percentile(agent?.key_lag, 0.5),
    key_lag_agent_max_ms: max(agent?.key_lag),
    menu_shown_median_ms: percentile(marks?.menu_shown, 0.5),
    longest_main_task_ms: main?.longest_ms ?? null,
    longest_js_hold_ms: marks?.longest_js_hold_ms ?? null,
    longest_js_hold_typing_agent_ms: agent?.longest_js_hold_typing_ms ?? null,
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
    SCALES.map((scale) => [scale, scaleBudgets(laneDirectory, scale)]),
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

function baseline(nights: readonly LaneBudgets[]): LaneBaseline {
  // SAFETY: the entries are keyed by exactly the scales and budgets; the casts restore what `Object.fromEntries` widens away.
  return Object.fromEntries(
    SCALES.map((scale) => [
      scale,
      Object.fromEntries(
        BUDGETS.map(({ key }) => {
          const values = nights.flatMap((night) => night[scale][key] ?? []);
          const median = percentile(values, 0.5);

          return [key, median === null ? null : { median, highest: Math.max(...values) }];
        }),
      ),
    ]),
  ) as LaneBaseline;
}

function moved(
  budget: Budget,
  now: number | null,
  before: Before | null | undefined,
): (typeof MOVE)[keyof typeof MOVE] | null {
  if (now === null || before === null || before === undefined || budget.gate === GATE.NONE) {
    return null;
  }

  const { median, highest } = before;
  const under = budget.key.endsWith("_ms") && Math.abs(now - median) < ONE_FRAME_MS;
  const past = median === 0 ? now !== 0 : Math.abs(now - median) > FLAG_CHANGE * median;

  if (under || !past) return null;

  if (now < median) return MOVE.FELL;

  return budget.gate === GATE.HIGHEST && now <= highest ? null : MOVE.ROSE;
}

function cell(
  budget: Budget,
  now: number | null,
  before: Before | null | undefined,
  compared: boolean,
  failed: boolean,
): string {
  if (now === null) return "agent" in budget && failed ? "failed run" : "–";
  const fresh = compared ? " (new)" : "";
  const was = before === null || before === undefined ? fresh : ` (was ${before.median})`;

  return moved(budget, now, before) === MOVE.ROSE ? `**${now}**${was} ⚠` : `${now}${was}`;
}

function table(lane: LaneBudgets, nights: readonly string[], failed: readonly Scale[]): string {
  const previous = nights.length === 0 ? undefined : baseline(nights.map(laneBudgets));
  const head = `| Budget | ${SCALES.join(" | ")} |\n| --- |${SCALES.map(() => " --- |").join("")}`;

  const rows = BUDGETS.map(
    (budget) =>
      `| ${budget.words} | ${SCALES.map((scale) =>
        cell(
          budget,
          lane[scale][budget.key],
          previous?.[scale][budget.key],
          previous !== undefined,
          failed.includes(scale),
        ),
      ).join(" | ")} |`,
  );

  const listed = (move: (typeof MOVE)[keyof typeof MOVE]) =>
    SCALES.flatMap((scale) =>
      BUDGETS.flatMap((budget) =>
        moved(budget, lane[scale][budget.key], previous?.[scale][budget.key]) === move
          ? [`${budget.words} at ${scale}`]
          : [],
      ),
    );

  const rose = listed(MOVE.ROSE);
  const fell = listed(MOVE.FELL);
  const percent = `${Math.round(FLAG_CHANGE * 100)}%`;
  const count = nights.length === 1 ? "1 good night" : `${nights.length} good nights`;

  const rules = `"was" is the median of ${count} (${nights.map((night) => basename(night)).join(", ")}). Every budget is lower-is-better, so ⚠ marks only a rise of more than ${percent}; a ms row also needs ${ONE_FRAME_MS} ms (one frame) to count, and a longest-single row (main-thread task, JS hold, mark record) must also pass the highest of those nights, since one max swings night to night. A max row is shown, never flagged.`;

  const flags =
    previous === undefined
      ? "No good night before to compare with."
      : [
          rules,
          rose.length === 0 ? "Nothing rose." : `Rose: ${rose.join("; ")}.`,
          ...(fell.length === 0 ? [] : [`Fell: ${fell.join("; ")}.`]),
        ].join("\n\n");

  const agent =
    failed.length === 0
      ? ""
      : `\n\nThe agent-over-Home run failed at ${failed.join(" and ")}, so its rows are missing there, not compared.`;

  return `${head}\n${rows.join("\n")}\n\n${flags}${agent}\n`;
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
  const failed = SCALES.filter((scale) => agentFailed(laneDirectory, scale));
  const written = `${table(lane, goodNights(laneDirectory, earlier), failed)}${holdsLines(laneDirectory)}`;
  writeFileSync(join(laneDirectory, "budgets.json"), `${JSON.stringify(lane, null, 2)}\n`);
  writeFileSync(join(laneDirectory, "budgets.md"), written);
  process.stdout.write(written);
}

main();
