import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import plugin from "./index.ts";
import {
  configProblems,
  ignoredFiles,
  isPluginRule,
  suppressionLines,
} from "./shared/press-guard.ts";
import { REPOSITORY_ROOT } from "./shared/repository-path.ts";

const LINTED_SOURCE = /\.[cm]?[jt]sx?$/u;

const UNLINTED_ROOTS = [
  ".agents/",
  "packages/agent-runner/src/codex-protocol/",
  "tools/oxlint/",
] as const;

function lintedFiles(): readonly string[] {
  const listed = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: REPOSITORY_ROOT, encoding: "utf8" },
  );
  if (listed.status !== 0) throw new Error(`git ls-files failed:\n${listed.stderr}`);
  return listed.stdout
    .split("\0")
    .filter(
      (file) => LINTED_SOURCE.test(file) && !UNLINTED_ROOTS.some((root) => file.startsWith(root)),
    );
}

const config: unknown = JSON.parse(
  readFileSync(path.join(REPOSITORY_ROOT, ".oxlintrc.json"), "utf8"),
);
const files = lintedFiles();
const problems = configProblems(config, Object.keys(plugin.rules)).map(
  (problem) => `.oxlintrc.json: ${problem}`,
);
for (const [pattern, hidden] of ignoredFiles(config, files)) {
  problems.push(
    `.oxlintrc.json: ignorePatterns entry "${pattern}" hides linted files, ${hidden[0]} among them`,
  );
}
for (const file of files) {
  const absolute = path.join(REPOSITORY_ROOT, file);
  if (!existsSync(absolute)) continue;
  for (const line of suppressionLines(readFileSync(absolute, "utf8"), isPluginRule)) {
    problems.push(`${file}:${line}: a disable directive names a vespin/ rule or no rule at all`);
  }
}
if (problems.length > 0) {
  process.stderr.write(
    `error: vespin/ rules take no suppression. Remove it and do what the rule's own message says; a directive for another plugin's rule names that rule:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
  );
  process.exitCode = 1;
}
