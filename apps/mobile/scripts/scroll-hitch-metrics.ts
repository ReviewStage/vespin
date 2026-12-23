import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TEST = "ScrollHitchTests/testTasksScrollHitchRate()";
const SCROLL_METRIC = "com.apple.dt.XCTMetric_OSSignpost-Scroll_DraggingAndDeceleration.";

interface Metric {
  readonly identifier?: string;
  readonly unitOfMeasurement: string;
  readonly measurements: readonly number[];
}

interface TestMetrics {
  readonly testIdentifier: string;
  readonly testRuns: readonly { readonly metrics: readonly Metric[] }[];
}

export function readScrollHitchRun(tests: readonly TestMetrics[]) {
  const scroll = tests
    .filter((test) => test.testIdentifier === TEST)
    .flatMap((test) => test.testRuns)
    .flatMap((run) => run.metrics)
    .filter((metric) => metric.identifier?.startsWith(SCROLL_METRIC));

  const duration = scroll.find(
    (metric) =>
      metric.identifier === `${SCROLL_METRIC}duration` && metric.unitOfMeasurement === "s",
  )?.measurements;

  const scrollDurationSeconds = duration?.[0];

  if (
    duration?.length !== 1 ||
    scrollDurationSeconds === undefined ||
    !Number.isFinite(scrollDurationSeconds) ||
    scrollDurationSeconds <= 0
  ) {
    throw new Error("XCTest did not export a positive scroll signpost duration");
  }

  const rates = scroll.filter((metric) => metric.unitOfMeasurement === "ms/s");

  if (rates.length === 0) {
    throw new Error(
      "XCTest exported scroll duration but no hitch time ratio (ms/s) on this target",
    );
  }

  const samples = rates[0]?.measurements;
  const hitchRateMsPerSec = samples?.[0];

  if (
    rates.length !== 1 ||
    samples?.length !== 1 ||
    hitchRateMsPerSec === undefined ||
    !Number.isFinite(hitchRateMsPerSec) ||
    hitchRateMsPerSec < 0
  ) {
    throw new Error("Expected one finite, nonnegative XCTest scroll hitch time ratio (ms/s)");
  }

  return { hitchRateMsPerSec, scrollDurationSeconds };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [output, timestamp, commit, command, simulatorJson, xcode, ...files] =
    process.argv.slice(2);

  if (
    !output ||
    !timestamp ||
    !commit ||
    !command ||
    !simulatorJson ||
    !xcode ||
    files.length === 0
  ) {
    throw new Error("Expected summary path, run metadata and at least one xcresult metrics export");
  }

  const runs = files.map((file) => {
    try {
      return readScrollHitchRun(JSON.parse(readFileSync(file, "utf8")));
    } catch (cause) {
      throw new Error(`${file}: ${cause instanceof Error ? cause.message : String(cause)}`, {
        cause,
      });
    }
  });

  const hitchRateMsPerSec = runs.reduce((sum, run) => sum + run.hitchRateMsPerSec, 0) / runs.length;

  const summary = {
    hitchRateMsPerSec,
    timestamp,
    simulator: JSON.parse(simulatorJson),
    commit,
    command,
    workingDirectory: process.cwd(),
    xcode,
    runs,
  };

  writeFileSync(output, `${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(
    `Scroll hitch rate: ${hitchRateMsPerSec} ms/s at ${timestamp} (mean of ${runs.length} runs)\nSummary: ${output}\n`,
  );
}
