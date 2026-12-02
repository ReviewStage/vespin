import { readdirSync } from "node:fs";

import { parse } from "yaml";

import { type RepositoryGuard, readText } from "./guard.ts";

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

function entriesOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function matrixValues(job: Record<string, unknown>, key: string): readonly unknown[] {
  const written = entriesOf(job.strategy).matrix;
  if (typeof written === "string") return [written];
  const matrix = entriesOf(written);
  const own = matrix[key] === undefined ? [] : [matrix[key]].flat();
  if (typeof matrix.include === "string") return [...own, matrix.include];
  const included = [matrix.include ?? []].flat().flatMap((entry) => {
    const value = entriesOf(entry)[key];
    return value === undefined ? [] : [value];
  });
  return [...own, ...included];
}

function runnerFields(job: Record<string, unknown>): readonly { place: string; value: unknown }[] {
  if (job["runs-on"] !== undefined) return [{ place: "runs-on", value: job["runs-on"] }];
  return Object.entries(entriesOf(job.with))
    .filter(([input]) => RUNNER_INPUT.test(input))
    .map(([input, value]) => ({ place: `with.${input}`, value }));
}

export function runnerProblems(workflow: string): readonly string[] {
  const jobs = entriesOf(entriesOf(parse(workflow)).jobs);
  return Object.entries(jobs).flatMap(([name, value]) => {
    const job = entriesOf(value);
    return runnerFields(job).flatMap(({ place, value: written }) => {
      const key = typeof written === "string" ? MATRIX_KEY.exec(written)?.[1] : undefined;
      const labels = key === undefined ? [written] : matrixValues(job, key);
      if (labels.length === 0) return [`${name}: ${place} matrix.${key} takes no value`];
      return labels
        .filter((label) => typeof label !== "string" || !STANDARD_RUNNERS.has(label))
        .map((label) => `${name}: ${place} ${JSON.stringify(label)}`);
    });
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
