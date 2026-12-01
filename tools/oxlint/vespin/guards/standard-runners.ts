import { readdirSync } from "node:fs";

import { parse } from "yaml";

import { type RepositoryGuard, readText } from "./guard.ts";

/**
 * standard-runners.ts -- every workflow job runs on a runner GitHub hosts for free.
 *
 * The repository is public, so GitHub's standard hosted runners cost nothing,
 * while a larger runner (`-large`, `-xlarge`, `-16core`, a custom label or a
 * group) is billed even here. So every job's `runs-on` names one label from
 * GitHub's table of standard runners for public repositories
 * (docs.github.com, "GitHub-hosted runners"), copied below: a label GitHub
 * adds there is added here by hand. A `runs-on` of `${{ matrix.<key> }}` is
 * held to every value the job's matrix gives that key, its `include` entries
 * among them; any other expression, list, or group fails, since no label can
 * be read from it. A job calling a reusable workflow (`uses:`) runs where that
 * workflow says, billed here all the same, so an input it hands a runner
 * through (one named for `runs-on` or a runner) is held to the same labels.
 */

const WORKFLOWS = ".github/workflows";

const STANDARD_RUNNERS: ReadonlySet<string> = new Set([
  "ubuntu-slim",
  "ubuntu-latest",
  "ubuntu-26.04",
  "ubuntu-24.04",
  "ubuntu-22.04",
  "ubuntu-26.04-arm",
  "ubuntu-24.04-arm",
  "ubuntu-22.04-arm",
  "windows-latest",
  "windows-2025",
  "windows-2025-vs2026",
  "windows-2022",
  "windows-11-arm",
  "windows-11-vs2026-arm",
  "macos-latest",
  "macos-26",
  "macos-15",
  "macos-26-intel",
  "macos-15-intel",
  "xcode-27",
]);

const RUNNER_INPUT = /runs?[-_]?on|runner/iu;

const MATRIX_KEY = /^\$\{\{\s*matrix\.([A-Za-z0-9_-]+)\s*\}\}$/u;

/** `value` as an object's entries, or none when it is not one. */
function entriesOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Every value a job's matrix gives `key`: its own list and each `include` entry's. */
function matrixValues(job: Record<string, unknown>, key: string): readonly unknown[] {
  const matrix = entriesOf(entriesOf(job.strategy).matrix);
  const own = matrix[key] === undefined ? [] : [matrix[key]].flat();
  const included = [matrix.include ?? []].flat().flatMap((entry) => {
    const value = entriesOf(entry)[key];
    return value === undefined ? [] : [value];
  });
  return [...own, ...included];
}

/** Each job of a workflow's text whose runner is not a standard label, as `job: label`. */
export function runnerProblems(workflow: string): readonly string[] {
  const jobs = entriesOf(entriesOf(parse(workflow)).jobs);
  return Object.entries(jobs).flatMap(([name, value]) => {
    const job = entriesOf(value);
    if (job["runs-on"] === undefined) {
      return Object.entries(entriesOf(job.with))
        .filter(
          ([input, label]) =>
            RUNNER_INPUT.test(input) && !(typeof label === "string" && STANDARD_RUNNERS.has(label)),
        )
        .map(([input, label]) => `${name}: with.${input} ${JSON.stringify(label)}`);
    }
    const runsOn = job["runs-on"];
    const key = typeof runsOn === "string" ? MATRIX_KEY.exec(runsOn)?.[1] : undefined;
    const labels = key === undefined ? [runsOn] : matrixValues(job, key);
    if (labels.length === 0) return [`${name}: matrix.${key} takes no value`];
    return labels
      .filter((label) => typeof label !== "string" || !STANDARD_RUNNERS.has(label))
      .map((label) => `${name}: ${JSON.stringify(label)}`);
  });
}

export const standardRunnersGuard: RepositoryGuard = {
  holds:
    "every job runs on a label from GitHub's standard runners for public repositories, never a larger or custom one, which is billed even here",
  problems: async (root) =>
    readdirSync(`${root}/${WORKFLOWS}`)
      .filter((file) => /\.ya?ml$/u.test(file))
      .flatMap((file) =>
        runnerProblems(readText(root, `${WORKFLOWS}/${file}`)).map(
          (problem) => `${WORKFLOWS}/${file}: ${problem}`,
        ),
      ),
};
